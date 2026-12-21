import crypto from 'node:crypto';
import { requireAdmin } from '@/lib/session';
import { NextRequest, NextResponse } from 'next/server';
import { z } from 'zod';
import { db, getTxDb } from '@/db';
import { couriers, courierLedgerTransactions } from '@/schema';
import { eq, sql } from 'drizzle-orm';
import { recordBankTransaction } from '@/lib/bank-ledger';

const settleCourierSchema = z.object({
  courierId: z.string().trim().min(1, 'Valid courierId is required').max(50),
  amount: z.coerce.number().finite().positive('Settlement amount must be greater than 0').max(100_000_000),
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
    const parsed = settleCourierSchema.safeParse(body);
    if (!parsed.success) {
      return NextResponse.json(
        { success: false, error: parsed.error.issues[0]?.message || 'Invalid settlement payload' },
        { status: 400 }
      );
    }

    const { courierId, amount, bankAccountId, bankAccountName, referenceNumber, notes } = parsed.data;
    const amt = Number(amount.toFixed(2));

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

    await getTxDb().transaction(async (tx) => {
      await tx.execute(sql`SELECT id FROM couriers WHERE id = ${courierId} FOR UPDATE`);
      const [lockedCourier] = await tx
        .select({ currentBalance: couriers.currentBalance })
        .from(couriers)
        .where(eq(couriers.id, courierId))
        .limit(1);
      const lockedBal = Number(lockedCourier?.currentBalance || 0);
      if (amt > lockedBal + 0.001) {
        overBalanceError = `Settlement amount (Rs. ${amt.toLocaleString()}) exceeds courier receivable balance (Rs. ${lockedBal.toLocaleString()}).`;
        throw new Error('COURIER_OVER_SETTLE');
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
    }).catch((err) => {
      if (err instanceof Error && err.message === 'COURIER_OVER_SETTLE' && overBalanceError) {
        return;
      }
      throw err;
    });

    if (overBalanceError) {
      return NextResponse.json({ success: false, error: overBalanceError }, { status: 400 });
    }

    return NextResponse.json({
      success: true,
      newBalance: nextBal,
    });
  } catch (error) {
    console.error('POST /api/couriers/settle error:', error);
    return NextResponse.json(
      { success: false, error: 'Failed to record courier settlement' },
      { status: 500 }
    );
  }
}
