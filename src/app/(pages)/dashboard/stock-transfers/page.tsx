import { AppShell } from "@/components/app-shell";
import { StockTransfersView } from "@/components/StockTransfers/stock-transfers-view";
import type { Metadata } from "next";

export const metadata: Metadata = {
	title: "Branch Stock Transfers | Sarfraz Autos",
	description: "Move spare parts inventory between branches without payment or khata impact.",
};

export default function StockTransfersPage() {
	return (
		<AppShell pathname="/dashboard/stock-transfers">
			<StockTransfersView />
		</AppShell>
	);
}
