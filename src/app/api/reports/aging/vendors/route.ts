import { requireAdmin } from '@/lib/session';
import { NextRequest, NextResponse } from 'next/server';
import { db } from '@/db';
import { vendors, vendorLedgerTransactions } from '@/schema';
import { sql, and, gt, asc, inArray } from 'drizzle-orm';
import { computeFifoAgingBuckets, type AgingLedgerEntry } from '@/lib/aging-utils';

export async function GET(req: NextRequest) {
	try {
		const authCheck = await requireAdmin(req);
		if (authCheck.errorResponse) return authCheck.errorResponse;

		const { searchParams } = new URL(req.url);
		const page = Math.max(1, parseInt(searchParams.get('page') || '1', 10) || 1);
		const pageSize = 12;

		const search = searchParams.get('search')?.trim();
		const minDays = searchParams.get('minDays');

		const conditions = [gt(vendors.currentBalance, '0')];

		if (search) {
			conditions.push(
				sql`(${vendors.name} ILIKE ${`%${search}%`} OR ${vendors.city} ILIKE ${`%${search}%`} OR ${vendors.phone} ILIKE ${`%${search}%`})`
			);
		}

		const allMatching = await db
			.select({
				id: vendors.id,
				vendorName: vendors.name,
				phone: vendors.phone,
				city: vendors.city,
				currentBalance: vendors.currentBalance,
				createdAt: vendors.createdAt,
			})
			.from(vendors)
			.where(and(...conditions));

		const vendorIds = allMatching.map((v) => v.id);
		const ledgerByVendor = new Map<string, AgingLedgerEntry[]>();
		const lastPaymentByVendor = new Map<string, Date>();

		if (vendorIds.length > 0) {
			const ledgerRows = await db
				.select({
					vendorId: vendorLedgerTransactions.vendorId,
					transactionType: vendorLedgerTransactions.transactionType,
					amount: vendorLedgerTransactions.amount,
					transactionDate: vendorLedgerTransactions.transactionDate,
				})
				.from(vendorLedgerTransactions)
				.where(inArray(vendorLedgerTransactions.vendorId, vendorIds))
				.orderBy(asc(vendorLedgerTransactions.transactionDate));

			for (const row of ledgerRows) {
				const amount = Math.abs(Number(row.amount) || 0);
				const txDate = new Date(row.transactionDate);
				const isDebit =
					row.transactionType === 'OPENING' ||
					row.transactionType === 'BILL' ||
					row.transactionType === 'DEBIT_NOTE';

				if (!isDebit && row.transactionType === 'PAYMENT') {
					const prev = lastPaymentByVendor.get(row.vendorId);
					if (!prev || txDate.getTime() > prev.getTime()) {
						lastPaymentByVendor.set(row.vendorId, txDate);
					}
				}

				const list = ledgerByVendor.get(row.vendorId) ?? [];
				list.push({
					debit: isDebit ? amount : 0,
					credit: !isDebit ? amount : 0,
					date: txDate,
				});
				ledgerByVendor.set(row.vendorId, list);
			}
		}

		const nowMs = Date.now();

		const calculatedRows = allMatching.map((v) => {
			const balance = Number(v.currentBalance);
			const buckets = computeFifoAgingBuckets(
				balance,
				ledgerByVendor.get(v.id) ?? [],
				new Date(v.createdAt),
				nowMs
			);
			const lastPayDate = lastPaymentByVendor.get(v.id);
			const lastPaymentDate = lastPayDate
				? lastPayDate.toLocaleDateString('en-GB', {
						day: '2-digit',
						month: 'short',
						year: 'numeric',
				  })
				: 'Never';

			return {
				id: v.id,
				vendorName: v.vendorName,
				phone: v.phone || '',
				city: v.city || '',
				totalBalance: balance,
				bucket0To7: buckets.bucket0To7,
				bucket8To15: buckets.bucket8To15,
				bucket16To22: buckets.bucket16To22,
				bucket23To28: buckets.bucket23To28,
				bucketAbove28: buckets.bucketAbove28,
				lastPaymentDate,
				unpaidBillsCount: buckets.unpaidCount,
			};
		});

		const filteredRows = calculatedRows
			.filter((row) => {
				if (row.totalBalance <= 0.009) return false;
				if (minDays === '7+') {
					return row.bucket8To15 > 0 || row.bucket16To22 > 0 || row.bucket23To28 > 0 || row.bucketAbove28 > 0;
				}
				if (minDays === '15+') {
					return row.bucket16To22 > 0 || row.bucket23To28 > 0 || row.bucketAbove28 > 0;
				}
				if (minDays === '22+') {
					return row.bucket23To28 > 0 || row.bucketAbove28 > 0;
				}
				if (minDays === '28+') {
					return row.bucketAbove28 > 0;
				}
				return true;
			})
			.sort((a, b) => {
				if (b.totalBalance !== a.totalBalance) return b.totalBalance - a.totalBalance;
				if (b.bucketAbove28 !== a.bucketAbove28) return b.bucketAbove28 - a.bucketAbove28;
				return a.vendorName.localeCompare(b.vendorName);
			});

		const totals = {
			totalPayables: filteredRows.reduce((sum, r) => sum + r.totalBalance, 0),
			total0To7: filteredRows.reduce((sum, r) => sum + r.bucket0To7, 0),
			total8To15: filteredRows.reduce((sum, r) => sum + r.bucket8To15, 0),
			total16To22: filteredRows.reduce((sum, r) => sum + r.bucket16To22, 0),
			total23To28: filteredRows.reduce((sum, r) => sum + r.bucket23To28, 0),
			totalAbove28: filteredRows.reduce((sum, r) => sum + r.bucketAbove28, 0),
			totalOverdue: filteredRows.reduce(
				(sum, r) => sum + r.bucket8To15 + r.bucket16To22 + r.bucket23To28 + r.bucketAbove28,
				0
			),
		};

		const totalCount = filteredRows.length;
		const totalPages = Math.ceil(totalCount / pageSize);
		const safePage = totalPages > 0 ? Math.min(page, totalPages) : 1;
		const safeOffset = (safePage - 1) * pageSize;
		const paginatedRows = filteredRows.slice(safeOffset, safeOffset + pageSize);

		return NextResponse.json({
			success: true,
			data: paginatedRows,
			summary: totals,
			pagination: {
				page: safePage,
				pageSize,
				totalCount,
				totalPages,
				hasNextPage: safePage < totalPages,
				hasPrevPage: safePage > 1,
			},
		});
	} catch (error) {
		console.error('GET /api/reports/aging/vendors error:', error);
		return NextResponse.json(
			{ success: false, error: 'Failed to generate vendor aging report' },
			{ status: 500 }
		);
	}
}
