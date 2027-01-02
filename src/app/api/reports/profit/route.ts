import { NextRequest, NextResponse } from "next/server";
import { pageNumber,pagination } from "@/lib/report-page"
import { sql, type SQL } from "drizzle-orm";
import { db } from "@/db";
import { requireMasterAdmin } from "@/lib/session";
import { getTodayPktDateString } from "@/lib/date-utils";

function validDate(day: string) {
  return /^\d{4}-\d{2}-\d{2}$/.test(day) && Number.isFinite(Date.parse(day))
    && new Date(day).toISOString().slice(0, 10) === day;
}

export async function GET(req: NextRequest) {
  const auth = await requireMasterAdmin(req);
  if (auth.errorResponse) return auth.errorResponse;
  const params = req.nextUrl.searchParams;
  const invoices = params.getAll("bill");
  const byBill = invoices.length > 0;
  const from = params.get("from") ?? getTodayPktDateString();
  const to = params.get("to") ?? from;
  if (!validDate(from) || !validDate(to) || from > to || invoices.length > 100 ||
      invoices.some(n => !n || n.length > 50)) {
    return NextResponse.json({error: "Check the dates or invoice numbers."}, {status: 400});
  }
  const ids = sql.join(invoices.map(n => sql`${n}`), sql`, `);
  const range = (column: "o.created_at" | "r.return_date" | "transaction_date") =>
    sql`${sql.raw(column)} >= ${from}::date - interval '5 hours'
    and ${sql.raw(column)} < ${to}::date + interval '19 hours'`;
  const events = sql`
with sales as (
  select o.id, o.invoice_number, (o.created_at + interval '5 hours')::date as day,
    o.total_amount sales, o.courier_deduction_amount fees,
    sum(i.sale_unit_cost * (i.quantity + i.free_quantity)) cost,
    bool_or(coalesce(i.sale_unit_cost,0) <= 0) missing,
    jsonb_agg(jsonb_build_object('name',i.product_name,'qty',i.quantity+i.free_quantity,
      'cost',i.sale_unit_cost*(i.quantity+i.free_quantity),'sales',i.line_total) order by i.id) lines
  from orders o left join order_items i on i.order_id=o.id
  where o.order_status='Completed' and ${byBill ? sql`o.invoice_number in (${ids})` : range("o.created_at")}
  group by o.id
), returns as (
  select r.id, o.invoice_number, (r.return_date + interval '5 hours')::date as day,
    case when r.refund_mode='Stock Replacement' then 0 else r.total_amount end refunded,
    case when r.refund_mode='Courier Return' then r.courier_adjustment_amount-r.total_amount else 0 end fees,
    sum(case when r.refund_mode='Stock Replacement' then ri.replacement_unit_cost*ri.quantity
      when r.return_type='Claim' then 0 else -original.cost*ri.quantity end) cost,
    bool_or(case when r.refund_mode='Stock Replacement' then coalesce(ri.replacement_unit_cost,0)<=0
      when r.return_type='Claim' then false else coalesce(original.cost,0)<=0 end)
      or (r.refund_mode='Courier Return' and r.courier_adjustment_amount is null) missing
  from sale_returns r left join orders o on o.id=r.order_id
  left join sale_return_items ri on ri.return_id=r.id
  left join lateral (
    select case when bool_and(coalesce(sale_unit_cost,0)>0) and min(sale_unit_cost)=max(sale_unit_cost)
      then min(sale_unit_cost) end cost from order_items where order_id=r.order_id and product_id=ri.product_id
  ) original on true
  where ${byBill ? sql`o.invoice_number in (${ids})` : range("r.return_date")}
  group by r.id,o.invoice_number
)`;
  async function report(query:SQL,order:SQL,daily=false) {
    const page=pageNumber(params.get("page"))
    const headers={"Cache-Control":"private, no-store"}
    if(byBill || !params.has("page")) {
      const result=await db.execute(sql`${query} order by ${order} limit ${byBill ? 100 : 25}`)
      return NextResponse.json(result.rows,{headers})
    }
    const totals=daily && !params.has("export") ? sql`,
      (select json_build_object('bills',sum(bills),'sales',sum(sales),'refunds',sum(refunds),
        'fees',sum(fees),'expenses',sum(expenses),'cost',sum(cost),'missing',sum(missing),'profit',sum(profit))
       from report) summary,
      (select json_agg(json_build_object('label',label,'profit',profit) order by label desc) from report) chart` : sql.empty()
    const {rows:[result]}=await db.execute(sql`
      with report as (${query}), visible as (
        select * from report order by ${order} limit 25
        offset (select least(${page-1},greatest(0,(count(*)-1)/25))*25 from report)
      )
      select (select count(*) from report) n,(select json_agg(v) from visible v) items ${totals}
    `)
    return NextResponse.json({items:result.items??[],summary:result.summary,chart:result.chart,
      pagination:pagination(page,Number(result.n))},{headers})
  }
  const group = params.get("group");
  if (!byBill && (group === "customer" || group === "product")) {
    const dimensions = group === "customer" ? sql`
      select o.customer_id code,o.customer_name label,a.id,1 bills,a.sales revenue,a.cost,a.fees,a.missing
      from sales a join orders o on o.id=a.id
      union all
      select r.customer_id,r.customer_name,a.id,0,-a.refunded,a.cost,a.fees,a.missing
      from returns a join sale_returns r on r.id=a.id` : sql`
      select product_id code,product_name label,id,bills,amount*weight revenue,line_cost cost,fee*weight fees,
        line_cost is null or fee is null missing
      from (
        select *,coalesce(line_value/nullif(sum(line_value) over(partition by id,bills),0),
          1::numeric/count(*) over(partition by id,bills)) weight
        from (
          select a.id,1 bills,a.sales amount,a.fees fee,i.product_id,i.product_name,i.line_total line_value,
            case when i.sale_unit_cost>0 then i.sale_unit_cost*(i.quantity+i.free_quantity) end line_cost
          from sales a join order_items i on i.order_id=a.id
          union all
          select a.id,0,-a.refunded,a.fees,i.product_id,i.product_name,i.line_total,
            case when r.refund_mode='Stock Replacement' then
                case when i.replacement_unit_cost>0 then i.replacement_unit_cost*i.quantity end
              when r.return_type='Claim' then 0
              else (select case when bool_and(coalesce(sale_unit_cost,0)>0) and min(sale_unit_cost)=max(sale_unit_cost)
                then -min(sale_unit_cost)*i.quantity end from order_items where order_id=r.order_id and product_id=i.product_id) end
          from returns a join sale_returns r on a.id=r.id join sale_return_items i on i.return_id=a.id
        ) raw
      ) allocated`;
    return report(sql`${events}, breakdown as (${dimensions})
      select code,max(label) label,count(distinct id) filter(where bills=1)::int bills,round(sum(revenue),2) sales,
      0 refunds,round(sum(cost),2) cost,round(sum(fees),2) fees,0 expenses,
      count(*) filter(where missing)::int missing,
      case when not bool_or(missing) then round(sum(revenue-cost-fees),2) end profit
      from breakdown group by code`,sql`profit desc nulls last,code`);
  }
  return report(sql`${events}, activity as (
  select day, invoice_number, sales, 0 refunded, cost, fees, 0 expenses, missing, lines, 1 bills from sales
  union all select day,invoice_number,0,refunded,cost,fees,0,missing,null,0 from returns
  ${byBill ? sql.empty() : sql`union all select s.register_date::date,null,0,0,0,0,e.amount,false,null,0
    from cash_register_entries e join cash_register_sessions s on s.id=e.session_id
    where e.entry_type='EXPENSE' and s.register_date between ${from} and ${to}
  union all select (transaction_date + interval '5 hours')::date,null,0,0,0,0,outflow_amount,false,null,0
    from bank_transactions where reference_id like 'BEXP-%' and party_name='Shop Expense (Bank)' and outflow_amount>0
    and ${range("transaction_date")}`}
)
select ${byBill ? sql`invoice_number` : sql`day::text`} as label, sum(bills)::int bills, sum(sales) sales,sum(refunded) refunds,
  sum(cost) cost,sum(fees) fees,sum(expenses) expenses,count(*) filter(where missing)::int missing,
  case when not bool_or(missing) then sum(sales-refunded-cost-fees-expenses) end profit,
  ${byBill ? sql`(jsonb_agg(lines) filter(where lines is not null))->0` : sql`null::jsonb`} as lines
from activity group by 1`,sql`label desc`,true);
}
