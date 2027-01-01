import { requireAdmin } from '@/lib/session';
import { NextRequest, NextResponse } from 'next/server';
import { db } from '@/db';
import { customers, customerLedgerTransactions, orders } from '@/schema';
import { and, desc, eq, ne } from 'drizzle-orm';

export async function GET(req: NextRequest) {
  try {
    const authCheck = await requireAdmin(req);
    if (authCheck.errorResponse) return authCheck.errorResponse;

    const { searchParams } = new URL(req.url);
    const customerId = searchParams.get('customerId');

    // 1. Fetch all customers with their running balance
    const customerRows = await db
      .select({
        id: customers.id,
        name: customers.name,
        phone: customers.phone,
        city: customers.city,
        route: customers.route,
        salesman: customers.salesman,
        customerType: customers.customerType,
        paymentMethod: customers.paymentMethod,
        currentBalance: customers.currentBalance,
        creditLimit: customers.creditLimit,
        defaultDiscountPercent: customers.defaultDiscountPercent,
        openingBalance: customers.openingBalance,
        lastPaymentDate: customers.lastPaymentDate,
      })
      .from(customers)
      .orderBy(customers.name);

    const hasWalkinRow = customerRows.some((c) => c.id === 'walkin');
    const allCustomerRows = hasWalkinRow
      ? customerRows
      : [
          {
            id: 'walkin',
            name: 'Walk-in Retail Rider',
            phone: '0300-0000000',
            city: 'Karachi',
            route: null,
            salesman: null,
            customerType: 'Retail',
            paymentMethod: 'Cash',
            currentBalance: '0.00',
            creditLimit: '0.00',
            defaultDiscountPercent: '0',
            openingBalance: '0.00',
            lastPaymentDate: null,
          },
          ...customerRows,
        ];

    // 2. Fetch transactions for selected customer or first customer
    const targetCustomerId = customerId || allCustomerRows[0]?.id;

    let transactions: any[] = [];
    if (targetCustomerId) {
      const [txRows, orderRows] = await Promise.all([
        db
          .select()
          .from(customerLedgerTransactions)
          .where(eq(customerLedgerTransactions.customerId, targetCustomerId))
          .orderBy(desc(customerLedgerTransactions.transactionDate)),
        db
          .select()
          .from(orders)
          .where(
            and(
              eq(orders.customerId, targetCustomerId),
              ne(orders.orderStatus, 'Cancelled')
            )
          )
          .orderBy(desc(orders.createdAt)),
      ]);

      const recordedOrderIds = new Set(txRows.filter(t => t.transactionType === 'Sale Invoice').map((t) => t.orderId).filter(Boolean));
      const recordedVouchers = new Set(txRows.map((t) => t.voucherNumber));

      const merged = txRows.map((tx) => ({
        id: tx.id,
        voucherNo: tx.voucherNumber,
        date: tx.transactionDate.toISOString().split('T')[0],
        sortTs: tx.transactionDate.getTime(),
        type: tx.transactionType,
        description: tx.description,
        debit: Number(tx.debitAmount),
        credit: Number(tx.creditAmount),
        balance: Number(tx.runningBalance),
        collector: tx.collectorName || 'Counter Cashier',
        proofUrl: tx.proofUrl || null,
        orderId: tx.orderId || null,
      }));

      // Read-only merge for historical cash/walk-in orders that have no ledger row yet
      for (const ord of orderRows) {
        if (recordedOrderIds.has(ord.id) || recordedVouchers.has(ord.invoiceNumber)) {
          continue;
        }
        const totalAmt = Number(ord.totalAmount || 0);
        const paidAmt =
          targetCustomerId === 'walkin' || ord.paymentMethod === 'COD / Courier'
            ? totalAmt
            : Math.min(
                Number(ord.cashReceived || 0) + Number(ord.onlineReceived || 0),
                totalAmt
              );
        merged.push({
          id: `ORD-LEDGER-${ord.id}`,
          voucherNo: ord.invoiceNumber,
          date: ord.createdAt.toISOString().split('T')[0],
          sortTs: ord.createdAt.getTime(),
          type: 'Sale Invoice',
          description: `${targetCustomerId === 'walkin' ? 'Walk-in Sale Invoice' : 'Cash Sale Invoice'} #${ord.invoiceNumber} (${ord.paymentMethod})`,
          debit: totalAmt,
          credit: paidAmt,
          balance: 0,
          collector: 'Counter Cashier',
          proofUrl: ord.paymentProofUrl || null,
          orderId: ord.id,
        });
      }

      merged.sort((a, b) => b.sortTs - a.sortTs);
      let running = Number(allCustomerRows.find(c => c.id === targetCustomerId)?.openingBalance ?? 0);
      for (const entry of [...merged].reverse()) {
        if (entry.type !== 'Opening Balance') running = Number((running + entry.debit - entry.credit).toFixed(2));
        entry.balance = running;
      }
      transactions = merged.map(({ sortTs: _sortTs, ...rest }) => rest);
    }

    const accounts = allCustomerRows.map((c) => ({
      id: c.id,
      name: c.name,
      customerName: c.name,
      phone: c.phone,
      city: c.city,
      route: c.route,
      salesman: c.salesman,
      customerType: c.customerType,
      paymentMethod: c.paymentMethod,
      currentBalance: Number(c.currentBalance),
      creditLimit: Number(c.creditLimit),
      defaultDiscountPercent: Number(c.defaultDiscountPercent || 0),
      openingBalance: Number(c.openingBalance),
      lastPaymentDate: c.lastPaymentDate
        ? c.lastPaymentDate.toISOString().split('T')[0]
        : null,
      transactions: c.id === targetCustomerId ? transactions : [],
    }));

    return NextResponse.json({
      success: true,
      data: {
        accounts,
        selectedCustomerId: targetCustomerId,
        transactions,
      },
    });
  } catch (error) {
    console.error('GET /api/ledger error:', error);
    return NextResponse.json(
      { success: false, error: 'Failed to fetch ledger accounts' },
      { status: 500 }
    );
  }
}
