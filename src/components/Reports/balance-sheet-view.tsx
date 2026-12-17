"use client";

import { useState } from "react";
import { useQuery } from "@tanstack/react-query";
import Link from "next/link";
import {
	Package,
	ArrowUpRight,
	ArrowDownLeft,
	Scale,
	Printer,
	RefreshCw,
	Building2,
	Users,
	Truck,
	AlertTriangle,
} from "lucide-react";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";

interface BalanceSheetData {
	branchId: string;
	branches: Array<{
		branchId: string;
		branchName: string;
		shortName: string;
		units: number;
		costValue: number;
		wholesaleValue: number;
	}>;
	summary: {
		totalStockUnits: number;
		totalStockCostValue: number;
		totalStockWholesaleValue: number;
		negativeStockItemsCount: number;
		negativeStockUnits: number;
		totalVendorPayable: number;
		activeVendorsWithPayable: number;
		totalVendorsCount: number;
		totalCustomerReceivable: number;
		totalCourierReceivable?: number;
		totalCashInHand?: number;
		totalBankBalance?: number;
		activeCustomersWithReceivable: number;
		totalCustomersCount: number;
		totalAssets: number;
		netPosition: number;
	};
	vendors: Array<{
		id: string;
		name: string;
		phone: string;
		city: string;
		openingBalance: number;
		currentBalance: number;
	}>;
	customers: Array<{
		id: string;
		name: string;
		phone: string;
		city: string;
		route: string;
		salesman: string;
		openingBalance: number;
		currentBalance: number;
	}>;
}

export function BalanceSheetView() {
	const [branchId, setBranchId] = useState<string>("all");

	const { data, isLoading, isFetching, refetch } = useQuery<{ success: boolean; data: BalanceSheetData }>({
		queryKey: ["reports", "balance-sheet", branchId],
		queryFn: async () => {
			const res = await fetch(`/api/reports/balance-sheet?branchId=${encodeURIComponent(branchId)}`);
			if (!res.ok) throw new Error("Failed to load balance sheet");
			return res.json();
		},
		staleTime: 1000 * 60 * 2,
	});

	const report = data?.data;
	const s = report?.summary;

	return (
		<div className="flex flex-col gap-6 w-full max-w-[1600px] mx-auto pb-16">
			{/* HEADER */}
			<div className="rounded-2xl border bg-card p-4 sm:p-5 shadow-xs flex flex-col sm:flex-row sm:items-center sm:justify-between gap-4">
				<div className="flex items-center gap-3">
					<div className="size-11 rounded-xl bg-primary/10 text-primary flex items-center justify-center shrink-0">
						<Scale className="size-6" />
					</div>
					<div>
						<div className="flex items-center gap-2">
							<h1 className="font-heading text-2xl font-bold tracking-tight text-foreground">
								Business Balance Sheet
							</h1>
							<Badge variant="outline" className="text-[10px] py-0 px-2 font-mono">
								Live Valuation
							</Badge>
						</div>
						<p className="text-xs text-muted-foreground mt-0.5">
							Real-time summary of Warehouse Stock Value, Vendor Payables (Dena Hai), and Customer Receivables (Lena Hai).
						</p>
					</div>
				</div>

				<div className="flex items-center gap-2 flex-wrap print:hidden">
					<select
						value={branchId}
						onChange={(e) => setBranchId(e.target.value)}
						className="h-9 px-3 text-xs font-semibold rounded-lg border bg-background text-foreground focus:outline-none focus:ring-1 focus:ring-primary cursor-pointer"
					>
						<option value="all">All Branches (Combined)</option>
						{report?.branches.map((b) => (
							<option key={b.branchId} value={b.branchId}>
								{b.branchName}
							</option>
						))}
					</select>

					<Button
						type="button"
						variant="outline"
						size="sm"
						onClick={() => refetch()}
						disabled={isFetching}
						className="h-9 px-3 gap-1.5 text-xs font-semibold cursor-pointer"
					>
						<RefreshCw className={`size-3.5 ${isFetching ? "animate-spin" : ""}`} />
						Refresh
					</Button>

					<Button
						type="button"
						size="sm"
						onClick={() => window.print()}
						className="h-9 px-3.5 gap-1.5 text-xs font-semibold cursor-pointer"
					>
						<Printer className="size-3.5" />
						Print Balance Sheet
					</Button>
				</div>
			</div>

			{isLoading && !report ? (
				<div className="rounded-2xl border bg-card p-12 text-center text-xs text-muted-foreground">
					Calculating live stock value, vendor payables, and customer receivables...
				</div>
			) : s ? (
				<>
					{/* 4 PRIMARY KPI CARDS */}
					<div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
						{/* 1. Stock Value */}
						<div className="rounded-2xl border bg-card p-4 sm:p-5 shadow-xs space-y-1.5">
							<div className="flex items-center justify-between">
								<span className="text-[11px] font-bold uppercase tracking-wider text-muted-foreground">
									Total Stock Value (Cost)
								</span>
								<Package className="size-4 text-primary" />
							</div>
							<div className="text-2xl font-mono font-black text-foreground">
								Rs. {s.totalStockCostValue.toLocaleString()}
							</div>
							<p className="text-[11px] text-muted-foreground">
								{s.totalStockUnits.toLocaleString()} units • Sale Value:{" "}
								<strong className="text-foreground">Rs. {s.totalStockWholesaleValue.toLocaleString()}</strong>
							</p>
						</div>

						{/* 2. Customer Receivables */}
						<div className="rounded-2xl border bg-card p-4 sm:p-5 shadow-xs space-y-1.5">
							<div className="flex items-center justify-between">
								<span className="text-[11px] font-bold uppercase tracking-wider text-muted-foreground">
									Customer Receivables (Lena Hai)
								</span>
								<ArrowDownLeft className="size-4 text-emerald-600" />
							</div>
							<div className="text-2xl font-mono font-black text-emerald-600 dark:text-emerald-400">
								Rs. {s.totalCustomerReceivable.toLocaleString()}
							</div>
							<p className="text-[11px] text-muted-foreground">
								{s.activeCustomersWithReceivable} active accounts with dues (of {s.totalCustomersCount})
							</p>
						</div>

						{/* 3. Vendor Payables */}
						<div className="rounded-2xl border bg-card p-4 sm:p-5 shadow-xs space-y-1.5">
							<div className="flex items-center justify-between">
								<span className="text-[11px] font-bold uppercase tracking-wider text-muted-foreground">
									Vendor Payables (Dena Hai)
								</span>
								<ArrowUpRight className="size-4 text-rose-600" />
							</div>
							<div className="text-2xl font-mono font-black text-rose-600 dark:text-rose-400">
								Rs. {s.totalVendorPayable.toLocaleString()}
							</div>
							<p className="text-[11px] text-muted-foreground">
								{s.activeVendorsWithPayable} suppliers with balance (of {s.totalVendorsCount})
							</p>
						</div>

						{/* 4. Net Business Position */}
						<div className="rounded-2xl border-2 border-primary/30 bg-primary/5 p-4 sm:p-5 shadow-xs space-y-1.5">
							<div className="flex items-center justify-between">
								<span className="text-[11px] font-bold uppercase tracking-wider text-primary">
									Net Business Position
								</span>
								<Scale className="size-4 text-primary" />
							</div>
							<div className="text-2xl font-mono font-black text-foreground">
								Rs. {s.netPosition.toLocaleString()}
							</div>
							<p className="text-[11px] text-muted-foreground">
								(Stock + Receivables + Courier + Cash: Rs. {(s.totalCashInHand || 0).toLocaleString()} + Bank: Rs. {(s.totalBankBalance || 0).toLocaleString()}) − Payables
							</p>
						</div>
					</div>

					{/* NEGATIVE STOCK ALERT IF ANY */}
					{s.negativeStockItemsCount > 0 && (
						<div className="rounded-xl border border-amber-500/40 bg-amber-500/10 p-3.5 flex flex-col sm:flex-row sm:items-center justify-between gap-2 text-xs">
							<div className="flex items-center gap-2 text-amber-900 dark:text-amber-300 font-semibold">
								<AlertTriangle className="size-4 text-amber-600 shrink-0" />
								<span>
									{s.negativeStockItemsCount} product lines have minus stock ({s.negativeStockUnits} units sold before purchase entry).
								</span>
							</div>
							<Link href="/dashboard/purchases/new" className="text-xs font-bold text-primary hover:underline shrink-0">
								Load into Purchase Bill →
							</Link>
						</div>
					)}

					{/* BRANCH-WISE STOCK BREAKDOWN */}
					<div className="rounded-2xl border bg-card p-4 sm:p-5 shadow-xs space-y-3">
						<h3 className="text-xs font-bold uppercase tracking-wider text-muted-foreground flex items-center gap-2">
							<Building2 className="size-4 text-primary" />
							Branch-wise Stock Valuation
						</h3>
						<div className="grid grid-cols-1 md:grid-cols-3 gap-3">
							{report?.branches.map((b) => (
								<div key={b.branchId} className="rounded-xl border bg-muted/20 p-3.5 space-y-1">
									<div className="flex items-center justify-between">
										<span className="font-bold text-xs text-foreground">{b.branchName}</span>
										<Badge variant="secondary" className="text-[10px] font-mono">
											{b.units.toLocaleString()} pcs
										</Badge>
									</div>
									<div className="text-lg font-mono font-black text-foreground">
										Rs. {Math.round(b.costValue).toLocaleString()}
									</div>
									<div className="text-[11px] text-muted-foreground">
										Wholesale Value: Rs. {Math.round(b.wholesaleValue).toLocaleString()}
									</div>
								</div>
							))}
						</div>
					</div>

					{/* 2-COLUMN VENDOR PAYABLES & CUSTOMER RECEIVABLES */}
					<div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
						{/* Vendors Payable Table */}
						<div className="rounded-2xl border bg-card shadow-xs overflow-hidden">
							<div className="p-4 border-b bg-muted/20 flex items-center justify-between">
								<div className="flex items-center gap-2">
									<Truck className="size-4 text-rose-600" />
									<h3 className="text-sm font-bold text-foreground">
										Vendor Payables ({report?.vendors.length || 0})
									</h3>
								</div>
								<Link href="/dashboard/vendors" className="text-xs font-semibold text-primary hover:underline">
									Manage Vendors →
								</Link>
							</div>
							<div className="overflow-x-auto max-h-96 overflow-y-auto">
								<table className="w-full text-xs text-left">
									<thead className="bg-muted/40 text-muted-foreground font-semibold border-b sticky top-0">
										<tr>
											<th className="py-2.5 px-3">Vendor / Supplier</th>
											<th className="py-2.5 px-3 text-right">Opening Bal</th>
											<th className="py-2.5 px-3 text-right">Payable Balance</th>
										</tr>
									</thead>
									<tbody className="divide-y divide-border/50">
										{report?.vendors.map((v) => (
											<tr key={v.id} className="hover:bg-muted/20">
												<td className="py-2.5 px-3">
													<div className="font-bold text-foreground">{v.name}</div>
													<div className="text-[10px] text-muted-foreground">
														{v.city} • {v.phone}
													</div>
												</td>
												<td className="py-2.5 px-3 text-right font-mono text-muted-foreground">
													Rs. {v.openingBalance.toLocaleString()}
												</td>
												<td className="py-2.5 px-3 text-right font-mono font-bold text-rose-600 dark:text-rose-400">
													Rs. {v.currentBalance.toLocaleString()}
												</td>
											</tr>
										))}
									</tbody>
								</table>
							</div>
						</div>

						{/* Customer Receivables Table */}
						<div className="rounded-2xl border bg-card shadow-xs overflow-hidden">
							<div className="p-4 border-b bg-muted/20 flex items-center justify-between">
								<div className="flex items-center gap-2">
									<Users className="size-4 text-emerald-600" />
									<h3 className="text-sm font-bold text-foreground">
										Customer Receivables ({report?.customers.length || 0})
									</h3>
								</div>
								<Link href="/dashboard/ledger" className="text-xs font-semibold text-primary hover:underline">
									Open Ledgers →
								</Link>
							</div>
							<div className="overflow-x-auto max-h-96 overflow-y-auto">
								<table className="w-full text-xs text-left">
									<thead className="bg-muted/40 text-muted-foreground font-semibold border-b sticky top-0">
										<tr>
											<th className="py-2.5 px-3">Customer / Party</th>
											<th className="py-2.5 px-3">Salesman</th>
											<th className="py-2.5 px-3 text-right">Receivable</th>
										</tr>
									</thead>
									<tbody className="divide-y divide-border/50">
										{report?.customers.map((c) => (
											<tr key={c.id} className="hover:bg-muted/20">
												<td className="py-2.5 px-3">
													<div className="font-bold text-foreground">{c.name}</div>
													<div className="text-[10px] text-muted-foreground">
														{c.route} ({c.city}) • {c.phone}
													</div>
												</td>
												<td className="py-2.5 px-3 text-muted-foreground">{c.salesman}</td>
												<td className="py-2.5 px-3 text-right font-mono font-bold text-emerald-600 dark:text-emerald-400">
													Rs. {c.currentBalance.toLocaleString()}
												</td>
											</tr>
										))}
									</tbody>
								</table>
							</div>
						</div>
					</div>
				</>
			) : null}
		</div>
	);
}
