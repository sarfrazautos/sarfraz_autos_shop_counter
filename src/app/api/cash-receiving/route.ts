import { requireAdmin } from '@/lib/session';
import { NextResponse } from 'next/server';
import { db } from '@/db';
import { customerLedgerTransactions, customers } from '@/schema';
import { desc, eq, inArray } from 'drizzle-orm';

export async function GET() {
  try {
    const authCheck = await requireAdmin();
    if (authCheck.errorResponse) return authCheck.errorResponse;

    const rows = await db
      .select({
        id: customerLedgerTransactions.id,
        customerId: customerLedgerTransactions.customerId,
        customerName: customers.name,
        customerPhone: customers.phone,
        customerCity: customers.city,
        voucherNumber: customerLedgerTransactions.voucherNumber,
        transactionType: customerLedgerTransactions.transactionType,
        description: customerLedgerTransactions.description,
        creditAmount: customerLedgerTransactions.creditAmount,
        runningBalance: customerLedgerTransactions.runningBalance,
        collectorName: customerLedgerTransactions.collectorName,
        proofUrl: customerLedgerTransactions.proofUrl,
        transactionDate: customerLedgerTransactions.transactionDate,
      })
      .from(customerLedgerTransactions)
      .innerJoin(customers, eq(customerLedgerTransactions.customerId, customers.id))
      .where(inArray(customerLedgerTransactions.transactionType, ['Cash Recovery', 'Bank Transfer']))
      .orderBy(desc(customerLedgerTransactions.transactionDate))
      .limit(30);

    return NextResponse.json({
      success: true,
      data: rows.map((r) => ({
        id: r.id,
        customerId: r.customerId,
        customerName: r.customerName,
        customerPhone: r.customerPhone,
        customerCity: r.customerCity,
        voucherNumber: r.voucherNumber,
        transactionType: r.transactionType,
        description: r.description,
        amount: Number(r.creditAmount || 0),
        runningBalance: Number(r.runningBalance || 0),
        collectorName: r.collectorName,
        proofUrl: r.proofUrl || null,
        transactionDate: r.transactionDate.toISOString(),
      })),
    });
  } catch (error: any) {
    console.error('GET /api/cash-receiving error:', error);
    return NextResponse.json(
      { success: false, error: error.message || 'Failed to fetch cash receipts' },
      { status: 500 }
    );
  }
}
