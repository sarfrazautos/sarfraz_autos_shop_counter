import { requireAdmin } from '@/lib/session';
import { NextRequest, NextResponse } from 'next/server';
import { db } from '@/db';
import { branchNodes, products, orders, customers } from '@/schema';
import { sql, and, gte, lte, ne } from 'drizzle-orm';
import { list } from '@vercel/blob';
import { getTodayPktDateString, pktStartOfDay, pktEndOfDay } from '@/lib/date-utils';

export async function GET(req: NextRequest) {
  try {
    const authCheck = await requireAdmin(req);
    if (authCheck.errorResponse) return authCheck.errorResponse;

    const startTime = Date.now();

    // 1. Query real Postgres database size from Neon
    const sizeResult = await db.execute(
      sql`SELECT pg_database_size(current_database()) as bytes, pg_size_pretty(pg_database_size(current_database())) as pretty`
    );
    const dbLatencyMs = Date.now() - startTime;

    const dbBytes = Number((sizeResult.rows[0] as any)?.bytes || 0);
    const dbLimitMb = 512; // Neon Free Tier Limit: 512 MB
    const dbUsedMb = Number((dbBytes / (1024 * 1024)).toFixed(2));
    const dbAvailableMb = Number(Math.max(0, dbLimitMb - dbUsedMb).toFixed(2));
    const dbPercentUsed = Number(((dbUsedMb / dbLimitMb) * 100).toFixed(1));

    // 2. Query real Vercel Blob media storage (with cursor pagination)
    let blobFilesCount = 0;
    let blobBytes = 0;
    let mediaStatus: 'healthy' | 'degraded' | 'unconfigured' = 'unconfigured';
    const blobToken = process.env.BLOB_READ_WRITE_TOKEN;
    if (blobToken) {
      try {
        let cursor: string | undefined;
        let pages = 0;
        do {
          const page = await list({ token: blobToken, cursor, limit: 1000 });
          blobFilesCount += page.blobs.length;
          blobBytes += page.blobs.reduce((sum, b) => sum + b.size, 0);
          cursor = page.hasMore ? page.cursor : undefined;
          pages += 1;
        } while (cursor && pages < 10);
        mediaStatus = 'healthy';
      } catch (err) {
        console.warn('Vercel Blob list query warning:', err);
        mediaStatus = 'degraded';
      }
    }
    const blobLimitMb = 1024; // Vercel Blob Free Tier Limit: 1.0 GB
    const blobUsedMb = Number((blobBytes / (1024 * 1024)).toFixed(2));
    const blobAvailableMb = Number(Math.max(0, blobLimitMb - blobUsedMb).toFixed(2));
    const blobPercentUsed = Number(((blobUsedMb / blobLimitMb) * 100).toFixed(1));

    // 3. Fetch branch nodes & real table count
    const [nodes, tableCountRes] = await Promise.all([
      db.query.branchNodes.findMany(),
      db.execute(
        sql`SELECT count(*)::int AS cnt FROM information_schema.tables WHERE table_schema = 'public' AND table_type = 'BASE TABLE'`
      ),
    ]);
    const realTablesCount = Number(
      (tableCountRes.rows?.[0] as { cnt?: number } | undefined)?.cnt || 38
    );

    // 4. Fetch counts + real today's transactions per branch (PKT)
    const todayPkt = getTodayPktDateString();
    const [prodCount, ordCount, custCount, todayByBranch] = await Promise.all([
      db.select({ count: sql<number>`count(*)` }).from(products),
      db.select({ count: sql<number>`count(*)` }).from(orders),
      db.select({ count: sql<number>`count(*)` }).from(customers),
      db
        .select({
          branchId: orders.branchId,
          count: sql<number>`count(*)`,
        })
        .from(orders)
        .where(
          and(
            gte(orders.createdAt, pktStartOfDay(todayPkt)),
            lte(orders.createdAt, pktEndOfDay(todayPkt)),
            ne(orders.orderStatus, 'Cancelled')
          )
        )
        .groupBy(orders.branchId),
    ]);
    const todayTxMap = new Map(todayByBranch.map((r) => [r.branchId, Number(r.count || 0)]));

    return NextResponse.json({
      success: true,
      database: {
        status: 'healthy',
        provider: 'Neon Serverless PostgreSQL',
        latencyMs: dbLatencyMs,
        branch: 'production',
        tablesCount: realTablesCount,
        bytes: dbBytes,
        usedMb: dbUsedMb,
        limitMb: dbLimitMb,
        availableMb: dbAvailableMb,
        percentUsed: dbPercentUsed,
        usedFormatted: `${dbUsedMb} MB`,
        limitFormatted: `${dbLimitMb} MB`,
        availableFormatted: `${dbAvailableMb} MB remaining`,
      },
      media: {
        status: mediaStatus,
        provider: 'Vercel Blob Storage',
        storeId: blobToken ? 'Configured' : 'Not Configured',
        bytes: blobBytes,
        usedMb: blobUsedMb,
        limitMb: blobLimitMb,
        availableMb: blobAvailableMb,
        percentUsed: blobPercentUsed,
        usedFormatted: blobUsedMb >= 1 ? `${blobUsedMb} MB` : `${(blobBytes / 1024).toFixed(1)} KB`,
        limitFormatted: '1.0 GB',
        availableFormatted:
          blobAvailableMb >= 1000
            ? `${(blobAvailableMb / 1024).toFixed(2)} GB remaining`
            : `${blobAvailableMb} MB remaining`,
        filesCount: blobFilesCount,
      },
      counts: {
        products: Number(prodCount[0]?.count || 0),
        orders: Number(ordCount[0]?.count || 0),
        customers: Number(custCount[0]?.count || 0),
      },
      branchNodes: nodes.map((n) => ({
        id: n.id,
        branchId: n.branchId,
        counterName: n.counterName,
        ipAddress: n.ipAddress,
        pingLatency: `${n.pingLatencyMs}ms`,
        status: n.status,
        lastSync: n.lastSyncTime.toISOString(),
        todayTransactions: todayTxMap.get(n.branchId) ?? 0,
        syncHealth: n.syncHealth,
      })),
      timestamp: new Date().toISOString(),
    });
  } catch (error) {
    console.error('GET /api/system-health error:', error);
    return NextResponse.json(
      {
        success: false,
        error: 'System health check failed',
        database: { status: 'unhealthy', error: 'Database connectivity check failed' },
      },
      { status: 500 }
    );
  }
}
