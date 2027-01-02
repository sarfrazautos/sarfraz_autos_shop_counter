import { Card } from "@/components/ui/card";
import { Package, AlertTriangle, Layers, Banknote } from "lucide-react";

export interface ProductStats {
	totalCount: number;
	totalUnits: number;
	lowStockCount: number;
	totalValue: number;
}

interface ProductStatsProps {
	stats?: ProductStats;
}

export function ProductStatsCards({ stats }: ProductStatsProps) {
	const metrics = [
		{ label: "Products", value: stats?.totalCount, icon: Package },
		{ label: "Units in stock", value: stats?.totalUnits, icon: Layers },
		{ label: "Low or out of stock", value: stats?.lowStockCount, icon: AlertTriangle },
		{ label: "Wholesale value", value: stats?.totalValue, icon: Banknote, currency: true },
	];

	return (
		<div className="grid gap-3 @sm:grid-cols-2 @5xl:grid-cols-4">
			{metrics.map(({ label, value, icon: Icon, currency }) => (
				<Card key={label} className="min-w-0 gap-2 p-4 shadow-none">
					<div className="flex items-center justify-between gap-2 text-sm text-muted-foreground">
						{label}<Icon className="size-4 shrink-0" />
					</div>
					<div className="wrap-anywhere text-xl font-semibold tracking-tight tabular-nums">
						{value == null ? <span>&mdash;</span> : <>
							{currency && <span className="text-sm font-medium text-muted-foreground">Rs. </span>}
							{value.toLocaleString(undefined, { maximumFractionDigits: 2 })}
						</>}
					</div>
				</Card>
			))}
		</div>
	);
}
