import { AppShell } from "@/components/app-shell";
import { CashReceivingView } from "@/components/CashReceiving/cash-receiving-view";
import type { Metadata } from "next";

export const metadata: Metadata = {
	title: "Cash & Online Receiving | Sarfraz Autos",
	description: "Record customer cash and bank receipts, update khata balances, and print payment receipt slips.",
};

export default function CashReceivingPage() {
	return (
		<AppShell pathname="/dashboard/cash-receiving">
			<CashReceivingView />
		</AppShell>
	);
}
