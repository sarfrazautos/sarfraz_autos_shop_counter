import { requireAdmin } from '@/lib/session';
import { NextRequest, NextResponse } from 'next/server';
import { db } from '@/db';
import { customers, customerLedgerTransactions } from '@/schema';
import { sql, and, eq, gt, ne, asc, inArray } from 'drizzle-orm';

export async function GET(req: NextRequest) {
  try {
    const authCheck = await requireAdmin(req);
    if (authCheck.errorResponse) return authCheck.errorResponse;

    const { searchParams } = new URL(req.url);
    const page = Math.max(1, parseInt(searchParams.get('page') || '1', 10) || 1);
    const pageSize = 12; // STRICT REQUIREMENT: 12 ITEMS PER PAGE
    const offset = (page - 1) * pageSize;

    const search = searchParams.get('search')?.trim();
    const route = searchParams.get('route');
    const salesman = searchParams.get('salesman');
    const minDays = searchParams.get('minDays'); // 'All' | '30+' | '60+' | '90+'

    const conditions = [ne(customers.id, 'walkin'), gt(customers.currentBalance, '0')];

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

      let bucket0To7 = 0;
      let bucket8To15 = 0;
      let bucket16To22 = 0;
      let bucket23To28 = 0;
      let bucketAbove28 = 0;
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
        const slicesTotal = round2(unpaidSlices.reduce((sum, s) => sum + s.amount, 0));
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
          if (daysOld <= 7) {
            bucket0To7 = round2(bucket0To7 + slice.amount);
          } else if (daysOld <= 15) {
            bucket8To15 = round2(bucket8To15 + slice.amount);
          } else if (daysOld <= 22) {
            bucket16To22 = round2(bucket16To22 + slice.amount);
          } else if (daysOld <= 28) {
            bucket23To28 = round2(bucket23To28 + slice.amount);
          } else {
            bucketAbove28 = round2(bucketAbove28 + slice.amount);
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
        bucket0To7,
        bucket8To15,
        bucket16To22,
        bucket23To28,
        bucketAbove28,
        lastPaymentDate: lastPayDateStr,
        unpaidInvoicesCount,
      };
    });

    // Filter by minDays if specified & drop effectively-zero balances
    const filteredRows = calculatedRows
      .filter((row) => {
        if (row.totalBalance <= 0.009) return false;
        if (minDays === '7+') {
          return row.bucket8To15 > 0 || row.bucket16To22 > 0 || row.bucket23To28 > 0 || row.bucketAbove28 > 0;
        }
        if (minDays === '15+') {
          return row.bucket16To22 > 0 || row.bucket23To28 > 0 || row.bucketAbove28 > 0;
        }
        if (minDays === '22+') {
          return row.bucket23To28 > 0 || row.bucketAbove28 > 0;
        }
        if (minDays === '28+') {
          return row.bucketAbove28 > 0;
        }
        return true;
      })
      .sort((a, b) => {
        if (b.totalBalance !== a.totalBalance) return b.totalBalance - a.totalBalance;
        if (b.bucketAbove28 !== a.bucketAbove28) return b.bucketAbove28 - a.bucketAbove28;
        return a.customerName.localeCompare(b.customerName);
      });

    // Aggregate summary metrics
    const totals = {
      totalReceivables: filteredRows.reduce((sum, r) => sum + r.totalBalance, 0),
      total0To7: filteredRows.reduce((sum, r) => sum + r.bucket0To7, 0),
      total8To15: filteredRows.reduce((sum, r) => sum + r.bucket8To15, 0),
      total16To22: filteredRows.reduce((sum, r) => sum + r.bucket16To22, 0),
      total23To28: filteredRows.reduce((sum, r) => sum + r.bucket23To28, 0),
      totalAbove28: filteredRows.reduce((sum, r) => sum + r.bucketAbove28, 0),
      totalOverdue: filteredRows.reduce(
        (sum, r) => sum + r.bucket8To15 + r.bucket16To22 + r.bucket23To28 + r.bucketAbove28,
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
