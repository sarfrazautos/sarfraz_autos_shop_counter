import { previousSave, saveOnce } from '@/lib/security/idempotency';
import crypto from 'node:crypto';
import { requireAdmin } from '@/lib/session';
import { NextRequest, NextResponse } from 'next/server';
import { z } from 'zod';
import { db } from '@/db';
import { getTodayPktDateString } from '@/lib/date-utils';
import { cashRegisterEntries, cashRegisterSessions, couriers, courierLedgerTransactions } from '@/schema';
import { cents, money, invoiceBalances } from '@/lib/courier-amounts';
import { courierPaymentAllocations } from '@/schema';
import { and, eq, sql, inArray } from 'drizzle-orm';
import { recordBankTransaction } from '@/lib/bank-ledger';

const settleCourierSchema = z.object({
  allocations: z.array(z.object({ dispatchId: z.string().min(1).max(100), amount: z.number().positive().multipleOf(0.01) })).min(1, 'Assign the payment to invoices.'),
  branchId: z.string().trim().max(50).optional(),
  courierId: z.string().trim().min(1, 'Valid courierId is required').max(50),
  amount: z.coerce.number().finite().positive('Settlement amount must be greater than 0').multipleOf(0.01).max(100_000_000),
  bankAccountId: z.string().trim().max(50).nullable().optional(),
  bankAccountName: z.string().trim().max(100).default('Cash / Bank Deposit'),
  referenceNumber: z.string().trim().max(100).default(''),
  notes: z.string().trim().max(500).default(''),
});

export async function POST(req: NextRequest) {
  try {
    const authCheck = await requireAdmin(req);
    if (authCheck.errorResponse) return authCheck.errorResponse;

    const body = await req.json();
    const saved = await previousSave(req, body, authCheck.user.email);
    if (saved) return saved;
    const parsed = settleCourierSchema.safeParse(body);
    if (!parsed.success) {
      return NextResponse.json(
        { success: false, error: parsed.error.issues[0]?.message || 'Invalid settlement payload' },
        { status: 400 }
      );
    }

    const { courierId, amount, bankAccountId, bankAccountName, referenceNumber, notes } = parsed.data;
    const amt = Number(amount.toFixed(2));

    const cash = bankAccountName === 'Cash on Counter';
    if (amt <= 0 || (cash ? ((bankAccountId && bankAccountId !== 'cash')) : (!bankAccountId || bankAccountId === 'cash')))
      return NextResponse.json({ success: false, error: 'Choose cash or a valid bank and enter a positive amount.' }, { status: 400 });
    const courier = await db.query.couriers.findFirst({
      where: eq(couriers.id, courierId),
    });

    if (!courier) {
      return NextResponse.json({ success: false, error: 'Courier not found' }, { status: 404 });
    }

    const currentBal = Number(courier.currentBalance || 0);
    if (amt > currentBal) {
      return NextResponse.json(
        {
          success: false,
          error: `Settlement amount (Rs. ${amt.toLocaleString()}) exceeds courier receivable balance (Rs. ${currentBal.toLocaleString()}).`,
        },
        { status: 400 }
      );
    }

    const refNo = referenceNumber || `STL-${crypto.randomUUID().slice(0, 8).toUpperCase()}`;
    let nextBal = currentBal - amt;
    let overBalanceError: string | null = null;

    return await saveOnce(req, body, authCheck.user.email, [new Date()], async (tx) => {
      await tx.execute(sql`SELECT id FROM couriers WHERE id = ${courierId} FOR UPDATE`);
      const [lockedCourier] = await tx
        .select({ currentBalance: couriers.currentBalance })
        .from(couriers)
        .where(eq(couriers.id, courierId))
        .limit(1);
      const lockedBal = Number(lockedCourier?.currentBalance || 0);
      if (amt > lockedBal + 0.001) {
        overBalanceError = `Settlement amount (Rs. ${amt.toLocaleString()}) exceeds courier receivable balance (Rs. ${lockedBal.toLocaleString()}).`;
        throw new PaymentLimit(overBalanceError);
      }

      const parts = parsed.data.allocations;
      const ids = parts.map(p => p.dispatchId);
      if (new Set(ids).size !== ids.length || parts.reduce((sum,p) => sum + cents(p.amount), 0) !== cents(amt))
        throw new PaymentLimit('Invoice amounts must match the payment exactly.');
      const entries = await tx.select().from(courierLedgerTransactions).where(eq(courierLedgerTransactions.courierId, courierId));
      if (referenceNumber.trim() && entries.some(t => t.transactionType === 'SETTLEMENT' && t.invoiceNumber.trim().toLowerCase() === referenceNumber.trim().toLowerCase()))
        throw new PaymentLimit('This courier payment reference was already used.');
      const paid = await tx.select().from(courierPaymentAllocations).where(inArray(courierPaymentAllocations.dispatchId, ids));
      const balances = invoiceBalances(entries, paid);
      for (const part of parts) {
        if (cents(part.amount) > (balances.get(part.dispatchId)?.due ?? 0))
          throw new PaymentLimit('Check the outstanding amount on each invoice. Refresh if payments changed.');
      }
      const updated = await tx
        .update(couriers)
        .set({
          currentBalance: sql`${couriers.currentBalance} - ${amt.toFixed(2)}::numeric`,
          updatedAt: new Date(),
        })
        .where(eq(couriers.id, courierId))
        .returning({ currentBalance: couriers.currentBalance });

      nextBal = Number(updated[0]?.currentBalance ?? lockedBal - amt);

      const settleId = `CTX-STL-${crypto.randomUUID().slice(0, 12)}`;
      await tx.insert(courierLedgerTransactions).values({
        id: settleId,
        courierId,
        orderId: null,
        invoiceNumber: refNo,
        transactionType: 'SETTLEMENT',
        grossAmount: amt.toFixed(2),
        deductionPercent: '0.00',
        deductionAmount: '0.00',
        netAmount: amt.toFixed(2),
        runningBalance: nextBal.toFixed(2),
        bankAccountName: bankAccountName || 'Bank Deposit',
        description: notes
          ? `${notes} (${bankAccountName}) [by ${authCheck.user.email}]`
          : `COD Settlement received via ${bankAccountName} (Ref: ${refNo}) [by ${authCheck.user.email}]`,
        transactionDate: new Date(),
      });

      await tx.insert(courierPaymentAllocations).values(parts.map(p => ({
        settlementId: settleId, dispatchId: p.dispatchId, amount: money(cents(p.amount))
      })));
      if (cash) {
        const [drawer] = await tx.select({ id: cashRegisterSessions.id }).from(cashRegisterSessions)
          .where(and(eq(cashRegisterSessions.branchId, 'main'),
            eq(cashRegisterSessions.registerDate, getTodayPktDateString()),
            eq(cashRegisterSessions.status, 'Open'))).for('update');
        if (!drawer) throw new Error('NO_OPEN_DRAWER');
        await tx.insert(cashRegisterEntries).values({
          id: settleId, sessionId: drawer.id, entryType: 'CASH_IN', amount: amt.toFixed(2),
          description: 'Courier cash from ' + courier.name + ' (' + refNo + ')', recordedBy: authCheck.user.email,
        });
      }
      if (bankAccountId && bankAccountId !== 'cash') {
        await recordBankTransaction(tx, {
          bankAccountId,
          sourceType: 'Cash Receiving',
          referenceId: settleId,
          voucherNumber: refNo,
          partyName: courier.name,
          description: notes
            ? `Courier COD Settlement (${courier.name}): ${notes}`
            : `Courier COD Settlement — ${courier.name} (Ref: ${refNo})`,
          inflowAmount: amt,
          outflowAmount: 0,
          createdByUserId: authCheck.user.email,
        });
      }

      return NextResponse.json({
        success: true,
        newBalance: nextBal,
      });
    });
  } catch (error) {
    if (error instanceof PaymentLimit) return NextResponse.json({ success: false, error: error.message }, { status: 400 });
    if (error instanceof Error && error.message === 'NO_OPEN_DRAWER')
      return NextResponse.json({ success: false, error: 'Open today’s register for this branch first.' }, { status: 400 });
    console.error('POST /api/couriers/settle error:', error);
    return NextResponse.json(
      { success: false, error: 'Failed to record courier settlement' },
      { status: 500 }
    );
  }
}

class PaymentLimit extends Error {}
