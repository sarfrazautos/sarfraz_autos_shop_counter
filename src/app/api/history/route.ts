import { NextRequest, NextResponse } from "next/server";
import { eq, sql } from "drizzle-orm";
import { db, getTxDb } from "@/db";
import { financialAuditLogs } from "@/schema";
import { requireAdmin } from "@/lib/session";
import { isValidCalendarDateString, pktStartOfDay } from "@/lib/date-utils";

const invalid = (error: string, status = 400) => NextResponse.json({ error }, { status });

function restoreTable(kind: string, data: Record<string, unknown>) {
  if (!data?.id || !data.name) return null;
  if (kind === "Product" && data.total_stock === 0 && data.sku) return "products";
  if (!data.phone || data.opening_balance == null || data.current_balance == null ||
      Number(data.opening_balance) !== 0 || Number(data.current_balance) !== 0) return null;
  return kind === "Customer" ? "customers" : kind === "Supplier" ? "vendors" : null;
}

export async function GET(req: NextRequest) {
  const auth = await requireAdmin(req);
  if (auth.errorResponse) return auth.errorResponse;
  const p = req.nextUrl.searchParams;
  const tab = p.get("tab") || "financial";
  const page = Number(p.get("page") || 1);
  const from = p.get("from") || "", to = p.get("to") || "";
  const search = (p.get("q") || "").trim().toLowerCase();
  if (!["financial","archive","activity"].includes(tab) || !Number.isInteger(page) ||
      page < 1 || page > 100000 || search.length > 100 ||
      (from && !isValidCalendarDateString(from)) || (to && !isValidCalendarDateString(to)) ||
      (from && to && from > to)) return invalid("Check your dates and filters.");
  const directory = sql`record_type in ('Customer','Supplier','Product','Bank','Courier','Trade scheme','Staff')`;
  const filter = tab === "archive" ? sql`${directory} and action in ('Deleted','Deactivated') and latest`
    : tab === "financial" ? sql`(not (${directory}) or before_data->>'current_balance' is distinct from after_data->>'current_balance' and action='Edited')`
    : sql`true`;
  const { rows } = await db.execute(sql`
    with events as (
      select id, record_type, record_id, action, actor, reason, recorded_at, before_data, after_data,
        case when action in ('Deleted','Deactivated') then not exists (
          select 1 from financial_audit_logs b where b.record_type=a.record_type and b.record_id=a.record_id
          and b.id>a.id and b.action in ('Restored','Reactivated','Deleted','Deactivated')
        ) else false end as latest
      from financial_audit_logs a
      ${tab === "activity" ? sql`union all select -id, 'Daily closing', register_date, event, actor, reason,
          recorded_at, snapshot, null::jsonb, false from cash_register_closing_history` : sql``}
    )
    select * from events where ${filter}
      ${from ? sql`and recorded_at >= ${pktStartOfDay(from)}` : sql``}
      ${to ? sql`and recorded_at < ${new Date(pktStartOfDay(to).getTime()+86400000)}` : sql``}
      ${search ? sql`and strpos(lower(concat_ws(' ',record_type,record_id,action,actor,reason,before_data::text,after_data::text)),${search})>0` : sql``}
    order by recorded_at desc, id desc limit 21 offset ${(page-1)*20}`);
  return NextResponse.json({ more: rows.length > 20, rows: rows.slice(0,20).map(row => ({
    ...row, canRestore: tab === "archive" && row.action === "Deleted" &&
      Boolean(restoreTable(String(row.record_type), row.before_data as Record<string, unknown>))
  })) }, { headers: { "Cache-Control": "private, no-store" } });
}

export async function POST(req: NextRequest) {
  const auth = await requireAdmin(req);
  if (auth.errorResponse) return auth.errorResponse;
  const body = await req.json().catch(() => null);
  const reason = typeof body?.reason === "string" ? body.reason.trim() : "";
  if (!Number.isSafeInteger(body?.id) || !reason || reason.length > 500) return invalid("Enter a restoration reason.");
  try {
    return await getTxDb().transaction(async tx => {
      const [event] = await tx.select().from(financialAuditLogs).where(eq(financialAuditLogs.id, body.id)).for("update");
      if (!event || event.action !== "Deleted") return invalid("This entry cannot be restored.",409);
      const data = event.beforeData as Record<string, unknown>;
      const table = restoreTable(event.recordType, data);
      if (!table || data.id !== event.recordId) return invalid("This entry requires manual review.",409);
      const target = sql.identifier(table);
      const newer = await tx.execute(sql`select id from financial_audit_logs where record_type=${event.recordType}
        and record_id=${event.recordId} and id>${event.id} limit 1`);
      const duplicate = await tx.execute(sql`select id from ${target} where id=${event.recordId} or
        ${table === "products" ? sql`sku=${data.sku}` : sql`phone=${data.phone}`} limit 1`);
      if (newer.rows.length || duplicate.rows.length) return invalid("A newer or matching record already exists.",409);
      await tx.execute(sql`insert into ${target} select * from jsonb_populate_record(null::${target}, ${JSON.stringify(data)}::jsonb)`);
      await tx.insert(financialAuditLogs).values({ recordId:event.recordId, recordType:event.recordType,
        action:"Restored", actor:auth.user.email, reason, beforeData:{}, afterData:data });
      return NextResponse.json({success:true});
    });
  } catch {
    return invalid("Could not restore this record. Check for conflicts or missing details.",409);
  }
}
