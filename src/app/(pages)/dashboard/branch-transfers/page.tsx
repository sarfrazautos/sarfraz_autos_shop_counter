import { AppShell } from "@/components/app-shell";
import { BranchTransfersView } from "@/components/BranchTransfers/branch-transfers-view";
import type { Metadata } from "next";

export const metadata: Metadata = {
	title: "Branch Stock Transfers",
	description: "Send and receive stock between separate branches using Excel & PDF transfer slips.",
};

export default function BranchTransfersPage() {
	return (
		<AppShell pathname="/dashboard/branch-transfers">
			<BranchTransfersView />
		</AppShell>
	);
}
