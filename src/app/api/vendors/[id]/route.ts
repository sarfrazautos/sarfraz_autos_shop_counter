import { financialChange } from '@/lib/financial-history';
import { requireAdmin } from '@/lib/session';
import { NextRequest, NextResponse } from 'next/server';
import { db } from '@/db';
import { vendors } from '@/schema';
import { eq } from 'drizzle-orm';

export async function GET(req: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  try {
    const authCheck = await requireAdmin(req);
    if (authCheck.errorResponse) return authCheck.errorResponse;

    const { id } = await params;
    const vendor = await db.query.vendors.findFirst({
      where: eq(vendors.id, id),
    });

    if (!vendor) {
      return NextResponse.json({ error: 'Vendor not found' }, { status: 404 });
    }

    return NextResponse.json({
      vendor: {
        ...vendor,
        openingBalance: parseFloat(vendor.openingBalance || '0'),
        currentBalance: parseFloat(vendor.currentBalance || '0'),
      },
    });
  } catch (error: unknown) {
    console.error('Error fetching vendor:', error);
    return NextResponse.json({ error: 'Failed to fetch vendor' }, { status: 500 });
  }
}

export async function PUT(req: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  try {
    const authCheck = await requireAdmin(req);
    if (authCheck.errorResponse) return authCheck.errorResponse;

    const { id } = await params;
    const body = await req.json();
    const { name, contactPerson, phone, email, city, address, status } = body;

    const [updated] = await financialChange('Supplier', id, authCheck.user.email, tx => tx
      .update(vendors)
      .set({
        name: name?.trim(),
        contactPerson: contactPerson?.trim() || null,
        phone: phone?.trim(),
        email: email?.trim() || null,
        city: city?.trim(),
        address: address?.trim() || null,
        status: status || 'Active',
      })
      .where(eq(vendors.id, id))
      .returning());

    if (!updated) {
      return NextResponse.json({ error: 'Vendor not found' }, { status: 404 });
    }

    return NextResponse.json({
      vendor: {
        ...updated,
        openingBalance: parseFloat(updated.openingBalance || '0'),
        currentBalance: parseFloat(updated.currentBalance || '0'),
      },
      message: 'Vendor updated successfully',
    });
  } catch (error: unknown) {
    console.error('Error updating vendor:', error);
    return NextResponse.json({ error: 'Failed to update vendor' }, { status: 500 });
  }
}

export async function DELETE(req: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  try {
    const authCheck = await requireAdmin(req);
    if (authCheck.errorResponse) return authCheck.errorResponse;

    const { id } = await params;

    const existing = await db.query.vendors.findFirst({
      where: eq(vendors.id, id),
    });

    if (!existing) {
      return NextResponse.json({ error: 'Vendor not found' }, { status: 404 });
    }

    await financialChange('Supplier', id, authCheck.user.email, tx => tx.delete(vendors).where(eq(vendors.id, id)));

    return NextResponse.json({
      success: true,
      message: `Vendor "${existing.name}" deleted successfully`,
    });
  } catch (error: unknown) {
    console.error('Error deleting vendor:', error);
    return NextResponse.json({ error: 'Failed to delete vendor' }, { status: 500 });
  }
}
