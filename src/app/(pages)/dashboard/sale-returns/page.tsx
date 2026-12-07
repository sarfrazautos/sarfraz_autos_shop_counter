import { AppShell } from "@/components/app-shell";
import { SaleReturnsView } from "@/components/SaleReturns/sale-returns-view";
import type { Metadata } from "next";

export const metadata: Metadata = {
	title: "Sale Returns | Sarfraz Autos",
	description: "Process customer sale returns, restore branch stock, and credit customer Khata.",
};

export default function SaleReturnsPage() {
	return (
		<AppShell pathname="/dashboard/sale-returns">
			<SaleReturnsView />
		</AppShell>
	);
}
