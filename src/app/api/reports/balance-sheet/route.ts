import { requireAdmin } from '@/lib/session';
import { NextRequest, NextResponse } from 'next/server';
import { db } from '@/db';
import {
  cashRegisterSessions,
  cashRegisterEntries,
  orders,
  customerLedgerTransactions,
  vendorLedgerTransactions,
  saleReturns,
} from '@/schema';
import { and, desc, eq, gte, lte, ne, sql } from 'drizzle-orm';
import { pktStartOfDay, pktEndOfDay } from '@/lib/date-utils';

async function computeOpenSessionCash(registerDate: string, sessionId: string, openingCash: number) {
  const dayStart = pktStartOfDay(registerDate);
  const dayEnd = pktEndOfDay(registerDate);

  const [dayOrders, recoveryRows, vendorPayRows, payoutRows, returnRows, entryRows] = await Promise.all([
    db
      .select({ cashReceived: orders.cashReceived, changeReturned: orders.changeReturned })
      .from(orders)
      .where(
        and(
          gte(orders.createdAt, dayStart),
          lte(orders.createdAt, dayEnd),
          ne(orders.orderStatus, 'Cancelled'),
        )
      ),
    db
      .select({ creditAmount: customerLedgerTransactions.creditAmount })
      .from(customerLedgerTransactions)
      .where(
        and(
          gte(customerLedgerTransactions.transactionDate, dayStart),
          lte(customerLedgerTransactions.transactionDate, dayEnd),
          eq(customerLedgerTransactions.transactionType, 'Cash Recovery')
        )
      ),
    db
      .select({ amount: vendorLedgerTransactions.amount })
      .from(vendorLedgerTransactions)
      .where(
        and(
          gte(vendorLedgerTransactions.transactionDate, dayStart),
          lte(vendorLedgerTransactions.transactionDate, dayEnd),
          eq(vendorLedgerTransactions.transactionType, 'PAYMENT'),
          sql`(lower(trim(coalesce(${vendorLedgerTransactions.paymentMode}, ''))) LIKE '%cash%' AND lower(trim(coalesce(${vendorLedgerTransactions.paymentMode}, ''))) NOT LIKE '%bank%')`
        )
      ),
    db
      .select({ debitAmount: customerLedgerTransactions.debitAmount })
      .from(customerLedgerTransactions)
      .where(
        and(
          gte(customerLedgerTransactions.transactionDate, dayStart),
          lte(customerLedgerTransactions.transactionDate, dayEnd),
          eq(customerLedgerTransactions.transactionType, 'Cash Payout')
        )
      ),
    db
      .select({ totalAmount: saleReturns.totalAmount })
      .from(saleReturns)
      .where(
        and(
          gte(saleReturns.returnDate, dayStart),
          lte(saleReturns.returnDate, dayEnd),
          eq(saleReturns.refundMode, 'Cash Refund'),
        )
      ),
    db
      .select({ entryType: cashRegisterEntries.entryType, amount: cashRegisterEntries.amount })
      .from(cashRegisterEntries)
      .where(eq(cashRegisterEntries.sessionId, sessionId)),
  ]);

  const cashSales = dayOrders.reduce((s, o) => s + Number(o.cashReceived || 0) - Number(o.changeReturned || 0), 0);
  const cashRecoveries = recoveryRows.reduce((s, r) => s + Number(r.creditAmount || 0), 0);
  const vendorCashPaid = vendorPayRows.reduce((s, v) => s + Math.abs(Number(v.amount || 0)), 0);
  const customerPayouts = payoutRows.reduce((s, r) => s + Number(r.debitAmount || 0), 0);
  const returnRefunds = returnRows.reduce((s, r) => s + Number(r.totalAmount || 0), 0);
  const manualCashIn = entryRows
    .filter((e) => e.entryType === 'CASH_IN')
    .reduce((s, e) => s + Number(e.amount || 0), 0);
  const manualOut = entryRows
    .filter((e) => e.entryType === 'EXPENSE' || e.entryType === 'CASH_OUT')
    .reduce((s, e) => s + Number(e.amount || 0), 0);

  const sharedCash = cashRecoveries - vendorCashPaid - customerPayouts;
  return openingCash + cashSales + sharedCash + manualCashIn - returnRefunds - manualOut;
}

export async function GET(req: NextRequest) {
  try {
    const authCheck = await requireAdmin(req);
    if (authCheck.errorResponse) return authCheck.errorResponse;

    const branchId = 'main';
    const [allProducts, allVendors, allCustomers, allCouriers, drawer, allBanks] = await Promise.all([
      db.query.products.findMany(),
      db.query.vendors.findMany(),
      db.query.customers.findMany(),
      db.query.couriers.findMany(),
      db.query.cashRegisterSessions.findFirst({
        where: eq(cashRegisterSessions.branchId, branchId),
        orderBy: [desc(cashRegisterSessions.registerDate), desc(cashRegisterSessions.updatedAt)],
      }),
      db.query.bankAccounts.findMany(),
    ]);

    // 2. Compute Stock Value (Cost & Wholesale) dynamically
    let totalStockUnits = 0;
    let totalStockCostValue = 0;
    let totalStockWholesaleValue = 0;
    let negativeStockItemsCount = 0;
    let negativeStockUnits = 0;

    for (const prod of allProducts) {
      const costPrice = Number(prod.costPrice || 0);
      const wholesalePrice = Number(prod.wholesalePrice || 0);

      const qty = prod.totalStock;
      if (qty < 0) {
        negativeStockItemsCount++;
        negativeStockUnits += Math.abs(qty);
      }
      totalStockUnits += qty;
      totalStockCostValue += qty * costPrice;
      totalStockWholesaleValue += qty * wholesalePrice;
    }

    // 3. Vendor Payables (What we owe to suppliers)
    const vendorRows = allVendors
      .map((v) => ({
        id: v.id,
        name: v.name,
        phone: v.phone || '--',
        city: v.city || '--',
        openingBalance: Number(v.openingBalance || 0),
        currentBalance: Number(v.currentBalance || 0),
      }))
      .sort((a, b) => b.currentBalance - a.currentBalance);

    const totalVendorPayable = vendorRows.reduce((sum, v) => sum + Math.max(0, v.currentBalance), 0);
    const vendorAdvances = vendorRows.reduce((sum, v) => sum + Math.max(0, -v.currentBalance), 0);

    // 4. Customer Receivables (What customers owe us)
    const customerRows = allCustomers
      .filter((c) => c.id !== 'walkin')
      .map((c) => ({
        id: c.id,
        name: c.name,
        phone: c.phone || '--',
        city: c.city || '--',
        route: c.route || '--',
        salesman: c.salesman || '--',
        openingBalance: Number(c.openingBalance || 0),
        currentBalance: Number(c.currentBalance || 0),
      }))
      .sort((a, b) => b.currentBalance - a.currentBalance);

    const totalCustomerReceivable = customerRows.reduce((sum, c) => sum + Math.max(0, c.currentBalance), 0);
    const customerAdvances = customerRows.reduce((sum, c) => sum + Math.max(0, -c.currentBalance), 0);
    const totalCourierReceivable = allCouriers.reduce((sum, cr) => sum + Number(cr.currentBalance || 0), 0);

    const totalCashInHand = !drawer ? 0 : drawer.status === 'Closed' && drawer.actualCountedCash !== null
      ? Number(drawer.actualCountedCash)
      : await computeOpenSessionCash(drawer.registerDate, drawer.id, Number(drawer.openingCash));
    const totalBankBalance = allBanks.reduce((s, b) => s + Number(b.currentBalance || 0), 0);

    const totalAssets =
      totalStockCostValue +
      totalCustomerReceivable + vendorAdvances +
      totalCourierReceivable +
      totalCashInHand +
      totalBankBalance;
    const netPosition = totalAssets - totalVendorPayable - customerAdvances;

    return NextResponse.json({
      success: true,
      data: {
        summary: {
          totalStockUnits,
          totalStockCostValue: Number(totalStockCostValue.toFixed(2)),
          totalStockWholesaleValue: Number(totalStockWholesaleValue.toFixed(2)),
          negativeStockItemsCount,
          negativeStockUnits,
          customerAdvances: Number(customerAdvances.toFixed(2)),
          vendorAdvances: Number(vendorAdvances.toFixed(2)),
          totalVendorPayable: Number(totalVendorPayable.toFixed(2)),
          activeVendorsWithPayable: vendorRows.filter((v) => v.currentBalance > 0).length,
          totalVendorsCount: vendorRows.length,
          totalCustomerReceivable: Number(totalCustomerReceivable.toFixed(2)),
          totalCourierReceivable: Number(totalCourierReceivable.toFixed(2)),
          totalCashInHand: Number(totalCashInHand.toFixed(2)),
          totalBankBalance: Number(totalBankBalance.toFixed(2)),
          activeCustomersWithReceivable: customerRows.filter((c) => c.currentBalance > 0).length,
          totalCustomersCount: customerRows.length,
          totalAssets: Number(totalAssets.toFixed(2)),
          netPosition: Number(netPosition.toFixed(2)),
        },
        vendors: vendorRows,
        customers: customerRows,
      },
    });
  } catch (error: any) {
    console.error('GET /api/reports/balance-sheet error:', error);
    return NextResponse.json(
      { success: false, error: 'Failed to compute balance sheet' },
      { status: 500 }
    );
  }
}
