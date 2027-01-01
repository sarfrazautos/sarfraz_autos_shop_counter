import crypto from 'node:crypto';
import { requirePermission } from '@/lib/session';
import { NextRequest, NextResponse } from 'next/server';
import { checkRateLimit, isImageMagic, isPdfMagic } from '@/lib/security/upload-guards';
import { getR2Config, isPublicUploadFolder, privateBucket, uploadToR2 } from '@/lib/r2';

const MAX_UPLOAD_BYTES = 8 * 1024 * 1024; // 8 MB
const ALLOWED_FOLDERS = new Set(['products', 'slips', 'payment-slips', 'bills', 'vendors', 'orders', 'general']);
const STAFF_ALLOWED_FOLDERS = new Set(['slips', 'payment-slips', 'orders']);
const MIME_TO_EXT: Record<string, string> = {
  'image/jpeg': '.jpg',
  'image/jpg': '.jpg',
  'image/png': '.png',
  'image/webp': '.webp',
  'application/pdf': '.pdf',
};

export async function POST(req: NextRequest) {
  try {
    const authCheck = await requirePermission(req, ['counter', 'orders', 'sale-returns']);
    if (authCheck.errorResponse) return authCheck.errorResponse;

    if (!checkRateLimit(`upload:${authCheck.user.email}`, 30, 10 * 60 * 1000)) {
      return NextResponse.json(
        { success: false, error: 'Too many upload requests. Please wait a few minutes.' },
        { status: 429 }
      );
    }

    const contentLengthHeader = req.headers.get('content-length');
    if (contentLengthHeader) {
      const contentLength = Number(contentLengthHeader);
      if (Number.isFinite(contentLength) && contentLength > MAX_UPLOAD_BYTES + 1024 * 1024) {
        return NextResponse.json(
          { success: false, error: 'Upload payload exceeds the 8 MB limit.' },
          { status: 413 }
        );
      }
    }

    const formData = await req.formData();
    const file = formData.get('file') as File | null;

    if (!file || !(file instanceof File)) {
      return NextResponse.json(
        { success: false, error: 'No file provided in form data' },
        { status: 400 }
      );
    }

    if (file.size <= 0 || file.size > MAX_UPLOAD_BYTES) {
      return NextResponse.json(
        { success: false, error: 'File size must be between 1 byte and 8 MB.' },
        { status: 413 }
      );
    }

    const mime = (file.type || '').toLowerCase();
    const ext = MIME_TO_EXT[mime];
    if (!ext) {
      return NextResponse.json(
        { success: false, error: 'Unsupported file type. Allowed: JPG, PNG, WebP, PDF.' },
        { status: 415 }
      );
    }

    const rawFolder = String(formData.get('folder') || 'products').trim().toLowerCase();
    if (!ALLOWED_FOLDERS.has(rawFolder)) {
      return NextResponse.json(
        { success: false, error: 'Invalid upload folder.' },
        { status: 400 }
      );
    }
    if (authCheck.user.userType === 'staff' && !STAFF_ALLOWED_FOLDERS.has(rawFolder)) {
      return NextResponse.json(
        { success: false, error: 'Forbidden: Staff accounts can only upload order slips.' },
        { status: 403 }
      );
    }

    const bytes = new Uint8Array(await file.arrayBuffer());
    const magicValid = mime === 'application/pdf' ? isPdfMagic(bytes) : isImageMagic(bytes, mime);
    if (!magicValid) {
      return NextResponse.json(
        { success: false, error: 'File content does not match declared MIME type.' },
        { status: 415 }
      );
    }

    if (!getR2Config()) {
      return NextResponse.json(
        { success: false, error: 'File storage is not configured on the server.' },
        { status: 500 }
      );
    }

    if (!isPublicUploadFolder(rawFolder) && !privateBucket()) {
      return NextResponse.json({ success: false, error: 'Private storage is required for this file type.' }, { status: 503 });
    }
    const path = `${rawFolder}/${crypto.randomUUID()}${ext}`;
    const uploaded = await uploadToR2(path, Buffer.from(bytes), mime);

    return NextResponse.json({
      success: true,
      url: uploaded.url,
      pathname: uploaded.pathname,
      size: file.size,
      contentType: uploaded.contentType,
    });
  } catch (error) {
    console.error('File upload to Cloudflare R2 failed:', error);
    return NextResponse.json(
      {
        success: false,
        error: 'Failed to upload file. Please try again.',
      },
      { status: 500 }
    );
  }
}
