import { NextRequest, NextResponse } from 'next/server';
import { z } from 'zod';
import { and, desc, eq, gte, inArray, lte } from 'drizzle-orm';
import { db } from '@/db';
import { claimItems } from '@/schema';
import { requirePermission } from '@/lib/session';

const updateClaimsSchema = z.object({
	ids: z.array(z.string().trim().min(1).max(100)).min(1).max(200),
	status: z.enum(['Pending', 'Sent to Company']),
	companyNote: z.string().trim().max(500).nullable().optional(),
});

export async function GET(req: NextRequest) {
	try {
		const authCheck = await requirePermission(req, 'sale-returns');
		if (authCheck.errorResponse) return authCheck.errorResponse;

		const { searchParams } = new URL(req.url);
		const status = searchParams.get('status')?.trim();
		const fromDate = searchParams.get('fromDate')?.trim();
		const toDate = searchParams.get('toDate')?.trim();
		const search = searchParams.get('search')?.trim().toLowerCase();
		const requestedBranchId = searchParams.get('branchId');
		const branchId =
			authCheck.user.userType === 'staff' ? authCheck.user.branchId : requestedBranchId;

		const conditions = [];
		if (branchId && branchId !== 'all') {
			conditions.push(eq(claimItems.branchId, branchId));
		}
		if (status && status !== 'all') {
			conditions.push(eq(claimItems.status, status));
		}
		if (fromDate) {
			const start = new Date(`${fromDate}T00:00:00.000+05:00`);
			if (!Number.isNaN(start.getTime())) {
				conditions.push(gte(claimItems.claimDate, start));
			}
		}
		if (toDate) {
			const end = new Date(`${toDate}T23:59:59.999+05:00`);
			if (!Number.isNaN(end.getTime())) {
				conditions.push(lte(claimItems.claimDate, end));
			}
		}

		const rows = await db.query.claimItems.findMany({
			where: conditions.length > 0 ? and(...conditions) : undefined,
			orderBy: [desc(claimItems.claimDate), desc(claimItems.createdAt)],
			limit: 300,
			with: {
				branch: true,
			},
		});

		const filtered = search
			? rows.filter(
					(r) =>
						r.returnNumber.toLowerCase().includes(search) ||
						r.customerName.toLowerCase().includes(search) ||
						r.productName.toLowerCase().includes(search) ||
						r.sku.toLowerCase().includes(search) ||
						r.bikeModel.toLowerCase().includes(search)
				)
			: rows;

		const summary = filtered.reduce(
			(acc, item) => {
				const qty = Number(item.quantity || 0);
				const val = Number(item.lineTotal || 0);
				if (item.status === 'Sent to Company') {
					acc.sentCount += 1;
					acc.sentQty += qty;
					acc.sentValue = Number((acc.sentValue + val).toFixed(2));
				} else {
					acc.pendingCount += 1;
					acc.pendingQty += qty;
					acc.pendingValue = Number((acc.pendingValue + val).toFixed(2));
				}
				return acc;
			},
			{
				pendingCount: 0,
				pendingQty: 0,
				pendingValue: 0,
				sentCount: 0,
				sentQty: 0,
				sentValue: 0,
			}
		);

		const data = filtered.map((r) => ({
			id: r.id,
			returnId: r.returnId,
			returnNumber: r.returnNumber,
			productId: r.productId,
			productName: r.productName,
			sku: r.sku,
			bikeModel: r.bikeModel,
			customerId: r.customerId,
			customerName: r.customerName,
			branchId: r.branchId,
			branchName: r.branch?.shortName || r.branch?.name || r.branchId,
			quantity: r.quantity,
			unitRate: Number(r.unitRate || 0),
			lineTotal: Number(r.lineTotal || 0),
			reason: r.reason || '',
			status: r.status,
			sentAt: r.sentAt ? r.sentAt.toISOString() : null,
			companyNote: r.companyNote || '',
			claimDate: r.claimDate.toISOString(),
		}));

		return NextResponse.json({ success: true, data, summary });
	} catch (error) {
		console.error('GET /api/claims error:', error);
		return NextResponse.json(
			{ success: false, error: 'Failed to load claim items' },
			{ status: 500 }
		);
	}
}

export async function PATCH(req: NextRequest) {
	try {
		const authCheck = await requirePermission(req, 'sale-returns');
		if (authCheck.errorResponse) return authCheck.errorResponse;

		const body = await req.json();
		const parsed = updateClaimsSchema.safeParse(body);
		if (!parsed.success) {
			return NextResponse.json(
				{ success: false, error: parsed.error.issues[0]?.message || 'Invalid claim update payload' },
				{ status: 400 }
			);
		}

		const { ids, status, companyNote } = parsed.data;
		const whereConditions = [inArray(claimItems.id, ids)];
		if (authCheck.user.userType === 'staff') {
			whereConditions.push(eq(claimItems.branchId, authCheck.user.branchId));
		}

		const updated = await db
			.update(claimItems)
			.set({
				status,
				sentAt: status === 'Sent to Company' ? new Date() : null,
				companyNote: companyNote?.trim() ? companyNote.trim() : null,
			})
			.where(and(...whereConditions))
			.returning({ id: claimItems.id });

		return NextResponse.json({
			success: true,
			updatedCount: updated.length,
			message:
				status === 'Sent to Company'
					? `Marked ${updated.length} claim item(s) as Sent to Company.`
					: `Reverted ${updated.length} claim item(s) to Pending.`,
		});
	} catch (error) {
		console.error('PATCH /api/claims error:', error);
		return NextResponse.json(
			{ success: false, error: 'Failed to update claim items' },
			{ status: 500 }
		);
	}
}
