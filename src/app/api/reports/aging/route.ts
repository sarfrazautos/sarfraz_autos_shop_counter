import { requireAdmin } from '@/lib/session';
import { NextRequest, NextResponse } from 'next/server';
import { db } from '@/db';
import { customers, customerLedgerTransactions } from '@/schema';
import { sql, and, eq, asc, inArray } from 'drizzle-orm';

export async function GET(req: NextRequest) {
  try {
    const authCheck = await requireAdmin(req);
    if (authCheck.errorResponse) return authCheck.errorResponse;

    const { searchParams } = new URL(req.url);
    const page = Math.max(1, parseInt(searchParams.get('page') || '1', 10));
    const pageSize = 12; // STRICT REQUIREMENT: 12 ITEMS PER PAGE
    const offset = (page - 1) * pageSize;

    const search = searchParams.get('search')?.trim();
    const route = searchParams.get('route');
    const salesman = searchParams.get('salesman');
    const minDays = searchParams.get('minDays'); // 'All' | '30+' | '60+' | '90+'

    const conditions = [];

    if (search) {
      conditions.push(
        sql`(${customers.name} ILIKE ${`%${search}%`} OR ${customers.city} ILIKE ${`%${search}%`} OR ${customers.route} ILIKE ${`%${search}%`} OR ${customers.phone} ILIKE ${`%${search}%`})`
      );
    }

    if (route && route !== 'All Routes' && route !== 'all') {
      conditions.push(eq(customers.route, route));
    }

    if (salesman && salesman !== 'All Collectors' && salesman !== 'all') {
      conditions.push(eq(customers.salesman, salesman));
    }

    const whereClause = conditions.length > 0 ? and(...conditions) : undefined;

    // Fetch all customers matching the criteria
    const allMatching = await db
      .select({
        id: customers.id,
        customerName: customers.name,
        phone: customers.phone,
        city: customers.city,
        route: customers.route,
        salesman: customers.salesman,
        currentBalance: customers.currentBalance,
        lastPaymentDate: customers.lastPaymentDate,
        createdAt: customers.createdAt,
      })
      .from(customers)
      .where(whereClause);

    // Fetch ledger transactions for matching customers (oldest first for FIFO aging)
    const customerIds = allMatching.map((c) => c.id);
    const ledgerByCustomer = new Map<
      string,
      Array<{ debit: number; credit: number; date: Date }>
    >();

    if (customerIds.length > 0) {
      const ledgerRows = await db
        .select({
          customerId: customerLedgerTransactions.customerId,
          debitAmount: customerLedgerTransactions.debitAmount,
          creditAmount: customerLedgerTransactions.creditAmount,
          transactionDate: customerLedgerTransactions.transactionDate,
        })
        .from(customerLedgerTransactions)
        .where(inArray(customerLedgerTransactions.customerId, customerIds))
        .orderBy(asc(customerLedgerTransactions.transactionDate));

      for (const row of ledgerRows) {
        const list = ledgerByCustomer.get(row.customerId) ?? [];
        list.push({
          debit: Number(row.debitAmount) || 0,
          credit: Number(row.creditAmount) || 0,
          date: new Date(row.transactionDate),
        });
        ledgerByCustomer.set(row.customerId, list);
      }
    }

    const nowMs = Date.now();
    const msPerDay = 1000 * 60 * 60 * 24;
    const round2 = (n: number) => Math.round(n * 100) / 100;

    // Compute real FIFO Aging Buckets per customer from ledger transactions
    const calculatedRows = allMatching.map((c) => {
      const balance = Number(c.currentBalance);

      let bucket0To30 = 0;
      let bucket31To60 = 0;
      let bucket61To90 = 0;
      let bucketAbove90 = 0;
      let unpaidInvoicesCount = 0;

      if (balance > 0) {
        const txs = ledgerByCustomer.get(c.id) ?? [];
        const debits = txs.filter((t) => t.debit > 0);
        let remainingCredits = txs.reduce((sum, t) => sum + t.credit, 0);

        // Apply total credits FIFO against oldest debits
        const unpaidSlices: Array<{ amount: number; date: Date }> = [];
        for (const d of debits) {
          if (remainingCredits >= d.debit) {
            remainingCredits = round2(remainingCredits - d.debit);
          } else {
            const unpaid = round2(d.debit - remainingCredits);
            remainingCredits = 0;
            if (unpaid > 0) {
              unpaidSlices.push({ amount: unpaid, date: d.date });
            }
          }
        }

        // Reconcile slices against actual currentBalance so bucket sums always match totalBalance
        let slicesTotal = round2(unpaidSlices.reduce((sum, s) => sum + s.amount, 0));
        if (slicesTotal > balance) {
          let excess = round2(slicesTotal - balance);
          for (const s of unpaidSlices) {
            if (excess <= 0) break;
            if (excess >= s.amount) {
              excess = round2(excess - s.amount);
              s.amount = 0;
            } else {
              s.amount = round2(s.amount - excess);
              excess = 0;
            }
          }
        } else if (slicesTotal < balance) {
          const missing = round2(balance - slicesTotal);
          if (missing > 0) {
            unpaidSlices.push({ amount: missing, date: new Date(c.createdAt) });
          }
        }

        for (const slice of unpaidSlices) {
          if (slice.amount <= 0) continue;
          unpaidInvoicesCount += 1;
          const daysOld = Math.max(0, Math.floor((nowMs - slice.date.getTime()) / msPerDay));
          if (daysOld <= 30) {
            bucket0To30 = round2(bucket0To30 + slice.amount);
          } else if (daysOld <= 60) {
            bucket31To60 = round2(bucket31To60 + slice.amount);
          } else if (daysOld <= 90) {
            bucket61To90 = round2(bucket61To90 + slice.amount);
          } else {
            bucketAbove90 = round2(bucketAbove90 + slice.amount);
          }
        }
      }

      const lastPayDateStr = c.lastPaymentDate
        ? new Date(c.lastPaymentDate).toLocaleDateString('en-GB', {
            day: '2-digit',
            month: 'short',
            year: 'numeric',
          })
        : 'Never';

      return {
        id: c.id,
        customerName: c.customerName,
        phone: c.phone,
        city: c.city,
        route: c.route,
        salesman: c.salesman,
        totalBalance: balance,
        bucket0To30,
        bucket31To60,
        bucket61To90,
        bucketAbove90,
        lastPaymentDate: lastPayDateStr,
        unpaidInvoicesCount,
      };
    });

    // Filter by minDays if specified
    const filteredRows = calculatedRows.filter((row) => {
      if (minDays === '30+') {
        return row.bucket31To60 > 0 || row.bucket61To90 > 0 || row.bucketAbove90 > 0;
      }
      if (minDays === '60+') {
        return row.bucket61To90 > 0 || row.bucketAbove90 > 0;
      }
      if (minDays === '90+') {
        return row.bucketAbove90 > 0;
      }
      return true;
    });

    // Aggregate summary metrics
    const totals = {
      totalReceivables: filteredRows.reduce((sum, r) => sum + r.totalBalance, 0),
      total0To30: filteredRows.reduce((sum, r) => sum + r.bucket0To30, 0),
      total31To60: filteredRows.reduce((sum, r) => sum + r.bucket31To60, 0),
      total61To90: filteredRows.reduce((sum, r) => sum + r.bucket61To90, 0),
      totalAbove90: filteredRows.reduce((sum, r) => sum + r.bucketAbove90, 0),
      totalOverdue: filteredRows.reduce(
        (sum, r) => sum + r.bucket31To60 + r.bucket61To90 + r.bucketAbove90,
        0
      ),
    };

    const totalCount = filteredRows.length;
    const totalPages = Math.ceil(totalCount / pageSize);
    const safePage = totalPages > 0 ? Math.min(page, totalPages) : 1;
    const safeOffset = (safePage - 1) * pageSize;
    const paginatedRows = filteredRows.slice(safeOffset, safeOffset + pageSize);

    return NextResponse.json({
      success: true,
      data: paginatedRows,
      summary: totals,
      pagination: {
        page: safePage,
        pageSize,
        totalCount,
        totalPages,
        hasNextPage: safePage < totalPages,
        hasPrevPage: safePage > 1,
      },
    });
  } catch (error) {
    console.error('GET /api/reports/aging error:', error);
    return NextResponse.json(
      { success: false, error: 'Failed to generate aging report' },
      { status: 500 }
    );
  }
}
