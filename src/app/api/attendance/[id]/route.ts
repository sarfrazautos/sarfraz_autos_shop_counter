import { requireAdmin } from '@/lib/session';
import { NextRequest, NextResponse } from 'next/server';
import { db } from '@/db';
import { attendanceRecords } from '@/schema';
import { eq } from 'drizzle-orm';

export async function DELETE(
  req: NextRequest,
  { params }: { params: Promise<{ id: string }> }
) {
  try {
    const authCheck = await requireAdmin(req);
    if (authCheck.errorResponse) return authCheck.errorResponse;

    const { id } = await params;
    const cleanId = id?.trim();
    if (!cleanId) {
      return NextResponse.json(
        { success: false, error: 'Attendance record ID is required' },
        { status: 400 }
      );
    }

    const deleted = await db
      .delete(attendanceRecords)
      .where(eq(attendanceRecords.id, cleanId))
      .returning({ id: attendanceRecords.id });

    if (deleted.length === 0) {
      return NextResponse.json(
        { success: false, error: 'Attendance record not found' },
        { status: 404 }
      );
    }

    return NextResponse.json({
      success: true,
      message: 'Attendance entry deleted successfully',
    });
  } catch (error) {
    console.error('DELETE /api/attendance/[id] error:', error);
    return NextResponse.json(
      { success: false, error: 'Failed to delete attendance entry' },
      { status: 500 }
    );
  }
}
