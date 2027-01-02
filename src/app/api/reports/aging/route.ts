import { requireAdmin } from '@/lib/session';
import { NextRequest, NextResponse } from 'next/server';
import { customers } from '@/schema';
import { sql, and, gt, eq, ne } from 'drizzle-orm';
import { agingPage } from '@/lib/aging-page';
import { pageNumber } from '@/lib/report-page';

export async function GET(req: NextRequest) {
  try {
    const authCheck = await requireAdmin(req);
    if (authCheck.errorResponse) return authCheck.errorResponse;

    const { searchParams } = new URL(req.url);
    const page = pageNumber(searchParams.get('page'));
    const search = searchParams.get('search')?.trim();
    const route = searchParams.get('route');
    const salesman = searchParams.get('salesman');
    const minDays = searchParams.get('minDays');

    const conditions = [ne(customers.id, 'walkin'), gt(customers.currentBalance, '0')];

    if (search) {
      conditions.push(
        sql`(${customers.name} ILIKE ${`%${search}%`} OR ${customers.city} ILIKE ${`%${search}%`} OR ${customers.route} ILIKE ${`%${search}%`} OR ${customers.phone} ILIKE ${`%${search}%`})`
      );
    }

    if (route && route !== 'All Routes' && route !== 'all') {
      conditions.push(eq(customers.route, route));
    }

    if (salesman && salesman !== 'All Collectors' && salesman !== 'all') {
      conditions.push(eq(customers.salesman, salesman));
    }

    return NextResponse.json(await agingPage(false, and(...conditions), page, minDays));
  } catch (error) {
    console.error('GET /api/reports/aging error:', error);
    return NextResponse.json(
      { success: false, error: 'Failed to generate aging report' },
      { status: 500 }
    );
  }
}
