import { SHOP_LABEL } from '@/lib/branch-config';
import { requireSession } from '@/lib/session';
import { NextResponse } from 'next/server';
import { db } from '@/db';
import { branches } from '@/schema';
import { eq } from 'drizzle-orm';

export async function GET() {
  try {
    const authCheck = await requireSession();
    if (authCheck.errorResponse) return authCheck.errorResponse;

    const branchList = await db.query.branches.findMany({
      where: eq(branches.id, 'main'),
    });

    return NextResponse.json({
      success: true,
      data: branchList.map((b) => ({
        id: b.id,
        name: SHOP_LABEL,
        shortName: SHOP_LABEL,
        address: b.address,
        phone: b.phone,
        manager: b.managerName,
        isActive: b.isActive,
      })),
    });
  } catch (error) {
    console.error('GET /api/branches error:', error);
    return NextResponse.json(
      { success: false, error: 'Failed to fetch branches' },
      { status: 500 }
    );
  }
}
