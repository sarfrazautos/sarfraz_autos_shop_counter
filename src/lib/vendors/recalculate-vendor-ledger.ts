import { asc, eq } from 'drizzle-orm';
import { vendorLedgerTransactions, vendors } from '@/schema';

// eslint-disable-next-line @typescript-eslint/no-explicit-any
type DbLike = { select: (...args: any[]) => any; update: (...args: any[]) => any };

function roundMoney(n: number): number {
  return Number(n.toFixed(2));
}

function isReductionType(transactionType: string): boolean {
  return transactionType === 'PAYMENT' || transactionType === 'CREDIT_NOTE';
}

export function sortVendorTransactionsChronologically<
  T extends {
    id: string;
    transactionDate: Date;
    transactionType: string;
    createdAt?: Date | null;
  },
>(rows: T[]): T[] {
  return [...rows].sort((a, b) => {
    const tDiff = new Date(a.transactionDate).getTime() - new Date(b.transactionDate).getTime();
    if (tDiff !== 0) return tDiff;

    // On the exact same timestamp (e.g. Purchase Bill + Immediate Payment), BILL comes before PAYMENT
    const aRed = isReductionType(a.transactionType) ? 1 : 0;
    const bRed = isReductionType(b.transactionType) ? 1 : 0;
    if (aRed !== bRed) return aRed - bRed;

    const cDiff =
      (a.createdAt ? new Date(a.createdAt).getTime() : 0) -
      (b.createdAt ? new Date(b.createdAt).getTime() : 0);
    if (cDiff !== 0) return cDiff;

    return a.id.localeCompare(b.id);
  });
}

export async function rebuildVendorLedgerBalances(
  txOrDb: DbLike,
  vendorId: string
): Promise<number> {
  if ('execute' in txOrDb && typeof (txOrDb as { execute?: unknown }).execute === 'function') {
    const { sql } = await import('drizzle-orm');
    await (txOrDb as { execute: (q: unknown) => Promise<unknown> }).execute(
      sql`SELECT id FROM vendors WHERE id = ${vendorId} FOR UPDATE`
    );
  }
  const [vendorRow] = await txOrDb
    .select({
      id: vendors.id,
      openingBalance: vendors.openingBalance,
    })
    .from(vendors)
    .where(eq(vendors.id, vendorId))
    .limit(1);

  if (!vendorRow) return 0;

  const rawRows: {
    id: string;
    transactionType: string;
    amount: string | null;
    balanceAfter: string | null;
    transactionDate: Date;
    createdAt: Date | null;
  }[] = await txOrDb
    .select({
      id: vendorLedgerTransactions.id,
      transactionType: vendorLedgerTransactions.transactionType,
      amount: vendorLedgerTransactions.amount,
      balanceAfter: vendorLedgerTransactions.balanceAfter,
      transactionDate: vendorLedgerTransactions.transactionDate,
      createdAt: vendorLedgerTransactions.createdAt,
    })
    .from(vendorLedgerTransactions)
    .where(eq(vendorLedgerTransactions.vendorId, vendorId))
    .orderBy(asc(vendorLedgerTransactions.transactionDate), asc(vendorLedgerTransactions.createdAt));

  const ordered = sortVendorTransactionsChronologically(rawRows);
  let running = roundMoney(Number(vendorRow.openingBalance || 0));

  for (const row of ordered) {
    const amt = roundMoney(Number(row.amount || 0));
    running = isReductionType(row.transactionType)
      ? roundMoney(running - amt)
      : roundMoney(running + amt);

    if (roundMoney(Number(row.balanceAfter || 0)) !== running) {
      await txOrDb
        .update(vendorLedgerTransactions)
        .set({ balanceAfter: running.toFixed(2) })
        .where(eq(vendorLedgerTransactions.id, row.id));
    }
  }

  await txOrDb
    .update(vendors)
    .set({ currentBalance: running.toFixed(2) })
    .where(eq(vendors.id, vendorId));

  return running;
}
