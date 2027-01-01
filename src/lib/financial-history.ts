import { headers } from 'next/headers';
import { sql } from 'drizzle-orm';
import { getTxDb } from '@/db';
import { financialAuditLogs } from '@/schema';
import type { ShopTx } from '@/lib/security/idempotency';

const sources = {
  Sale: ['orders', 'order_items', 'order_id'],
  Purchase: ['purchases', 'purchase_items', 'purchase_id'],
  Return: ['sale_returns', 'sale_return_items', 'return_id'],
  'Customer entry': ['customer_ledger_transactions'],
  'Supplier payment': ['vendor_ledger_transactions'],
  Customer: ['customers'],
  Supplier: ['vendors'],
  Product: ['products'],
  'Trade scheme': ['trade_schemes'],
  Staff: ['staff_accounts'],
  Bank: ['bank_accounts'],
  Courier: ['couriers'],
} as const;

type Source = keyof typeof sources;

async function capture(tx: ShopTx, kind: Source, key: string, before: boolean) {
  const [table, children, link] = sources[kind];
  const lookup = before && kind === 'Purchase' ? sql`id = ${key} OR invoice_number = ${key}` : sql`id = ${key}`;
  const { rows } = await tx.execute(sql`select * from ${sql.identifier(table)} where ${lookup} for update`);
  if (rows.length > 1) throw new Error('Ambiguous purchase reference. Select the bill by ID.');
  if (!rows.length) return null;
  const row = rows[0];
  const id = String(row.id);
  const details: Record<string, unknown> = { ...row };
  if (kind === 'Staff') delete details.password_hash;
  if (children && link) {
    details.items = (await tx.execute(sql`select * from ${sql.identifier(children)} where ${sql.identifier(link)} = ${id} order by id`)).rows;
  }
  if (kind === 'Purchase') {
    details.payments = (await tx.execute(sql`select * from vendor_ledger_transactions where purchase_id = ${id} order by id`)).rows;
  }
  if (['Sale', 'Purchase', 'Return', 'Customer entry', 'Supplier payment'].includes(kind)) {
    const linked = kind === 'Purchase'
      ? sql`reference_id in (select id from vendor_ledger_transactions where purchase_id = ${id})`
      : sql`reference_id = ${id}`;
    details.bank_entries = (await tx.execute(sql`select bank_account_id, voucher_number, inflow_amount, outflow_amount, transaction_date from bank_transactions where ${linked} order by id`)).rows;
  }
  return { id, details };
}

export async function financialChange<T>(kind: Source, key: string, actor: string, write: (tx: ShopTx) => Promise<T>) {
  const header = (await headers()).get('x-correction-reason');
  const reason = header ? decodeURIComponent(header).trim().slice(0, 500) : null;
  return getTxDb().transaction(async tx => {
    const before = await capture(tx, kind, key, true);
    const result = await write(tx);
    if (!before) return result;
    const after = await capture(tx, kind, before.id, false);
    if (JSON.stringify(before.details) === JSON.stringify(after?.details)) return result;
    if (!after && !reason) throw new Error("Deletion requires a reason.");
    const previous = before.details.order_status;
    const next = after?.details.order_status;
    const action = !after ? 'Deleted'
      : ['Staff','Bank','Courier'].includes(kind) && before.details.is_active !== after.details.is_active
        ? after.details.is_active ? 'Reactivated' : 'Deactivated'
      : ['Supplier','Trade scheme'].includes(kind) && before.details.status !== after.details.status
        ? after.details.status === 'Active' ? 'Reactivated' : 'Deactivated'
      : next === previous ? 'Edited'
      : next === 'Cancelled' ? 'Cancelled' : previous === 'Cancelled' ? 'Restored' : 'Edited';
    await tx.insert(financialAuditLogs).values({
      recordType: kind, recordId: before.id, actor, action, reason,
      beforeData: before.details, afterData: after?.details ?? null,
    });
    return result;
  });
}
