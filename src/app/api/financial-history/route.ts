import { NextRequest, NextResponse } from 'next/server';
import { and, desc, eq, gte, lt } from 'drizzle-orm';
import { requireAdmin } from '@/lib/session';
import { db } from '@/db';
import { closingHistory, financialAuditLogs } from '@/schema';
import { isValidCalendarDateString, pktStartOfDay } from '@/lib/date-utils';

export async function GET(req: NextRequest) {
  const auth = await requireAdmin(req);
  if (auth.errorResponse) return auth.errorResponse;
  const params = req.nextUrl.searchParams;
  const date = params.get('date') || '';
  const page = Number(params.get('page') || 1);
  if (!isValidCalendarDateString(date) || !Number.isSafeInteger(page) || page < 1 || page > 100000)
    return NextResponse.json({ error: 'Choose a valid day and page.' }, { status: 400 });
  const start = pktStartOfDay(date);
  const end = new Date(start.getTime() + 86400000);
  const limit = 10;
  const offset = (page - 1) * limit;
  const rows = params.get('view') === 'corrections'
    ? await db.query.financialAuditLogs.findMany({
        where: and(gte(financialAuditLogs.recordedAt, start), lt(financialAuditLogs.recordedAt, end)),
        orderBy: [desc(financialAuditLogs.recordedAt), desc(financialAuditLogs.id)], limit: limit + 1, offset,
      })
    : await db.query.closingHistory.findMany({
        where: eq(closingHistory.registerDate, date), orderBy: [desc(closingHistory.id)], limit: limit + 1, offset,
      });
  return NextResponse.json({ rows: rows.slice(0, limit), more: rows.length > limit },
    { headers: { 'Cache-Control': 'private, no-store' } });
}
