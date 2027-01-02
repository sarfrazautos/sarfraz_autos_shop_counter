"use client";

import { useState } from "react";
import Link from "next/link";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { Area, AreaChart, CartesianGrid, XAxis, YAxis } from "recharts";
import { ArrowUpRight, Boxes, Plus, RefreshCw } from "lucide-react";
import { TodayProfit } from "@/components/Reports/profit";
import { Card } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { Skeleton } from "@/components/ui/skeleton";
import { Tabs, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { ChartContainer, ChartTooltip } from "@/components/ui/chart";
import { SHOP_LABEL } from "@/lib/branch-config";
import { queryKeys } from "@/lib/query-keys";
import { fetchDashboardAnalytics, type DashboardAnalyticsData } from "@/lib/api/dashboard/analytics-api";

const pkr = new Intl.NumberFormat("en-PK", {minimumFractionDigits:2, maximumFractionDigits:2});
const compact = new Intl.NumberFormat("en", {notation:"compact",maximumFractionDigits:1});
const date = new Intl.DateTimeFormat("en-GB", {day:"numeric",month:"short",timeZone:"UTC"});
const localTime = new Intl.DateTimeFormat("en-GB", {
	day:"numeric",month:"short",hour:"2-digit",minute:"2-digit",timeZone:"Asia/Karachi",
});
const dayLabel = (day: string) => date.format(new Date(day));

export function Dashboard() {
	const [days,setDays] = useState(30);
	const client = useQueryClient();
	const query = useQuery({
		queryKey: queryKeys.dashboard.analytics(days),
		queryFn: () => fetchDashboardAnalytics(days),
		staleTime: 60000,
		refetchInterval: 60000,
	});
	const data = query.data?.data;
	const summary = data?.summary;
	const refresh = () => {
		void client.invalidateQueries({queryKey:["dashboard","analytics"]});
		void client.invalidateQueries({queryKey:["profit"]});
	};

	return <main className="@container w-full min-w-0 space-y-5 pb-8">
		<header className="flex flex-wrap items-center justify-between gap-3">
			<div>
				<h1 className="text-2xl font-semibold tracking-tight">Shop overview</h1>
				<p className="mt-1 text-sm text-muted-foreground">{SHOP_LABEL}
					{query.dataUpdatedAt > 0 && " · Updated " + localTime.format(query.dataUpdatedAt) + " PKT"}
				</p>
			</div>
			<div className="flex items-center gap-2">
				<Button variant="outline" size="sm" onClick={refresh} disabled={query.isFetching}>
					<RefreshCw className={query.isFetching ? "animate-spin" : ""} />Refresh
				</Button>
				<Button size="sm" nativeButton={false} render={<Link href="/dashboard/counter" />}><Plus />New sale</Button>
			</div>
		</header>

		<div className="grid gap-4 @min-[740px]:grid-cols-2">
			<TodayProfit />
			<Link href="/dashboard/notifications" className="flex min-w-0 items-center gap-3 rounded-xl border bg-card p-4 shadow-xs hover:bg-muted/30">
				<Boxes className="size-9 shrink-0 rounded-lg bg-muted p-2" />
				<div className="min-w-0 flex-1">
					<h2 className="text-sm font-semibold">Stock alerts</h2>
					<p className="text-xs text-muted-foreground">At or below the reorder level</p>
				</div>
				<strong className="tabular-nums">{data ? data.inventory.low + " of " + data.inventory.products : "—"}</strong>
				<ArrowUpRight className="size-4" />
			</Link>
		</div>

		<div className="flex flex-wrap items-center justify-between gap-2">
			<div>
				<h2 className="font-semibold">Sales overview</h2>
				<p className="text-xs text-muted-foreground">Invoice totals in PKR · Cancelled orders excluded</p>
			</div>
			<Tabs value={String(days)} onValueChange={v => setDays(Number(v))}>
				<TabsList aria-label="Sales period">
					{[7,30,60].map(n=><TabsTrigger key={n} value={String(n)}>{n} days</TabsTrigger>)}
				</TabsList>
			</Tabs>
		</div>
		{query.isError && <p className="rounded-lg border p-4 text-sm text-destructive" role="alert">
			{data ? "Refresh failed. Showing the last available figures." : "Sales could not be loaded. Please try Refresh."}
		</p>}
		{query.isLoading && <div className="space-y-4" role="status" aria-label="Loading dashboard">
			<Skeleton className="h-24 w-full" /><Skeleton className="h-80 w-full" />
		</div>}
		{data && summary && <>
			<Card className="gap-0 py-0 shadow-xs">
				<dl className="grid grid-cols-1 gap-y-4 py-4 @min-[410px]:grid-cols-2 @min-[780px]:grid-cols-[1.3fr_1fr_1fr_1fr] @min-[780px]:divide-x">
					{[
						["Total sales",pkr.format(summary.totalSalesPKR)],
						["Invoices",summary.totalOrders.toLocaleString()],
						["Average invoice",summary.totalOrders ? pkr.format(summary.totalSalesPKR / summary.totalOrders) : "—"],
						["Units incl. free pieces",summary.totalUnitsSold.toLocaleString()],
					].map(([label,value])=><div key={label} className="@container px-5">
						<dt className="text-xs font-medium text-muted-foreground">{label}</dt>
						<dd className="mt-1 text-[clamp(1rem,9cqw,1.6rem)] font-semibold tracking-tight tabular-nums">{value}</dd>
					</div>)}
				</dl>
			</Card>
			<div className="grid min-w-0 gap-4 @min-[900px]:grid-cols-[minmax(0,1.9fr)_minmax(300px,1fr)]">
				<Trend rows={data.dailyRevenue} />
				<Card className="min-w-0 px-5 shadow-xs">
					<h2 className="text-base font-semibold">Sales by order type</h2>
					{data.salesByOrderType.length ? data.salesByOrderType.map(item =>
						<Bar key={item.name} label={item.name} amount={item.share+"%"} percent={item.share}
							note={item.count+" invoices · Rs. "+pkr.format(item.total)} />
					) : <Empty />}
				</Card>
				<Card className="min-w-0 gap-0 py-0 shadow-xs">
					<div className="flex items-center justify-between gap-2 p-4">
						<h2 className="text-base font-semibold">Recent invoices</h2>
						<Link href="/dashboard/orders" className="flex items-center gap-1 text-xs font-medium hover:underline">All orders<ArrowUpRight className="size-4" /></Link>
					</div>
					{!data.recent.length && <Empty />}
					{data.recent.map(r=><Link key={r.invoice} href={`/dashboard/orders/edit/${encodeURIComponent(r.invoice)}`}
						className="flex flex-wrap items-center justify-between gap-2 border-t px-4 py-3 hover:bg-muted/30">
						<div className="min-w-0 flex-1 basis-36">
							<p className="truncate font-medium" title={r.customer}>{r.customer}</p>
							<p className="text-xs text-muted-foreground">{r.invoice} · {localTime.format(new Date(r.date))}</p>
						</div>
						{r.status !== "Completed" && <Badge variant="outline">{r.status}</Badge>}
						<span className="ml-auto font-semibold tabular-nums">Rs. {pkr.format(r.amount)}</span>
					</Link>)}
				</Card>
				<Card className="min-w-0 px-5 shadow-xs">
					<div className="flex flex-wrap items-center justify-between gap-2">
						<h2 className="text-base font-semibold">Top bike models</h2>
						<Link className="flex items-center gap-1 text-xs hover:underline" href="/dashboard/reports/top-selling">Full report<ArrowUpRight className="size-4" /></Link>
					</div>
					{data.topBikeModels.length ? data.topBikeModels.map((item,i)=>
						<Bar key={i} label={item.model} amount={item.partsSold.toLocaleString()+" units"}
							percent={100*item.partsSold/Math.max(1,data.topBikeModels[0].partsSold)} />
					) : <Empty />}
				</Card>
			</div>
		</>}
	</main>;
}

function Empty() {
	return <p className="py-12 text-center text-sm text-muted-foreground">No sales in this period.</p>;
}

function Bar({label,amount,percent,note}:{label:string;amount:string;percent:number;note?:string}) {
	return <div className="space-y-2 tabular-nums">
		<div className="flex flex-wrap justify-between gap-1"><span>{label}</span><strong className="font-semibold">{amount}</strong></div>
		<div className="h-1.5 overflow-hidden rounded-full bg-muted">
			<div className="h-full rounded-full bg-foreground/60" style={{width:Math.max(0,Math.min(100,percent))+"%"}} />
		</div>
		{note && <div className="text-xs text-muted-foreground">{note}</div>}
	</div>;
}

function Trend({rows}:{rows:DashboardAnalyticsData["dailyRevenue"]}) {
	const [metric,setMetric] = useState("rawSalesPKR");
	const sales = metric === "rawSalesPKR";
	return <Card className="min-w-0 px-4 shadow-xs">
		<div className="flex flex-wrap items-center justify-between gap-2">
			<div>
				<h2 className="text-base font-semibold">Daily {sales ? "sales" : "invoices"}</h2>
				<p className="text-xs text-muted-foreground">{dayLabel(rows[0].date)} – {dayLabel(rows[rows.length-1].date)}</p>
			</div>
			<Tabs value={metric} onValueChange={v=>setMetric(String(v))}>
				<TabsList aria-label="Daily chart metric">
					<TabsTrigger value="rawSalesPKR">Sales</TabsTrigger>
					<TabsTrigger value="invoices">Invoices</TabsTrigger>
				</TabsList>
			</Tabs>
		</div>
		{!rows.some(r=>r.invoices>0) ? <Empty /> :
			<ChartContainer className="aspect-auto h-60 w-full" config={{
				rawSalesPKR:{label:"Sales",color:"var(--primary)"}, invoices:{label:"Invoices",color:"var(--foreground)"},
			}}>
				<AreaChart accessibilityLayer data={rows} margin={{top:12,right:18,left:0,bottom:0}}>
					<CartesianGrid vertical={false} strokeDasharray="3 4" />
					<XAxis dataKey="date" tickFormatter={dayLabel} axisLine={false} tickLine={false} tickMargin={8} minTickGap={22} />
					<YAxis tickFormatter={n=>compact.format(n)} width={48} axisLine={false} tickLine={false} allowDecimals={sales} />
					<ChartTooltip labelFormatter={v=>dayLabel(String(v))}
						formatter={v=>[sales ? "Rs. "+pkr.format(Number(v)) : Number(v).toLocaleString(),sales ? "Sales" : "Invoices"]}
						contentStyle={{background:"var(--card)",borderColor:"var(--border)",borderRadius:10}} />
					<Area dataKey={metric} type="linear" stroke={`var(--color-${metric})`} strokeWidth={2}
						fill={`var(--color-${metric})`} fillOpacity={0.07} isAnimationActive={false} />
				</AreaChart>
			</ChartContainer>}
	</Card>;
}
