import { requireAdmin } from '@/lib/session';
import { NextRequest, NextResponse } from 'next/server';
import { db } from '@/db';
import {
  products,
  productBranchStock,
  branches,
  vendors,
  customers,
  couriers,
  cashRegisterSessions,
  cashRegisterEntries,
  bankAccounts,
  orders,
  customerLedgerTransactions,
  vendorLedgerTransactions,
  saleReturns,
} from '@/schema';
import { and, desc, eq, gte, lte, ne, sql } from 'drizzle-orm';
import { pktStartOfDay, pktEndOfDay } from '@/lib/date-utils';

async function computeOpenSessionCash(branchId: string, registerDate: string, sessionId: string, openingCash: number) {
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
          eq(orders.branchId, branchId)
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
          eq(saleReturns.branchId, branchId)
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

  return openingCash + cashSales + cashRecoveries + manualCashIn - vendorCashPaid - customerPayouts - returnRefunds - manualOut;
}

export async function GET(req: NextRequest) {
  try {
    const authCheck = await requireAdmin(req);
    if (authCheck.errorResponse) return authCheck.errorResponse;

    const { searchParams } = new URL(req.url);
    const branchId = searchParams.get('branchId') || 'all';

    // 1. Fetch all branches, products with branch stock, vendors, customers, couriers, and latest cash register sessions dynamically
    const [allBranches, allProducts, allVendors, allCustomers, allCouriers, allCashSessions, allBanks] = await Promise.all([
      db.query.branches.findMany(),
      db.query.products.findMany({
        with: {
          branchStock: true,
        },
      }),
      db.query.vendors.findMany(),
      db.query.customers.findMany(),
      db.query.couriers.findMany(),
      db.query.cashRegisterSessions.findMany({
        orderBy: [desc(cashRegisterSessions.registerDate), desc(cashRegisterSessions.updatedAt)],
      }),
      db.query.bankAccounts.findMany({
        where: eq(bankAccounts.isActive, true),
      }),
    ]);

    // 2. Compute Stock Value (Cost & Wholesale) dynamically
    let totalStockUnits = 0;
    let totalStockCostValue = 0;
    let totalStockWholesaleValue = 0;
    let negativeStockItemsCount = 0;
    let negativeStockUnits = 0;

    const branchMap = new Map<
      string,
      { branchId: string; branchName: string; shortName: string; units: number; costValue: number; wholesaleValue: number }
    >();

    for (const b of allBranches) {
      branchMap.set(b.id, {
        branchId: b.id,
        branchName: b.name,
        shortName: b.shortName,
        units: 0,
        costValue: 0,
        wholesaleValue: 0,
      });
    }

    for (const prod of allProducts) {
      const costPrice = Number(prod.costPrice || 0);
      const wholesalePrice = Number(prod.wholesalePrice || 0);

      for (const bs of prod.branchStock || []) {
        const qty = Number(bs.stockQuantity || 0);
        const bEntry = branchMap.get(bs.branchId);
        if (bEntry) {
          bEntry.units += qty;
          bEntry.costValue += qty * costPrice;
          bEntry.wholesaleValue += qty * wholesalePrice;
        }

        if (branchId === 'all' || bs.branchId === branchId) {
          if (qty < 0) {
            negativeStockItemsCount += 1;
            negativeStockUnits += Math.abs(qty);
          }
          totalStockUnits += qty;
          totalStockCostValue += qty * costPrice;
          totalStockWholesaleValue += qty * wholesalePrice;
        }
      }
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

    const totalVendorPayable = vendorRows.reduce((sum, v) => sum + v.currentBalance, 0);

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

    const totalCustomerReceivable = customerRows.reduce((sum, c) => sum + c.currentBalance, 0);
    const totalCourierReceivable = allCouriers.reduce((sum, cr) => sum + Number(cr.currentBalance || 0), 0);

    // Latest Cash-in-Hand per branch from Cash Register (live calculation for Open sessions)
    const latestSessionByBranch = new Map<string, (typeof allCashSessions)[number]>();
    for (const cs of allCashSessions) {
      if (branchId !== 'all' && cs.branchId !== branchId) continue;
      if (!latestSessionByBranch.has(cs.branchId)) {
        latestSessionByBranch.set(cs.branchId, cs);
      }
    }
    const latestCashValues = await Promise.all(
      Array.from(latestSessionByBranch.values()).map(async (cs) => {
        if (cs.status === 'Closed' && cs.actualCountedCash !== null) {
          return Number(cs.actualCountedCash || 0);
        }
        return computeOpenSessionCash(
          cs.branchId,
          cs.registerDate,
          cs.id,
          Number(cs.openingCash || 0)
        );
      })
    );
    const totalCashInHand = latestCashValues.reduce((s, v) => s + v, 0);
    const totalBankBalance = allBanks.reduce((s, b) => s + Number(b.currentBalance || 0), 0);

    const totalAssets =
      totalStockCostValue +
      totalCustomerReceivable +
      totalCourierReceivable +
      totalCashInHand +
      totalBankBalance;
    const netPosition = totalAssets - totalVendorPayable;

    return NextResponse.json({
      success: true,
      data: {
        branchId,
        branches: Array.from(branchMap.values()),
        summary: {
          totalStockUnits,
          totalStockCostValue: Math.round(totalStockCostValue),
          totalStockWholesaleValue: Math.round(totalStockWholesaleValue),
          negativeStockItemsCount,
          negativeStockUnits,
          totalVendorPayable: Math.round(totalVendorPayable),
          activeVendorsWithPayable: vendorRows.filter((v) => v.currentBalance > 0).length,
          totalVendorsCount: vendorRows.length,
          totalCustomerReceivable: Math.round(totalCustomerReceivable),
          totalCourierReceivable: Math.round(totalCourierReceivable),
          totalCashInHand: Math.round(totalCashInHand),
          totalBankBalance: Math.round(totalBankBalance),
          activeCustomersWithReceivable: customerRows.filter((c) => c.currentBalance > 0).length,
          totalCustomersCount: customerRows.length,
          totalAssets: Math.round(totalAssets),
          netPosition: Math.round(netPosition),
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
