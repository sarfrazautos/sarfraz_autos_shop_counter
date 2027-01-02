import { BRANCH_DISPLAY_NAME } from '@/lib/branch-config';
import { requireAdmin } from '@/lib/session';
import { NextRequest, NextResponse } from 'next/server';
import { db } from '@/db';
import { branches, notifications, products, reorderQueue } from '@/schema';
import { sql, and, eq, desc, asc, lte } from 'drizzle-orm';

export async function GET(req: NextRequest) {
  try {
    const authCheck = await requireAdmin(req);
    if (authCheck.errorResponse) return authCheck.errorResponse;

    const { searchParams } = new URL(req.url);
    const page = Math.max(1, parseInt(searchParams.get('page') || '1', 10) || 1);
    const pageSize = 12; // STRICT REQUIREMENT: 12 ITEMS PER PAGE
    const offset = (page - 1) * pageSize;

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
    const totalPages = Math.ceil(totalCount / pageSize);

    // Unread count
    const unreadCountResult = await db
      .select({ count: sql<number>`count(*)` })
      .from(notifications)
      .where(eq(notifications.isRead, false));
    const unreadCount = Number(unreadCountResult[0]?.count || 0);

    // 12 Items + Live Minus / Low-Stock Alerts
    const [rows, stockAlerts] = await Promise.all([
      db
        .select()
        .from(notifications)
        .where(whereClause)
        .orderBy(desc(notifications.createdAt))
        .limit(pageSize)
        .offset(offset),
      db
        .select({
          id: products.id,
          productId: products.id,
          productName: products.name,
          sku: products.sku,
          bikeModel: products.bikeModel,
          branchId: sql<string>`'main'`,
          branchName: sql<string>`${BRANCH_DISPLAY_NAME}::text`,
          branchShortName: sql<string>`${BRANCH_DISPLAY_NAME}::text`,
          queued: sql<boolean>`exists(select 1 from ${reorderQueue} q where q.product_id=${products.id} and q.branch_id='main' and q.status='pending')`,
          stockQuantity: products.totalStock,
          lowStockThreshold: products.lowStockThreshold,
          costPrice: products.costPrice,
          unit: products.unit,
        })
        .from(products)
        .where(lte(products.totalStock, products.lowStockThreshold))
        .orderBy(asc(products.totalStock), products.name)
        .limit(60),
    ]);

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
      stockAlerts: stockAlerts.map((sa) => ({
        ...sa,
        costPrice: Number(sa.costPrice || 0),
      })),
      stockAlertCount: stockAlerts.length,
      unreadCount,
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
