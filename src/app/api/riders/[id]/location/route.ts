import crypto from 'node:crypto';
import { NextRequest, NextResponse } from 'next/server';
import { z } from 'zod';
import { db } from '@/db';
import { deliveryRiders, riderLocationLogs } from '@/schema';
import { eq, desc } from 'drizzle-orm';
import { requireAdmin, verifyRiderDeviceToken } from '@/lib/session';
import { checkRateLimit } from '@/lib/security/upload-guards';

const locationPingSchema = z.object({
  latitude: z.coerce.number().finite().min(-90).max(90),
  longitude: z.coerce.number().finite().min(-180).max(180),
  speedKmh: z.coerce.number().finite().min(0).max(250).optional().default(0),
  status: z.enum(['idle', 'en_route_delivery', 'offline']).optional(),
});

export async function GET(
  req: NextRequest,
  { params }: { params: Promise<{ id: string }> }
) {
  try {
    const authCheck = await requireAdmin(req);
    if (authCheck.errorResponse) return authCheck.errorResponse;

    const { id } = await params;

    const logs = await db
      .select()
      .from(riderLocationLogs)
      .where(eq(riderLocationLogs.riderId, id))
      .orderBy(desc(riderLocationLogs.recordedAt))
      .limit(50);

    return NextResponse.json({
      success: true,
      data: logs.map((l) => ({
        id: l.id,
        lat: Number(l.latitude),
        lng: Number(l.longitude),
        speed: l.speedKmh ? Number(l.speedKmh) : 0,
        time: l.recordedAt.toISOString(),
      })),
    });
  } catch (error) {
    console.error('GET /api/riders/[id]/location error:', error);
    return NextResponse.json(
      { success: false, error: 'Failed to fetch rider location logs' },
      { status: 500 }
    );
  }
}

export async function POST(
  req: NextRequest,
  { params }: { params: Promise<{ id: string }> }
) {
  try {
    const { id: riderId } = await params;
    const deviceToken = req.headers.get('x-rider-token');
    const isDeviceValid = await verifyRiderDeviceToken(riderId, deviceToken);
    if (!isDeviceValid) {
      const authCheck = await requireAdmin(req);
      if (authCheck.errorResponse) return authCheck.errorResponse;
    }

    if (!checkRateLimit(`rider-ping:${riderId}`, 30, 60 * 1000)) {
      return NextResponse.json(
        { success: false, error: 'Too many location updates. Please wait briefly.' },
        { status: 429 }
      );
    }

    const body = await req.json();
    const parsed = locationPingSchema.safeParse(body);
    if (!parsed.success) {
      return NextResponse.json(
        { success: false, error: parsed.error.issues[0]?.message || 'Invalid location payload' },
        { status: 400 }
      );
    }

    const { latitude, longitude, speedKmh, status } = parsed.data;
    const riderExists = await db.query.deliveryRiders.findFirst({
      where: eq(deliveryRiders.id, riderId),
      columns: { id: true },
    });
    if (!riderExists) {
      return NextResponse.json({ success: false, error: 'Rider not found' }, { status: 404 });
    }

    const logId = `RLL-${crypto.randomUUID().slice(0, 12).toUpperCase()}`;
    const now = new Date();

    await db.insert(riderLocationLogs).values({
      id: logId,
      riderId,
      latitude: latitude.toFixed(6),
      longitude: longitude.toFixed(6),
      speedKmh: speedKmh.toFixed(2),
      recordedAt: now,
    });

    const updatePayload: Partial<typeof deliveryRiders.$inferInsert> = {
      currentLatitude: latitude.toFixed(6),
      currentLongitude: longitude.toFixed(6),
      lastPingAt: now,
    };

    if (status) {
      updatePayload.currentStatus = status;
    }

    await db
      .update(deliveryRiders)
      .set(updatePayload)
      .where(eq(deliveryRiders.id, riderId));

    return NextResponse.json({
      success: true,
      data: {
        riderId,
        lat: latitude,
        lng: longitude,
        recordedAt: now.toISOString(),
      },
    });
  } catch (error) {
    console.error('POST /api/riders/[id]/location error:', error);
    return NextResponse.json(
      { success: false, error: 'Failed to update rider location' },
      { status: 500 }
    );
  }
}
