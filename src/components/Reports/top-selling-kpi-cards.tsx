"use client";

import { Card } from "@/components/ui/card";
import type { TopSellingProductItem, TopSellingSummary } from "@/lib/api/reports/reports-api";

interface TopSellingKpiCardsProps {
	summary: TopSellingSummary;
	period: string;
	highlights: {
		topByVolume: TopSellingProductItem | null;
		topByRevenue: TopSellingProductItem | null;
		topByFrequency: TopSellingProductItem | null;
	};
}

export function TopSellingKpiCards({ summary, highlights, period }: TopSellingKpiCardsProps) {
	const { topByVolume: volume, topByRevenue: revenue, topByFrequency: frequency } = highlights;
	const stats = [
		["Revenue (PKR)", summary.totalRevenue.toLocaleString("en-PK", {minimumFractionDigits:2,maximumFractionDigits:2})],
		["Units sold", summary.totalUnitsSold.toLocaleString()],
		["Products sold", summary.distinctProductsCount.toLocaleString()],
		["Invoices", summary.totalInvoicesCount.toLocaleString()],
	];
	const leaders = [
		{ label:"Most units", item:volume, amount:volume && volume.unitsSold.toLocaleString()+" units",
			detail:volume && volume.shareOfUnits+"% of units" },
		{ label:"Highest revenue", item:revenue, amount:revenue && "Rs. "+revenue.totalRevenue.toLocaleString(),
			detail:revenue && revenue.shareOfRev+"% of revenue" },
		{ label:"Most invoiced", item:frequency, amount:frequency && frequency.ordersCount+" invoices",
			detail:frequency && summary.totalInvoicesCount ? Math.round(frequency.ordersCount*100/summary.totalInvoicesCount)+"% of invoices" : "" },
	];
	return <Card className="gap-0 py-0 shadow-xs">
		<div className="flex flex-wrap items-center justify-between gap-2 px-5 pt-4">
			<h2 className="font-semibold">Sales overview</h2>
			<span className="text-xs text-muted-foreground">{period}</span>
		</div>
		<dl className="grid grid-cols-1 gap-y-4 py-4 @min-[390px]:grid-cols-2 @min-[720px]:grid-cols-[1.3fr_1fr_1fr_1fr] @min-[720px]:divide-x">
			{stats.map(([label,value])=><div key={label} className="px-5">
				<dt className="text-xs text-muted-foreground">{label}</dt>
				<dd className="mt-1 text-xl font-semibold tracking-tight tabular-nums @min-[900px]:text-2xl">{value}</dd>
			</div>)}
		</dl>
		{volume && <div className="border-t bg-muted/25 px-5 py-4">
			<h3 className="mb-2 text-xs font-medium text-muted-foreground">Highlights from the ranked products</h3>
			<div className="grid gap-4 @min-[720px]:grid-cols-3">
				{leaders.map(({label,item,amount,detail}) => item && <div key={label} className="min-w-0">
					<div className="text-xs text-muted-foreground">{label}</div>
					<p className="my-0.5 truncate font-medium" title={[item.name,item.sku,item.bikeModel].join(" · ")}>{item.name}</p>
					<p className="text-xs tabular-nums">{amount}<span className="text-muted-foreground"> · {detail}</span></p>
				</div>)}
			</div>
		</div>}
	</Card>;
}
