import crypto from 'node:crypto';
import { and, asc, eq, sql } from 'drizzle-orm';
import { bankAccounts, bankTransactions } from '@/schema';
import type { getTxDb } from '@/db';

type TxClient = Parameters<Parameters<ReturnType<typeof getTxDb>['transaction']>[0]>[0];

export class BankUnavailable extends Error {}

export interface RecordBankTxParams {
	bankAccountId: string;
	sourceType: 'POS Sale' | 'Cash Receiving' | 'Vendor Payout' | 'Customer Refund' | 'Manual Adjustment';
	referenceId?: string | null;
	voucherNumber?: string | null;
	partyName?: string | null;
	description: string;
	inflowAmount?: number;
	outflowAmount?: number;
	createdByUserId?: string;
	transactionDate?: Date;
}

/**
 * Atomically locks the target bank account, updates its currentBalance,
 * and appends a bank_transactions row with the updated running balance.
 */
export async function recordBankTransaction(tx: TxClient, params: RecordBankTxParams) {
	const inflow = Number((params.inflowAmount || 0).toFixed(2));
	const outflow = Number((params.outflowAmount || 0).toFixed(2));
	if (!Number.isFinite(inflow) || !Number.isFinite(outflow) || inflow < 0 || outflow < 0 || (inflow > 0) === (outflow > 0)) {
		throw new Error("A bank entry must have exactly one positive amount.");
	}

	const netDelta = Number((inflow - outflow).toFixed(2));

	await tx.execute(sql`SELECT id FROM bank_accounts WHERE id = ${params.bankAccountId} FOR UPDATE`);

	const updated = await tx
		.update(bankAccounts)
		.set({
			currentBalance: sql`${bankAccounts.currentBalance} + ${netDelta.toFixed(2)}::numeric`,
			updatedAt: new Date(),
		})
		.where(and(eq(bankAccounts.id, params.bankAccountId), eq(bankAccounts.isActive, true)))
		.returning({ currentBalance: bankAccounts.currentBalance });

	if (updated.length === 0) {
		throw new BankUnavailable("The selected bank is unavailable. Refresh and choose an active account.");
	}

	const postBalance = Number(updated[0].currentBalance ?? 0);
	const txId = `BTX-${crypto.randomUUID().slice(0, 12).toUpperCase()}`;

	await tx.insert(bankTransactions).values({
		id: txId,
		bankAccountId: params.bankAccountId,
		sourceType: params.sourceType,
		referenceId: params.referenceId || null,
		voucherNumber: params.voucherNumber || null,
		partyName: params.partyName || null,
		description: params.description,
		inflowAmount: inflow.toFixed(2),
		outflowAmount: outflow.toFixed(2),
		runningBalance: postBalance.toFixed(2),
		createdByUserId: params.createdByUserId || 'Admin',
		transactionDate: params.transactionDate || new Date(),
		createdAt: new Date(),
	});

	// Only a backdated posting changes later running totals. Preserve the account's starting balance.
	await tx.execute(sql`
		with later as (
			update bank_transactions b set running_balance = b.running_balance + ${netDelta.toFixed(2)}::numeric
			from bank_transactions n
			where n.id = ${txId} and b.bank_account_id = n.bank_account_id
			  and (b.transaction_date,b.created_at,b.id) > (n.transaction_date,n.created_at,n.id)
			returning b.inflow_amount - b.outflow_amount as movement
		)
		update bank_transactions set running_balance = running_balance - (select sum(movement) from later)
		where id = ${txId} and exists (select 1 from later)
	`);

	return { id: txId, runningBalance: postBalance };
}

export async function rebuildBankAccountBalance(tx: TxClient, bankAccountId: string): Promise<number> {
	await tx.execute(sql`SELECT id FROM bank_accounts WHERE id = ${bankAccountId} FOR UPDATE`);
	const remaining = await tx
		.select()
		.from(bankTransactions)
		.where(eq(bankTransactions.bankAccountId, bankAccountId))
		.orderBy(
			asc(bankTransactions.transactionDate),
			asc(bankTransactions.createdAt),
			asc(bankTransactions.id)
		);

	let running = 0;
	for (const row of remaining) {
		running = Number(
			(running + Number(row.inflowAmount || 0) - Number(row.outflowAmount || 0)).toFixed(2)
		);
		await tx
			.update(bankTransactions)
			.set({ runningBalance: running.toFixed(2) })
			.where(eq(bankTransactions.id, row.id));
	}

	await tx
		.update(bankAccounts)
		.set({
			currentBalance: running.toFixed(2),
			updatedAt: new Date(),
		})
		.where(eq(bankAccounts.id, bankAccountId));

	return running;
}

/**
 * Reverses any bank_transactions linked to a deleted reference (e.g. deleted POS order)
 * and recomputes the affected bank account's running balances.
 */
export async function reverseBankTransactionsByReference(tx: TxClient, referenceId: string) {
	const linked = await tx
		.select()
		.from(bankTransactions)
		.where(eq(bankTransactions.referenceId, referenceId));

	if (linked.length === 0) return;

	const affectedBankIds = Array.from(new Set(linked.map((r) => r.bankAccountId)));

	await tx.delete(bankTransactions).where(eq(bankTransactions.referenceId, referenceId));

	for (const bankId of affectedBankIds) {
		await rebuildBankAccountBalance(tx, bankId);
	}
}
