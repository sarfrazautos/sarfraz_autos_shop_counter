import { Suspense } from "react";
import { redirect } from "next/navigation";
import { getAdminSession } from "@/lib/session";
import { AppShell } from "@/components/app-shell";
import { ProfitReport } from "@/components/Reports/profit";

export const metadata = { title: "Profit & Loss | Sarfraz Autos" };

export default function ProfitPage() {
  return <Suspense fallback={<p className="p-6">Loading report…</p>}><AdminReport /></Suspense>;
}

async function AdminReport() {
  const session = await getAdminSession();
  if (session?.userType !== "admin") redirect("/dashboard");
  return <AppShell pathname="/dashboard/reports/profit"><ProfitReport /></AppShell>;
}
