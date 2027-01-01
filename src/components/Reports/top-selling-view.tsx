"use client";

import { useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { queryKeys } from "@/lib/query-keys";
import {
	fetchTopSellingReport,
	type TopSellingProductItem,
	type TopSellingSummary,
	type TopOrderItem,
} from "@/lib/api/reports/reports-api";
import { Printer, RotateCw, ChevronRight } from "lucide-react";
import { Card } from "@/components/ui/card";
import { Tabs, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import {
	Select,
	SelectContent,
	SelectItem,
	SelectTrigger,
	SelectValue,
} from "@/components/ui/select";
import Link from "next/link";
import { TopSellingKpiCards } from "./top-selling-kpi-cards";
import { TopSellingTable } from "./top-selling-table";
import { TopOrdersCard } from "./top-orders-card";
import { TopSellingSkeleton } from "./top-selling-skeleton";

const TIME_PRESETS = [
	{ id: "today", label: "Today" },
	{ id: "7days", label: "Last 7 Days" },
	{ id: "this_month", label: "This Month" },
	{ id: "last_month", label: "Last Month" },
	{ id: "this_year", label: "This Year" },
	{ id: "last_year", label: "Last Year" },
	{ id: "all_time", label: "All Time" },
	{ id: "custom", label: "Custom Range" },
];

const BIKE_MODELS = [
	"All Models",
	"Honda CD70",
	"Honda CG125",
	"Honda Pridor 100cc",
	"Crown 70cc",
	"Suzuki GS150",
	"Yamaha YBR 125",
	"Universal",
];

const CATEGORIES = [
	"All Categories",
	"Engine",
	"Clutch & Transmission",
	"Electrical",
	"Braking System",
	"Body Parts & Frame",
	"Suspension",
	"Cables & Levers",
	"Carburetors",
];

export function TopSellingView() {
	const [timeRange, setTimeRange] = useState<string>("this_month");
	const [sortBy, setSortBy] = useState<"quantity" | "revenue" | "orders">("quantity");
	const [selectedModel, setSelectedModel] = useState<string>("All Models");
	const [selectedCategory, setSelectedCategory] = useState<string>("All Categories");
	const [startDate, setStartDate] = useState<string>("");
	const [endDate, setEndDate] = useState<string>("");
	const [limit, setLimit] = useState(25);
	const [view, setView] = useState("products");

	// TanStack query
	const {
		data: reportResponse,
		isLoading,
		isError,
		isFetching,
		refetch,
	} = useQuery({
		queryKey: queryKeys.reports.topSelling({
			timeRange,
			sortBy,
			bikeModel: selectedModel,
			category: selectedCategory,
			startDate: timeRange === "custom" ? startDate : undefined,
			endDate: timeRange === "custom" ? endDate : undefined,
			limit,
		}),
		queryFn: () =>
			fetchTopSellingReport({
				timeRange,
				sortBy,
				bikeModel: selectedModel !== "All Models" ? selectedModel : undefined,
				category: selectedCategory !== "All Categories" ? selectedCategory : undefined,
				startDate: timeRange === "custom" ? startDate : undefined,
				endDate: timeRange === "custom" ? endDate : undefined,
				limit,
			}),
		staleTime: 1000 * 60 * 3, // 3 minutes stale cache
	});

	const reportData = reportResponse?.data;
	const summary: TopSellingSummary = reportData?.summary || {
		totalUnitsSold: 0,
		totalRevenue: 0,
		distinctProductsCount: 0,
		totalInvoicesCount: 0,
	};
	const highlights = reportData?.highlights || {
		topByVolume: null,
		topByRevenue: null,
		topByFrequency: null,
	};
	const topSellingProducts: TopSellingProductItem[] = reportData?.topSellingProducts || [];
	const topOrders: TopOrderItem[] = reportData?.topOrders || [];
	const categoryBreakdown = reportData?.categoryBreakdown || [];
	const bikeModelBreakdown = reportData?.bikeModelBreakdown || [];

	const currentPresetLabel =
		TIME_PRESETS.find((p) => p.id === timeRange)?.label || "Selected Period";

	const period = timeRange === "custom" ? [startDate || "Start", endDate || "Today"].join(" – ") : currentPresetLabel;
	return (
		<main className="@container mx-auto w-full min-w-0 max-w-[1600px] space-y-5 pb-8">
			<header className="flex flex-wrap items-center justify-between gap-3">
				<div>
					<nav aria-label="Breadcrumb" className="mb-1 flex items-center gap-1 text-xs text-muted-foreground print:hidden">
						<Link href="/dashboard">Dashboard</Link><ChevronRight className="size-3" />
						<Link href="/dashboard/orders">Sales</Link>
					</nav>
					<h1 className="text-2xl font-semibold tracking-tight">Top selling products</h1>
				</div>
				<div className="flex gap-2 print:hidden">
					<Button variant="outline" size="sm" disabled={isFetching} onClick={() => refetch()}>
						<RotateCw className={isFetching ? "animate-spin" : ""} />Refresh
					</Button>
					<Button variant="outline" size="sm" onClick={() => window.print()}><Printer />Print</Button>
				</div>
			</header>

			<Card className="gap-3 p-4 shadow-xs print:hidden">
				<div className="grid grid-cols-1 gap-3 @min-[410px]:grid-cols-2 @min-[850px]:grid-cols-[1fr_1fr_1.15fr_1.3fr_6rem]">
					<Filter label="Period" value={timeRange} options={TIME_PRESETS} change={setTimeRange} />
					<Filter label="Rank by" value={sortBy} change={v => setSortBy(v as typeof sortBy)}
						options={[{id:"quantity",label:"Units sold"},{id:"revenue",label:"Revenue"},{id:"orders",label:"Invoices"}]} />
					<Filter label="Bike model" value={selectedModel} change={setSelectedModel} options={choices(BIKE_MODELS)} />
					<Filter label="Category" value={selectedCategory} change={setSelectedCategory} options={choices(CATEGORIES)} />
					<Filter label="Products" value={String(limit)} change={v => setLimit(Number(v))} options={choices(["25","50","100"])} />
				</div>
				{timeRange === "custom" && (
					<div className="flex flex-wrap gap-3 border-t pt-3 text-xs font-medium">
						<label className="grid gap-1">From<Input type="date" value={startDate} max={endDate || undefined} onChange={e=>setStartDate(e.target.value)} /></label>
						<label className="grid gap-1">To<Input type="date" value={endDate} min={startDate || undefined} onChange={e=>setEndDate(e.target.value)} /></label>
					</div>
				)}
			</Card>

			{isLoading ? <TopSellingSkeleton /> : isError ? (
				<Card className="p-6 text-center" role="alert">Could not load sales. Use Refresh to try again.</Card>
			) : <>
				<TopSellingKpiCards summary={summary} highlights={highlights} period={period} />
				<Tabs value={view} onValueChange={v => setView(String(v))} className="print:hidden">
					<TabsList aria-label="Sales reports" className="w-full @min-[460px]:w-fit">
						<TabsTrigger value="products">Products</TabsTrigger>
						<TabsTrigger value="orders">Largest orders</TabsTrigger>
						<TabsTrigger value="details">Breakdown</TabsTrigger>
					</TabsList>
				</Tabs>
				<div className={view === "products" ? "" : "hidden print:block"}>
					<TopSellingTable products={topSellingProducts} sortBy={sortBy} onSortChange={setSortBy} periodLabel={period} />
				</div>
				<TopOrdersCard view={view} topOrders={topOrders} categoryBreakdown={categoryBreakdown}
					bikeModelBreakdown={bikeModelBreakdown} periodLabel={period} />
			</>}
		</main>
	);
}

const choices = (values: string[]) => values.map(label => ({id:label, label}));

function Filter({label, value, options, change}: {
	label: string; value: string; options: typeof TIME_PRESETS; change: (value:string)=>void;
}) {
	return <div className="grid min-w-0 gap-1.5">
		<span className="text-xs font-medium text-muted-foreground">{label}</span>
		<Select value={value} onValueChange={v => { if (v) change(v); }}>
			<SelectTrigger aria-label={label} className="w-full min-w-0 data-[size=default]:h-9">
				<SelectValue>{options.find(o=>o.id===value)?.label}</SelectValue>
			</SelectTrigger>
			<SelectContent>{options.map(o=><SelectItem key={o.id} value={o.id}>{o.label}</SelectItem>)}</SelectContent>
		</Select>
	</div>;
}
