import { claimPayment, paymentKeys, PaymentConflict } from "@/lib/payment-claims";
import { amountIssue, bankReferenceIssue, reasonIssue } from "@/lib/payment-checks";
import { previousSave, saveOnce } from '@/lib/security/idempotency';
import { NextRequest, NextResponse } from 'next/server';
import { z } from 'zod';
import { and, desc, eq, gte, lte } from 'drizzle-orm';
import { db } from '@/db';
import { bankAccounts, bankTransactions } from '@/schema';
import { requireMasterAdmin, requirePermission } from '@/lib/session';
import { parseBackDateInput } from '@/lib/date-utils';
import { recordBankTransaction } from '@/lib/bank-ledger';

const manualBankTxSchema = z.object({
	entryType: z.enum(['Deposit', 'Withdrawal']),
	amount: z.coerce.number().finite().positive('Amount must be greater than 0').max(100_000_000),
	referenceNumber: z.string().trim().min(1, "Enter a bank reference.").max(100),
	partyName: z.string().trim().max(200).optional(),
	description: z.string().trim().min(2, 'Description is required').max(500),
	transactionDate: z.string().trim().max(30).nullable().optional(),
});

export async function GET(
	req: NextRequest,
	{ params }: { params: Promise<{ id: string }> }
) {
	try {
		const authCheck = await requirePermission(req, ['counter', 'orders']);
		if (authCheck.errorResponse) return authCheck.errorResponse;

		const { id: bankAccountId } = await params;
		const { searchParams } = new URL(req.url);
		const fromDate = searchParams.get('fromDate')?.trim();
		const toDate = searchParams.get('toDate')?.trim();
		const search = searchParams.get('search')?.trim().toLowerCase();

		const account = await db.query.bankAccounts.findFirst({
			where: eq(bankAccounts.id, bankAccountId),
		});

		if (!account) {
			return NextResponse.json({ success: false, error: 'Bank account not found' }, { status: 404 });
		}

		const conditions = [eq(bankTransactions.bankAccountId, bankAccountId)];
		if (fromDate) {
			const start = new Date(`${fromDate}T00:00:00.000+05:00`);
			if (!Number.isNaN(start.getTime())) {
				conditions.push(gte(bankTransactions.transactionDate, start));
			}
		}
		if (toDate) {
			const end = new Date(`${toDate}T23:59:59.999+05:00`);
			if (!Number.isNaN(end.getTime())) {
				conditions.push(lte(bankTransactions.transactionDate, end));
			}
		}

		const rows = await db
			.select()
			.from(bankTransactions)
			.where(and(...conditions))
			.orderBy(desc(bankTransactions.transactionDate), desc(bankTransactions.createdAt))
			.limit(300);

		const filtered = search
			? rows.filter(
					(r) =>
						r.description.toLowerCase().includes(search) ||
						(r.voucherNumber || '').toLowerCase().includes(search) ||
						(r.partyName || '').toLowerCase().includes(search) ||
						r.sourceType.toLowerCase().includes(search)
				)
			: rows;

		const summary = filtered.reduce(
			(acc, row) => {
				acc.totalInflow = Number((acc.totalInflow + Number(row.inflowAmount || 0)).toFixed(2));
				acc.totalOutflow = Number((acc.totalOutflow + Number(row.outflowAmount || 0)).toFixed(2));
				return acc;
			},
			{
				totalInflow: 0,
				totalOutflow: 0,
				currentBalance: Number(account.currentBalance || 0),
			}
		);

		return NextResponse.json({
			success: true,
			account: {
				id: account.id,
				bankName: account.bankName,
				accountTitle: account.accountTitle,
				accountNumber: account.accountNumber,
				currentBalance: Number(account.currentBalance || 0),
			},
			summary,
			data: filtered.map((r) => ({
				id: r.id,
				sourceType: r.sourceType,
				referenceId: r.referenceId,
				voucherNumber: r.voucherNumber,
				partyName: r.partyName,
				description: r.description,
				inflowAmount: Number(r.inflowAmount || 0),
				outflowAmount: Number(r.outflowAmount || 0),
				runningBalance: Number(r.runningBalance || 0),
				createdByUserId: r.createdByUserId,
				transactionDate: r.transactionDate.toISOString(),
			})),
		});
	} catch (error) {
		console.error('GET /api/bank-accounts/[id]/ledger error:', error);
		return NextResponse.json(
			{ success: false, error: 'Failed to load bank ledger' },
			{ status: 500 }
		);
	}
}

export async function POST(
	req: NextRequest,
	{ params }: { params: Promise<{ id: string }> }
) {
	try {
		const authCheck = await requireMasterAdmin(req);
		if (authCheck.errorResponse) return authCheck.errorResponse;

		const { id: bankAccountId } = await params;
		const body = await req.json();
		const saved = await previousSave(req, body, authCheck.user.email);
		if (saved) return saved;
		const parsed = manualBankTxSchema.safeParse(body);
		if (!parsed.success) {
			return NextResponse.json(
				{ success: false, error: parsed.error.issues[0]?.message || 'Invalid bank entry payload' },
				{ status: 400 }
			);
		}

		const account = await db.query.bankAccounts.findFirst({
			where: eq(bankAccounts.id, bankAccountId),
		});
		if (!account) {
			return NextResponse.json({ success: false, error: 'Bank account not found' }, { status: 404 });
		}

		const { entryType, amount, partyName, description, transactionDate, referenceNumber } = parsed.data;
		const effectiveDate = parseBackDateInput(transactionDate);
		const issue = amountIssue(amount) || reasonIssue(description) || bankReferenceIssue(referenceNumber);
		if (issue) return NextResponse.json({ success: false, error: issue }, { status: 400 });
		const voucherNumber = `BNK-${crypto.randomUUID()}`;
		const keys = await paymentKeys(null, bankAccountId, referenceNumber);

		return await saveOnce(req, body, authCheck.user.email, [effectiveDate], async (tx) => {
			await claimPayment(tx, voucherNumber, keys);
			const result = await recordBankTransaction(tx, {
				referenceId: voucherNumber,
				bankAccountId,
				sourceType: 'Manual Adjustment',
				voucherNumber,
				partyName: partyName || account.accountTitle,
				description: `${entryType}: ${description} [Ref ${referenceNumber}]`,
				inflowAmount: entryType === 'Deposit' ? amount : 0,
				outflowAmount: entryType === 'Withdrawal' ? amount : 0,
				createdByUserId: authCheck.user.email,
				transactionDate: effectiveDate,
			});

			return NextResponse.json({
				success: true,
				data: {
					id: result?.id,
					voucherNumber,
					newBalance: result?.runningBalance ?? Number(account.currentBalance || 0),
				},
				message: `Bank ${entryType.toLowerCase()} of Rs. ${amount.toLocaleString()} recorded.`,
			});
		});
	} catch (error) {
		if (error instanceof PaymentConflict) return NextResponse.json({ success: false, error: error.message }, { status: 409 });
		console.error('POST /api/bank-accounts/[id]/ledger error:', error);
		return NextResponse.json(
			{ success: false, error: 'Failed to record bank entry' },
			{ status: 500 }
		);
	}
}
