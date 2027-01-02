import { financialChange } from '@/lib/financial-history';
import { requireAdmin, requirePermission } from '@/lib/session';
import { NextRequest, NextResponse } from 'next/server';
import { db } from '@/db';
import { pageNumber, pagination } from '@/lib/report-page';
import { couriers } from '@/schema';
import { eq, desc, sql } from 'drizzle-orm';

async function courierHistory(id: string, page: number, unpaid: boolean) {
  const { rows: [result] } = await db.execute(sql`
    with entries as (
      select * from courier_ledger_transactions where courier_id=${id}
    ), dispatches as (
      select id,net_amount from entries where transaction_type='COD_DISPATCH'
    ), payments as (
      select a.dispatch_id,sum(a.amount) paid from courier_payment_allocations a
        join dispatches d on d.id=a.dispatch_id group by a.dispatch_id
    ), refunds as (
      select original_transaction_id,sum(net_amount) adjustment from entries where transaction_type='COD_RETURN'
      group by original_transaction_id
    ), invoices as (
      select d.id,coalesce(paid,0) paid, d.net_amount+coalesce(adjustment,0)-coalesce(paid,0) due
      from dispatches d left join payments on dispatch_id=d.id left join refunds on original_transaction_id=d.id
    ), matching as (
      select t.id,t.transaction_date,coalesce(i.paid,0) paid,coalesce(i.due,0) due
      from entries t left join invoices i on t.id=i.id where not ${unpaid}::boolean or i.due>0
    ), visible as (
      select * from matching order by transaction_date desc,id desc limit 25
      offset (select least(${page-1},greatest(0,(count(*)-1)/25))*25 from matching)
    ), items as (
      select t.id,courier_id "courierId",order_id "orderId",invoice_number "invoiceNumber",transaction_type "transactionType",
        gross_amount "grossAmount",deduction_percent "deductionPercent",deduction_amount "deductionAmount",
        net_amount "netAmount",running_balance "runningBalance",bank_account_name "bankAccountName",description,
        t.transaction_date at time zone 'UTC' "transactionDate",paid,due,
        (select string_agg(d.invoice_number||' Rs. '||a.amount,', ' order by d.id)
          from courier_payment_allocations a join courier_ledger_transactions d on d.id=a.dispatch_id
          where a.settlement_id=t.id and d.courier_id=t.courier_id) applied
      from visible v join courier_ledger_transactions t on v.id=t.id order by v.transaction_date desc,v.id desc
    )
    select (select count(*) from matching) n,(select json_agg(i) from items i) items
  `);
  return NextResponse.json({ success: true, data: result.items ?? [], pagination: pagination(page, Number(result.n)) });
}

export async function GET(req: NextRequest) {
  try {
    const authCheck = await requirePermission(req, ['counter', 'orders']);
    if (authCheck.errorResponse) return authCheck.errorResponse;

    const isAdmin = authCheck.user.userType === 'admin';
    const { searchParams } = new URL(req.url);
    const activeOnly = searchParams.get('active') === 'true';

    if (!isAdmin || activeOnly) {
      const choices = await db.select({
        id: couriers.id, name: couriers.name, isActive: couriers.isActive,
        defaultDeductionPercent: couriers.defaultDeductionPercent,
      }).from(couriers).where(activeOnly ? eq(couriers.isActive, true) : undefined)
        .orderBy(desc(couriers.createdAt), couriers.id);
      return NextResponse.json({ success: true, data: choices.map(c => ({
        ...c, defaultDeductionPercent: Number(c.defaultDeductionPercent),
      })) });
    }

    const page = pageNumber(searchParams.get('page'));
    const id = searchParams.get('courierId');
    if (id) return await courierHistory(id, page, searchParams.get('unpaid') === 'true');

    const { rows: [totals] } = await db.execute(sql`
      select count(*) n,sum(current_balance) balance,
        (select sum(deduction_amount) from courier_ledger_transactions) deductions from couriers
    `);
    const info = pagination(page, Number(totals.n));
    const rows = await db.select().from(couriers).orderBy(desc(couriers.createdAt), couriers.id)
      .limit(info.pageSize).offset((info.page-1)*info.pageSize);
    return NextResponse.json({
      success: true, pagination: info, totalReceivable: Number(totals.balance), totalDeductedAll: Number(totals.deductions),
      data: rows.map(c => ({
        ...c, contactPhone: c.contactPhone || '', notes: c.notes || '',
        defaultDeductionPercent: Number(c.defaultDeductionPercent), currentBalance: Number(c.currentBalance),
      })),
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

    const [updated] = await financialChange('Courier', id, authCheck.user.email, tx => tx
      .update(couriers)
      .set(updateFields)
      .where(eq(couriers.id, id))
      .returning());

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

    const deleted = await financialChange('Courier', id, authCheck.user.email, tx => tx.delete(couriers).where(eq(couriers.id, id)).returning({ id: couriers.id }));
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
