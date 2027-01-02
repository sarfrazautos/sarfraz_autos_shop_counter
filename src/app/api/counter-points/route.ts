import { NextRequest, NextResponse } from "next/server";
import { getTxDb } from "@/db";
import { requirePermission } from "@/lib/session";
import { counterAccess, VIEW_POINTS } from "@/lib/scheme-permission";
import { rewardReport, rewardsReady } from "@/lib/orders/rewards";

export async function GET(req: NextRequest) {
  const auth = await requirePermission(req, "counter");
  if (auth.errorResponse) return auth.errorResponse;
  const { user } = auth;
  if (!counterAccess(user, VIEW_POINTS) || (user.userType === "staff" && !user.branchId))
    return NextResponse.json({ error: "Points access denied." }, { status: 403 });
  const id = req.nextUrl.searchParams.get("customer")?.trim();
  if (!id || id === "walkin" || id.length > 50)
    return NextResponse.json({ error: "Select a registered customer." }, { status: 400 });
  try {
    const groups = await getTxDb().transaction(async tx => {
      if (!await rewardsReady(tx)) throw new Error("Setup pending");
      const report = await rewardReport(tx, id, "all", 1, user.userType === "staff" ? user.branchId : undefined);
      return report.groups.map(({ code, name, points }) => ({ code, name, points }));
    });
    return NextResponse.json(groups, { headers: { "Cache-Control": "private, no-store" } });
  } catch {
    return NextResponse.json({ error: "Points unavailable." }, { status: 503 });
  }
}
