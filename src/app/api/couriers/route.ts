import { requireAdmin, requirePermission } from '@/lib/session';
import { NextRequest, NextResponse } from 'next/server';
import { db } from '@/db';
import { couriers, courierLedgerTransactions } from '@/schema';
import { eq, desc } from 'drizzle-orm';

export async function GET(req: NextRequest) {
  try {
    const authCheck = await requirePermission(req, ['counter', 'orders']);
    if (authCheck.errorResponse) return authCheck.errorResponse;

    const isAdmin = authCheck.user.userType === 'admin';
    const { searchParams } = new URL(req.url);
    const activeOnly = searchParams.get('active') === 'true';

    const rows = await db.query.couriers.findMany({
      where: activeOnly ? eq(couriers.isActive, true) : undefined,
      orderBy: [desc(couriers.createdAt)],
      with: isAdmin
        ? {
            transactions: {
              orderBy: [desc(courierLedgerTransactions.transactionDate)],
            },
          }
        : undefined,
    });

    const formatted = rows.map((c) => {
      if (!isAdmin) {
        return {
          id: c.id,
          name: c.name,
          defaultDeductionPercent: Number(c.defaultDeductionPercent || 0),
          isActive: c.isActive,
        };
      }
      const cWithTx = c as typeof c & { transactions?: (typeof courierLedgerTransactions.$inferSelect)[] };
      return {
        id: c.id,
        name: c.name,
        contactPhone: c.contactPhone || '',
        defaultDeductionPercent: Number(c.defaultDeductionPercent || 0),
        currentBalance: Number(c.currentBalance || 0),
        isActive: c.isActive,
        notes: c.notes || '',
        createdAt: c.createdAt,
        transactions: (cWithTx.transactions || []).map((tx) => ({
          id: tx.id,
          courierId: tx.courierId,
          orderId: tx.orderId,
          invoiceNumber: tx.invoiceNumber,
          transactionType: tx.transactionType,
          grossAmount: Number(tx.grossAmount || 0),
          deductionPercent: Number(tx.deductionPercent || 0),
          deductionAmount: Number(tx.deductionAmount || 0),
          netAmount: Number(tx.netAmount || 0),
          runningBalance: Number(tx.runningBalance || 0),
          bankAccountName: tx.bankAccountName || '',
          description: tx.description,
          transactionDate: tx.transactionDate,
        })),
      };
    });

    return NextResponse.json({
      success: true,
      data: formatted,
    });
  } catch (error: unknown) {
    console.error('GET /api/couriers error:', error);
    return NextResponse.json(
      { success: false, error: 'Failed to fetch couriers' },
      { status: 500 }
    );
  }
}

export async function POST(req: NextRequest) {
  try {
    const authCheck = await requireAdmin(req);
    if (authCheck.errorResponse) return authCheck.errorResponse;

    const body = await req.json();
    const {
      name,
      contactPhone = '',
      defaultDeductionPercent = 4,
      notes = '',
    } = body;

    if (!name || !String(name).trim()) {
      return NextResponse.json(
        { success: false, error: 'Courier name is required' },
        { status: 400 }
      );
    }

    const id = `COUR-${Date.now()}`;
    const pct = Math.max(0, Math.min(100, parseFloat(String(defaultDeductionPercent)) || 0));

    const [created] = await db
      .insert(couriers)
      .values({
        id,
        name: String(name).trim(),
        contactPhone: String(contactPhone).trim(),
        defaultDeductionPercent: pct.toFixed(2),
        currentBalance: '0.00',
        isActive: true,
        notes: String(notes).trim(),
      })
      .returning();

    return NextResponse.json({
      success: true,
      data: {
        ...created,
        defaultDeductionPercent: Number(created.defaultDeductionPercent),
        currentBalance: Number(created.currentBalance),
        transactions: [],
      },
    });
  } catch (error: unknown) {
    console.error('POST /api/couriers error:', error);
    return NextResponse.json(
      { success: false, error: 'Failed to create courier' },
      { status: 500 }
    );
  }
}

export async function PUT(req: NextRequest) {
  try {
    const authCheck = await requireAdmin(req);
    if (authCheck.errorResponse) return authCheck.errorResponse;

    const body = await req.json();
    const { id, name, contactPhone, defaultDeductionPercent, isActive, notes } = body;

    if (!id) {
      return NextResponse.json({ success: false, error: 'Courier ID is required' }, { status: 400 });
    }

    const updateFields: Record<string, unknown> = { updatedAt: new Date() };
    if (name !== undefined) updateFields.name = String(name).trim();
    if (contactPhone !== undefined) updateFields.contactPhone = String(contactPhone).trim();
    if (defaultDeductionPercent !== undefined) {
      const pct = Math.max(0, Math.min(100, parseFloat(String(defaultDeductionPercent)) || 0));
      updateFields.defaultDeductionPercent = pct.toFixed(2);
    }
    if (isActive !== undefined) updateFields.isActive = Boolean(isActive);
    if (notes !== undefined) updateFields.notes = String(notes).trim();

    const [updated] = await db
      .update(couriers)
      .set(updateFields)
      .where(eq(couriers.id, id))
      .returning();

    if (!updated) {
      return NextResponse.json({ success: false, error: 'Courier not found' }, { status: 404 });
    }

    return NextResponse.json({ success: true, data: updated });
  } catch (error: unknown) {
    console.error('PUT /api/couriers error:', error);
    return NextResponse.json(
      { success: false, error: 'Failed to update courier' },
      { status: 500 }
    );
  }
}

export async function DELETE(req: NextRequest) {
  try {
    const authCheck = await requireAdmin(req);
    if (authCheck.errorResponse) return authCheck.errorResponse;

    const { searchParams } = new URL(req.url);
    const id = searchParams.get('id');
    if (!id) {
      return NextResponse.json({ success: false, error: 'Courier ID is required' }, { status: 400 });
    }

    const deleted = await db.delete(couriers).where(eq(couriers.id, id)).returning({ id: couriers.id });
    if (deleted.length === 0) {
      return NextResponse.json({ success: false, error: 'Courier not found' }, { status: 404 });
    }
    return NextResponse.json({ success: true });
  } catch (error: unknown) {
    console.error('DELETE /api/couriers error:', error);
    return NextResponse.json(
      { success: false, error: 'Failed to delete courier' },
      { status: 500 }
    );
  }
}
