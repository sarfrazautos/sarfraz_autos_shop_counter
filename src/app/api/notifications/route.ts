import { BRANCH_DISPLAY_NAME } from '@/lib/branch-config';
import { requireAdmin } from '@/lib/session';
import { NextRequest, NextResponse } from 'next/server';
import { db } from '@/db';
import { pageNumber, pagination } from '@/lib/report-page';
import { notifications, products, reorderQueue } from '@/schema';
import { sql, and, eq, desc } from 'drizzle-orm';

export async function GET(req: NextRequest) {
  try {
    const authCheck = await requireAdmin(req);
    if (authCheck.errorResponse) return authCheck.errorResponse;

    const { searchParams } = new URL(req.url);
    const pageSize = 12;

    const type = searchParams.get('type');
    const unreadOnly = searchParams.get('unread') === 'true';

    const conditions = [];

    if (type && type !== 'all') {
      conditions.push(eq(notifications.notificationType, type));
    }

    if (unreadOnly) {
      conditions.push(eq(notifications.isRead, false));
    }

    const whereClause = conditions.length > 0 ? and(...conditions) : undefined;

    // Total Count
    const countResult = await db
      .select({ count: sql<number>`count(*)` })
      .from(notifications)
      .where(whereClause);

    const totalCount = Number(countResult[0]?.count || 0);
    const inbox = pagination(pageNumber(searchParams.get('page')), totalCount, pageSize);
    const offset = (inbox.page - 1) * pageSize;

    // Unread count
    const unreadCountResult = await db
      .select({ count: sql<number>`count(*)` })
      .from(notifications)
      .where(eq(notifications.isRead, false));
    const unreadCount = Number(unreadCountResult[0]?.count || 0);

    const stockPage = pageNumber(searchParams.get('stockPage'));
    const stockSize = 25;
    const [rows, stock] = await Promise.all([
      db
        .select()
        .from(notifications)
        .where(whereClause)
        .orderBy(desc(notifications.createdAt), notifications.id)
        .limit(pageSize)
        .offset(offset),
      db.execute(sql`
        with totals as (
          select count(*)::int n from ${products} where total_stock <= low_stock_threshold
        ), visible as (
          select id, name, sku, bike_model, total_stock, low_stock_threshold, cost_price, unit
          from ${products} where total_stock <= low_stock_threshold
          order by total_stock, name, id
          limit ${stockSize}
          offset (select least(${stockPage - 1}, greatest(0, (n-1)/${stockSize}))*${stockSize} from totals)
        )
        select n, (
          select json_agg(json_build_object(
            'id', v.id, 'productId', v.id, 'productName', v.name, 'sku', v.sku, 'bikeModel', v.bike_model,
            'branchId', 'main', 'branchName', ${BRANCH_DISPLAY_NAME}::text, 'branchShortName', ${BRANCH_DISPLAY_NAME}::text,
            'stockQuantity', v.total_stock, 'lowStockThreshold', v.low_stock_threshold,
            'costPrice', v.cost_price, 'unit', v.unit,
            'queued', exists(select 1 from ${reorderQueue} q where q.product_id=v.id and q.branch_id='main' and q.status='pending')
          ) order by v.total_stock, v.name, v.id) from visible v
        ) items from totals
      `),
    ]);
    const stockAlertCount = Number(stock.rows[0].n);

    const formatted = rows.map((n) => ({
      id: n.id,
      title: n.title,
      description: n.description,
      type: n.notificationType,
      isRead: n.isRead,
      isUrgent: n.isUrgent,
      actionUrl: n.actionUrl,
      actionLabel: n.actionLabel,
      time: n.createdAt.toISOString(),
      formattedTime: n.createdAt.toLocaleTimeString('en-GB', {
        hour: '2-digit',
        minute: '2-digit',
      }),
    }));

    return NextResponse.json({
      success: true,
      data: formatted,
      stockAlerts: stock.rows[0].items ?? [],
      stockAlertCount,
      stockPagination: pagination(stockPage, stockAlertCount, stockSize),
      unreadCount,
      pagination: inbox,
    });
  } catch (error) {
    console.error('GET /api/notifications error:', error);
    return NextResponse.json(
      { success: false, error: 'Failed to fetch notifications' },
      { status: 500 }
    );
  }
}

export async function PATCH(req: NextRequest) {
  try {
    const authCheck = await requireAdmin(req);
    if (authCheck.errorResponse) return authCheck.errorResponse;

    const body = await req.json();
    const { id, markAllRead, isRead } = body;

    if (markAllRead) {
      await db.update(notifications).set({ isRead: true }).where(eq(notifications.isRead, false));
      return NextResponse.json({
        success: true,
        message: 'All notifications marked as read',
      });
    }

    if (id) {
      const nextRead = typeof isRead === 'boolean' ? isRead : true;
      await db
        .update(notifications)
        .set({ isRead: nextRead })
        .where(eq(notifications.id, id));

      return NextResponse.json({
        success: true,
        message: nextRead ? 'Notification marked as read' : 'Notification marked as unread',
      });
    }

    return NextResponse.json(
      { success: false, error: 'Must provide either id or markAllRead' },
      { status: 400 }
    );
  } catch (error) {
    console.error('PATCH /api/notifications error:', error);
    return NextResponse.json(
      { success: false, error: 'Failed to update notification' },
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
      title,
      description,
      type = 'system',
      isUrgent = false,
      actionUrl = null,
      actionLabel = null,
    } = body;

    if (!title || !description) {
      return NextResponse.json(
        { success: false, error: 'Title and Description are required' },
        { status: 400 }
      );
    }

    let safeActionUrl: string | null = null;
    if (actionUrl !== null && actionUrl !== undefined && actionUrl !== '') {
      const candidate = String(actionUrl).trim();
      const isInternalPath =
        /^\/(?!\/|\\)/.test(candidate) && !/[\r\n]/.test(candidate);
      let isSafeHttps = false;
      try {
        const parsed = new URL(candidate);
        isSafeHttps = parsed.protocol === 'https:';
      } catch {
        isSafeHttps = false;
      }
      if (!isInternalPath && !isSafeHttps) {
        return NextResponse.json(
          { success: false, error: 'Invalid actionUrl. Use an internal path or https:// URL.' },
          { status: 400 }
        );
      }
      safeActionUrl = candidate;
    }

    const notifId = `NOTIF-${Date.now()}`;

    await db.insert(notifications).values({
      id: notifId,
      title: String(title).trim(),
      description: String(description).trim(),
      notificationType: type,
      branchId: 'main',
      isRead: false,
      isUrgent: Boolean(isUrgent),
      actionUrl: safeActionUrl,
      actionLabel: actionLabel ? String(actionLabel).trim() : null,
      createdAt: new Date(),
    });

    return NextResponse.json({
      success: true,
      data: { id: notifId },
      message: 'Notification created successfully',
    });
  } catch (error) {
    console.error('POST /api/notifications error:', error);
    return NextResponse.json(
      { success: false, error: 'Failed to create notification' },
      { status: 500 }
    );
  }
}

export async function DELETE(req: NextRequest) {
  try {
    const authCheck = await requireAdmin(req);
    if (authCheck.errorResponse) return authCheck.errorResponse;

    const { searchParams } = new URL(req.url);
    const id = searchParams.get('id')?.trim();
    const clearRead = searchParams.get('clearRead') === 'true';

    if (clearRead) {
      await db.delete(notifications).where(eq(notifications.isRead, true));
      return NextResponse.json({
        success: true,
        message: 'All read notifications cleared',
      });
    }

    if (id) {
      const deleted = await db
        .delete(notifications)
        .where(eq(notifications.id, id))
        .returning({ id: notifications.id });
      if (deleted.length === 0) {
        return NextResponse.json(
          { success: false, error: 'Notification not found' },
          { status: 404 }
        );
      }
      return NextResponse.json({
        success: true,
        message: 'Notification deleted',
      });
    }

    return NextResponse.json(
      { success: false, error: 'Provide id or clearRead=true' },
      { status: 400 }
    );
  } catch (error) {
    console.error('DELETE /api/notifications error:', error);
    return NextResponse.json(
      { success: false, error: 'Failed to delete notification' },
      { status: 500 }
    );
  }
}
