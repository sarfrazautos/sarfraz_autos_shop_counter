import { BankUnavailable } from "@/lib/bank-ledger";
import { createHash } from 'node:crypto';
import { NextRequest, NextResponse } from 'next/server';
import { and, eq, inArray, lt, sql } from 'drizzle-orm';
import { formatPktDateString } from '@/lib/date-utils';
import { db, getTxDb } from '@/db';
import { cashRegisterSessions, idempotencyKeys } from '@/schema';

export type ShopTx = Parameters<Parameters<ReturnType<typeof getTxDb>['transaction']>[0]>[0];

export class ClosedDay extends Error {
  response() {
    return NextResponse.json({ success: false, error: this.message }, { status: 409 });
  }
}

export async function checkOpenDays(tx: ShopTx, ...dates: Date[]) {
  await tx.execute(sql`select pg_advisory_xact_lock_shared(914027)`);
  const days = dates.map(formatPktDateString);
  const closed = await tx.query.cashRegisterSessions.findFirst({
    columns: { registerDate: true },
    where: and(eq(cashRegisterSessions.branchId, 'main'), eq(cashRegisterSessions.status, 'Closed'),
      inArray(cashRegisterSessions.registerDate, days))
  });
  if (closed) throw new ClosedDay('The register for ' + closed.registerDate + ' is closed. Reopen it before making changes.');
}

function digest(value: unknown) {
  return createHash('sha256').update(JSON.stringify(value)).digest('hex');
}

async function replay(source: typeof db | ShopTx, key: string, scope: string) {
  const saved = await source.query.idempotencyKeys.findFirst({ where: eq(idempotencyKeys.key, key) });
  if (!saved || saved.expiresAt.getTime() <= Date.now()) return null;
  if (saved.scope !== scope) return NextResponse.json({ success: false, error: 'This request was already used for a different entry.' }, { status: 409 });
  return NextResponse.json(saved.responseJson);
}

export async function previousSave(req: NextRequest, body: unknown, actor: string) {
  if (req.headers.get('x-shop-retry') !== '1') return null;
  const token = req.headers.get('idempotency-key')?.trim();
  if (!token || token.length > 128) return null;
  return replay(db, digest([actor, req.nextUrl.pathname, token]), digest(body));
}

class RejectedSave extends Error {
  constructor(readonly response: NextResponse) {
    super("Save rejected");
  }
}

export async function saveOnce(req: NextRequest, body: unknown, actor: string, dates: Date[],
  write: (tx: ShopTx) => Promise<NextResponse>, register = false) {
  const token = req.headers.get('idempotency-key')?.trim();
  if (!token || token.length > 128) {
    return NextResponse.json({ success: false, error: 'Refresh the page before saving.' }, { status: 400 });
  }
  const key = digest([actor, req.nextUrl.pathname, token]);
  const scope = digest(body);
  try {
    return await getTxDb().transaction(async tx => {
      await tx.execute(sql`select pg_advisory_xact_lock(hashtextextended(${key}, 0))`);
      const cached = await replay(tx, key, scope);
      if (cached) return cached;
      if (register) await tx.execute(sql`select pg_advisory_xact_lock(914027)`);
      else if (dates.length) await checkOpenDays(tx, ...dates);
      const response = await write(tx);
      if (!response.ok) throw new RejectedSave(response);
      const record = { key, scope, responseJson: await response.clone().json(), expiresAt: new Date(Date.now() + 86400000) };
      await tx.insert(idempotencyKeys).values(record).onConflictDoUpdate({ target: idempotencyKeys.key, set: record });
      if (key.startsWith('00')) await tx.delete(idempotencyKeys).where(lt(idempotencyKeys.expiresAt, new Date()));
      return response;
    });
  } catch (error) {
    if (error instanceof BankUnavailable) return NextResponse.json({ success: false, error: error.message }, { status: 409 });
    if (error instanceof RejectedSave) return error.response;
    if (error instanceof ClosedDay) return error.response();
    throw error;
  }
}
