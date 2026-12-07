import { NextRequest, NextResponse } from "next/server";
import { getAdminSession } from "@/lib/session";

export async function GET(req: NextRequest) {
	const user = await getAdminSession(req);
	if (!user) {
		return NextResponse.json(
			{ success: false, error: "Unauthorized" },
			{ status: 401 }
		);
	}
	return NextResponse.json({
		success: true,
		user: {
			name: user.name,
			email: user.email,
			role: user.role,
			userType: user.userType,
			teamMemberId: user.teamMemberId,
			branchId: user.branchId,
			allowedPages: user.allowedPages,
		},
	});
}
