import { NextRequest, NextResponse } from "next/server";
import { getTxDb } from "@/db";
import { requireAdmin } from "@/lib/session";
import { rewardReport, rewardsReady } from "@/lib/orders/rewards";

export async function GET(req:NextRequest, {params}:{params:Promise<{id:string}>}) {
  const auth = await requireAdmin(req);
  if (auth.errorResponse) return auth.errorResponse;
  const {id} = await params;
  const code = req.nextUrl.searchParams.get("group") || "all";
  const page = Number(req.nextUrl.searchParams.get("page") || 1);
  if (!id || id==="walkin" || id.length>50 || !/^(all|none|[A-Z]{1,4})$/.test(code) ||
      !Number.isInteger(page) || page<1 || page>1000000)
    return NextResponse.json({error:"Check the customer, group and page."},{status:400});
  try {
    const report = await getTxDb().transaction(async tx =>
      await rewardsReady(tx) ? rewardReport(tx,id,code,page) : null);
    if (!report) return NextResponse.json({error:"Rewards setup is pending for this branch."},{status:503});
    return NextResponse.json(report,{headers:{"Cache-Control":"private, no-store"}});
  } catch {
    return NextResponse.json({error:"Could not load group activity. Try again."},{status:500});
  }
}
