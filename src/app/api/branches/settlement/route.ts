import crypto from 'node:crypto';
import { NextRequest, NextResponse } from 'next/server';
import { z } from 'zod';
import { and, asc, eq, or } from 'drizzle-orm';
import { db, getTxDb } from '@/db';
import { branches, branchSettlementTransactions } from '@/schema';
import { requireAdmin } from '@/lib/session';
import { parseBackDateInput } from '@/lib/date-utils';
import { recordBankTransaction } from '@/lib/bank-ledger';

const recordBranchPaymentSchema = z
	.object({
		payerBranchId: z.string().trim().min(1, 'Paying branch is required').max(50),
		receiverBranchId: z.string().trim().min(1, 'Receiving branch is required').max(50),
		amount: z.coerce
			.number()
			.finite()
			.positive('Payment amount must be greater than zero')
			.max(100_000_000),
		paymentMode: z.enum(['Cash', 'Bank Transfer', 'Cheque']).default('Cash'),
		bankAccountId: z.string().trim().max(50).nullable().optional(),
		referenceNumber: z.string().trim().max(100).nullable().optional(),
		notes: z.string().trim().max(500).nullable().optional(),
		transactionDate: z.string().trim().max(30).nullable().optional(),
	})
	.refine((d) => d.payerBranchId !== d.receiverBranchId, 'Paying and receiving branches must be different');

export async function GET(req: NextRequest) {
	try {
		const authCheck = await requireAdmin(req);
		if (authCheck.errorResponse) return authCheck.errorResponse;

		const { searchParams } = new URL(req.url);
		const allBranches = await db.select().from(branches);
		if (allBranches.length < 2) {
			return NextResponse.json({
				success: true,
				branches: allBranches,
				summary: null,
				transactions: [],
			});
		}

		const branchId = searchParams.get('branchId') || allBranches[0].id;
		const counterpartyId =
			searchParams.get('counterpartyId') ||
			allBranches.find((b) => b.id !== branchId)?.id ||
			allBranches[1].id;

		const monthParam = searchParams.get('month')?.trim(); // YYYY-MM
		const fromDateParam = searchParams.get('fromDate')?.trim(); // YYYY-MM-DD
		const toDateParam = searchParams.get('toDate')?.trim(); // YYYY-MM-DD

		let rangeStart: Date | null = null;
		let rangeEnd: Date | null = null;

		if (monthParam && /^\d{4}-\d{2}$/.test(monthParam)) {
			const [y, m] = monthParam.split('-').map(Number);
			rangeStart = new Date(`${monthParam}-01T00:00:00+05:00`);
			const lastDay = new Date(Date.UTC(y, m, 0)).getUTCDate();
			rangeEnd = new Date(`${monthParam}-${String(lastDay).padStart(2, '0')}T23:59:59+05:00`);
		} else {
			if (fromDateParam && /^\d{4}-\d{2}-\d{2}$/.test(fromDateParam)) {
				rangeStart = new Date(`${fromDateParam}T00:00:00+05:00`);
			}
			if (toDateParam && /^\d{4}-\d{2}-\d{2}$/.test(toDateParam)) {
				rangeEnd = new Date(`${toDateParam}T23:59:59+05:00`);
			}
		}

		const allRows = await db.query.branchSettlementTransactions.findMany({
			where: or(
				and(
					eq(branchSettlementTransactions.fromBranchId, branchId),
					eq(branchSettlementTransactions.toBranchId, counterpartyId)
				),
				and(
					eq(branchSettlementTransactions.fromBranchId, counterpartyId),
					eq(branchSettlementTransactions.toBranchId, branchId)
				)
			),
			orderBy: [asc(branchSettlementTransactions.transactionDate), asc(branchSettlementTransactions.id)],
		});

		const branchMap = new Map(allBranches.map((b) => [b.id, b]));
		const myBranch = branchMap.get(branchId);
		const otherBranch = branchMap.get(counterpartyId);

		let overallNetBalance = 0; // + = Receivable by branchId, - = Payable by branchId
		let periodGoodsSent = 0;
		let periodGoodsReceived = 0;
		let periodPaymentsReceived = 0;
		let periodPaymentsPaid = 0;

		const formattedAll = allRows.map((row) => {
			const amt = Number(row.amount || 0);
			const isOutwardTransfer =
				row.transactionType === 'TRANSFER' && row.fromBranchId === branchId;
			const isInwardTransfer =
				row.transactionType === 'TRANSFER' && row.toBranchId === branchId;
			const isPaymentReceived =
				row.transactionType === 'PAYMENT' && row.toBranchId === branchId;
			const isPaymentPaid =
				row.transactionType === 'PAYMENT' && row.fromBranchId === branchId;

			// Update running net balance from branchId's perspective
			let delta = 0;
			let directionLabel = '';
			if (isOutwardTransfer) {
				delta = amt;
				directionLabel = 'Goods Sent (Receivable +)';
			} else if (isInwardTransfer) {
				delta = -amt;
				directionLabel = 'Goods Received (Payable +)';
			} else if (isPaymentReceived) {
				delta = -amt;
				directionLabel = 'Payment Received (-)';
			} else if (isPaymentPaid) {
				delta = amt;
				directionLabel = 'Payment Paid (-)';
			}

			overallNetBalance = Number((overallNetBalance + delta).toFixed(2));

			const txTime = row.transactionDate.getTime();
			const inRange =
				(!rangeStart || txTime >= rangeStart.getTime()) &&
				(!rangeEnd || txTime <= rangeEnd.getTime());

			if (inRange) {
				if (isOutwardTransfer) periodGoodsSent = Number((periodGoodsSent + amt).toFixed(2));
				if (isInwardTransfer) periodGoodsReceived = Number((periodGoodsReceived + amt).toFixed(2));
				if (isPaymentReceived) periodPaymentsReceived = Number((periodPaymentsReceived + amt).toFixed(2));
				if (isPaymentPaid) periodPaymentsPaid = Number((periodPaymentsPaid + amt).toFixed(2));
			}

			return {
				id: row.id,
				transferId: row.transferId,
				fromBranchId: row.fromBranchId,
				fromBranchName: branchMap.get(row.fromBranchId)?.shortName || row.fromBranchId,
				toBranchId: row.toBranchId,
				toBranchName: branchMap.get(row.toBranchId)?.shortName || row.toBranchId,
				transactionType: row.transactionType,
				directionLabel,
				amount: amt,
				delta,
				runningBalance: overallNetBalance,
				paymentMode: row.paymentMode,
				referenceNumber: row.referenceNumber,
				notes: row.notes,
				transactionDate: row.transactionDate.toISOString(),
				createdByUserId: row.createdByUserId,
				inRange,
			};
		});

		const periodRows = formattedAll.filter((r) => r.inRange).reverse();
		const totalTransferVolume = Number((periodGoodsSent + periodGoodsReceived).toFixed(2));
		const periodNetGoods = Number((periodGoodsSent - periodGoodsReceived).toFixed(2));
		const periodNetRemaining = Number(
			(periodNetGoods - periodPaymentsReceived + periodPaymentsPaid).toFixed(2)
		);

		return NextResponse.json({
			success: true,
			branches: allBranches,
			myBranch,
			otherBranch,
			summary: {
				goodsSentValue: periodGoodsSent,
				goodsReceivedValue: periodGoodsReceived,
				totalTransferVolume,
				netGoodsBalance: periodNetGoods,
				paymentsReceived: periodPaymentsReceived,
				paymentsPaid: periodPaymentsPaid,
				periodNetRemaining,
				overallNetBalance,
			},
			transactions: periodRows,
		});
	} catch (error) {
		console.error('GET /api/branches/settlement error:', error);
		return NextResponse.json(
			{ success: false, error: 'Failed to load branch settlement report' },
			{ status: 500 }
		);
	}
}

export async function POST(req: NextRequest) {
	try {
		const authCheck = await requireAdmin(req);
		if (authCheck.errorResponse) return authCheck.errorResponse;

		const body = await req.json();
		const parsed = recordBranchPaymentSchema.safeParse(body);
		if (!parsed.success) {
			const firstIssue = parsed.error.issues[0];
			return NextResponse.json(
				{ success: false, error: firstIssue?.message || 'Invalid settlement payment payload' },
				{ status: 400 }
			);
		}

		const {
			payerBranchId,
			receiverBranchId,
			amount,
			paymentMode,
			bankAccountId,
			referenceNumber,
			notes,
			transactionDate,
		} = parsed.data;

		const [payerBranch, receiverBranch] = await Promise.all([
			db.query.branches.findFirst({ where: eq(branches.id, payerBranchId) }),
			db.query.branches.findFirst({ where: eq(branches.id, receiverBranchId) }),
		]);

		if (!payerBranch || !receiverBranch) {
			return NextResponse.json(
				{ success: false, error: 'Selected paying or receiving branch does not exist' },
				{ status: 404 }
			);
		}

		const effectiveDate = parseBackDateInput(transactionDate);
		const cleanAmount = Number(amount.toFixed(2));
		const id = `BST-PAY-${crypto.randomUUID().slice(0, 10).toUpperCase()}`;

		const inserted = await getTxDb().transaction(async (tx) => {
			const [row] = await tx
				.insert(branchSettlementTransactions)
				.values({
					id,
					fromBranchId: payerBranchId,
					toBranchId: receiverBranchId,
					transferId: null,
					transactionType: 'PAYMENT',
					amount: cleanAmount.toFixed(2),
					paymentMode,
					referenceNumber: referenceNumber?.trim() || null,
					notes:
						notes?.trim() ||
						`Settlement payment: ${payerBranch.shortName} -> ${receiverBranch.shortName} via ${paymentMode}`,
					transactionDate: effectiveDate,
					createdByUserId: authCheck.user.email,
					createdAt: new Date(),
				})
				.returning();

			if (paymentMode === 'Bank Transfer' && bankAccountId) {
				await recordBankTransaction(tx, {
					bankAccountId,
					sourceType: 'Manual Adjustment',
					referenceId: id,
					voucherNumber: referenceNumber?.trim() || id,
					partyName: `${payerBranch.shortName} -> ${receiverBranch.shortName}`,
					description: `Branch Settlement (${payerBranch.shortName} -> ${receiverBranch.shortName})`,
					inflowAmount: 0,
					outflowAmount: cleanAmount,
					createdByUserId: authCheck.user.email,
					transactionDate: effectiveDate,
				});
			}

			return row;
		});

		return NextResponse.json({
			success: true,
			data: {
				id: inserted.id,
				amount: cleanAmount,
				transactionDate: inserted.transactionDate.toISOString(),
			},
			message: `Recorded Rs. ${cleanAmount.toLocaleString()} settlement payment from ${payerBranch.shortName} to ${receiverBranch.shortName}.`,
		});
	} catch (error) {
		console.error('POST /api/branches/settlement error:', error);
		return NextResponse.json(
			{ success: false, error: 'Failed to record branch settlement payment' },
			{ status: 500 }
		);
	}
}
