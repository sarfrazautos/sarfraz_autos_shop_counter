import { sql, type SQL } from "drizzle-orm";
import type { ShopTx } from "@/lib/security/idempotency";

export const currentGroup = (productId: SQL) => sql`(select a.group_code from product_group_assignments a
  where a.product_id = ${productId} order by a.id desc limit 1)`;

export class GroupError extends Error {}

export async function assignGroup(tx: ShopTx, ids: string[], code: unknown) {
  if (code === undefined || code === "keep") return 0;
  if (typeof code !== "string" || !ids.length || new Set(ids).size !== ids.length)
    throw new GroupError("Check the selected products and group.");
  const target = code === "none" ? null : code;
  if (target !== null) {
    const group = await tx.execute(sql`select code from product_groups where code=${target} and active for share`);
    if (!group.rows.length) throw new GroupError("Choose an active group and try again.");
  }
  const list = sql`select jsonb_array_elements_text(${JSON.stringify(ids)}::jsonb)`;
  const locked = await tx.execute(sql`select id from products where id in (${list}) order by id for update`);
  if (locked.rows.length !== ids.length) throw new GroupError("A product is missing. Refresh your selection.");
  const result = await tx.execute(sql`insert into product_group_assignments(product_id,group_code)
    select p.id, ${target}::text from products p where p.id in (${list})
    and ${currentGroup(sql`p.id`)} is distinct from ${target}::text returning id`);
  return result.rows.length;
}

export async function getGroups(tx: Pick<ShopTx, "execute">) {
  return (await tx.execute(sql`select g.*,count(p.id)::int as count from product_groups g
    left join (select distinct on(product_id) product_id, group_code from product_group_assignments
      order by product_id,id desc) a on a.group_code=g.code
    left join products p on p.id=a.product_id group by g.code order by g.code`)).rows;
}
