import { Cloud, Database, Package, ShoppingCart, Users } from "lucide-react";
import type { SystemHealthData } from "@/lib/api/system-health/system-health-api";
import { Badge } from "@/components/ui/badge";
import { Card } from "@/components/ui/card";

function StorageCard({ storage }: { storage: SystemHealthData["database"] | SystemHealthData["media"] }) {
	const database = "tablesCount" in storage;
	const Icon = database ? Database : Cloud;
	const title = database ? "Database" : "File storage";
	const available = storage.status === "healthy";
	const warning = storage.percentUsed > 85;
	const status = !available
		? storage.status === "unconfigured" ? "Not configured" : "Unavailable"
		: storage.percentUsed >= 100 ? "Limit reached" : warning ? "Low space" : "Healthy";

	return (
		<Card className="min-w-0 gap-5 rounded-xl p-5 shadow-none">
			<div className="flex flex-wrap items-center justify-between gap-2">
				<div className="flex items-center gap-3">
					<div className="grid size-10 place-items-center rounded-lg bg-muted"><Icon className="size-5" /></div>
					<div>
						<h2 className="font-semibold">{title}</h2>
						<p className="text-xs text-muted-foreground">{storage.provider}</p>
					</div>
				</div>
				<Badge variant="secondary" className={available && !warning
					? "bg-emerald-500/10 text-emerald-700 dark:text-emerald-400"
					: "bg-amber-500/10 text-amber-800 dark:text-amber-300"}>
					<span className="size-1.5 rounded-full bg-current" />{status}
				</Badge>
			</div>
			{available ? (
				<>
					<div className="space-y-3 tabular-nums">
						<div className="flex flex-wrap items-baseline gap-x-2">
							<strong className="text-2xl font-semibold tracking-tight">{storage.usedFormatted}</strong>
							<span className="text-sm text-muted-foreground">of {storage.limitFormatted}</span>
						</div>
						<progress aria-label={title + " usage"} value={Math.min(100, storage.percentUsed)} max={100}
							className="block h-2 w-full appearance-none overflow-hidden rounded-full bg-muted accent-current [&::-webkit-progress-bar]:bg-muted [&::-webkit-progress-value]:bg-current [&::-moz-progress-bar]:bg-current"
							style={{ color: warning ? "var(--destructive)" : "var(--foreground)" }} />
						<div className="flex flex-wrap justify-between gap-2 text-xs text-muted-foreground">
							<span>{storage.percentUsed}% used</span><span>{storage.availableFormatted}</span>
						</div>
					</div>
					<div className="mt-auto flex flex-wrap justify-between gap-2 border-t pt-4 text-sm tabular-nums">
						{database ? (
							<><span>{storage.tablesCount.toLocaleString()} tables</span><span>Response time {storage.latencyMs} ms</span></>
						) : <span>{storage.filesCount.toLocaleString()} files</span>}
					</div>
				</>
			) : (
				<p className="my-auto text-sm text-muted-foreground">
					{storage.status === "unconfigured" ? "Connect file storage to see usage." : "Usage could not be measured."}
				</p>
			)}
		</Card>
	);
}

export function StorageMetricsCards({ health }: { health: SystemHealthData }) {
	const totals = [
		{ label: "Products", count: health.counts.products, icon: Package },
		{ label: "Orders", count: health.counts.orders, icon: ShoppingCart },
		{ label: "Customers", count: health.counts.customers, icon: Users },
	];

	return (
		<>
			<div className="grid grid-cols-1 gap-4 @3xl:grid-cols-2">
				<StorageCard storage={health.database} />
				<StorageCard storage={health.media} />
			</div>
			<Card className="gap-0 rounded-xl py-0 shadow-none">
				<h2 className="border-b px-5 py-4 font-semibold">Shop records</h2>
				<dl className="grid divide-y @xl:grid-cols-3 @xl:divide-x @xl:divide-y-0">
					{totals.map(({ label, icon: Icon, count }) => (
						<div key={label} className="flex items-center justify-between gap-2 p-5 @xl:flex-col @xl:items-start">
							<dt className="flex items-center gap-2 text-sm text-muted-foreground"><Icon className="size-4" />{label}</dt>
							<dd className="text-2xl font-semibold tabular-nums">{count.toLocaleString()}</dd>
						</div>
					))}
				</dl>
			</Card>
		</>
	);
}
