import crypto from 'node:crypto';
import { requireAdmin } from '@/lib/session';
import { NextRequest, NextResponse } from 'next/server';
import { db } from '@/db';
import { vendors } from '@/schema';
import { sql, and, eq, ilike, desc } from 'drizzle-orm';

export async function GET(req: NextRequest) {
  try {
    const authCheck = await requireAdmin(req);
    if (authCheck.errorResponse) return authCheck.errorResponse;

    const { searchParams } = new URL(req.url);
    const requestedPage = Math.max(1, parseInt(searchParams.get('page') || '1', 10) || 1);
    const allParam = searchParams.get('all') === 'true';
    const limitParam = parseInt(searchParams.get('limit') || '0', 10) || 0;
    const pageSize = allParam
      ? 1000
      : limitParam > 0
      ? Math.min(1000, limitParam)
      : 12;

    const search = searchParams.get('search')?.trim();
    const city = searchParams.get('city');
    const status = searchParams.get('status');

    const conditions = [];

    if (search) {
      conditions.push(
        sql`(${vendors.name} ILIKE ${`%${search}%`} OR ${vendors.phone} ILIKE ${`%${search}%`} OR ${vendors.contactPerson} ILIKE ${`%${search}%`} OR ${vendors.city} ILIKE ${`%${search}%`})`
      );
    }

    if (city && city !== 'all' && city !== 'All') {
      conditions.push(eq(vendors.city, city));
    }

    if (status && status !== 'all' && status !== 'All') {
      conditions.push(eq(vendors.status, status));
    }

    const whereClause = conditions.length > 0 ? and(...conditions) : undefined;

    const countResult = await db
      .select({ count: sql<number>`count(*)`, payable: sql<string>`sum(${vendors.currentBalance})` })
      .from(vendors)
      .where(whereClause);

    const totalCount = Number(countResult[0]?.count || 0);
    const totalPages = Math.ceil(totalCount / pageSize);

    const page = allParam ? 1 : Math.min(requestedPage, totalPages || 1);
    const offset = (page - 1) * pageSize;

    const rows = await db
      .select()
      .from(vendors)
      .where(whereClause)
      .orderBy(desc(vendors.createdAt), vendors.id)
      .limit(pageSize)
      .offset(offset);

    const formatted = rows.map((v) => ({
      id: v.id,
      name: v.name,
      contactPerson: v.contactPerson || '',
      phone: v.phone,
      email: v.email || '',
      city: v.city,
      address: v.address || '',
      openingBalance: parseFloat(v.openingBalance || '0'),
      currentBalance: parseFloat(v.currentBalance || '0'),
      status: v.status,
      createdAt: v.createdAt,
    }));

    return NextResponse.json({
      vendors: formatted,
      totalPayable: Number(countResult[0]?.payable ?? 0),
      pagination: {
        page,
        pageSize,
        totalCount,
        totalPages,
      },
    });
  } catch (error: any) {
    console.error('Error fetching vendors:', error);
    return NextResponse.json({ error: 'Failed to fetch vendors' }, { status: 500 });
  }
}

export async function POST(req: NextRequest) {
  try {
    const authCheck = await requireAdmin(req);
    if (authCheck.errorResponse) return authCheck.errorResponse;

    const body = await req.json();
    const { name, contactPerson, phone, email, city, address, openingBalance } = body;

    if (!name?.trim() || !phone?.trim()) {
      return NextResponse.json({ error: 'Vendor name and phone are required' }, { status: 400 });
    }

    const id = `VND-${crypto.randomUUID().slice(0, 8).toUpperCase()}`;
    const opBal = parseFloat(openingBalance || '0') || 0;

    const [newVendor] = await db
      .insert(vendors)
      .values({
        id,
        name: name.trim(),
        contactPerson: contactPerson?.trim() || null,
        phone: phone.trim(),
        email: email?.trim() || null,
        city: city?.trim() || 'Karachi',
        address: address?.trim() || null,
        openingBalance: opBal.toFixed(2),
        currentBalance: opBal.toFixed(2),
        status: 'Active',
      })
      .returning();

    return NextResponse.json({
      vendor: {
        ...newVendor,
        openingBalance: parseFloat(newVendor.openingBalance),
        currentBalance: parseFloat(newVendor.currentBalance),
      },
      message: 'Vendor created successfully',
    });
  } catch (error: any) {
    console.error('Error creating vendor:', error);
    return NextResponse.json({ error: 'Failed to create vendor' }, { status: 500 });
  }
}
