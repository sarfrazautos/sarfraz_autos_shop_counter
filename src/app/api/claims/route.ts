import { SHOP_LABEL } from '@/lib/branch-config';
import { NextRequest, NextResponse } from 'next/server';
import { z } from 'zod';
import { pageNumber, pagination } from "@/lib/report-page";
import { sql, and, desc, eq, gte, inArray, lte } from 'drizzle-orm';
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
				const branchId =
			authCheck.user.userType === 'staff' ? authCheck.user.branchId : null;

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

		if (search) conditions.push(sql`strpos(lower(concat_ws(chr(10),return_number,customer_name,product_name,sku,bike_model)),${search})>0`);
		const where = and(...conditions);
		const key = sql`coalesce(nullif(product_id,''),sku||':'||product_name)`;
		const [totals] = await db.select({
			groups: sql`count(distinct ${key})`,
			pendingCount: sql`count(*) filter(where status<>'Sent to Company')`,
			pendingQty: sql`sum(quantity) filter(where status<>'Sent to Company')`,
			pendingValue: sql`sum(line_total) filter(where status<>'Sent to Company')`,
			sentCount: sql`count(*) filter(where status='Sent to Company')`,
			sentQty: sql`sum(quantity) filter(where status='Sent to Company')`,
			sentValue: sql`sum(line_total) filter(where status='Sent to Company')`
		}).from(claimItems).where(where);
		const summary = Object.fromEntries(Object.entries(totals).map(([k,v]) => [k,Number(v)]));
		const grouped = searchParams.get("view")==="summary";
		const info = pagination(pageNumber(searchParams.get("page")), grouped ? summary.groups : summary.pendingCount+summary.sentCount);
		if (searchParams.get("counts")==="true") return NextResponse.json({success:true,summary});
		const offset = (info.page-1)*info.pageSize;
		if (grouped) {
			const groups = await db.select({
				key, productId: sql`min(product_id)`, productName: sql`min(product_name)`,
				sku: sql`min(sku)`, bikeModel: sql`min(bike_model)`,
				totalQty: sql`sum(quantity)`.mapWith(Number),
				sentQty: sql`sum(case when status='Sent to Company' then quantity else 0 end)`.mapWith(Number),
				pendingQty: sql`sum(case when status='Sent to Company' then 0 else quantity end)`.mapWith(Number),
				totalValue: sql`sum(line_total)`.mapWith(Number), entryCount: sql`count(*)`.mapWith(Number),
				allIds: sql`json_agg(id)`, pendingIds: sql`coalesce(json_agg(id) filter(where status<>'Sent to Company'),'[]')`,
				earliestDate: sql`min(claim_date) at time zone 'UTC'`, latestDate: sql`max(claim_date) at time zone 'UTC'`,
				customerNames: sql`json_agg(distinct customer_name)`,
			}).from(claimItems).where(where).groupBy(key)
				.orderBy(sql`sum(case when status='Sent to Company' then 0 else quantity end) desc, sum(quantity) desc,min(product_name),${key}`)
				.limit(info.pageSize).offset(offset);
			return NextResponse.json({success:true, data:[], groups, summary, pagination:info});
		}
		const filtered = await db.select().from(claimItems).where(where)
			.orderBy(desc(claimItems.claimDate),desc(claimItems.createdAt),desc(claimItems.id))
			.limit(info.pageSize).offset(offset);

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
			branchName: SHOP_LABEL,
			quantity: r.quantity,
			unitRate: Number(r.unitRate || 0),
			lineTotal: Number(r.lineTotal || 0),
			reason: r.reason || '',
			status: r.status,
			sentAt: r.sentAt ? r.sentAt.toISOString() : null,
			companyNote: r.companyNote || '',
			claimDate: r.claimDate.toISOString(),
		}));

		return NextResponse.json({ success: true, data, summary, pagination: info });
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
