import { SHOP_LABEL } from '@/lib/branch-config';
import { requireAdmin } from '@/lib/session';
import { NextRequest, NextResponse } from 'next/server';
import { db } from '@/db';
import { orders, orderItems, products } from '@/schema';
import { and, desc, eq, gte, lt, ne, sql } from 'drizzle-orm';
import { getTodayPktDateString, pktStartOfDay } from '@/lib/date-utils';

export async function GET(req: NextRequest) {
  try {
    const authCheck = await requireAdmin(req);
    if (authCheck.errorResponse) return authCheck.errorResponse;

    const { searchParams } = new URL(req.url);
    const daysParam = parseInt(searchParams.get('days') || '30', 10) || 30;
    const days = [7, 30, 60].includes(daysParam) ? daysParam : 30;

    const today = getTodayPktDateString();
    const dayMs = 86400000;
    const end = new Date(pktStartOfDay(today).getTime() + dayMs);
    const start = new Date(end.getTime() - days * dayMs);
    const period = and(gte(orders.createdAt, start), lt(orders.createdAt, end), ne(orders.orderStatus, 'Cancelled'));
    // created_at stores UTC without a time zone. Group by the shop's calendar day.
    const localDay = sql<string>`to_char(${orders.createdAt} + interval '5 hours', 'YYYY-MM-DD')`;
    const units = sql`sum(${orderItems.quantity} + ${orderItems.freeQuantity})`;
    const [groups, models, recent, [inventory]] = await Promise.all([
      db.select({
        date: localDay, type: orders.orderType, count: sql<number>`count(*)::int`,
        sales: sql<string>`sum(${orders.totalAmount})`,
      }).from(orders).where(period).groupBy(localDay, orders.orderType),
      db.select({
        model: orderItems.bikeModel, units,
        total: sql`sum(${units}) over ()`,
      }).from(orderItems).innerJoin(orders, eq(orderItems.orderId, orders.id))
        .where(period).groupBy(orderItems.bikeModel).orderBy(desc(units), orderItems.bikeModel).limit(5),
      db.select({
        invoice: orders.invoiceNumber, customer: orders.customerName, amount: orders.totalAmount,
        date: orders.createdAt, status: orders.orderStatus,
      }).from(orders).where(period).orderBy(desc(orders.createdAt), desc(orders.id)).limit(5),
      db.select({
        products: sql<number>`count(*)::int`,
        low: sql<number>`(count(*) filter (where ${products.totalStock} <= ${products.lowStockThreshold}))::int`,
      }).from(products),
    ]);

    const dates = new Map<string, {amount: number; count: number}>();
    const types = new Map<string, {amount: number; count: number}>();
    let sales = 0;
    let totalOrders = 0;
    for (const row of groups) {
      const amount = Math.round(Number(row.sales) * 100);
      sales += amount;
      totalOrders += row.count;
      for (const [map, key] of [[dates,row.date],[types,row.type]] as const) {
        const entry = map.get(key) ?? {amount:0, count:0};
        entry.amount += amount;
        entry.count += row.count;
        map.set(key,entry);
      }
    }
    const dailyRevenue = Array.from({length: days}, (_, i) => {
      const date = new Date(Date.parse(today) - (days-1-i)*dayMs).toISOString().slice(0,10);
      const entry = dates.get(date);
      return {date, salesRevenue: (entry?.amount ?? 0)/100000, rawSalesPKR: (entry?.amount ?? 0)/100, invoices: entry?.count ?? 0};
    });
    const salesByOrderType = Array.from(types, ([name, entry]) => ({
      name, color: name === "Wholesale" ? "#334155" : "#64748b", total: entry.amount/100, count: entry.count,
      share: sales > 0 ? Math.round(entry.amount*1000/sales)/10 : 0,
    })).sort((a,b) => b.total-a.total);

    return NextResponse.json({
      success: true,
      data: {
        periodDays: days, dailyRevenue, salesByOrderType, inventory,
        branchPerformance: [{branch:SHOP_LABEL, sales:sales/100000, orders:totalOrders}],
        recent: recent.map(r => ({...r, amount:Number(r.amount)})),
        topBikeModels: models.map(r => ({model:r.model || 'Unspecified', partsSold:Number(r.units)})),
        summary: {totalSalesPKR:sales/100, totalOrders, totalUnitsSold:Number(models[0]?.total ?? 0)},
      },
    }, {headers: {'Cache-Control':'private, no-store'}});
  } catch (error) {
    console.error('GET /api/dashboard/analytics error:', error);
    return NextResponse.json(
      { success: false, error: 'Failed to compute dashboard analytics' },
      { status: 500 }
    );
  }
}
