import { randomBytes, randomUUID, createHash } from 'node:crypto';
import { NextRequest, NextResponse } from 'next/server';
import { requireAdmin } from '@/lib/session';
import { getTxDb } from '@/db';
import { riderDeviceTokens, deliveryRiders } from '@/schema';
import { eq } from 'drizzle-orm';

export async function POST(req: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const auth = await requireAdmin(req);
  if (auth.errorResponse) return auth.errorResponse;
  const { id } = await params;
  const { action } = await req.json();
  if (action !== 'revoke' && action !== 'replace') return new NextResponse(null, { status: 400 });
  const token = randomBytes(32).toString('base64url');
  const found = await getTxDb().transaction(async tx => {
    const [rider] = await tx.select({ id: deliveryRiders.id }).from(deliveryRiders)
      .where(eq(deliveryRiders.id, id)).for('update');
    if (!rider) return false;
    await tx.update(riderDeviceTokens).set({ isRevoked: true }).where(eq(riderDeviceTokens.riderId, id));
    if (action === 'replace') await tx.insert(riderDeviceTokens).values({
      id: randomUUID(), riderId: id, tokenHash: createHash('sha256').update(token).digest('hex'),
      expiresAt: new Date(Date.now() + 24 * 60 * 60 * 1000)
    });
    return true;
  });
  if (!found) return new NextResponse(null, { status: 404 });
  return NextResponse.json({ token: action === 'replace' ? token : null }, { headers: { 'Cache-Control': 'no-store' } });
}
