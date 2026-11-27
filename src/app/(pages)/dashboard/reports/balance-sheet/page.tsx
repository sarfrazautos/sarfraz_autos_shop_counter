import { AppShell } from "@/components/app-shell";
import { BalanceSheetView } from "@/components/Reports/balance-sheet-view";
import type { Metadata } from "next";

export const metadata: Metadata = {
	title: "Business Balance Sheet | Sarfraz Autos",
	description: "Live stock cost value, vendor payables, customer receivables, courier COD receivables, and net business position.",
};

export default function BalanceSheetPage() {
	return (
		<AppShell pathname="/dashboard/reports/balance-sheet">
			<BalanceSheetView />
		</AppShell>
	);
}
