import { asc, eq, sql } from 'drizzle-orm';
import { customers, customerLedgerTransactions } from '@/schema';
import type { getTxDb } from '@/db';

type TxClient = Parameters<Parameters<ReturnType<typeof getTxDb>['transaction']>[0]>[0];

// The caller holds the customer lock and has applied this entry's delta to the account.
export async function positionNewEntry(tx: TxClient, id: string) {
	await tx.execute(sql`
		with later as (
			select b.id, b.debit_amount - b.credit_amount movement, n.debit_amount - n.credit_amount delta
			from customer_ledger_transactions b join customer_ledger_transactions n on b.customer_id = n.customer_id
			where n.id = ${id} and b.transaction_type <> 'Opening Balance'
			  and (b.transaction_date,b.id) > (n.transaction_date,n.id)
		), deltas as (
			select id, delta from later where delta <> 0
			union all select ${id}::varchar, -sum(movement) from later having sum(movement) <> 0
		)
		update customer_ledger_transactions b set running_balance = b.running_balance + d.delta
		from deltas d where b.id = d.id
	`);
}

function roundMoney(val: number): number {
	return Math.round((val + Number.EPSILON) * 100) / 100;
}

/**
 * Rebuilds chronological runningBalance across all customer_ledger_transactions
 * for a customer and syncs customers.currentBalance.
 * Ensures 'Opening Balance' rows always anchor at the start even if later entries
 * are backdated before customer.createdAt.
 */
export async function rebuildCustomerLedgerBalances(
	tx: TxClient,
	customerId: string
): Promise<number> {
	if (!customerId || customerId === 'walkin') {
		return 0;
	}

	await tx.execute(sql`SELECT id FROM customers WHERE id = ${customerId} FOR UPDATE`);

	const rows = await tx.query.customerLedgerTransactions.findMany({
		where: eq(customerLedgerTransactions.customerId, customerId),
		orderBy: [asc(customerLedgerTransactions.transactionDate), asc(customerLedgerTransactions.id)],
	});

	rows.sort((a, b) => {
		const aOpen = a.transactionType === 'Opening Balance' ? 0 : 1;
		const bOpen = b.transactionType === 'Opening Balance' ? 0 : 1;
		if (aOpen !== bOpen) return aOpen - bOpen;
		const tA = new Date(a.transactionDate).getTime();
		const tB = new Date(b.transactionDate).getTime();
		if (tA !== tB) return tA - tB;
		return a.id.localeCompare(b.id);
	});

	let running = 0;
	let lastPaymentDate: Date | null = null;
	for (const row of rows) {
		const debit = Number(row.debitAmount || 0);
		const credit = Number(row.creditAmount || 0);
		running = roundMoney(running + debit - credit);

		if (credit > 0 && row.transactionType !== 'Return Adjustment') {
			const txDate = new Date(row.transactionDate);
			if (!lastPaymentDate || txDate > lastPaymentDate) {
				lastPaymentDate = txDate;
			}
		}

		if (roundMoney(Number(row.runningBalance || 0)) !== running) {
			await tx
				.update(customerLedgerTransactions)
				.set({ runningBalance: running.toFixed(2) })
				.where(eq(customerLedgerTransactions.id, row.id));
		}
	}

	await tx
		.update(customers)
		.set({ currentBalance: running.toFixed(2), lastPaymentDate })
		.where(eq(customers.id, customerId));

	return running;
}
