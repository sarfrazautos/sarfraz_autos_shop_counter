import { requireAdmin } from '@/lib/session';
import { NextRequest, NextResponse } from 'next/server';
import { vendors } from '@/schema';
import { sql, and, gt } from 'drizzle-orm';
import { agingPage } from '@/lib/aging-page';
import { pageNumber } from '@/lib/report-page';

export async function GET(req: NextRequest) {
	try {
		const authCheck = await requireAdmin(req);
		if (authCheck.errorResponse) return authCheck.errorResponse;

		const { searchParams } = new URL(req.url);
		const page = pageNumber(searchParams.get('page'));
		const search = searchParams.get('search')?.trim();
		const minDays = searchParams.get('minDays');

		const conditions = [gt(vendors.currentBalance, '0')];

		if (search) {
			conditions.push(
				sql`(${vendors.name} ILIKE ${`%${search}%`} OR ${vendors.city} ILIKE ${`%${search}%`} OR ${vendors.phone} ILIKE ${`%${search}%`})`
			);
		}

		return NextResponse.json(await agingPage(true, and(...conditions), page, minDays));
	} catch (error) {
		console.error('GET /api/reports/aging/vendors error:', error);
		return NextResponse.json(
			{ success: false, error: 'Failed to generate vendor aging report' },
			{ status: 500 }
		);
	}
}
