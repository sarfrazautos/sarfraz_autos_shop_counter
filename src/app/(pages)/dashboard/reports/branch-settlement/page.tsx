import { AppShell } from "@/components/app-shell";
import { BranchSettlementView } from "@/components/StockTransfers/branch-settlement-view";
import type { Metadata } from "next";

export const metadata: Metadata = {
	title: "Branch Settlement & Monthly Report | Sarfraz Autos",
	description:
		"Inter-branch stock transfer valuation, receivable/payable ledger, monthly net settlement, and payment history.",
};

export default function BranchSettlementPage() {
	return (
		<AppShell pathname="/dashboard/reports/branch-settlement">
			<div className="space-y-4">
				<div>
					<h1 className="font-heading font-black text-xl text-foreground">
						Branch-to-Branch Settlement & Monthly Report
					</h1>
					<p className="text-xs text-muted-foreground mt-0.5">
						Track inter-branch stock values at purchase cost, monthly net balances, and settlement payments.
					</p>
				</div>
				<BranchSettlementView />
			</div>
		</AppShell>
	);
}
