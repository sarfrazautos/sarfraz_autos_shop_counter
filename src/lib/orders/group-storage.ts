import { sql } from "drizzle-orm";
import type { db } from "@/db";
import type { ShopTx } from "@/lib/security/idempotency";
import { currentGroup } from "@/lib/product-groups";
import { groupQuote, type OfferGroup, type GroupLine } from "./group-discounts";

type Reader = typeof db | ShopTx;
export async function groupsReady(source:Reader) {
  return Boolean((await source.execute(sql`select to_regclass('public.order_group_discounts') as installed`)).rows[0].installed);
}

export async function invoiceGroups(source:Reader, ids:string[]) {
  const map = new Map<string,GroupLine>();
  if (!ids.length || !await groupsReady(source)) return map;
  const rows = await source.execute(sql`select * from order_group_discounts
    where order_id in (select jsonb_array_elements_text(${JSON.stringify(ids)}::jsonb))`);
  for (const r of rows.rows) map.set(String(r.line_id),{
    code:String(r.code),name:String(r.name),percent:Number(r.percent),eligible:Boolean(r.eligible),
    gross:Number(r.gross),discount:Number(r.discount),
  });
  return map;
}

export async function catalogGroups(source:Reader,ids:string[]) {
  const map = new Map<string,OfferGroup>();
  const rows = await source.execute(sql`select p.id,g.code,g.name,g.discount,g.active from products p
    join product_groups g on g.code=${currentGroup(sql`p.id`)}
    where p.id in (select jsonb_array_elements_text(${JSON.stringify(ids)}::jsonb))`);
  for (const row of rows.rows) map.set(String(row.id),{code:String(row.code),name:String(row.name),active:Boolean(row.active),discount:Number(row.discount)});
  return map;
}

type SaleLine = {id:string;productId:string;lineTotal:string;isFixedRate:boolean;pricingTier:string};
export async function verifyGroups(tx:ShopTx, items:SaleLine[], expected:{code:string;percent:number;discount:number}[], total:number,allowOverride:boolean) {
  if (expected.length!==items.length || !await groupsReady(tx)) return null;
  const ids=items.map(i=>i.productId);
  const locked=await tx.execute(sql`select id,is_fixed_rate from products
    where id in (select jsonb_array_elements_text(${JSON.stringify(ids)}::jsonb)) order by id for update`);
  const fixed=new Set(locked.rows.filter(r=>r.is_fixed_rate).map(r=>r.id));
  const groups=await catalogGroups(tx,ids);
  const rates=allowOverride ? Object.fromEntries(expected.map(e=>[e.code,e.percent])) : {};
  const quote=groupQuote(items.map(i=>({gross:Number(i.lineTotal),group:groups.get(i.productId),
    excluded:fixed.has(i.productId)||i.isFixedRate||i.pricingTier==="Net Scheme"})),rates);
  if (quote.discount!==total || quote.lines.some((line,i)=>line.code!==expected[i].code ||
    line.percent!==expected[i].percent || line.discount!==expected[i].discount)) return null;
  return quote.lines;
}

export async function saveGroups(tx:ShopTx, orderId:string, items:{id:string}[], lines:GroupLine[]) {
  const values=lines.map((g,i)=>sql`(${items[i].id},${orderId},${g.code},${g.name},${g.percent},${g.eligible},${g.gross},${g.discount})`);
  await tx.execute(sql`insert into order_group_discounts(line_id,order_id,code,name,percent,eligible,gross,discount)
    values ${sql.join(values,sql`,`)}`);
}
