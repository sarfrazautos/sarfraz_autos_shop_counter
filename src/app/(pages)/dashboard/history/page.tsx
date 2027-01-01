import { Suspense } from "react";
import { redirect } from "next/navigation";
import { getAdminSession } from "@/lib/session";
import { AppShell } from "@/components/app-shell";
import { RecordsHistory } from "@/components/records-history";

export const metadata = { title: "Deleted Records & History" };

export default function HistoryPage() {
  return <Suspense fallback={<p className="p-6">Loading history…</p>}><AdminHistory /></Suspense>;
}

async function AdminHistory() {
  const session = await getAdminSession();
  if (session?.userType !== "admin") redirect("/dashboard");
  return <AppShell pathname="/dashboard/history"><RecordsHistory /></AppShell>;
}
