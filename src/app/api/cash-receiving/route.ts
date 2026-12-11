import { requireAdmin } from '@/lib/session';
import { NextResponse } from 'next/server';
import { db } from '@/db';
import {
  bankTransactions,
  customerLedgerTransactions,
  customers,
  vendorLedgerTransactions,
  vendors,
} from '@/schema';
import { desc, eq, inArray } from 'drizzle-orm';
import {
  isOutflowType,
  modeFromReceiptType,
  modeFromVendorPaymentMode,
  parseReceiptDescription,
} from '@/lib/cash-receiving/receipt-meta';

export async function GET() {
  try {
    const authCheck = await requireAdmin();
    if (authCheck.errorResponse) return authCheck.errorResponse;

    const [custRows, vendRows] = await Promise.all([
      db
        .select({
          id: customerLedgerTransactions.id,
          customerId: customerLedgerTransactions.customerId,
          orderId: customerLedgerTransactions.orderId,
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
          purchaseId: vendorLedgerTransactions.purchaseId,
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

    const receiptIds = [...custRows.map((r) => r.id), ...vendRows.map((v) => v.id)];
    const bankLinks = receiptIds.length
      ? await db
          .select({
            referenceId: bankTransactions.referenceId,
            bankAccountId: bankTransactions.bankAccountId,
          })
          .from(bankTransactions)
          .where(inArray(bankTransactions.referenceId, receiptIds))
      : [];

    const bankAccountByTx = new Map<string, string>();
    for (const link of bankLinks) {
      if (link.referenceId && !bankAccountByTx.has(link.referenceId)) {
        bankAccountByTx.set(link.referenceId, link.bankAccountId);
      }
    }

    const mappedCust = custRows.map((r) => {
      const isOut = isOutflowType(r.transactionType);
      const meta = parseReceiptDescription(r.description);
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
        rawTransactionType: r.transactionType,
        description: r.description,
        note: meta.note,
        paymentMode: modeFromReceiptType(r.transactionType),
        bankAccountId: bankAccountByTx.get(r.id) ?? null,
        chequeNumber: meta.chequeNumber,
        chequeBank: meta.chequeBank,
        chequeDueDate: meta.chequeDueDate,
        amount: isOut ? Number(r.debitAmount || 0) : Number(r.creditAmount || 0),
        runningBalance: Number(r.runningBalance || 0),
        collectorName: r.collectorName,
        proofUrl: r.proofUrl || null,
        transactionDate: r.transactionDate.toISOString(),
        editable: !r.orderId,
      };
    });

    const mappedVend = vendRows.map((v) => {
      const meta = parseReceiptDescription(v.description);
      return {
        id: v.id,
        direction: 'OUT' as const,
        partyType: 'Vendor' as const,
        customerId: v.vendorId,
        customerName: v.vendorName,
        customerPhone: v.vendorPhone || '--',
        customerCity: v.vendorCity || '--',
        voucherNumber: v.referenceNumber || v.id.slice(0, 12),
        transactionType: `Vendor ${v.paymentMode || 'Cash'} Payout`,
        rawTransactionType: 'PAYMENT',
        description: v.description || 'Vendor Payment',
        note: meta.note,
        paymentMode: modeFromVendorPaymentMode(v.paymentMode),
        bankAccountId: bankAccountByTx.get(v.id) ?? null,
        chequeNumber: meta.chequeNumber,
        chequeBank: meta.chequeBank,
        chequeDueDate: meta.chequeDueDate,
        amount: Number(v.amount || 0),
        runningBalance: Number(v.balanceAfter || 0),
        collectorName: 'Admin',
        proofUrl: v.proofAttachmentUrl || null,
        transactionDate: v.transactionDate.toISOString(),
        editable: !v.purchaseId,
      };
    });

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
