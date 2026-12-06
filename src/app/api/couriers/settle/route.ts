import { requireAdmin } from '@/lib/session';
import { NextRequest, NextResponse } from 'next/server';
import { db } from '@/db';
import { couriers, courierLedgerTransactions } from '@/schema';
import { eq } from 'drizzle-orm';

export async function POST(req: NextRequest) {
  try {
    const authCheck = await requireAdmin(req);
    if (authCheck.errorResponse) return authCheck.errorResponse;

    const body = await req.json();
    const {
      courierId,
      amount,
      bankAccountName = 'Cash / Bank Deposit',
      referenceNumber = '',
      notes = '',
    } = body;

    const amt = parseFloat(String(amount || '0')) || 0;
    if (!courierId || amt <= 0) {
      return NextResponse.json(
        { success: false, error: 'Valid courierId and settlement amount > 0 are required' },
        { status: 400 }
      );
    }

    const courier = await db.query.couriers.findFirst({
      where: eq(couriers.id, courierId),
    });

    if (!courier) {
      return NextResponse.json({ success: false, error: 'Courier not found' }, { status: 404 });
    }

    const currentBal = Number(courier.currentBalance || 0);
    const nextBal = Math.max(0, currentBal - amt);
    const refNo = referenceNumber?.trim() || `STL-${Date.now().toString().slice(-6)}`;

    await db.insert(courierLedgerTransactions).values({
      id: `CTX-STL-${Date.now()}`,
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
      description: notes?.trim()
        ? `${notes.trim()} (${bankAccountName})`
        : `COD Settlement received via ${bankAccountName} (Ref: ${refNo})`,
      transactionDate: new Date(),
    });

    await db
      .update(couriers)
      .set({
        currentBalance: nextBal.toFixed(2),
        updatedAt: new Date(),
      })
      .where(eq(couriers.id, courierId));

    return NextResponse.json({
      success: true,
      newBalance: nextBal,
    });
  } catch (error: any) {
    console.error('POST /api/couriers/settle error:', error);
    return NextResponse.json(
      { success: false, error: error.message || 'Failed to record courier settlement' },
      { status: 500 }
    );
  }
}
