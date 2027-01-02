import { claimPayment, paymentKeys, PaymentConflict } from '@/lib/payment-claims';
import { supplierPaymentIssue } from "@/lib/payment-checks";
import { previousSave, saveOnce } from '@/lib/security/idempotency';
import crypto from 'node:crypto';
import { requireAdmin } from '@/lib/session';
import { NextRequest, NextResponse } from 'next/server';
import { db } from '@/db';
import { vendors, vendorLedgerTransactions } from '@/schema';
import { pageNumber, pagination } from '@/lib/report-page';
import { eq, sql } from 'drizzle-orm';
import { parseBackDateInput } from '@/lib/date-utils';
import { vendorLedgerPostSchema } from '@/lib/purchases/purchase-validation';
import { recordBankTransaction } from '@/lib/bank-ledger';
import { modeFromVendorPaymentMode } from '@/lib/cash-receiving/receipt-meta';
import {
  rebuildVendorLedgerBalances,
} from '@/lib/vendors/recalculate-vendor-ledger';

export async function GET(req: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  try {
    const authCheck = await requireAdmin(req);
    if (authCheck.errorResponse) return authCheck.errorResponse;

    const { id } = await params;
    const { searchParams } = new URL(req.url);
    const page = pageNumber(searchParams.get('page'));
    const limit = Math.min(100, pageNumber(searchParams.get('limit') || '25'));
    const from = searchParams.get('from') || null;
    const to = searchParams.get('to') || null;

    const vendor = await db.query.vendors.findFirst({
      where: eq(vendors.id, id),
    });

    if (!vendor) {
      return NextResponse.json({ error: 'Vendor not found' }, { status: 404 });
    }

    const opening = Number(vendor.openingBalance);
    const { rows: [row] } = await db.execute(sql`
      with entries as (
        select id,purchase_id "purchaseId",transaction_type "transactionType",amount,
          payment_mode "paymentMode",reference_number "referenceNumber",proof_attachment_url "proofAttachmentUrl",
          description,transaction_date dt,created_at created,
          transaction_type in ('PAYMENT','CREDIT_NOTE') reduction,false initial
        from vendor_ledger_transactions where vendor_id=${id}
        union all select ${'OPENING-'+id},null,'OPENING',${opening}::numeric,'Opening Balance','OPENING-BAL',
          null,'Initial opening balance brought forward',${vendor.createdAt.toISOString()}::timestamp,
          ${vendor.createdAt.toISOString()}::timestamp,false,true where ${opening}::numeric<>0
      ), balances as (
        select *,sum(case when reduction then -amount else amount end) over
          (order by initial desc,dt,reduction,created,id rows unbounded preceding) "balanceAfter"
        from entries
      ), matching as (
        select * from balances where (${from}::date is null or dt>=${from}::date-interval '5 hours')
          and (${to}::date is null or dt<${to}::date+interval '19 hours')
      ), visible as (
        select id,"purchaseId","transactionType",amount,"paymentMode","referenceNumber","proofAttachmentUrl",
          description,dt at time zone 'UTC' as "transactionDate",created at time zone 'UTC' as "createdAt","balanceAfter"
        from matching order by initial,dt desc,reduction desc,created desc,id desc
        limit ${limit} offset (select least(${page-1},greatest(0,(count(*)-1)/${limit}))*${limit} from matching)
      )
      select (select count(*) from matching) n,(select json_agg(v) from visible v) items,
        sum(case when reduction then -amount else amount end) balance,
        sum(amount) filter(where "transactionType"='BILL') billed,
        sum(amount) filter(where "transactionType"='PAYMENT') paid from entries
    `);
    return NextResponse.json({
      vendor: { ...vendor, openingBalance: opening, currentBalance: Number(row.balance) },
      transactions: row.items ?? [],
      totalBilled: Number(row.billed),
      totalPaid: Number(row.paid),
      pagination: { ...pagination(page, Number(row.n), limit), limit },
    });
  } catch (error: any) {
    console.error('Error fetching vendor ledger:', error);
    return NextResponse.json({ error: 'Failed to fetch vendor ledger' }, { status: 500 });
  }
}

export async function POST(req: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  try {
    const authCheck = await requireAdmin(req);
    if (authCheck.errorResponse) return authCheck.errorResponse;

    const { id } = await params;
    const body = await req.json();
    const saved = await previousSave(req, body, authCheck.user.email);
    if (saved) return saved;
    const parsed = vendorLedgerPostSchema.safeParse(body);
    if (!parsed.success) {
      const firstIssue = parsed.error.issues[0];
      return NextResponse.json(
        { error: firstIssue?.message || 'Invalid vendor ledger payload', issues: parsed.error.issues },
        { status: 400 }
      );
    }

    const {
      amount,
      transactionType,
      paymentMode,
      bankAccountId,
      chequeNumber,
      chequeBank,
      chequeDueDate,
      referenceNumber,
      description,
      proofAttachmentUrl,
      transactionDate,
    } = parsed.data;

    const vendor = await db.query.vendors.findFirst({
      where: eq(vendors.id, id),
    });

    if (!vendor) {
      return NextResponse.json({ error: 'Vendor not found' }, { status: 404 });
    }

    const cleanAmount = Number(amount.toFixed(2));
    const currentBal = parseFloat(vendor.currentBalance || '0');
    const isReduction = transactionType === 'PAYMENT' || transactionType === 'CREDIT_NOTE';
    const normalizedMode = modeFromVendorPaymentMode(paymentMode);
    const isBankPayment = normalizedMode === 'Online / Bank' || normalizedMode === 'Cheque';

    const delta = isReduction ? -cleanAmount : cleanAmount;
    if (transactionType === 'PAYMENT') {
      const issue = supplierPaymentIssue(amount, paymentMode, bankAccountId, chequeNumber || referenceNumber);
      if (issue) return NextResponse.json({ success: false, error: issue }, { status: 400 });
    }
    const txId = `VTX-${crypto.randomUUID().slice(0, 12)}`;
    const effectiveTxDate = parseBackDateInput(transactionDate);
    const chequeParts = [
      chequeNumber?.trim() ? `Cheque #${chequeNumber.trim()}` : '',
      chequeBank?.trim() ? `Bank: ${chequeBank.trim()}` : '',
      chequeDueDate?.trim() ? `Due: ${chequeDueDate.trim()}` : '',
    ].filter(Boolean);
    const chequeTag = chequeParts.length > 0 ? ` [${chequeParts.join(' | ')}]` : '';
    const defaultDesc = isReduction
      ? `Payment made to vendor via ${paymentMode}`
      : `Debit adjustment (${transactionType})`;
    const finalDescription = `${description?.trim() || defaultDesc}${chequeTag} [by ${authCheck.user.email}]`;
    const finalRefNumber = referenceNumber?.trim() || chequeNumber?.trim() || null;

    let overBalanceError: string | null = null;
    const keys = transactionType === 'PAYMENT' ? await paymentKeys(proofAttachmentUrl, bankAccountId, finalRefNumber) : [];
    return await saveOnce(req, body, authCheck.user.email, [effectiveTxDate], async (tx) => {
      await claimPayment(tx, txId, keys);
      await tx.execute(sql`SELECT id FROM vendors WHERE id = ${id} FOR UPDATE`);
      const [lockedVendor] = await tx
        .select({ currentBalance: vendors.currentBalance })
        .from(vendors)
        .where(eq(vendors.id, id))
        .limit(1);
      const lockedBal = parseFloat(lockedVendor?.currentBalance || '0');

      if (isReduction && cleanAmount > lockedBal + 0.001) {
        overBalanceError = `Amount (Rs. ${cleanAmount.toLocaleString()}) exceeds current vendor payable balance (Rs. ${lockedBal.toLocaleString()}).`;
        throw new PaymentLimit(overBalanceError);
      }

      const updatedVendorRows = await tx
        .update(vendors)
        .set({
          currentBalance: sql`${vendors.currentBalance} + ${delta.toFixed(2)}::numeric`,
        })
        .where(eq(vendors.id, id))
        .returning({ currentBalance: vendors.currentBalance });

      const postBalance = parseFloat(updatedVendorRows[0]?.currentBalance || String(currentBal + delta));

      const insertedRows = await tx
        .insert(vendorLedgerTransactions)
        .values({
          id: txId,
          vendorId: id,
          transactionType,
          amount: cleanAmount.toFixed(2),
          balanceAfter: postBalance.toFixed(2),
          paymentMode,
          referenceNumber: finalRefNumber,
          proofAttachmentUrl: proofAttachmentUrl || null,
          description: finalDescription,
          transactionDate: effectiveTxDate,
        })
        .returning();

      const syncedBalance = await rebuildVendorLedgerBalances(tx, id);

      if (transactionType === 'PAYMENT' && isBankPayment && bankAccountId && cleanAmount > 0) {
        await recordBankTransaction(tx, {
          bankAccountId,
          sourceType: 'Vendor Payout',
          referenceId: txId,
          voucherNumber: finalRefNumber || txId,
          partyName: vendor.name,
          description: description?.trim()
            ? `Vendor Payout (${vendor.name}): ${description.trim()}`
            : `Vendor Payment — ${vendor.name}`,
          inflowAmount: 0,
          outflowAmount: cleanAmount,
          createdByUserId: authCheck.user.email,
          transactionDate: effectiveTxDate,
        });
      }

      const [refreshedTx] = await tx
        .select()
        .from(vendorLedgerTransactions)
        .where(eq(vendorLedgerTransactions.id, txId))
        .limit(1);

      const updatedBal = syncedBalance;
      const insertedTx = refreshedTx || insertedRows[0];

      const responsePayload = {
        transaction: {
          ...insertedTx,
          amount: parseFloat(insertedTx?.amount || cleanAmount.toFixed(2)),
          balanceAfter: parseFloat(insertedTx?.balanceAfter || updatedBal.toFixed(2)),
        },
        updatedBalance: updatedBal,
        message: 'Transaction recorded successfully',
      };

      return NextResponse.json(responsePayload);
    });
  } catch (error: any) {
    if (error instanceof PaymentConflict) return NextResponse.json({ success: false, error: error.message }, { status: 409 });
    if (error instanceof PaymentLimit) return NextResponse.json({ success: false, error: error.message }, { status: 400 });
    console.error('Error creating vendor ledger transaction:', error);
    return NextResponse.json({ error: 'Failed to record transaction' }, { status: 500 });
  }
}

class PaymentLimit extends Error {}
