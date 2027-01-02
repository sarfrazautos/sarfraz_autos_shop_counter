import { claimPayment, paymentKeys, PaymentConflict } from "@/lib/payment-claims";
import { amountIssue, bankReferenceIssue, reasonIssue } from "@/lib/payment-checks";
import { closingHistory, financialAuditLogs } from '@/schema';
import { previousSave, saveOnce, type ShopTx } from '@/lib/security/idempotency';
import { SHOP_LABEL } from '@/lib/branch-config';
import crypto from 'node:crypto';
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
  bankAccounts,
  bankTransactions,
  vendors,
} from '@/schema';
import { pageNumber, pagination } from "@/lib/report-page";
import { lt,isNotNull,and, desc, eq, gte, lte, ne, sql } from 'drizzle-orm';
import { pktStartOfDay, pktEndOfDay, parseBackDateInput, isValidCalendarDateString } from '@/lib/date-utils';
import { recordBankTransaction } from '@/lib/bank-ledger';

function getTodayPktDate(): string {
  const now = new Date();
  const pkt = new Date(now.getTime() + 5 * 60 * 60 * 1000);
  return pkt.toISOString().split('T')[0];
}

async function computeLiveDayCashFlows(registerDate: string, source: typeof db | ShopTx = db) {
  const dayStart = pktStartOfDay(registerDate);
  const dayEnd = pktEndOfDay(registerDate);

  // 1. Counter POS Cash Sales (sargable PKT timestamp range)
  const orderConds = [
    gte(orders.createdAt, dayStart),
    lte(orders.createdAt, dayEnd),
    ne(orders.orderStatus, 'Cancelled'),
  ];

  const dayOrders = await source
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
  const recoveryRows = await source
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

  // 3. Vendor Payments (Cash + Online/Bank) for the PKT date
  const vendorPayRows = await source
    .select({
      id: vendorLedgerTransactions.id,
      vendorId: vendorLedgerTransactions.vendorId,
      vendorName: vendors.name,
      description: vendorLedgerTransactions.description,
      amount: vendorLedgerTransactions.amount,
      paymentMode: vendorLedgerTransactions.paymentMode,
      referenceNumber: vendorLedgerTransactions.referenceNumber,
      transactionType: vendorLedgerTransactions.transactionType,
      transactionDate: vendorLedgerTransactions.transactionDate,
    })
    .from(vendorLedgerTransactions)
    .leftJoin(vendors, eq(vendorLedgerTransactions.vendorId, vendors.id))
    .where(
      and(
        gte(vendorLedgerTransactions.transactionDate, dayStart),
        lte(vendorLedgerTransactions.transactionDate, dayEnd),
        eq(vendorLedgerTransactions.transactionType, 'PAYMENT')
      )
    )
    .orderBy(desc(vendorLedgerTransactions.transactionDate));

  const isCashMode = (mode?: string | null) => {
    const m = (mode || '').trim().toLowerCase();
    return m.includes('cash') && !m.includes('bank');
  };

  const vendorCashPayments = vendorPayRows
    .filter((v) => isCashMode(v.paymentMode))
    .map((v) => ({
      id: v.id,
      vendorName: v.vendorName || '',
      description: v.description,
      amount: Math.abs(Number(v.amount || 0)),
      date: v.transactionDate.toISOString(),
    }));

  const vendorOnlinePayments = vendorPayRows
    .filter((v) => !isCashMode(v.paymentMode))
    .map((v) => ({
      id: v.id,
      vendorName: v.vendorName || '',
      description: v.description,
      paymentMode: v.paymentMode || 'Online / Bank',
      referenceNumber: v.referenceNumber || '',
      amount: Math.abs(Number(v.amount || 0)),
      date: v.transactionDate.toISOString(),
    }));

  const vendorCashPaidTotal = vendorCashPayments.reduce((s, v) => s + v.amount, 0);
  const vendorOnlinePaidTotal = vendorOnlinePayments.reduce((s, v) => s + v.amount, 0);

  // 4. Customer Cash Payouts (sargable PKT timestamp range)
  const customerPayoutRows = await source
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
  const returnCashRows = await source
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
    vendorOnlinePaidTotal,
    customerCashPayoutsTotal,
    saleReturnCashRefundsTotal,
    cashOrders,
    cashRecoveries,
    vendorCashPayments,
    vendorOnlinePayments,
  };
}

type RegisterPages = {entries:number; sessions:number; online:number; bank:number}

async function registerReport(registerDate: string, db: typeof import('@/db').db | ShopTx, pages?:RegisterPages) {
  const branchId = 'main';
  const dayStart = pktStartOfDay(registerDate);
  const dayEnd = pktEndOfDay(registerDate);

  const start=dayStart.toISOString()
  const end=dayEnd.toISOString()
  const summaryRow = pages ? (await db.execute(sql`
    with payments as (
      select abs(amount) amount, payment_mode ilike '%cash%' and payment_mode not ilike '%bank%' cash
      from vendor_ledger_transactions where transaction_type='PAYMENT' and transaction_date between ${start}::timestamp and ${end}::timestamp
    ), sales as (
      select cash_received-change_returned amount from orders where order_status<>'Cancelled'
      and created_at between ${start}::timestamp and ${end}::timestamp and cash_received<>change_returned
    ), receipts as (
      select * from customer_ledger_transactions where transaction_date between ${start}::timestamp and ${end}::timestamp
    ), manual as (
      select amount,entry_type from cash_register_entries e join cash_register_sessions s on s.id=e.session_id
      where s.branch_id='main' and s.register_date=${registerDate}
    ), adjustments as (
      select outflow_amount from bank_transactions where source_type='Manual Adjustment'
      and transaction_date between ${start}::timestamp and ${end}::timestamp
    )
    select (select count(*) from sales) bills,(select sum(amount) from sales) sales,
      (select count(*) from receipts where transaction_type='Cash Recovery') recoveries,
      (select sum(credit_amount) from receipts where transaction_type='Cash Recovery') recovered,
      (select sum(debit_amount) from receipts where transaction_type='Cash Payout') payouts,
      (select sum(total_amount) from sale_returns where refund_mode='Cash Refund' and return_date between ${start}::timestamp and ${end}::timestamp) refunds,
      (select count(*) from manual) entries,(select sum(amount) from manual where entry_type='CASH_IN') deposits,
      (select sum(amount) from manual where entry_type in ('EXPENSE','CASH_OUT')) expenses,
      (select sum(amount) from payments where cash) paid,(select sum(amount) from payments where not cash) onlinepaid,
      (select count(*) from payments where not cash) online,(select count(*) from adjustments) bank,
      (select sum(outflow_amount) from adjustments) bankexpenses,
      (select count(*) from cash_register_sessions where branch_id='main') sessions
  `)).rows[0] : undefined
  const info = (key:keyof RegisterPages)=>pagination(pages?.[key] ?? 1,Number(summaryRow?.[key] ?? 0))
  const offset = (key:keyof RegisterPages)=>(info(key).page-1)*25
  const compactFlows = async (row:Record<string,unknown>) => {
    const online = await db.select({id:vendorLedgerTransactions.id,vendorName:vendors.name,
      description:vendorLedgerTransactions.description,paymentMode:vendorLedgerTransactions.paymentMode,
      referenceNumber:vendorLedgerTransactions.referenceNumber,amount:vendorLedgerTransactions.amount,date:vendorLedgerTransactions.transactionDate})
      .from(vendorLedgerTransactions).leftJoin(vendors,eq(vendors.id,vendorLedgerTransactions.vendorId))
      .where(and(eq(vendorLedgerTransactions.transactionType,'PAYMENT'),gte(vendorLedgerTransactions.transactionDate,dayStart),
        lte(vendorLedgerTransactions.transactionDate,dayEnd),sql`(payment_mode not ilike '%cash%' or payment_mode ilike '%bank%')`))
      .orderBy(desc(vendorLedgerTransactions.transactionDate),desc(vendorLedgerTransactions.id)).limit(25).offset(offset("online"))
    return {cashSalesTotal:Number(row.sales),cashRecoveriesTotal:Number(row.recovered),vendorCashPaidTotal:Number(row.paid),
      vendorOnlinePaidTotal:Number(row.onlinepaid),customerCashPayoutsTotal:Number(row.payouts),saleReturnCashRefundsTotal:Number(row.refunds),
      cashOrders:[],cashRecoveries:[],vendorCashPayments:[],
      vendorOnlinePayments:online.map(v=>({...v,amount:Math.abs(Number(v.amount)),date:v.date.toISOString()}))}
  }
  const [activeBranches, activeBankAccounts, bankManualTxRows, liveFlows, sessionRow, recentSessions] =
    await Promise.all([
      db.query.branches.findMany({ where: eq(branches.id, 'main') }),
      db.query.bankAccounts.findMany({
        where: eq(bankAccounts.isActive, true),
        orderBy: [desc(bankAccounts.createdAt)],
      }),
      db
        .select({
          id: bankTransactions.id,
          bankAccountId: bankTransactions.bankAccountId,
          bankName: bankAccounts.bankName,
          accountNumber: bankAccounts.accountNumber,
          description: bankTransactions.description,
          inflowAmount: bankTransactions.inflowAmount,
          outflowAmount: bankTransactions.outflowAmount,
          createdByUserId: bankTransactions.createdByUserId,
          transactionDate: bankTransactions.transactionDate,
        })
        .from(bankTransactions)
        .leftJoin(bankAccounts, eq(bankTransactions.bankAccountId, bankAccounts.id))
        .where(
          and(
            gte(bankTransactions.transactionDate, dayStart),
            lte(bankTransactions.transactionDate, dayEnd),
            eq(bankTransactions.sourceType, 'Manual Adjustment')
          )
        )
        .orderBy(desc(bankTransactions.transactionDate),desc(bankTransactions.id)).limit(pages ? 25 : -1).offset(offset("bank")),
      summaryRow ? compactFlows(summaryRow) : computeLiveDayCashFlows(registerDate, db),
    db.query.cashRegisterSessions.findFirst({
          where: and(
            eq(cashRegisterSessions.branchId, branchId),
            eq(cashRegisterSessions.registerDate, registerDate)
          ),
          with: {
            entries: {
              orderBy: [desc(cashRegisterEntries.createdAt),desc(cashRegisterEntries.id)],
              ...(pages ? {limit:25,offset:offset("entries")} : {}),
            },
          },
        }),
    db.query.cashRegisterSessions.findMany({
      where: eq(cashRegisterSessions.branchId, branchId),
      orderBy: [desc(cashRegisterSessions.registerDate), desc(cashRegisterSessions.updatedAt)],
      limit: 25, offset:offset("sessions"),
      with: {
        branch: true,
      },
    }),
  ]);

  const formattedBankAccounts = activeBankAccounts.map((b) => ({
    id: b.id,
    bankName: b.bankName,
    accountTitle: b.accountTitle,
    accountNumber: b.accountNumber,
    currentBalance: Number(b.currentBalance || 0),
  }));
  const totalBankBalance = formattedBankAccounts.reduce((s, b) => s + b.currentBalance, 0);
  const bankAdjustments = bankManualTxRows.map((t) => ({
    id: t.id,
    bankAccountId: t.bankAccountId,
    bankLabel: t.bankName ? `${t.bankName} — ${t.accountNumber || ''}` : t.bankAccountId,
    description: t.description,
    inflowAmount: Number(t.inflowAmount || 0),
    outflowAmount: Number(t.outflowAmount || 0),
    recordedBy: t.createdByUserId,
    date: t.transactionDate.toISOString(),
  }));
  const bankExpensesTotal = summaryRow ? Number(summaryRow.bankexpenses) : bankAdjustments.reduce((s, t) => s + t.outflowAmount, 0);

  // Suggested opening cash from previous closed session
  let suggestedOpeningCash = 0;
  if (!sessionRow) {
    const prevClosed = await db.query.cashRegisterSessions.findFirst({
      where:and(eq(cashRegisterSessions.branchId,branchId),lt(cashRegisterSessions.registerDate,registerDate),
        eq(cashRegisterSessions.status,"Closed"),isNotNull(cashRegisterSessions.actualCountedCash)),
      orderBy:[desc(cashRegisterSessions.registerDate),desc(cashRegisterSessions.updatedAt)]
    })
    if (prevClosed) {
      suggestedOpeningCash = Number(prevClosed.actualCountedCash || 0);
    }
  }

  const openingCash = sessionRow ? Number(sessionRow.openingCash || 0) : suggestedOpeningCash;
  const entries = sessionRow?.entries || [];

  const manualCashInTotal = summaryRow ? Number(summaryRow.deposits) : entries
    .filter((e) => e.entryType === 'CASH_IN')
    .reduce((s, e) => s + Number(e.amount || 0), 0);

  const manualExpensesOutTotal = summaryRow ? Number(summaryRow.expenses) : entries
    .filter((e) => e.entryType === 'EXPENSE' || e.entryType === 'CASH_OUT')
    .reduce((s, e) => s + Number(e.amount || 0), 0);

  const expectedClosingCash = sessionRow?.status === 'Closed' ? Number(sessionRow.expectedClosingCash) :
    openingCash +
    liveFlows.cashSalesTotal +
    liveFlows.cashRecoveriesTotal +
    manualCashInTotal -
    liveFlows.vendorCashPaidTotal -
    liveFlows.customerCashPayoutsTotal -
    liveFlows.saleReturnCashRefundsTotal -
    manualExpensesOutTotal;

  return {
      branchId,
      registerDate,
      pagination:{entries:info("entries"),sessions:info("sessions"),online:info("online"),bank:info("bank")},
      billCount:Number(summaryRow?.bills ?? liveFlows.cashOrders.length),
      recoveryCount:Number(summaryRow?.recoveries ?? liveFlows.cashRecoveries.length),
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
        vendorOnlinePaid: liveFlows.vendorOnlinePaidTotal,
        bankExpenses: bankExpensesTotal,
        customerCashPayouts: liveFlows.customerCashPayoutsTotal,
        saleReturnCashRefunds: liveFlows.saleReturnCashRefundsTotal,
        manualExpensesOut: manualExpensesOutTotal,
        expectedClosingCash,
        totalBankBalance,
      },
      bankAccounts: formattedBankAccounts,
      bankAdjustments,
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
      vendorOnlinePayments: liveFlows.vendorOnlinePayments,
      recentSessions: recentSessions.map((s) => ({
        id: s.id,
        branchId: s.branchId,
        branchName: SHOP_LABEL,
        registerDate: s.registerDate,
        openingCash: Number(s.openingCash || 0),
        expectedClosingCash: Number(s.expectedClosingCash || 0),
        actualCountedCash: s.actualCountedCash !== null ? Number(s.actualCountedCash) : null,
        difference: Number(s.difference || 0),
        status: s.status,
        closedBy: s.closedBy,
      })),
  };
}

export async function GET(req: NextRequest) {
  try {
    const authCheck = await requireAdmin(req);
    if (authCheck.errorResponse) return authCheck.errorResponse;

    const { searchParams } = new URL(req.url);
    const registerDate = searchParams.get('date') || getTodayPktDate();
    if (!isValidCalendarDateString(registerDate)) return NextResponse.json({ error: 'Invalid date' }, { status: 400 });
    const pages = searchParams.get("export")==="1" ? undefined : {
      sessions:pageNumber(searchParams.get("sessions")),entries:pageNumber(searchParams.get("entries")),
      bank:pageNumber(searchParams.get("bank")),online:pageNumber(searchParams.get("online"))
    }
    const data = await registerReport(registerDate, db,pages);
    if (data.session?.status === 'Closed') {
      const slice = (field:string,page:number)=>sql`coalesce((select jsonb_agg(value) from (
        select value from jsonb_array_elements(snapshot->${field}::text) with ordinality as a(value,n)
        order by n limit 25 offset least(${page-1},greatest(0,(jsonb_array_length(snapshot->${field}::text)-1)/25))*25
      ) visible),'[]'::jsonb)`
      const [saved] = await db.select({report:pages ? sql`
        (snapshot - 'entries' - 'bankAdjustments' - 'vendorOnlinePayments' - 'cashOrders' - 'cashRecoveries' - 'vendorCashPayments')
        || jsonb_build_object('entries',${slice("entries",pages.entries)},'bankAdjustments',${slice("bankAdjustments",pages.bank)},
        'vendorOnlinePayments',${slice("vendorOnlinePayments",pages.online)},'billCount',jsonb_array_length(snapshot->'cashOrders'),
        'recoveryCount',jsonb_array_length(snapshot->'cashRecoveries'))` : closingHistory.snapshot,
        entries:sql`jsonb_array_length(snapshot->'entries')`,bank:sql`jsonb_array_length(snapshot->'bankAdjustments')`,
        online:sql`jsonb_array_length(snapshot->'vendorOnlinePayments')`})
        .from(closingHistory).where(and(eq(closingHistory.sessionId,data.session.id),eq(closingHistory.event,'Closed')))
        .orderBy(desc(closingHistory.id)).limit(1)
      if(saved){
        Object.assign(data,saved.report)
        if(pages) for(const key of ["entries","bank","online"] as const) data.pagination[key]=pagination(pages[key],Number(saved[key]??0))
      }
    }
    return NextResponse.json({ success: true, data });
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
    const saved = await previousSave(req, body, authCheck.user.email);
    if (saved) return saved;
    const {
      action,
      registerDate = getTodayPktDate(),
      openingCash = 0,
      entryType = 'EXPENSE',
      paymentSource = 'Cash',
      bankAccountId,
      amount = 0,
      description = '',
      entryId,
      actualCountedCash,
      notes = '',
    } = body;
    const userName = authCheck.user.email.slice(0, 120);
    const reason = typeof body.reason === 'string' ? body.reason.trim().slice(0, 500) : '';

    const branchId = 'main';

    if (typeof registerDate !== 'string' || !isValidCalendarDateString(registerDate))
      return NextResponse.json({ success: false, error: 'Invalid register date' }, { status: 400 });
    return await saveOnce(req, body, authCheck.user.email, [], async (db) => {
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
          if (Number(session.openingCash) !== openVal) {
            await db.insert(financialAuditLogs).values({
              recordType: 'Opening cash', recordId: registerDate, action: 'Changed', actor: authCheck.user.email,
              reason, beforeData: { openingCash: session.openingCash }, afterData: { openingCash: openVal.toFixed(2) },
            });
          }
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
        if (session?.status === 'Closed') return NextResponse.json({ success: false, error: 'Reopen this register before adding an entry.' }, { status: 409 });
        if (!session && (!/^\d+(?:\.\d{1,2})?$/.test(String(body.openingCash)) && paymentSource !== 'Online / Bank'))
          return NextResponse.json({ success: false, error: 'Confirm the opening cash before recording the first entry.' }, { status: 400 });
        if (!['EXPENSE', 'CASH_IN', 'CASH_OUT'].includes(entryType) || !['Cash', 'Online / Bank'].includes(paymentSource)
            || (paymentSource === 'Cash' && bankAccountId) || typeof description !== 'string')
          return NextResponse.json({ success: false, error: 'Check entry type, payment method and bank.' }, { status: 400 });
        const amt = Number(amount);
        const issue = amountIssue(amt) || reasonIssue(description);
        if (issue) return NextResponse.json({ success: false, error: issue }, { status: 400 });

        if (paymentSource === 'Online / Bank') {
          if (typeof bankAccountId !== "string" || !bankAccountId.trim()) {
            return NextResponse.json(
              { success: false, error: 'Please select a bank account for online / bank expense.' },
              { status: 400 }
            );
          }
          const effectiveDate = parseBackDateInput(registerDate);
          const isInflow = entryType === 'CASH_IN';
          const issue = bankReferenceIssue(body.referenceNumber);
          if (issue) return NextResponse.json({ success: false, error: issue }, { status: 400 });
          const refId = `BEXP-${crypto.randomUUID()}`;
          const keys = await paymentKeys(null, bankAccountId.trim(), body.referenceNumber);
          await claimPayment(db, refId, keys);

          await recordBankTransaction(db, {
            bankAccountId: bankAccountId.trim(),
            sourceType: 'Manual Adjustment',
            referenceId: refId,
            voucherNumber: refId,
            partyName: isInflow ? 'Bank Deposit' : entryType === 'CASH_OUT' ? 'Bank Withdrawal' : 'Shop Expense (Bank)',
            description: `${isInflow ? 'Deposit' : entryType === 'CASH_OUT' ? 'Withdrawal' : 'Expense'}: ${description.trim()} [Ref ${body.referenceNumber.trim()}] [${branchId}]`,
            inflowAmount: isInflow ? amt : 0,
            outflowAmount: isInflow ? 0 : amt,
            createdByUserId: authCheck.user.email || userName,
            transactionDate: effectiveDate,
          });

          return NextResponse.json({
            success: true,
            message: `Bank ${isInflow ? 'deposit' : entryType === 'CASH_OUT' ? 'withdrawal' : 'expense'} of Rs. ${amt.toLocaleString()} recorded in bank ledger (cash drawer unchanged).`,
          });
        }


        if (!session) {
          const newId = `CR-${branchId}-${registerDate}`;
          await db.insert(cashRegisterSessions).values({
            id: newId,
            branchId,
            registerDate,
            openingCash: Number(openingCash).toFixed(2),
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
        if (String(entryId).startsWith('CTX-STL-'))
          return NextResponse.json({ success: false, error: 'This cash receipt belongs to a courier settlement.' }, { status: 409 });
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
          .returning();
        if (deleted.length === 0) {
          return NextResponse.json({ success: false, error: 'Entry not found in this register session' }, { status: 404 });
        }
        await db.insert(financialAuditLogs).values({
          recordType: 'Drawer entry', recordId: entryId, action: 'Deleted', actor: authCheck.user.email,
          reason, beforeData: { ...deleted[0], registerDate },
        });
        return NextResponse.json({ success: true, message: 'Entry deleted' });
      }

      if (action === 'close_register') {
        if (session?.status === 'Closed') return NextResponse.json({ success: false, error: 'Register already closed.' }, { status: 409 });
        if (!/^\d+(?:\.\d{1,2})?$/.test(String(actualCountedCash)) || !Number.isFinite(Number(actualCountedCash)))
          return NextResponse.json({ success: false, error: 'Enter the actual cash count, including zero for an empty drawer.' }, { status: 400 });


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

        const fullReport = await registerReport(registerDate, db);
        const { registerDate: day, branchId: shop, summary, session: header, cashOrders, cashRecoveries, vendorCashPayments,
          vendorOnlinePayments, bankAdjustments, bankAccounts: balances, entries } = fullReport;
        const report = { registerDate: day, branchId: shop, summary, session: header, cashOrders, cashRecoveries,
          vendorCashPayments, vendorOnlinePayments, bankAdjustments, bankAccounts: balances, entries };
        const expected = Number(report.summary.expectedClosingCash.toFixed(2));
        const counted = Number(actualCountedCash);
        const diff = Number((counted - expected).toFixed(2));
        const closedAt = new Date();
        const snapshot = {
          ...report, summary: { ...report.summary, expectedClosingCash: expected },
          session: { ...report.session, status: 'Closed', closedBy: userName, closedAt: closedAt.toISOString(),
            notes: notes?.trim() || '', actualCountedCash: counted, expectedClosingCash: expected, difference: diff },
        };
        await db.insert(closingHistory).values({
          sessionId: session!.id, registerDate, actor: authCheck.user.email, event: 'Closed', reason: notes?.trim() || null, snapshot,
        });

        await db
          .update(cashRegisterSessions)
          .set({
            expectedClosingCash: expected.toFixed(2),
            actualCountedCash: counted.toFixed(2),
            difference: diff.toFixed(2),
            status: 'Closed',
            notes: notes?.trim() || null,
            closedBy: userName,
            closedAt,
            updatedAt: new Date(),
          })
          .where(eq(cashRegisterSessions.id, session!.id));

        return NextResponse.json({
          success: true,
          message: `Day-End Register closed at Rs. ${counted.toLocaleString()}`,
        });
      }

      if (action === 'reopen_register' && session) {
        if (session.status !== 'Closed' || !reason)
          return NextResponse.json({ success: false, error: 'Select a closed day and enter a reopening reason.' }, { status: 409 });
        await db.insert(closingHistory).values({
          sessionId: session.id, registerDate, event: 'Reopened', actor: authCheck.user.email, reason, snapshot: { session },
        });
        await db.insert(financialAuditLogs).values({
          recordType: 'Cash register', recordId: registerDate, actor: authCheck.user.email, action: 'Reopened', reason,
          beforeData: session, afterData: { status: 'Open', registerDate },
        });
        await db
          .update(cashRegisterSessions)
          .set({
            status: 'Open', actualCountedCash: null, expectedClosingCash: '0.00', difference: '0.00',
            closedAt: null, closedBy: null, notes: null,
            updatedAt: new Date(),
          })
          .where(eq(cashRegisterSessions.id, session.id));
        return NextResponse.json({ success: true, message: 'Register reopened' });
      }

      return NextResponse.json({ success: false, error: 'Invalid action' }, { status: 400 });
    }, true);
  } catch (error: any) {
    if (error instanceof PaymentConflict) return NextResponse.json({ success: false, error: error.message }, { status: 409 });
    console.error('POST /api/cash-register error:', error);
    return NextResponse.json(
      { success: false, error: 'Failed to update cash register' },
      { status: 500 }
    );
  }
}
