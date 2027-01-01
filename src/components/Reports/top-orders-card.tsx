"use client";

import Link from "next/link";
import { ArrowUpRight } from "lucide-react";
import { Card } from "@/components/ui/card";
import type { TopOrderItem } from "@/lib/api/reports/reports-api";

interface TopOrdersCardProps {
	view: string;
	topOrders: TopOrderItem[];
	categoryBreakdown: { category: string; totalUnits: number; totalRevenue: number }[];
	bikeModelBreakdown: { bikeModel: string; totalUnits: number; totalRevenue: number }[];
	periodLabel: string;
}

const currency = new Intl.NumberFormat("en-PK", {minimumFractionDigits:2, maximumFractionDigits:2});
const date = new Intl.DateTimeFormat("en-GB", {day:"numeric", month:"short", year:"numeric", hour:"2-digit", minute:"2-digit", timeZone:"Asia/Karachi"});

export function TopOrdersCard({view,topOrders,categoryBreakdown,bikeModelBreakdown,periodLabel}: TopOrdersCardProps) {
	return <>
		<Card className={view === "orders" ? "gap-0 py-0" : "hidden print:block"}>
			<div className="border-b p-4">
				<h2 className="font-semibold">Largest orders</h2>
				<p className="text-xs text-muted-foreground">Full invoice amounts · {periodLabel}</p>
			</div>
			{!topOrders.length && <p className="p-8 text-center text-muted-foreground">No orders for these filters.</p>}
			<ol className="divide-y">
				{topOrders.map(o=><li key={o.id}>
					<Link href={`/dashboard/orders/edit/${encodeURIComponent(o.invoiceNumber)}`}
						className="grid items-center gap-2 px-4 py-3 hover:bg-muted/40 @min-[600px]:grid-cols-[1fr_1.5fr_auto]">
						<div>
							<span className="font-semibold">#{o.invoiceNumber}</span>
							<p className="text-xs text-muted-foreground">{o.createdAt && date.format(new Date(o.createdAt))}</p>
						</div>
						<div className="min-w-0 break-words">{o.customerName}
							<p className="text-xs text-muted-foreground">{[o.customerCity,o.orderType,o.paymentMethod].filter(Boolean).join(" · ")}</p>
						</div>
						<span className="flex items-center gap-2 font-semibold tabular-nums">Rs. {currency.format(o.totalAmount)}
							<ArrowUpRight className="size-4 text-muted-foreground" /></span>
					</Link>
				</li>)}
			</ol>
		</Card>
		<div className={view === "details" ? "grid gap-4 @min-[820px]:grid-cols-2" : "hidden print:grid"}>
			<Breakdown title="Categories" rows={categoryBreakdown.map(r=>({...r,name:r.category}))} />
			<Breakdown title="Bike models" rows={bikeModelBreakdown.map(r=>({...r,name:r.bikeModel}))} />
		</div>
	</>;
}

function Breakdown({title,rows}:{title:string; rows:{name:string;totalUnits:number;totalRevenue:number}[]}) {
	const peak = Math.max(1,...rows.map(r=>r.totalUnits));
	return <Card className="gap-0 p-4">
		<h2 className="font-semibold">{title}</h2>
		<p className="mb-3 text-xs text-muted-foreground">Top six by units sold</p>
		{!rows.length && <p>No sales for these filters.</p>}
		{rows.map(r=><div key={r.name} className="space-y-2 border-t py-3">
			<div className="flex flex-wrap items-baseline justify-between gap-2">
				<span className="font-medium">{r.name || "Other"}</span>
				<span className="text-xs tabular-nums">{r.totalUnits.toLocaleString()} units · Rs. {currency.format(r.totalRevenue)}</span>
			</div>
			<div className="h-1 rounded-full bg-muted"><div className="h-full rounded-full bg-foreground/55" style={{width:Math.max(0,100*r.totalUnits/peak)+"%"}} /></div>
		</div>)}
	</Card>;
}
