import { requireAdmin } from '@/lib/session'
import { NextRequest, NextResponse } from 'next/server'
import { db } from '@/db'
import { sql } from 'drizzle-orm'
import { pageNumber, pagination } from '@/lib/report-page'

async function directory(params: URLSearchParams) {
  const page = pageNumber(params.get('accountPage'))
  const salesman = params.get('salesman') || 'all'
  const term = (params.get('search') || '').trim()
  const id = params.get('customerId') || ''
  const { rows: [result] } = await db.execute(sql`
    with accounts as (
      select id,name,phone,city,route,salesman,customer_type "customerType",payment_method "paymentMethod",
        opening_balance "openingBalance",current_balance "currentBalance",credit_limit "creditLimit",
        default_discount_percent "defaultDiscountPercent",coalesce(to_char(last_payment_date,'YYYY-MM-DD'),'--') "lastPaymentDate"
      from customers
      union all select 'walkin','Walk-in Retail Rider','0300-0000000','Karachi','--','--','Retail','Cash',0,0,0,0,'--'
      where not exists(select 1 from customers where id='walkin')
    ), team as (
      select * from accounts where ${salesman}='all' or salesman=${salesman}
    ), matching as (
      select * from team where strpos(lower(concat_ws(chr(10),id,name,phone,city,route)),lower(${term}))>0
    ), visible as (
      select * from matching order by (id='walkin') desc,name,id limit 25
        offset (select least(${page-1},greatest(0,(count(*)-1)/25))*25 from matching)
    ), staff as (
      select salesman,count(*) n from accounts where salesman not in ('--','') group by salesman order by salesman
    )
    select (select json_agg(v) from visible v) items,(select count(*) from matching) n,
      (select sum("currentBalance") from team) balance,(select count(*) from accounts) total,
      (select json_agg(s) from staff s) staff,
      (select row_to_json(a) from team a where id=${id} or ${id}=''
        order by (id='walkin') desc,name,id limit 1) selected
  `)
  const selected = result.selected as { id: string } | null
  return {
    accounts: result.items ?? [], selected, selectedCustomerId: selected?.id,
    accountPagination: pagination(page, Number(result.n)), staff: result.staff ?? [],
    accountCount: Number(result.total), teamBalance: Number(result.balance),
  }
}

async function statement(customerId: string, params: URLSearchParams) {
  const page = pageNumber(params.get('page'))
  const from = params.get('from') || null
  const to = params.get('to') || null
  const term = (params.get('filter') || '').trim()
  const { rows: [result] } = await db.execute(sql`
    with recorded as (
      select id,voucher_number "voucherNo", transaction_date dt,transaction_type type,description,
        debit_amount debit,credit_amount credit,coalesce(collector_name,'Counter Cashier') "collectorOrCashier",
        proof_url "proofUrl",order_id "orderId"
      from customer_ledger_transactions where customer_id=${customerId}
    ), entries as (
      select * from recorded
      union all
      select 'ORD-LEDGER-'||o.id,invoice_number,created_at,'Sale Invoice',
        (case when customer_id='walkin' then 'Walk-in' else 'Cash' end)||' Sale Invoice #'||invoice_number||' ('||payment_method||')',
        total_amount,case when customer_id='walkin' or payment_method='COD / Courier' then total_amount
          else least(cash_received+online_received,total_amount) end,
        'Counter Cashier',payment_proof_url,o.id
      from orders o where customer_id=${customerId} and order_status<>'Cancelled'
        and not exists(select 1 from recorded r where r.type='Sale Invoice' and r."orderId"=o.id)
        and not exists(select 1 from recorded r where r."voucherNo"=o.invoice_number)
    ), balances as (
      select *,to_char(dt,'YYYY-MM-DD') date,
        coalesce((select opening_balance from customers where id=${customerId}),0)
        + sum(case when type='Opening Balance' then 0 else debit-credit end)
          over(order by dt,id rows unbounded preceding) balance from entries
    ), matching as (
      select * from balances where (${from}::date is null or dt>=${from}::date)
        and (${to}::date is null or dt<${to}::date+1)
        and strpos(lower(concat_ws(chr(10),description,"voucherNo",type)),lower(${term}))>0
    ), visible as (
      select * from matching order by dt desc,id desc limit 25
        offset (select least(${page-1},greatest(0,(count(*)-1)/25))*25 from matching)
    )
    select (select count(*) from matching) n,(select jsonb_agg(to_jsonb(v)-'dt') from visible v) items,
      sum(debit) debits,sum(credit) credits from entries where type<>'Opening Balance'
  `)
  return {
    transactions: result.items ?? [], pagination: pagination(page, Number(result.n)),
    totalDebits: Number(result.debits), totalCredits: Number(result.credits),
  }
}

export async function GET(req: NextRequest) {
  try {
    const auth = await requireAdmin(req)
    if (auth.errorResponse) return auth.errorResponse
    const params = new URL(req.url).searchParams
    if (params.get('scope') === 'statement') {
      return NextResponse.json({ success: true, data: await statement(params.get('customerId') || 'walkin', params) })
    }
    const data = await directory(params)
    if (params.get('scope') === 'accounts' || !data.selectedCustomerId) return NextResponse.json({ success: true, data })
    return NextResponse.json({ success: true, data: { ...data, ...await statement(data.selectedCustomerId, params) } })
  } catch (error) {
    console.error('GET /api/ledger error:', error)
    return NextResponse.json({ success: false, error: 'Failed to fetch ledger accounts' }, { status: 500 })
  }
}
