import { AppShell } from "@/components/app-shell";
import { CashRegisterView } from "@/components/CashRegister/cash-register-view";
import type { Metadata } from "next";

export const metadata: Metadata = {
	title: "Day-End Cash Register | Sarfraz Autos",
	description: "Daily counter opening cash, live cash sales & recoveries, shop expenses, and day-end cash closing.",
};

export default function CashRegisterPage() {
	return (
		<AppShell pathname="/dashboard/cash-register">
			<CashRegisterView />
		</AppShell>
	);
}
