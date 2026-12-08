import { requireAdmin } from '@/lib/session';
import { NextResponse } from 'next/server';
import { db } from '@/db';
import {
  customerLedgerTransactions,
  customers,
  vendorLedgerTransactions,
  vendors,
} from '@/schema';
import { desc, eq, inArray } from 'drizzle-orm';

export async function GET() {
  try {
    const authCheck = await requireAdmin();
    if (authCheck.errorResponse) return authCheck.errorResponse;

    const [custRows, vendRows] = await Promise.all([
      db
        .select({
          id: customerLedgerTransactions.id,
          customerId: customerLedgerTransactions.customerId,
          customerName: customers.name,
          customerPhone: customers.phone,
          customerCity: customers.city,
          voucherNumber: customerLedgerTransactions.voucherNumber,
          transactionType: customerLedgerTransactions.transactionType,
          description: customerLedgerTransactions.description,
          debitAmount: customerLedgerTransactions.debitAmount,
          creditAmount: customerLedgerTransactions.creditAmount,
          runningBalance: customerLedgerTransactions.runningBalance,
          collectorName: customerLedgerTransactions.collectorName,
          proofUrl: customerLedgerTransactions.proofUrl,
          transactionDate: customerLedgerTransactions.transactionDate,
        })
        .from(customerLedgerTransactions)
        .innerJoin(customers, eq(customerLedgerTransactions.customerId, customers.id))
        .where(
          inArray(customerLedgerTransactions.transactionType, [
            'Cash Recovery',
            'Bank Transfer',
            'Cheque Receipt',
            'Cash Payout',
            'Online Payout',
            'Cheque Payout',
          ])
        )
        .orderBy(desc(customerLedgerTransactions.transactionDate))
        .limit(30),
      db
        .select({
          id: vendorLedgerTransactions.id,
          vendorId: vendorLedgerTransactions.vendorId,
          vendorName: vendors.name,
          vendorPhone: vendors.phone,
          vendorCity: vendors.city,
          referenceNumber: vendorLedgerTransactions.referenceNumber,
          paymentMode: vendorLedgerTransactions.paymentMode,
          description: vendorLedgerTransactions.description,
          amount: vendorLedgerTransactions.amount,
          balanceAfter: vendorLedgerTransactions.balanceAfter,
          proofAttachmentUrl: vendorLedgerTransactions.proofAttachmentUrl,
          transactionDate: vendorLedgerTransactions.transactionDate,
        })
        .from(vendorLedgerTransactions)
        .innerJoin(vendors, eq(vendorLedgerTransactions.vendorId, vendors.id))
        .where(eq(vendorLedgerTransactions.transactionType, 'PAYMENT'))
        .orderBy(desc(vendorLedgerTransactions.transactionDate))
        .limit(20),
    ]);

    const mappedCust = custRows.map((r) => {
      const isOut =
        r.transactionType === 'Cash Payout' ||
        r.transactionType === 'Online Payout' ||
        r.transactionType === 'Cheque Payout';
      return {
        id: r.id,
        direction: (isOut ? 'OUT' : 'IN') as 'IN' | 'OUT',
        partyType: 'Customer' as const,
        customerId: r.customerId,
        customerName: r.customerName,
        customerPhone: r.customerPhone,
        customerCity: r.customerCity,
        voucherNumber: r.voucherNumber,
        transactionType: r.transactionType,
        description: r.description,
        amount: isOut ? Number(r.debitAmount || 0) : Number(r.creditAmount || 0),
        runningBalance: Number(r.runningBalance || 0),
        collectorName: r.collectorName,
        proofUrl: r.proofUrl || null,
        transactionDate: r.transactionDate.toISOString(),
      };
    });

    const mappedVend = vendRows.map((v) => ({
      id: v.id,
      direction: 'OUT' as const,
      partyType: 'Vendor' as const,
      customerId: v.vendorId,
      customerName: v.vendorName,
      customerPhone: v.vendorPhone || '--',
      customerCity: v.vendorCity || '--',
      voucherNumber: v.referenceNumber || v.id.slice(0, 12),
      transactionType: `Vendor ${v.paymentMode || 'Cash'} Payout`,
      description: v.description || 'Vendor Payment',
      amount: Number(v.amount || 0),
      runningBalance: Number(v.balanceAfter || 0),
      collectorName: 'Admin',
      proofUrl: v.proofAttachmentUrl || null,
      transactionDate: v.transactionDate.toISOString(),
    }));

    const combined = [...mappedCust, ...mappedVend]
      .sort((a, b) => new Date(b.transactionDate).getTime() - new Date(a.transactionDate).getTime())
      .slice(0, 40);

    return NextResponse.json({
      success: true,
      data: combined,
    });
  } catch (error: unknown) {
    console.error('GET /api/cash-receiving error:', error);
    return NextResponse.json(
      {
        success: false,
        error: error instanceof Error ? error.message : 'Failed to fetch cash receipts',
      },
      { status: 500 }
    );
  }
}
