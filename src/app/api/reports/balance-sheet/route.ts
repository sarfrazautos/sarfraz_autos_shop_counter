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
      .select({ amount: sql`coalesce(sum(coalesce(${orders.cashReceived},0) - coalesce(${orders.changeReturned},0)),0)` })
      .from(orders)
      .where(
        and(
          gte(orders.createdAt, dayStart),
          lte(orders.createdAt, dayEnd),
          ne(orders.orderStatus, 'Cancelled'),
        )
      ),
    db
      .select({ amount: sql`coalesce(sum(${customerLedgerTransactions.creditAmount}),0)` })
      .from(customerLedgerTransactions)
      .where(
        and(
          gte(customerLedgerTransactions.transactionDate, dayStart),
          lte(customerLedgerTransactions.transactionDate, dayEnd),
          eq(customerLedgerTransactions.transactionType, 'Cash Recovery')
        )
      ),
    db
      .select({ amount: sql`coalesce(sum(abs(${vendorLedgerTransactions.amount})),0)` })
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
      .select({ amount: sql`coalesce(sum(${customerLedgerTransactions.debitAmount}),0)` })
      .from(customerLedgerTransactions)
      .where(
        and(
          gte(customerLedgerTransactions.transactionDate, dayStart),
          lte(customerLedgerTransactions.transactionDate, dayEnd),
          eq(customerLedgerTransactions.transactionType, 'Cash Payout')
        )
      ),
    db
      .select({ amount: sql`coalesce(sum(${saleReturns.totalAmount}),0)` })
      .from(saleReturns)
      .where(
        and(
          gte(saleReturns.returnDate, dayStart),
          lte(saleReturns.returnDate, dayEnd),
          eq(saleReturns.refundMode, 'Cash Refund'),
        )
      ),
    db
      .select({
        cashIn: sql`coalesce(sum(${cashRegisterEntries.amount}) filter (where ${cashRegisterEntries.entryType}='CASH_IN'),0)`,
        cashOut: sql`coalesce(sum(${cashRegisterEntries.amount}) filter (where ${cashRegisterEntries.entryType} in ('EXPENSE','CASH_OUT')),0)`,
      })
      .from(cashRegisterEntries)
      .where(eq(cashRegisterEntries.sessionId, sessionId)),
  ]);

  const cashSales = Number(dayOrders[0].amount);
  const cashRecoveries = Number(recoveryRows[0].amount);
  const vendorCashPaid = Number(vendorPayRows[0].amount);
  const customerPayouts = Number(payoutRows[0].amount);
  const returnRefunds = Number(returnRows[0].amount);
  const manualCashIn = Number(entryRows[0].cashIn);
  const manualOut = Number(entryRows[0].cashOut);

  const sharedCash = cashRecoveries - vendorCashPaid - customerPayouts;
  return openingCash + cashSales + sharedCash + manualCashIn - returnRefunds - manualOut;
}

export async function GET(req: NextRequest) {
  try {
    const authCheck = await requireAdmin(req);
    if (authCheck.errorResponse) return authCheck.errorResponse;

    const params = req.nextUrl.searchParams;
    const group = params.get('group');
    if (group !== null) {
      const page = Number(params.get('page') ?? 1);
      const term = (params.get('search') ?? '').trim();
      if ((group !== 'customers' && group !== 'vendors') || !Number.isSafeInteger(page) ||
          page < 1 || page > 1000000 || term.length > 120) {
        return NextResponse.json({error:'Invalid account filters'}, {status:400});
      }
      const limit = 25;
      const customer = group === 'customers';
      const extra = customer ? sql`, route, salesman` : sql``;
      const { rows } = await db.execute(sql`
        select id, name, phone, city, opening_balance, current_balance ${extra}, count(*) over() as matches
        from ${sql.identifier(group)}
        where true ${customer ? sql`and id <> 'walkin'` : sql``}
          ${term ? sql`and strpos(lower(concat_ws(' ',name,phone,city ${extra})),lower(${term})) > 0` : sql``}
        order by current_balance desc, id
        limit ${limit} offset ${(page-1)*limit}`);
      const accounts = rows.map(r => ({
        id:r.id, name:r.name, phone:r.phone || '--', city:r.city || '--',
        ...(customer ? {route:r.route || '--', salesman:r.salesman || '--'} : {}),
        openingBalance:Number(r.opening_balance), currentBalance:Number(r.current_balance),
      }));
      return NextResponse.json({accounts, total:Number(rows[0]?.matches ?? 0), pageSize:limit});
    }

    const [totals, drawer] = await Promise.all([
      db.execute(sql`
        select * from
          (select sum(total_stock) units, sum(total_stock * cost_price) cost,
            sum(total_stock * wholesale_price) wholesale,
            count(*) filter(where total_stock<0) negatives, sum(-total_stock) filter(where total_stock<0) shortage
           from products) stock,
          (select count(*) vendors, count(*) filter(where current_balance>0) payable_count,
            sum(greatest(current_balance,0)) payable, sum(greatest(-current_balance,0)) vendor_advances
           from vendors) suppliers,
          (select count(*) customers, count(*) filter(where current_balance>0) receivable_count,
            sum(greatest(current_balance,0)) receivable, sum(greatest(-current_balance,0)) customer_advances
           from customers where id <> 'walkin') buyers,
          (select sum(current_balance) courier from couriers) delivery,
          (select sum(current_balance) bank from bank_accounts) banks`),
      db.query.cashRegisterSessions.findFirst({
        where: eq(cashRegisterSessions.branchId, 'main'),
        orderBy: [desc(cashRegisterSessions.registerDate), desc(cashRegisterSessions.updatedAt)],
      }),
    ]);
    const t = totals.rows[0];
    const totalStockUnits = Number(t.units);
    const totalStockCostValue = Number(t.cost);
    const totalStockWholesaleValue = Number(t.wholesale);
    const negativeStockItemsCount = Number(t.negatives);
    const negativeStockUnits = Number(t.shortage);
    const totalVendorPayable = Number(t.payable);
    const vendorAdvances = Number(t.vendor_advances);
    const totalCustomerReceivable = Number(t.receivable);
    const customerAdvances = Number(t.customer_advances);
    const totalCourierReceivable = Number(t.courier);
    const totalBankBalance = Number(t.bank);

    const totalCashInHand = !drawer ? 0 : drawer.status === 'Closed' && drawer.actualCountedCash !== null
      ? Number(drawer.actualCountedCash)
      : await computeOpenSessionCash(drawer.registerDate, drawer.id, Number(drawer.openingCash));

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
          activeVendorsWithPayable: Number(t.payable_count),
          totalVendorsCount: Number(t.vendors),
          totalCustomerReceivable: Number(totalCustomerReceivable.toFixed(2)),
          totalCourierReceivable: Number(totalCourierReceivable.toFixed(2)),
          totalCashInHand: Number(totalCashInHand.toFixed(2)),
          totalBankBalance: Number(totalBankBalance.toFixed(2)),
          activeCustomersWithReceivable: Number(t.receivable_count),
          totalCustomersCount: Number(t.customers),
          totalAssets: Number(totalAssets.toFixed(2)),
          netPosition: Number(netPosition.toFixed(2)),
        },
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
