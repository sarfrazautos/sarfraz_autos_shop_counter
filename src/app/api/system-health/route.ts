import { requireAdmin } from '@/lib/session';
import { NextRequest, NextResponse } from 'next/server';
import { db } from '@/db';
import { branchNodes, products, orders, customers } from '@/schema';
import { sql, and, gte, lte, ne } from 'drizzle-orm';
import { getTodayPktDateString, pktStartOfDay, pktEndOfDay } from '@/lib/date-utils';
import { getR2Config, listR2Usage } from '@/lib/r2';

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

    // 2. Query real Cloudflare R2 media storage (10 GB Free Tier)
    let mediaFilesCount = 0;
    let mediaBytes = 0;
    let mediaStatus: 'healthy' | 'degraded' | 'unconfigured' = 'unconfigured';
    const r2Config = getR2Config();
    if (r2Config) {
      try {
        const usage = await listR2Usage();
        mediaFilesCount = usage.filesCount;
        mediaBytes = usage.totalBytes;
        mediaStatus = 'healthy';
      } catch (err) {
        console.warn('Cloudflare R2 list query warning:', err);
        mediaStatus = 'degraded';
      }
    }
    const mediaLimitMb = 10240; // Cloudflare R2 Free Tier Limit: 10 GB
    const mediaUsedMb = Number((mediaBytes / (1024 * 1024)).toFixed(2));
    const mediaAvailableMb = Number(Math.max(0, mediaLimitMb - mediaUsedMb).toFixed(2));
    const mediaPercentUsed = Number(((mediaUsedMb / mediaLimitMb) * 100).toFixed(2));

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
        provider: 'Cloudflare R2 Storage',
        storeId: r2Config ? r2Config.bucketName : 'Not Configured',
        bytes: mediaBytes,
        usedMb: mediaUsedMb,
        limitMb: mediaLimitMb,
        availableMb: mediaAvailableMb,
        percentUsed: mediaPercentUsed,
        usedFormatted: mediaUsedMb >= 1 ? `${mediaUsedMb} MB` : `${(mediaBytes / 1024).toFixed(1)} KB`,
        limitFormatted: '10.0 GB',
        availableFormatted:
          mediaAvailableMb >= 1000
            ? `${(mediaAvailableMb / 1024).toFixed(2)} GB remaining`
            : `${mediaAvailableMb} MB remaining`,
        filesCount: mediaFilesCount,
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
