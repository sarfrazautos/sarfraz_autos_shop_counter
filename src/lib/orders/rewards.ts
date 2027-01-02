import { sql } from "drizzle-orm";
import type { ShopTx } from "@/lib/security/idempotency";
import { currentGroup } from "@/lib/product-groups";

export async function rewardsReady(tx: ShopTx) {
  return Boolean((await tx.execute(sql`select to_regclass('public.order_product_rewards') as installed`)).rows[0].installed);
}

// Snapshot once per product. Corrections keep existing rates and capture newly added products only.
export async function captureRewards(tx: ShopTx, orderId: string, editing = false) {
  if (!await rewardsReady(tx)) return;
  await tx.execute(sql`
    insert into order_product_rewards(order_id,product_id,code,name,rate)
    select distinct i.order_id,i.product_id,coalesce(d.code,g.code,'none'),
      coalesce(d.name,g.name,'Unassigned'),case when g.active then g.reward else 0 end
    from order_items i
    left join order_group_discounts d on d.line_id=i.id and d.order_id=i.order_id
    left join product_groups g on g.code=coalesce(d.code,${currentGroup(sql`i.product_id`)})
    where i.order_id=${orderId}
      and (${!editing} or exists(select 1 from order_product_rewards where order_id=i.order_id))
    on conflict (order_id,product_id) do nothing`);
}

export type RewardRow = {
  id:string;
  code:string; name:string; invoice:string; day:string; rate:number;
  gross:number; discount:number; refunded:number; net:number; points:number;
};
export type RewardSummary = Pick<RewardRow,"code"|"name"|"gross"|"discount"|"refunded"|"net"|"points"> & {count:number};
export type RewardReport = {groups:RewardSummary[]; rows:RewardRow[]};

// Keep exports and the paginated customer ledger on the same calculation.
function rewardEntries(filter: ReturnType<typeof sql>) {
  // Repeat the refund allocator's cumulative rounding for ordinary invoices.
  return sql`
    with lines as (
      select o.id,o.invoice_number,o.created_at,o.discount_amount off_amount,
        i.id line,i.product_id,i.line_total gross,i.is_fixed_rate,
        s.code,s.name,s.rate,d.discount saved,
        sum(i.line_total) over w total,
        sum(case when i.is_fixed_rate then 0 else i.line_total end) over w flexible
      from orders o join order_items i on i.order_id=o.id
      join order_product_rewards s on s.order_id=o.id and s.product_id=i.product_id
      left join order_group_discounts d on d.line_id=i.id and d.order_id=o.id
      where o.customer_id <> 'walkin' and o.order_status='Completed' and (${filter})
      window w as (partition by o.id)
    ), weights as (
      select *,case when flexible>=off_amount then flexible else total end basis,
        case when flexible>=off_amount and is_fixed_rate then 0 else gross end weight from lines
    ), running as (
      select *,sum(weight) over(partition by id order by line collate "C") accumulated from weights
    ), products_sold as (
      select id,invoice_number,created_at,product_id,code,name,rate,sum(gross) gross,
        sum(coalesce(saved,round(accumulated*off_amount/nullif(basis,0),2)
          -round((accumulated-weight)*off_amount/nullif(basis,0),2),0)) discount
      from running group by id,invoice_number,created_at,product_id,code,name,rate
    ), refunds as (
      select r.order_id,ri.product_id,sum(ri.line_total) refunded
      from sale_returns r join sale_return_items ri on ri.return_id=r.id
      join orders original on original.id=r.order_id and original.customer_id=r.customer_id
      where r.refund_mode <> 'Stock Replacement' and r.order_id in (select id from products_sold)
      group by r.order_id,ri.product_id
    ), bills as (
      select p.id,p.invoice_number invoice,p.created_at,p.code,p.name,p.rate,
        sum(p.gross) gross,sum(p.discount) discount,
        sum(least(p.gross-p.discount,coalesce(r.refunded,0))) refunded
      from products_sold p left join refunds r on r.order_id=p.id and r.product_id=p.product_id
      group by p.id,p.invoice_number,p.created_at,p.code,p.name,p.rate
    ), entries as (
      select *,to_char(created_at + interval '5 hours','DD Mon YYYY') as "day",
        gross-discount-refunded net,round((gross-discount-refunded)*rate/100,2) points from bills
    )`;
}

export function exportRewards(tx:ShopTx, range:{from:string;to:string}|null) {
  const filter = range ? sql`o.created_at >= (${range.from}::date - interval '5 hours')
    and o.created_at < (${range.to}::date + interval '19 hours')` : sql`true`;
  return tx.execute(sql`${rewardEntries(filter)}
    select e.day, e.invoice, o.customer_id, o.customer_name, e.code, e.name,
      e.gross, e.discount, e.refunded, e.net, e.rate, e.points
    from entries e join orders o on o.id=e.id
    order by e.created_at,e.id,e.code,e.rate,e.name`);
}

export async function rewardReport(tx:ShopTx, customer:string, code:string, page:number, branch?:string) {
  const filter = sql`o.customer_id=${customer} ${branch === undefined ? sql`` : sql`and o.branch_id=${branch}`}`;
  const result = await tx.execute(sql`${rewardEntries(filter)}, totals as (
      select code,(array_agg(name order by created_at desc,id desc))[1] name,
        sum(gross) gross,sum(discount) discount,sum(refunded) refunded,sum(net) net,
        sum(points) points,count(*) count from entries group by code
    ), details as (
      select * from entries where ${code}::text='all' or code=${code}
      order by created_at desc,id desc,code,rate,name limit 12 offset ${(page-1)*12}
    )
    select coalesce((select json_agg(t order by code) from totals t),'[]') groups,
      coalesce((select json_agg(d order by created_at desc,id desc,code,rate,name) from details d),'[]') rows`);
  return result.rows[0] as unknown as RewardReport;
}
