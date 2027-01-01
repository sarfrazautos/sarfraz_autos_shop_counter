import { claimPayment, paymentKeys, PaymentConflict } from '@/lib/payment-claims';
import { amountIssue, receiptIssue } from "@/lib/payment-checks";
import { financialChange } from '@/lib/financial-history';
import { checkOpenDays, ClosedDay } from '@/lib/security/idempotency';
import { previousSave, saveOnce } from '@/lib/security/idempotency';
import crypto from 'node:crypto';
import { requireAdmin, requireMasterAdmin } from '@/lib/session';
import { NextRequest, NextResponse } from 'next/server';
import { z } from 'zod';
import { db, getTxDb } from '@/db';
import { customers, customerLedgerTransactions } from '@/schema';
import { sql, and, asc, eq, desc } from 'drizzle-orm';
import { parseBackDateInput } from '@/lib/date-utils';
import { isAllowedBlobUrl } from '@/lib/purchases/purchase-validation';
import { recordBankTransaction, reverseBankTransactionsByReference } from '@/lib/bank-ledger';
import { positionNewEntry, rebuildCustomerLedgerBalances } from '@/lib/customers/recalculate-customer-ledger';

const customerLedgerPostSchema = z.object({
  transactionType: z
    .enum([
      'Cash Recovery',
      'Bank Transfer',
      'Cheque Receipt',
      'Return Adjustment',
      'Manual Debit',
      'Cash Payout',
      'Online Payout',
      'Cheque Payout',
    ])
    .default('Cash Recovery'),
  amount: z.coerce.number().finite().positive('A valid transaction amount greater than zero is required').max(100_000_000),
  description: z.string().trim().max(500).optional(),
  collectorName: z.string().trim().max(100).default('Counter Cashier'),
  paymentMethod: z.string().trim().max(50).optional(),
  bankAccountId: z.string().trim().max(50).nullable().optional(),
  chequeNumber: z.string().trim().max(80).nullable().optional(),
  chequeBank: z.string().trim().max(120).nullable().optional(),
  chequeDueDate: z.string().trim().max(30).nullable().optional(),
  proofUrl: z.string().trim().max(1000).nullable().optional().refine((v) => isAllowedBlobUrl(v), 'Invalid proof URL host'),
  transactionDate: z.string().trim().max(30).nullable().optional(),
});

export async function GET(
  req: NextRequest,
  { params }: { params: Promise<{ id: string }> }
) {
  try {
    const authCheck = await requireAdmin(req);
    if (authCheck.errorResponse) return authCheck.errorResponse;

    const { id: customerId } = await params;
    const { searchParams } = new URL(req.url);
    const page = Math.max(1, parseInt(searchParams.get('page') || '1', 10) || 1);
    const pageSize = 12; // STRICT REQUIREMENT: 12 ITEMS PER PAGE
    const offset = (page - 1) * pageSize;

    const txType = searchParams.get('type');
    const startDate = searchParams.get('startDate');
    const endDate = searchParams.get('endDate');

    // Verify customer exists
    const customer = await db.query.customers.findFirst({
      where: eq(customers.id, customerId),
    });

    if (!customer) {
      return NextResponse.json(
        { success: false, error: 'Customer not found' },
        { status: 404 }
      );
    }

    const conditions = [eq(customerLedgerTransactions.customerId, customerId)];

    if (txType && txType !== 'all' && txType !== 'All') {
      conditions.push(eq(customerLedgerTransactions.transactionType, txType));
    }

    if (startDate) {
      const startDt = new Date(`${startDate}T00:00:00.000+05:00`);
      if (!Number.isNaN(startDt.getTime())) {
        conditions.push(sql`${customerLedgerTransactions.transactionDate} >= ${startDt}`);
      }
    }

    if (endDate) {
      const endDt = new Date(`${endDate}T23:59:59.999+05:00`);
      if (!Number.isNaN(endDt.getTime())) {
        conditions.push(sql`${customerLedgerTransactions.transactionDate} <= ${endDt}`);
      }
    }

    const whereClause = and(...conditions);

    // Total Count
    const countResult = await db
      .select({ count: sql<number>`count(*)` })
      .from(customerLedgerTransactions)
      .where(whereClause);

    const totalCount = Number(countResult[0]?.count || 0);
    const totalPages = Math.ceil(totalCount / pageSize);

    // Fetch 12 items
    const rows = await db
      .select()
      .from(customerLedgerTransactions)
      .where(whereClause)
      .orderBy(desc(customerLedgerTransactions.transactionDate))
      .limit(pageSize)
      .offset(offset);

    const formatted = rows.map((r) => ({
      id: r.id,
      voucherNumber: r.voucherNumber,
      orderId: r.orderId,
      type: r.transactionType,
      description: r.description,
      debit: Number(r.debitAmount),
      credit: Number(r.creditAmount),
      runningBalance: Number(r.runningBalance),
      collectorName: r.collectorName,
      proofUrl: r.proofUrl || null,
      date: r.transactionDate.toISOString().split('T')[0],
      createdAt: r.transactionDate.toISOString(),
    }));

    return NextResponse.json({
      success: true,
      customer: {
        id: customer.id,
        name: customer.name,
        phone: customer.phone,
        city: customer.city,
        route: customer.route,
        salesman: customer.salesman,
        currentBalance: Number(customer.currentBalance),
        creditLimit: Number(customer.creditLimit),
      },
      data: formatted,
      pagination: {
        page,
        pageSize,
        totalCount,
        totalPages,
        hasNextPage: page < totalPages,
        hasPrevPage: page > 1,
      },
    });
  } catch (error) {
    console.error('GET /api/customers/[id]/ledger error:', error);
    return NextResponse.json(
      { success: false, error: 'Failed to fetch customer ledger' },
      { status: 500 }
    );
  }
}

export async function POST(
  req: NextRequest,
  { params }: { params: Promise<{ id: string }> }
) {
  try {
    const authCheck = await requireAdmin(req);
    if (authCheck.errorResponse) return authCheck.errorResponse;

    const { id: customerId } = await params;
    const body = await req.json();
    const saved = await previousSave(req, body, authCheck.user.email);
    if (saved) return saved;
    const parsed = customerLedgerPostSchema.safeParse(body);
    if (!parsed.success) {
      const firstIssue = parsed.error.issues[0];
      return NextResponse.json(
        { success: false, error: firstIssue?.message || 'Invalid ledger payload' },
        { status: 400 }
      );
    }

    const {
      transactionType,
      amount,
      description,
      collectorName,
      paymentMethod,
      bankAccountId,
      chequeNumber,
      chequeBank,
      chequeDueDate,
      proofUrl,
      transactionDate,
    } = parsed.data;

    const bankMode = ['Bank Transfer', 'Online Payout'].includes(transactionType);
    const cheque = transactionType.includes('Cheque');
    const mode = bankMode ? 'Online / Bank' : cheque ? 'Cheque' : 'Cash';
    if ((paymentMethod && paymentMethod !== mode && paymentMethod !== transactionType) ||
        (bankAccountId && !bankMode && !cheque) || (chequeNumber && !cheque))
      return NextResponse.json({ success: false, error: 'Payment method and bank details do not match.' }, { status: 400 });
    if (amountIssue(amount)) return NextResponse.json({ success: false, error: amountIssue(amount) }, { status: 400 });
    if (bankMode || cheque) {
      const issue = receiptIssue(amount, bankAccountId, transactionType === 'Bank Transfer', proofUrl,
        transactionType.includes('Cheque') ? chequeNumber || '' : undefined);
      if (issue) return NextResponse.json({ success: false, error: issue }, { status: 400 });
    }
    const keys = await paymentKeys(proofUrl, bankAccountId, transactionType.includes('Cheque') ? chequeNumber : null);
    const parsedAmount = Number(amount.toFixed(2));

    if (customerId === 'walkin') {
      return NextResponse.json(
        { success: false, error: 'Manual ledger entries cannot be posted to the walk-in customer.' },
        { status: 400 }
      );
    }

    const customer = await db.query.customers.findFirst({
      where: eq(customers.id, customerId),
    });

    if (!customer) {
      return NextResponse.json(
        { success: false, error: 'Customer not found' },
        { status: 404 }
      );
    }

    const currentBal = Number(customer.currentBalance);
    let isCredit = true;
    let newBalance = currentBal;
    let debitAmount = 0;
    let creditAmount = 0;

    if (
      transactionType === 'Cash Recovery' ||
      transactionType === 'Bank Transfer' ||
      transactionType === 'Cheque Receipt' ||
      transactionType === 'Return Adjustment'
    ) {
      // Payment received reduces balance (Credit)
      creditAmount = parsedAmount;
      newBalance = currentBal - parsedAmount;
      isCredit = true;
    } else {
      // Debit increases balance
      debitAmount = parsedAmount;
      newBalance = currentBal + parsedAmount;
      isCredit = false;
    }

    const voucherNumber = `VCH-${crypto.randomUUID().slice(0, 8).toUpperCase()}`;
    const txId = `CLT-${crypto.randomUUID().slice(0, 12)}`;
    const effectiveTxDate = parseBackDateInput(transactionDate);
    const delta = isCredit ? -parsedAmount : parsedAmount;

    return await saveOnce(req, body, authCheck.user.email, [effectiveTxDate], async (tx) => {
      await claimPayment(tx, txId, keys);
      await tx.execute(sql`SELECT id FROM customers WHERE id = ${customerId} FOR UPDATE`);

      const updatedCust = await tx
        .update(customers)
        .set({
          currentBalance: sql`${customers.currentBalance} + ${delta.toFixed(2)}::numeric`,
          lastPaymentDate: isCredit
            ? sql`greatest(${customers.lastPaymentDate}, ${effectiveTxDate.toISOString()}::timestamp)`
            : undefined,
        })
        .where(eq(customers.id, customerId))
        .returning({ currentBalance: customers.currentBalance });

      newBalance = Number(updatedCust[0]?.currentBalance ?? newBalance);

      const chequeParts = [
        chequeNumber?.trim() ? `Cheque #${chequeNumber.trim()}` : '',
        chequeBank?.trim() ? `Bank: ${chequeBank.trim()}` : '',
        chequeDueDate?.trim() ? `Due: ${chequeDueDate.trim()}` : '',
      ].filter(Boolean);
      const chequeTag = chequeParts.length > 0 ? ` [${chequeParts.join(' | ')}]` : '';

      await tx.insert(customerLedgerTransactions).values({
        id: txId,
        customerId,
        voucherNumber,
        transactionType,
        description: `${description || `${transactionType} via ${mode}`}${chequeTag} [by ${authCheck.user.email}]`,
        debitAmount: debitAmount.toFixed(2),
        creditAmount: creditAmount.toFixed(2),
        runningBalance: newBalance.toFixed(2),
        collectorName,
        proofUrl: proofUrl || null,
        transactionDate: effectiveTxDate,
      });

      if (
        (transactionType === 'Bank Transfer' || transactionType === 'Cheque Receipt') &&
        bankAccountId &&
        parsedAmount > 0
      ) {
        await recordBankTransaction(tx, {
          bankAccountId,
          sourceType: 'Cash Receiving',
          referenceId: txId,
          voucherNumber,
          partyName: customer.name,
          description: description
            ? `Customer Receipt (${customer.name}): ${description}`
            : transactionType === 'Cheque Receipt'
            ? `Customer Cheque Recovery — ${customer.name}`
            : `Customer Bank Recovery — ${customer.name}`,
          inflowAmount: parsedAmount,
          outflowAmount: 0,
          createdByUserId: authCheck.user.email,
          transactionDate: effectiveTxDate,
        });
      } else if (
        (transactionType === 'Online Payout' || transactionType === 'Cheque Payout') &&
        bankAccountId &&
        parsedAmount > 0
      ) {
        await recordBankTransaction(tx, {
          bankAccountId,
          sourceType: 'Customer Refund',
          referenceId: txId,
          voucherNumber,
          partyName: customer.name,
          description: description
            ? `Customer Payout (${customer.name}): ${description}`
            : transactionType === 'Cheque Payout'
            ? `Customer Cheque Payout — ${customer.name}`
            : `Customer Online Payout — ${customer.name}`,
          inflowAmount: 0,
          outflowAmount: parsedAmount,
          createdByUserId: authCheck.user.email,
          transactionDate: effectiveTxDate,
        });
      }

      await positionNewEntry(tx, txId);

      return NextResponse.json({
        success: true,
        data: {
          id: txId,
          voucherNumber,
          newBalance,
        },
        message: `${transactionType} of Rs. ${parsedAmount.toLocaleString()} recorded successfully`,
      });
    });
  } catch (error) {
    if (error instanceof PaymentConflict) return NextResponse.json({ success: false, error: error.message }, { status: 409 });
    console.error('POST /api/customers/[id]/ledger error:', error);
    return NextResponse.json(
      { success: false, error: 'Failed to record ledger transaction' },
      { status: 500 }
    );
  }
}

export async function DELETE(
  req: NextRequest,
  { params }: { params: Promise<{ id: string }> }
) {
  try {
    const authCheck = await requireMasterAdmin(req);
    if (authCheck.errorResponse) return authCheck.errorResponse;

    const { id: customerId } = await params;
    const { searchParams } = new URL(req.url);
    const txId = searchParams.get('txId')?.trim();

    if (!txId) {
      return NextResponse.json({ success: false, error: 'Transaction ID is required' }, { status: 400 });
    }

    const existing = await db.query.customerLedgerTransactions.findFirst({
      where: and(
        eq(customerLedgerTransactions.id, txId),
        eq(customerLedgerTransactions.customerId, customerId)
      ),
    });

    if (!existing) {
      return NextResponse.json({ success: false, error: 'Ledger entry not found' }, { status: 404 });
    }

    if (
      existing.transactionType === 'Opening Balance' ||
      existing.transactionType === 'Sale Invoice' ||
      existing.transactionType === 'Return Adjustment' ||
      existing.orderId
    ) {
      return NextResponse.json(
        {
          success: false,
          error: `${existing.transactionType} entries cannot be deleted directly from the ledger. Edit or delete the source document instead.`,
        },
        { status: 400 }
      );
    }

    const newBalance = await financialChange('Customer entry', txId, authCheck.user.email, async (tx) => {
      await checkOpenDays(tx, existing.transactionDate);
      await reverseBankTransactionsByReference(tx, txId);
      await tx
        .delete(customerLedgerTransactions)
        .where(
          and(
            eq(customerLedgerTransactions.id, txId),
            eq(customerLedgerTransactions.customerId, customerId)
          )
        );
      return rebuildCustomerLedgerBalances(tx, customerId);
    });

    return NextResponse.json({
      success: true,
      data: { id: txId, newBalance },
      message: `Deleted ledger entry ${existing.voucherNumber}.`,
    });
  } catch (error) {
    if (error instanceof ClosedDay) return error.response();
    console.error('DELETE /api/customers/[id]/ledger error:', error);
    return NextResponse.json(
      { success: false, error: 'Failed to delete ledger entry' },
      { status: 500 }
    );
  }
}
