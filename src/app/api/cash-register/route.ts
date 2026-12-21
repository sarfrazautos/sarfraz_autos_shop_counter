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
  branches,
} from '@/schema';
import { and, desc, eq, gte, lte, ne, sql } from 'drizzle-orm';
import { pktStartOfDay, pktEndOfDay } from '@/lib/date-utils';

function getTodayPktDate(): string {
  const now = new Date();
  const pkt = new Date(now.getTime() + 5 * 60 * 60 * 1000);
  return pkt.toISOString().split('T')[0];
}

async function computeLiveDayCashFlows(branchId: string, registerDate: string) {
  const dayStart = pktStartOfDay(registerDate);
  const dayEnd = pktEndOfDay(registerDate);

  // 1. Counter POS Cash Sales (sargable PKT timestamp range)
  const orderConds = [
    gte(orders.createdAt, dayStart),
    lte(orders.createdAt, dayEnd),
    ne(orders.orderStatus, 'Cancelled'),
  ];
  if (branchId !== 'all') {
    orderConds.push(eq(orders.branchId, branchId));
  }

  const dayOrders = await db
    .select({
      id: orders.id,
      invoiceNumber: orders.invoiceNumber,
      customerName: orders.customerName,
      cashReceived: orders.cashReceived,
      changeReturned: orders.changeReturned,
      paymentMethod: orders.paymentMethod,
      createdAt: orders.createdAt,
    })
    .from(orders)
    .where(and(...orderConds))
    .orderBy(desc(orders.createdAt));

  const cashOrders = dayOrders
    .map((o) => {
      const netCash = Number((Number(o.cashReceived || 0) - Number(o.changeReturned || 0)).toFixed(2));
      return {
        id: o.id,
        invoiceNumber: o.invoiceNumber,
        customerName: o.customerName,
        paymentMethod: o.paymentMethod,
        netCash,
        time: o.createdAt.toISOString(),
      };
    })
    .filter((o) => o.netCash !== 0);

  const cashSalesTotal = cashOrders.reduce((s, o) => s + o.netCash, 0);

  // 2. Customer Ledger Cash Recoveries (sargable PKT timestamp range)
  const recoveryRows = await db
    .select({
      id: customerLedgerTransactions.id,
      voucherNumber: customerLedgerTransactions.voucherNumber,
      description: customerLedgerTransactions.description,
      creditAmount: customerLedgerTransactions.creditAmount,
      collectorName: customerLedgerTransactions.collectorName,
      transactionDate: customerLedgerTransactions.transactionDate,
    })
    .from(customerLedgerTransactions)
    .where(
      and(
        gte(customerLedgerTransactions.transactionDate, dayStart),
        lte(customerLedgerTransactions.transactionDate, dayEnd),
        eq(customerLedgerTransactions.transactionType, 'Cash Recovery')
      )
    )
    .orderBy(desc(customerLedgerTransactions.transactionDate));

  const cashRecoveries = recoveryRows.map((r) => ({
    id: r.id,
    voucherNumber: r.voucherNumber,
    description: r.description,
    amount: Number(r.creditAmount || 0),
    collectorName: r.collectorName,
    date: r.transactionDate.toISOString(),
  }));

  const cashRecoveriesTotal = cashRecoveries.reduce((s, r) => s + r.amount, 0);

  // 3. Vendor Cash Payments (sargable PKT timestamp range)
  const vendorPayRows = await db
    .select({
      id: vendorLedgerTransactions.id,
      description: vendorLedgerTransactions.description,
      amount: vendorLedgerTransactions.amount,
      paymentMode: vendorLedgerTransactions.paymentMode,
      transactionType: vendorLedgerTransactions.transactionType,
      transactionDate: vendorLedgerTransactions.transactionDate,
    })
    .from(vendorLedgerTransactions)
    .where(
      and(
        gte(vendorLedgerTransactions.transactionDate, dayStart),
        lte(vendorLedgerTransactions.transactionDate, dayEnd),
        sql`(lower(trim(coalesce(${vendorLedgerTransactions.paymentMode}, ''))) LIKE '%cash%' AND lower(trim(coalesce(${vendorLedgerTransactions.paymentMode}, ''))) NOT LIKE '%bank%')`
      )
    )
    .orderBy(desc(vendorLedgerTransactions.transactionDate));

  const vendorCashPayments = vendorPayRows
    .filter((v) => v.transactionType === 'PAYMENT')
    .map((v) => ({
      id: v.id,
      description: v.description,
      amount: Math.abs(Number(v.amount || 0)),
      date: v.transactionDate.toISOString(),
    }));

  const vendorCashPaidTotal = vendorCashPayments.reduce((s, v) => s + v.amount, 0);

  // 4. Customer Cash Payouts (sargable PKT timestamp range)
  const customerPayoutRows = await db
    .select({
      debitAmount: customerLedgerTransactions.debitAmount,
    })
    .from(customerLedgerTransactions)
    .where(
      and(
        gte(customerLedgerTransactions.transactionDate, dayStart),
        lte(customerLedgerTransactions.transactionDate, dayEnd),
        eq(customerLedgerTransactions.transactionType, 'Cash Payout')
      )
    );
  const customerCashPayoutsTotal = customerPayoutRows.reduce(
    (s, r) => s + Number(r.debitAmount || 0),
    0
  );

  // 5. Sale Return Cash Refunds (sargable PKT timestamp range & branch match)
  const returnConds = [
    gte(saleReturns.returnDate, dayStart),
    lte(saleReturns.returnDate, dayEnd),
    eq(saleReturns.refundMode, 'Cash Refund'),
  ];
  if (branchId !== 'all') {
    returnConds.push(eq(saleReturns.branchId, branchId));
  }
  const returnCashRows = await db
    .select({ totalAmount: saleReturns.totalAmount })
    .from(saleReturns)
    .where(and(...returnConds));
  const saleReturnCashRefundsTotal = returnCashRows.reduce(
    (s, r) => s + Number(r.totalAmount || 0),
    0
  );

  return {
    cashSalesTotal,
    cashRecoveriesTotal,
    vendorCashPaidTotal,
    customerCashPayoutsTotal,
    saleReturnCashRefundsTotal,
    cashOrders,
    cashRecoveries,
    vendorCashPayments,
  };
}

export async function GET(req: NextRequest) {
  try {
    const authCheck = await requireAdmin(req);
    if (authCheck.errorResponse) return authCheck.errorResponse;

    const { searchParams } = new URL(req.url);
    const branchId = searchParams.get('branchId') || 'main';
    const registerDate = searchParams.get('date') || getTodayPktDate();

    const [activeBranches, liveFlows, sessionRow, recentSessions] = await Promise.all([
      db.query.branches.findMany({ where: eq(branches.isActive, true) }),
      computeLiveDayCashFlows(branchId, registerDate),
      branchId !== 'all'
        ? db.query.cashRegisterSessions.findFirst({
            where: and(
              eq(cashRegisterSessions.branchId, branchId),
              eq(cashRegisterSessions.registerDate, registerDate)
            ),
            with: {
              entries: {
                orderBy: [desc(cashRegisterEntries.createdAt)],
              },
            },
          })
        : Promise.resolve(null),
      db.query.cashRegisterSessions.findMany({
        where: branchId !== 'all' ? eq(cashRegisterSessions.branchId, branchId) : undefined,
        orderBy: [desc(cashRegisterSessions.registerDate), desc(cashRegisterSessions.updatedAt)],
        limit: 15,
        with: {
          branch: true,
        },
      }),
    ]);

    // Suggested opening cash from previous closed session
    let suggestedOpeningCash = 0;
    if (!sessionRow && branchId !== 'all') {
      const prevClosed = recentSessions.find(
        (s) => s.registerDate < registerDate && s.status === 'Closed' && s.actualCountedCash !== null
      );
      if (prevClosed) {
        suggestedOpeningCash = Number(prevClosed.actualCountedCash || 0);
      }
    }

    const openingCash = sessionRow ? Number(sessionRow.openingCash || 0) : suggestedOpeningCash;
    const entries = sessionRow?.entries || [];

    const manualCashInTotal = entries
      .filter((e) => e.entryType === 'CASH_IN')
      .reduce((s, e) => s + Number(e.amount || 0), 0);

    const manualExpensesOutTotal = entries
      .filter((e) => e.entryType === 'EXPENSE' || e.entryType === 'CASH_OUT')
      .reduce((s, e) => s + Number(e.amount || 0), 0);

    const expectedClosingCash =
      openingCash +
      liveFlows.cashSalesTotal +
      liveFlows.cashRecoveriesTotal +
      manualCashInTotal -
      liveFlows.vendorCashPaidTotal -
      liveFlows.customerCashPayoutsTotal -
      liveFlows.saleReturnCashRefundsTotal -
      manualExpensesOutTotal;

    return NextResponse.json({
      success: true,
      data: {
        branchId,
        registerDate,
        branches: activeBranches,
        session: sessionRow
          ? {
              id: sessionRow.id,
              branchId: sessionRow.branchId,
              registerDate: sessionRow.registerDate,
              openingCash: Number(sessionRow.openingCash || 0),
              actualCountedCash:
                sessionRow.actualCountedCash !== null ? Number(sessionRow.actualCountedCash) : null,
              expectedClosingCash,
              difference: Number(sessionRow.difference || 0),
              status: sessionRow.status,
              notes: sessionRow.notes || '',
              openedBy: sessionRow.openedBy,
              closedBy: sessionRow.closedBy,
              closedAt: sessionRow.closedAt ? sessionRow.closedAt.toISOString() : null,
            }
          : null,
        suggestedOpeningCash,
        summary: {
          openingCash,
          cashSales: liveFlows.cashSalesTotal,
          cashRecoveries: liveFlows.cashRecoveriesTotal,
          manualCashIn: manualCashInTotal,
          vendorCashPaid: liveFlows.vendorCashPaidTotal,
          customerCashPayouts: liveFlows.customerCashPayoutsTotal,
          saleReturnCashRefunds: liveFlows.saleReturnCashRefundsTotal,
          manualExpensesOut: manualExpensesOutTotal,
          expectedClosingCash,
        },
        entries: entries.map((e) => ({
          id: e.id,
          entryType: e.entryType,
          amount: Number(e.amount || 0),
          description: e.description,
          recordedBy: e.recordedBy,
          createdAt: e.createdAt.toISOString(),
        })),
        cashOrders: liveFlows.cashOrders,
        cashRecoveries: liveFlows.cashRecoveries,
        vendorCashPayments: liveFlows.vendorCashPayments,
        recentSessions: recentSessions.map((s) => ({
          id: s.id,
          branchId: s.branchId,
          branchName: s.branch?.shortName || s.branch?.name || s.branchId,
          registerDate: s.registerDate,
          openingCash: Number(s.openingCash || 0),
          expectedClosingCash: Number(s.expectedClosingCash || 0),
          actualCountedCash: s.actualCountedCash !== null ? Number(s.actualCountedCash) : null,
          difference: Number(s.difference || 0),
          status: s.status,
          closedBy: s.closedBy,
        })),
      },
    });
  } catch (error: any) {
    console.error('GET /api/cash-register error:', error);
    return NextResponse.json(
      { success: false, error: 'Failed to load cash register' },
      { status: 500 }
    );
  }
}

export async function POST(req: NextRequest) {
  try {
    const authCheck = await requireAdmin(req);
    if (authCheck.errorResponse) return authCheck.errorResponse;

    const body = await req.json();
    const {
      action,
      branchId = 'main',
      registerDate = getTodayPktDate(),
      openingCash = 0,
      entryType = 'EXPENSE',
      amount = 0,
      description = '',
      entryId,
      actualCountedCash,
      notes = '',
      userName = 'Admin',
    } = body;

    if (branchId === 'all') {
      return NextResponse.json(
        { success: false, error: 'Please select a specific branch to update the cash register' },
        { status: 400 }
      );
    }

    let session = await db.query.cashRegisterSessions.findFirst({
      where: and(
        eq(cashRegisterSessions.branchId, branchId),
        eq(cashRegisterSessions.registerDate, registerDate)
      ),
    });

    if (action === 'set_opening') {
      const openVal = Math.max(0, parseFloat(String(openingCash)) || 0);
      if (session?.status === 'Closed') {
        return NextResponse.json(
          { success: false, error: 'Cannot modify opening cash of a closed register. Reopen it first.' },
          { status: 409 }
        );
      }
      if (session) {
        await db
          .update(cashRegisterSessions)
          .set({
            openingCash: openVal.toFixed(2),
            updatedAt: new Date(),
          })
          .where(eq(cashRegisterSessions.id, session.id));
      } else {
        const newId = `CR-${branchId}-${registerDate}`;
        await db.insert(cashRegisterSessions).values({
          id: newId,
          branchId,
          registerDate,
          openingCash: openVal.toFixed(2),
          status: 'Open',
          openedBy: userName,
          createdAt: new Date(),
          updatedAt: new Date(),
        });
      }
      return NextResponse.json({
        success: true,
        message: `Opening cash set to Rs. ${openVal.toLocaleString()} for ${registerDate}`,
      });
    }

    if (action === 'add_entry') {
      if (session?.status === 'Closed') {
        return NextResponse.json(
          { success: false, error: 'Cannot add entries to a closed register. Reopen it first.' },
          { status: 409 }
        );
      }
      const amt = Math.max(0, parseFloat(String(amount)) || 0);
      if (amt <= 0 || !description.trim()) {
        return NextResponse.json(
          { success: false, error: 'Amount (> 0) and description are required' },
          { status: 400 }
        );
      }

      if (!session) {
        const newId = `CR-${branchId}-${registerDate}`;
        await db.insert(cashRegisterSessions).values({
          id: newId,
          branchId,
          registerDate,
          openingCash: '0.00',
          status: 'Open',
          openedBy: userName,
          createdAt: new Date(),
          updatedAt: new Date(),
        });
        session = await db.query.cashRegisterSessions.findFirst({
          where: eq(cashRegisterSessions.id, newId),
        });
      }

      await db.insert(cashRegisterEntries).values({
        id: `CRE-${Date.now()}`,
        sessionId: session!.id,
        entryType,
        amount: amt.toFixed(2),
        description: description.trim(),
        recordedBy: userName,
        createdAt: new Date(),
      });

      return NextResponse.json({
        success: true,
        message: 'Cash register entry recorded',
      });
    }

    if (action === 'delete_entry' && entryId) {
      if (!session) {
        return NextResponse.json({ success: false, error: 'Register session not found' }, { status: 404 });
      }
      if (session.status === 'Closed') {
        return NextResponse.json(
          { success: false, error: 'Cannot delete entries from a closed register. Reopen it first.' },
          { status: 409 }
        );
      }
      const deleted = await db
        .delete(cashRegisterEntries)
        .where(and(eq(cashRegisterEntries.id, entryId), eq(cashRegisterEntries.sessionId, session.id)))
        .returning({ id: cashRegisterEntries.id });
      if (deleted.length === 0) {
        return NextResponse.json({ success: false, error: 'Entry not found in this register session' }, { status: 404 });
      }
      return NextResponse.json({ success: true, message: 'Entry deleted' });
    }

    if (action === 'close_register') {
      const liveFlows = await computeLiveDayCashFlows(branchId, registerDate);

      if (!session) {
        const newId = `CR-${branchId}-${registerDate}`;
        const openVal = Math.max(0, parseFloat(String(openingCash)) || 0);
        await db.insert(cashRegisterSessions).values({
          id: newId,
          branchId,
          registerDate,
          openingCash: openVal.toFixed(2),
          status: 'Open',
          openedBy: userName,
          createdAt: new Date(),
          updatedAt: new Date(),
        });
        session = await db.query.cashRegisterSessions.findFirst({
          where: eq(cashRegisterSessions.id, newId),
        });
      }

      const entries = await db.query.cashRegisterEntries.findMany({
        where: eq(cashRegisterEntries.sessionId, session!.id),
      });

      const manualIn = entries
        .filter((e) => e.entryType === 'CASH_IN')
        .reduce((s, e) => s + Number(e.amount || 0), 0);
      const manualOut = entries
        .filter((e) => e.entryType === 'EXPENSE' || e.entryType === 'CASH_OUT')
        .reduce((s, e) => s + Number(e.amount || 0), 0);

      const expected =
        Number(session!.openingCash || 0) +
        liveFlows.cashSalesTotal +
        liveFlows.cashRecoveriesTotal +
        manualIn -
        liveFlows.vendorCashPaidTotal -
        liveFlows.customerCashPayoutsTotal -
        liveFlows.saleReturnCashRefundsTotal -
        manualOut;

      const counted = Math.max(0, parseFloat(String(actualCountedCash ?? expected)) || 0);
      const diff = counted - expected;

      await db
        .update(cashRegisterSessions)
        .set({
          expectedClosingCash: expected.toFixed(2),
          actualCountedCash: counted.toFixed(2),
          difference: diff.toFixed(2),
          status: 'Closed',
          notes: notes?.trim() || null,
          closedBy: userName,
          closedAt: new Date(),
          updatedAt: new Date(),
        })
        .where(eq(cashRegisterSessions.id, session!.id));

      return NextResponse.json({
        success: true,
        message: `Day-End Register closed at Rs. ${counted.toLocaleString()}`,
      });
    }

    if (action === 'reopen_register' && session) {
      await db
        .update(cashRegisterSessions)
        .set({
          status: 'Open',
          updatedAt: new Date(),
        })
        .where(eq(cashRegisterSessions.id, session.id));
      return NextResponse.json({ success: true, message: 'Register reopened' });
    }

    return NextResponse.json({ success: false, error: 'Invalid action' }, { status: 400 });
  } catch (error: any) {
    console.error('POST /api/cash-register error:', error);
    return NextResponse.json(
      { success: false, error: 'Failed to update cash register' },
      { status: 500 }
    );
  }
}
