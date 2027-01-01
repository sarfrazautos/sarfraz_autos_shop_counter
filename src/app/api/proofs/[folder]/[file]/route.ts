import { GetObjectCommand } from '@aws-sdk/client-s3';
import { NextRequest, NextResponse } from 'next/server';
import { requireAdmin, requirePermission } from '@/lib/session';
import { getR2Client, getR2Config, privateBucket } from '@/lib/r2';
import { isProofPath } from '@/lib/proof-path';

export async function GET(req: NextRequest, { params }: { params: Promise<{ folder: string; file: string }> }) {
  const { folder, file } = await params;
  const auth = folder === 'payment-slips' || folder === 'orders'
    ? await requirePermission(req, ['counter', 'orders', 'sale-returns']) : await requireAdmin(req);
  if (auth.errorResponse) return auth.errorResponse;
  const key = folder + '/' + file;
  const config = getR2Config();
  const bucket = privateBucket();
  if (!config || !bucket || !isProofPath('/api/proofs/' + key)) return new NextResponse(null, { status: 404 });
  try {
    const object = await getR2Client(config).send(new GetObjectCommand({ Bucket: bucket, Key: key }));
    if (!object.Body) return new NextResponse(null, { status: 404 });
    return new Response(object.Body.transformToWebStream(), { headers: {
      'Content-Type': object.ContentType || 'application/octet-stream',
      'Cache-Control': 'private, no-store', 'X-Content-Type-Options': 'nosniff',
      'Content-Security-Policy': "default-src 'none'; sandbox", 'Cross-Origin-Resource-Policy': 'same-origin'
    } });
  } catch {
    return new NextResponse(null, { status: 404 });
  }
}
