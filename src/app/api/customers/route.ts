import crypto from 'node:crypto';
import { requirePermission } from '@/lib/session';
import { NextRequest, NextResponse } from 'next/server';
import { z } from 'zod';
import { db } from '@/db';
import { customers, customerLedgerTransactions } from '@/schema';
import { sql, and, eq, ne, desc } from 'drizzle-orm';

const createCustomerSchema = z.object({
  name: z.string().trim().min(1, 'Customer name is required').max(160),
  phone: z.string().trim().min(5, 'Phone number is required').max(40),
  city: z.string().trim().max(80).optional(),
  route: z.string().trim().max(120).optional(),
  salesman: z.string().trim().max(120).optional(),
  customerType: z.string().trim().max(80).optional(),
  paymentMethod: z.string().trim().max(80).optional(),
  creditLimit: z.coerce.number().finite().min(0).max(100_000_000).optional(),
  openingBalance: z.coerce.number().finite().min(0).max(100_000_000).optional(),
  defaultDiscountPercent: z.coerce.number().finite().min(0).max(100).optional(),
});

export async function GET(req: NextRequest) {
  try {
    const authCheck = await requirePermission(req, ['counter', 'orders', 'sale-returns']);
    if (authCheck.errorResponse) return authCheck.errorResponse;

    const { searchParams } = new URL(req.url);
    const page = Math.max(1, parseInt(searchParams.get('page') || '1', 10) || 1);
    const allParam = searchParams.get('all') === 'true';
    const limitParam = parseInt(searchParams.get('limit') || '0', 10) || 0;
    const pageSize = allParam
      ? 1000
      : limitParam > 0
      ? Math.min(1000, limitParam)
      : 12;
    const offset = allParam ? 0 : (page - 1) * pageSize;

    const search = searchParams.get('search')?.trim();
    const route = searchParams.get('route');
    const customerType = searchParams.get('type');

    const conditions = [ne(customers.id, 'walkin')];

    if (search) {
      conditions.push(
        sql`(${customers.name} ILIKE ${`%${search}%`} OR ${customers.phone} ILIKE ${`%${search}%`} OR ${customers.id} ILIKE ${`%${search}%`} OR ${customers.city} ILIKE ${`%${search}%`} OR ${customers.route} ILIKE ${`%${search}%`})`
      );
    }

    if (route && route !== 'all' && route !== 'All') {
      conditions.push(eq(customers.route, route));
    }

    if (customerType && customerType !== 'all' && customerType !== 'All') {
      conditions.push(eq(customers.customerType, customerType));
    }

    const whereClause = conditions.length > 0 ? and(...conditions) : undefined;

    // Count
    const countResult = await db
      .select({ count: sql<number>`count(*)` })
      .from(customers)
      .where(whereClause);

    const totalCount = Number(countResult[0]?.count || 0);
    const totalPages = Math.ceil(totalCount / pageSize);

    // Query 12 items
    const rows = await db
      .select()
      .from(customers)
      .where(whereClause)
      .orderBy(desc(customers.createdAt), customers.id)
      .limit(pageSize)
      .offset(offset);

    const formatted = rows.map((c) => ({
      id: c.id,
      name: c.name,
      phone: c.phone,
      city: c.city,
      route: c.route,
      salesman: c.salesman,
      customerType: c.customerType,
      paymentMethod: c.paymentMethod,
      openingBalance: Number(c.openingBalance),
      currentBalance: Number(c.currentBalance),
      creditLimit: Number(c.creditLimit),
      defaultDiscountPercent: Number(c.defaultDiscountPercent || 0),
      lastPaymentDate: c.lastPaymentDate
        ? c.lastPaymentDate.toISOString().split('T')[0]
        : null,
      createdAt: c.createdAt.toISOString().split('T')[0],
    }));

    return NextResponse.json({
      success: true,
      data: formatted,
      pagination: {
        page,
        pageSize,
        totalCount,
        totalPages,
        hasNextPage: page < totalPages,
        hasPrevPage: page > 1,
      },
    });
  } catch (error) {
    console.error('GET /api/customers error:', error);
    return NextResponse.json(
      { success: false, error: 'Failed to fetch customers' },
      { status: 500 }
    );
  }
}

export async function POST(req: NextRequest) {
  try {
    const authCheck = await requirePermission(req, ['counter']);
    if (authCheck.errorResponse) return authCheck.errorResponse;

    const body = await req.json();
    const parsed = createCustomerSchema.safeParse(body);
    if (!parsed.success) {
      return NextResponse.json(
        { success: false, error: parsed.error.issues[0]?.message || 'Invalid customer payload' },
        { status: 400 }
      );
    }

    const isAdmin = authCheck.user.userType === 'admin';
    const {
      name,
      phone,
      city = 'Karachi',
      route = 'Saddar Counter',
      salesman = 'Counter Cashier',
      customerType = 'Wholesale Dealer',
      paymentMethod = 'Credit / Khata',
    } = parsed.data;

    // Staff cannot assign arbitrary opening balances, credit limits, or default discounts
    const opBalNum = isAdmin ? (parsed.data.openingBalance ?? 0) : 0;
    const credLimitNum = isAdmin ? (parsed.data.creditLimit ?? 100000) : 100000;
    const defaultDiscNum = isAdmin ? Math.min(100, Math.max(0, parsed.data.defaultDiscountPercent ?? 0)) : 0;

    // Check duplicate phone
    const existing = await db.query.customers.findFirst({
      where: eq(customers.phone, phone),
    });

    if (existing) {
      return NextResponse.json(
        { success: false, error: 'A customer with this phone number already exists' },
        { status: 409 }
      );
    }

    const customerId = `CUST-${crypto.randomUUID().slice(0, 8).toUpperCase()}`;

    await db.insert(customers).values({
      id: customerId,
      name,
      phone,
      city,
      route,
      salesman,
      customerType,
      paymentMethod,
      openingBalance: opBalNum.toFixed(2),
      currentBalance: opBalNum.toFixed(2),
      creditLimit: credLimitNum.toFixed(2),
      defaultDiscountPercent: defaultDiscNum.toFixed(2),
      createdAt: new Date(),
    });

    // If opening balance > 0, log an opening ledger transaction
    if (opBalNum > 0) {
      await db.insert(customerLedgerTransactions).values({
        id: `VCH-${Date.now()}`,
        customerId,
        voucherNumber: `OB-${customerId}`,
        transactionType: 'Opening Balance',
        description: 'Initial opening balance brought forward',
        debitAmount: opBalNum.toFixed(2),
        creditAmount: '0.00',
        runningBalance: opBalNum.toFixed(2),
        collectorName: salesman,
        transactionDate: new Date(),
      });
    }

    return NextResponse.json({
      success: true,
      data: {
        id: customerId,
        name,
        phone,
        city,
        route,
        salesman,
        customerType,
        paymentMethod,
        openingBalance: opBalNum,
        currentBalance: opBalNum,
        creditLimit: credLimitNum,
        defaultDiscountPercent: defaultDiscNum,
      },
      message: 'Customer registered successfully',
    });
  } catch (error) {
    console.error('POST /api/customers error:', error);
    return NextResponse.json(
      { success: false, error: 'Failed to create customer' },
      { status: 500 }
    );
  }
}
