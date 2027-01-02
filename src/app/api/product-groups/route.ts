import { NextRequest, NextResponse } from "next/server";
import { z } from "zod";
import { sql } from "drizzle-orm";
import { requireAdmin } from "@/lib/session";
import { getTxDb } from "@/db";
import { assignGroup, getGroups, GroupError } from "@/lib/product-groups";

const percent = z.number().min(0).max(100).refine(n => Number(n.toFixed(2)) === n);
const input = z.union([
  z.object({action:z.literal("assign"), ids:z.array(z.string().min(1).max(50)).min(1).max(10000),
    code:z.string().regex(/^(?:[A-Z]{1,4}|none)$/)}),
  z.object({action:z.enum(["create","edit"]),code:z.string().regex(/^[A-Z]{1,4}$/),
    name:z.string().trim().min(1).max(60),active:z.boolean(),discount:percent,reward:percent}),
]);
const fail = (error:string,status=400) => NextResponse.json({error},{status});

export async function GET(req:NextRequest) {
  const auth = await requireAdmin(req);
  if (auth.errorResponse) return auth.errorResponse;
  try {
    return NextResponse.json(await getGroups(getTxDb()));
  } catch {
    return fail("Product groups are unavailable. Check the branch migration.",503);
  }
}

export async function POST(req:NextRequest) {
  const auth = await requireAdmin(req);
  if (auth.errorResponse) return auth.errorResponse;
  const parsed = input.safeParse(await req.json().catch(()=>null));
  if (!parsed.success) return fail("Check the group code, name, percentages or product selection.");
  const data = parsed.data;
  try {
    return await getTxDb().transaction(async tx => {
      if (data.action === "assign") {
        const changed = await assignGroup(tx,data.ids,data.code);
        return NextResponse.json({changed});
      }
      const {code,name,active,discount,reward} = data;
      const result = await tx.execute(data.action === "create"
        ? sql`insert into product_groups(code,name,active,discount,reward) values(${code},${name},${active},${discount},${reward})
          on conflict(code) do nothing returning code`
        : sql`update product_groups set name=${name},active=${active},discount=${discount},reward=${reward}
          where code=${code} returning code`);
      if (!result.rows.length) return fail(data.action === "create" ? "This group code already exists." : "Group not found.",409);
      return NextResponse.json({code});
    });
  } catch (error) {
    return fail(error instanceof GroupError ? error.message : "Unable to save groups. Refresh and retry.",409);
  }
}
