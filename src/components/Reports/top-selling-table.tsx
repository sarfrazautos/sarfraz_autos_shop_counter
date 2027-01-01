"use client";

import { useState } from "react";
import { Search, ArrowDown, ArrowUpDown, Download } from "lucide-react";
import { Card } from "@/components/ui/card";
import { Table, TableHeader, TableHead, TableBody, TableRow, TableCell } from "@/components/ui/table";
import { Input } from "@/components/ui/input";
import { Button } from "@/components/ui/button";
import type { TopSellingProductItem } from "@/lib/api/reports/reports-api";

interface TopSellingTableProps {
	products: TopSellingProductItem[];
	sortBy: "quantity" | "revenue" | "orders";
	onSortChange: (sortBy: "quantity" | "revenue" | "orders") => void;
	periodLabel: string;
}

export function TopSellingTable({
	products,
	sortBy,
	onSortChange,
	periodLabel,
}: TopSellingTableProps) {
	const [tableSearch, setTableSearch] = useState("");

	const filtered = products.filter((p) => {
		if (!tableSearch.trim()) return true;
		const query = tableSearch.toLowerCase();
		return (
			p.name.toLowerCase().includes(query) ||
			p.sku.toLowerCase().includes(query) ||
			p.bikeModel.toLowerCase().includes(query) ||
			p.category.toLowerCase().includes(query)
		);
	});

	// Export filtered table safely as CSV (prevents formula injection and # truncation)
	const csvCell = (val: string | number | null | undefined): string => {
		const raw = String(val ?? "");
		const neutralized = /^[=+\-@\t\r]/.test(raw) ? `'${raw}` : raw;
		return `"${neutralized.replace(/"/g, '""')}"`;
	};

	const handleExportCSV = () => {
		if (filtered.length === 0) return;
		const headers = [
			"Rank",
			"Product Name",
			"SKU",
			"Category",
			"Bike Model",
			"Units Sold",
			"Total Revenue (PKR)",
			"Avg Rate (PKR)",
			"Orders Count",
			"Current Stock",
			"Stock Status",
		];
		const rows = filtered.map((p) => [
			p.rank,
			csvCell(p.name),
			csvCell(p.sku),
			csvCell(p.category),
			csvCell(p.bikeModel),
			p.unitsSold,
			p.totalRevenue,
			p.averageRate,
			p.ordersCount,
			p.currentStock,
			csvCell(p.isLowStock ? "Low Stock" : "In Stock"),
		]);

		const csvContent = "\uFEFF" + [headers.join(","), ...rows.map((e) => e.join(","))].join("\n");
		const blob = new Blob([csvContent], { type: "text/csv;charset=utf-8;" });
		const url = URL.createObjectURL(blob);
		const link = document.createElement("a");
		link.setAttribute("href", url);
		link.setAttribute("download", `Top_Selling_Products_${periodLabel.replace(/\s+/g, "_")}.csv`);
		document.body.appendChild(link);
		link.click();
		document.body.removeChild(link);
		URL.revokeObjectURL(url);
	};

	const metrics = {quantity:"Units sold", revenue:"Revenue", orders:"Invoices"};
	const money = new Intl.NumberFormat("en-PK",{minimumFractionDigits:2,maximumFractionDigits:2});
	function heading(key: typeof sortBy) {
		const Icon = sortBy === key ? ArrowDown : ArrowUpDown;
		return <TableHead className="text-right" aria-sort={sortBy===key ? "descending" : "none"}>
			<Button variant="ghost" size="sm" onClick={()=>onSortChange(key)}
				className={sortBy===key ? "px-0 font-semibold" : "px-0 text-muted-foreground"}>
				{metrics[key]}<Icon className="size-3" />
			</Button>
		</TableHead>;
	}

	return <Card className="gap-0 py-0 shadow-xs">
		<div className="flex flex-wrap items-center justify-between gap-3 p-4">
			<div>
				<h2 className="font-semibold">Product ranking</h2>
				<p className="text-xs text-muted-foreground">{filtered.length} of {products.length} products · Ranked by {metrics[sortBy].toLowerCase()} · PKR</p>
			</div>
			<div className="flex w-full flex-wrap items-center gap-2 @min-[660px]:w-auto print:hidden">
				<div className="relative min-w-36 flex-1 @min-[660px]:w-64">
					<Search className="absolute left-3 top-1/2 size-4 -translate-y-1/2 text-muted-foreground" />
					<Input type="search" aria-label="Search ranked products" placeholder="Search ranked products" className="pl-9"
						value={tableSearch} onChange={e=>setTableSearch(e.target.value)} />
				</div>
				<Button variant="outline" size="sm" disabled={!filtered.length} onClick={handleExportCSV}><Download />Export CSV</Button>
			</div>
		</div>
		<Table className="border-t text-[13px] tabular-nums @max-[820px]:block print:table">
			<TableHeader className="bg-muted/50 @max-[820px]:hidden print:table-header-group">
				<TableRow>
					<TableHead className="pl-4">Rank</TableHead><TableHead>Product</TableHead>
					{heading("quantity")}{heading("revenue")}
					<TableHead className="text-right">Avg. rate</TableHead>{heading("orders")}
					<TableHead className="pr-4 text-right">Stock</TableHead>
				</TableRow>
			</TableHeader>
			<TableBody className="@max-[820px]:block print:table-row-group">
				{filtered.map(p => <TableRow key={p.productId} className="@max-[820px]:grid @max-[820px]:grid-cols-3 @max-[450px]:grid-cols-2 @max-[820px]:p-2 print:table-row">
					<TableCell className="w-14 pl-4 font-medium text-muted-foreground @max-[820px]:hidden print:table-cell">{p.rank}</TableCell>
					<TableCell className="col-span-full max-w-md whitespace-normal py-3 [overflow-wrap:anywhere]">
						<div className="font-semibold"><span className="@min-[820px]:hidden print:hidden">#{p.rank} · </span>{p.name}</div>
						<div className="mt-0.5 text-xs text-muted-foreground">{[p.sku,p.bikeModel,p.category].filter(Boolean).join(" · ")}</div>
					</TableCell>
					{[
						["Units sold",p.unitsSold.toLocaleString()],["Revenue",money.format(p.totalRevenue)],
						["Avg. rate",money.format(p.averageRate)],["Invoices",p.ordersCount.toLocaleString()],
						["Stock",p.currentStock.toLocaleString()+(p.isLowStock ? " low" : "")],
					].map(([title,value])=><TableCell key={title} className={"text-right @max-[820px]:text-left last:pr-4 " +
						(title === metrics[sortBy] ? "font-semibold" : title==="Stock" && p.isLowStock ? "text-destructive" : "")}>
						<span className="block text-xs text-muted-foreground @min-[820px]:hidden print:hidden">{title}</span>
						{value}
						{title==="Units sold" && <span className="block text-xs font-normal text-muted-foreground">{p.shareOfUnits}%</span>}
					</TableCell>)}
				</TableRow>)}
			</TableBody>
		</Table>
		{!filtered.length && <p className="p-10 text-center text-muted-foreground">{products.length ? "No matching products." : "No sales for these filters."}</p>}
	</Card>;
}
