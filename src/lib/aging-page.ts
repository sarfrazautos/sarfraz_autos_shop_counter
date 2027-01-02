import { db } from '@/db'
import { sql, type SQL } from 'drizzle-orm'
import { pagination } from './report-page'

export async function agingPage(vendor: boolean, where: SQL | undefined, page: number, minDays: string | null) {
  const size = 12
  const accounts = vendor
    ? sql`select id, name, coalesce(phone,'') phone, coalesce(city,'') city, current_balance, created_at from vendors where ${where}`
    : sql`select id, name, phone, city, route, salesman, last_payment_date, current_balance, created_at from customers where ${where}`
  const entries = vendor
    ? sql`select t.id, vendor_id account, transaction_date dt,
        case when transaction_type in ('OPENING','BILL','DEBIT_NOTE') then abs(amount) else 0 end debit,
        case when transaction_type in ('OPENING','BILL','DEBIT_NOTE') then 0 else abs(amount) end credit,
        case when transaction_type='PAYMENT' then transaction_date end payment
        from vendor_ledger_transactions t join accounts a on a.id=t.vendor_id`
    : sql`select t.id, customer_id account, transaction_date dt, greatest(0,debit_amount) debit,
        credit_amount credit, null::timestamp payment
        from customer_ledger_transactions t join accounts a on a.id=t.customer_id`
  const threshold = ['7+', '15+', '22+', '28+'].includes(minDays ?? '') ? parseInt(minDays!) : -1
  const { rows: [result] } = await db.execute(sql`
    with accounts as (${accounts}), entries as (${entries}),
    ranked as (
      select account, dt, debit, max(payment) over (partition by account) paid,
        sum(debit-credit) over (partition by account) net,
        sum(debit) over (partition by account order by dt desc,id desc rows unbounded preceding) - debit newer
      from entries
    ), unpaid as (
      select account,dt,paid,least(debit,greatest(0,least(net,current_balance)-newer)) amount
      from ranked join accounts on accounts.id=account
    ), slices as (
      select account,dt,amount from unpaid where amount>0
      union all
      select a.id, a.created_at, a.current_balance-coalesce(sum(u.amount),0)
      from accounts a left join unpaid u on u.account=a.id
      group by a.id,a.created_at,a.current_balance
      having a.current_balance>coalesce(sum(u.amount),0)
    ), aged as (
      select account,amount,floor(extract(epoch from ((now() at time zone 'UTC')-dt))/86400) age from slices
    ), buckets as (
      select account, count(*) ${vendor ? sql`"unpaidBillsCount"` : sql`"unpaidInvoicesCount"`},
        sum(case when age<=7 then amount else 0 end) "bucket0To7",
        sum(case when age between 8 and 15 then amount else 0 end) "bucket8To15",
        sum(case when age between 16 and 22 then amount else 0 end) "bucket16To22",
        sum(case when age between 23 and 28 then amount else 0 end) "bucket23To28",
        sum(case when age>28 then amount else 0 end) "bucketAbove28"
      from aged group by account having ${threshold}::int=-1 or max(age)>${threshold}
    ), filtered as (
      select a.id, a.name ${vendor ? sql`"vendorName"` : sql`"customerName",route,salesman`}, phone,city,
        current_balance "totalBalance", b.*,
        coalesce(to_char(${vendor ? sql`p.paid` : sql`last_payment_date`},'DD Mon YYYY'),'Never') "lastPaymentDate"
      from accounts a join buckets b on a.id=b.account
      ${vendor ? sql`left join (select account,max(paid) paid from unpaid group by account) p on p.account=a.id` : sql``}
    ), totals as (
      select count(*)::int n,coalesce(sum("totalBalance"),0) ${vendor ? sql`"totalPayables"` : sql`"totalReceivables"`},
        coalesce(sum("bucket0To7"),0) "total0To7", coalesce(sum("bucket8To15"),0) "total8To15",
        coalesce(sum("bucket16To22"),0) "total16To22", coalesce(sum("bucket23To28"),0) "total23To28",
        coalesce(sum("bucketAbove28"),0) "totalAbove28", coalesce(sum("totalBalance"-"bucket0To7"),0) "totalOverdue"
      from filtered
    ), visible as (
      select * from filtered order by "totalBalance" desc,"bucketAbove28" desc,2,id
      limit ${size} offset (select least(${page-1},greatest(0,(n-1)/12))*12 from totals)
    )
    select n,to_jsonb(totals)-'n' summary,(select jsonb_agg(to_jsonb(v)-'account') from visible v) items from totals
  `)
  return { success: true, data: result.items ?? [], summary: result.summary, pagination: pagination(page, Number(result.n), size) }
}
