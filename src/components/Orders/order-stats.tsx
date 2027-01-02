import { Card } from "@/components/ui/card";
import { ShoppingBag, TrendingUp, Clock } from "lucide-react";
interface OrderStatsProps {
	totalOrders: number;
	totalRevenue: number;
	pendingCount: number;
	loading?: boolean;
}

export function OrderStatsCards({ totalOrders, totalRevenue, pendingCount, loading }: OrderStatsProps) {
	const metrics = [
		{ label: "Orders", value: totalOrders, icon: ShoppingBag },
		{ label: "Billed sales", value: totalRevenue, icon: TrendingUp, currency: true },
		{ label: "Pending or in progress", value: pendingCount, icon: Clock },
	];

	return (
		<div className="grid gap-3 @2xl:grid-cols-3">
			{metrics.map(({ label, value, icon: Icon, currency }) => (
				<Card key={label} className="min-w-0 gap-2 p-4 shadow-none">
					<div className="flex items-center justify-between gap-2 text-sm text-muted-foreground">
						{label}<Icon className="size-4 shrink-0" />
					</div>
					<div className="wrap-anywhere text-xl font-semibold tracking-tight tabular-nums">
						{loading ? <span>&mdash;</span> : <>
							{currency && <span className="text-sm font-medium text-muted-foreground">Rs. </span>}
							{value.toLocaleString(undefined, { maximumFractionDigits: 2 })}
						</>}
					</div>
				</Card>
			))}
		</div>
	);
}
