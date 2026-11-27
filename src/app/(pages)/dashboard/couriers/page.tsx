import { AppShell } from "@/components/app-shell";
import { CouriersView } from "@/components/Couriers/couriers-view";
import type { Metadata } from "next";

export const metadata: Metadata = {
	title: "Couriers & COD Ledger | Sarfraz Autos",
	description: "Dynamic courier companies, COD tax/fee percentages, dispatch receivables, and settlement khata.",
};

export default function CouriersPage() {
	return (
		<AppShell pathname="/dashboard/couriers">
			<CouriersView />
		</AppShell>
	);
}
