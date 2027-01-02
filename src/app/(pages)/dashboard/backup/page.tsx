import { Suspense } from "react";
import { redirect } from "next/navigation";
import { getAdminSession } from "@/lib/session";
import { AppShell } from "@/components/app-shell";
import { BackupView } from "@/components/backup-view";
import { getTodayPktDateString } from "@/lib/date-utils";

export const metadata = { title: "Backup & Export" };

export default function BackupPage() {
	return <Suspense fallback={<p className="p-6">Loading downloads...</p>}><AdminBackup /></Suspense>;
}

async function AdminBackup() {
	const session = await getAdminSession();
	if (session?.userType !== "admin") redirect("/dashboard");
	return <AppShell pathname="/dashboard/backup"><BackupView initialToday={getTodayPktDateString()} /></AppShell>;
}
