import { Suspense } from "react";
import { connection } from "next/server";
import { Skeleton } from "@/components/ui/skeleton";
import { AppShell } from "@/components/app-shell";
import { HelpCenterView } from "@/components/Help/help-center-view";
import { readFile } from "node:fs/promises";
import { join } from "node:path";
import { getAdminSession } from "@/lib/session";
import { filterNavGroupsForSession } from "@/components/app-shared";

const files = [
  "overview",
  "auth",
  "help",
  "products",
  "product-groups",
  "products-add",
  "products-edit",
  "products-upload",
  "products-price-updater",
  "trade-schemes",
  "branch-transfers",
  "counter",
  "orders",
  "orders-edit",
  "sale-returns",
  "couriers",
  "vendors",
  "purchases",
  "purchases-new",
  "purchases-edit",
  "ledger",
  "vendor-ledger",
  "cash-receiving",
  "bank-accounts",
  "cash-register",
  "reports-top-selling",
  "reports-aging",
  "vendor-aging",
  "reports-profit",
  "reports-balance-sheet",
  "team",
  "access",
  "map",
  "rider",
  "attendance",
  "attendance-history",
  "notifications",
  "history",
  "backup",
  "system-health"
];

const parents: Record<string,string> = {
	"products-edit":"products", "purchases-edit":"purchases", "orders-edit":"orders",
	"vendor-ledger":"ledger", "vendor-aging":"reports/aging", rider:"map",
};

async function HelpGuides() {
	await connection();
	const session = await getAdminSession();
	const allowed = new Set(filterNavGroupsForSession(session).flatMap(group =>
		group.items.flatMap(item => [item.path, ...(item.subItems ?? []).map(sub => sub.path)])));
	const guides = await Promise.all(files.map(async id => {
		const source = await readFile(join(process.cwd(), "src/components/Help/guides", id + ".md"), "utf8");
		const [meta, ...lines] = source.split(/\r?\n/);
		const [group, slug] = meta.slice(5,-4).split(" | ");
		const markdown = lines.join("\n").trim();
		const title = lines[0].slice(2);
		const path = id === "overview" ? "/dashboard" : "/dashboard/" + (parents[id] ?? slug);
		const href = id !== "help" && id !== "auth" && (allowed.has(path) || id === "notifications") ? path : "";
		return { id, title, group, markdown, href };
	}));
	return <HelpCenterView guides={guides} />;
}

export default function HelpCenterPage() {
	return (
		<AppShell pathname="/dashboard/help">
			<Suspense fallback={
				<div role="status" aria-label="Loading Help Center" className="space-y-5">
					<Skeleton className="h-11 w-48" />
					<div className="grid gap-5 lg:grid-cols-[16rem_1fr]">
						<Skeleton className="h-48 lg:h-96" />
						<Skeleton className="h-96" />
					</div>
				</div>
			}>
				<HelpGuides />
			</Suspense>
		</AppShell>
	);
}

