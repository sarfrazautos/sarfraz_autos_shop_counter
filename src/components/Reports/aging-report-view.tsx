"use client";

import { useState, useMemo } from "react";
import { useQuery } from "@tanstack/react-query";
import { queryKeys } from "@/lib/query-keys";
import { fetchAgingReport } from "@/lib/api/reports/reports-api";
import {
	Pagination,
	PaginationContent,
	PaginationItem,
	PaginationLink,
	PaginationNext,
	PaginationPrevious,
} from "@/components/ui/pagination";
import {
	Clock,
	Search,
	Printer,
	Download,
	MessageCircle,
	BookOpen,
} from "lucide-react";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { Input } from "@/components/ui/input";
import {
	Tooltip,
	TooltipContent,
	TooltipProvider,
	TooltipTrigger,
} from "@/components/ui/tooltip";
import { type CustomerAgingRow } from "./types";
import { VendorAgingPanel } from "./vendor-aging-panel";
import Link from "next/link";

export function AgingReportView() {
	const [activeTab, setActiveTab] = useState<"customers" | "vendors">("customers");
	const [selectedRoute, setSelectedRoute] = useState("All Routes");
	const [selectedSalesman, setSelectedSalesman] = useState("All Collectors");
	const [searchQuery, setSearchQuery] = useState("");
	const [filterMinDays, setFilterMinDays] = useState<"All" | "7+" | "15+" | "22+" | "28+">("All");
	const [currentPage, setCurrentPage] = useState(1);

	// TanStack Query for 12-item paginated aging receivables
	const { data: reportResponse } = useQuery({
		queryKey: queryKeys.reports.aging({
			page: currentPage,
			search: searchQuery,
			route: selectedRoute,
			salesman: selectedSalesman,
			minDays: filterMinDays,
		}),
		queryFn: () =>
			fetchAgingReport({
				page: currentPage,
				search: searchQuery,
				route: selectedRoute,
				salesman: selectedSalesman,
				minDays: filterMinDays,
			}),
		staleTime: 1000 * 60 * 5,
	});

	const agingRows: CustomerAgingRow[] = reportResponse?.data || [];
	const summary = reportResponse?.summary;
	const totalPages = reportResponse?.pagination?.totalPages || 1;
	const totalCount = reportResponse?.pagination?.totalCount || 0;

	// Filtered Rows
	const filteredRows = agingRows;

	// KPI Metrics Totals (across all matching customers from API summary)
	const totalReceivables = useMemo(() => {
		return summary ? summary.totalReceivables : filteredRows.reduce((sum, r) => sum + r.totalBalance, 0);
	}, [summary, filteredRows]);

	const total0To7 = useMemo(() => {
		return summary ? summary.total0To7 : filteredRows.reduce((sum, r) => sum + r.bucket0To7, 0);
	}, [summary, filteredRows]);

	const total8To15 = useMemo(() => {
		return summary ? summary.total8To15 : filteredRows.reduce((sum, r) => sum + r.bucket8To15, 0);
	}, [summary, filteredRows]);

	const total16To22 = useMemo(() => {
		return summary ? summary.total16To22 : filteredRows.reduce((sum, r) => sum + r.bucket16To22, 0);
	}, [summary, filteredRows]);

	const total23To28 = useMemo(() => {
		return summary ? summary.total23To28 : filteredRows.reduce((sum, r) => sum + r.bucket23To28, 0);
	}, [summary, filteredRows]);

	const total8To28 = useMemo(() => {
		return total8To15 + total16To22 + total23To28;
	}, [total8To15, total16To22, total23To28]);

	const totalAbove28 = useMemo(() => {
		return summary ? summary.totalAbove28 : filteredRows.reduce((sum, r) => sum + r.bucketAbove28, 0);
	}, [summary, filteredRows]);

	// WhatsApp Overdue Payment Reminder
	const handleSendOverdueWhatsApp = (row: CustomerAgingRow) => {
		let rawPhone = (row.phone || "").replace(/[^0-9]/g, "");
		if (rawPhone.startsWith("0")) rawPhone = "92" + rawPhone.slice(1);

		const msg =
			`*SARFRAZ AUTOS — PAYMENT RECOVERY REMINDER*\n` +
			`━━━━━━━━━━━━━━━━━━━━━━━━━\n` +
			`*Dear:* ${row.customerName} (${row.city})\n` +
			`*Route:* ${row.route} | *Collector:* ${row.salesman}\n\n` +
			`This is a friendly reminder of your aging receivables:\n` +
			`• *0–7 Days:* Rs. ${row.bucket0To7.toLocaleString()}\n` +
			(row.bucket8To15 > 0 ? `• *8–15 Days:* Rs. ${row.bucket8To15.toLocaleString()}\n` : "") +
			(row.bucket16To22 > 0 ? `• *16–22 Days:* Rs. ${row.bucket16To22.toLocaleString()}\n` : "") +
			(row.bucket23To28 > 0 ? `• *23–28 Days:* Rs. ${row.bucket23To28.toLocaleString()}\n` : "") +
			(row.bucketAbove28 > 0 ? `• *OVERDUE (28+ Days):* Rs. ${row.bucketAbove28.toLocaleString()}\n` : "") +
			`━━━━━━━━━━━━━━━━━━━━━━━━━\n` +
			`*TOTAL RECOVERABLE DUES:* Rs. ${row.totalBalance.toLocaleString()}\n` +
			`━━━━━━━━━━━━━━━━━━━━━━━━━\n` +
			`Kindly arrange payment with our collector ${row.salesman} or transfer online to avoid credit hold.\n` +
			`_Sarfraz Autos Saddar, Karachi — 0333-1285556_`;

		window.open(`https://wa.me/${rawPhone}?text=${encodeURIComponent(msg)}`, "_blank", "noopener,noreferrer");
	};

	return (
		<div className="flex flex-col gap-6 w-full max-w-[1600px] mx-auto pb-16">
			{/* TOP HEADER */}
			<div className="rounded-2xl border bg-card p-4 sm:p-5 shadow-xs flex flex-col lg:flex-row lg:items-center lg:justify-between gap-4">
				<div className="flex items-center gap-3">
					<div className="size-11 rounded-xl bg-primary/10 text-primary flex items-center justify-center shrink-0">
						<Clock className="size-6" />
					</div>
					<div>
						<div className="flex items-center gap-2">
							<h1 className="font-heading text-2xl font-bold tracking-tight text-foreground">
								{activeTab === "customers"
									? "Aging Report — Customer Receivables"
									: "Aging Report — Vendor Payables"}
							</h1>
							<Badge variant="outline" className="text-[10px] py-0 px-2 font-mono">
								Sorted Highest First
							</Badge>
						</div>
						<p className="text-xs text-muted-foreground mt-0.5">
							{activeTab === "customers"
								? "Overdue customer receivables sorted highest due first with FIFO aging brackets."
								: "Pending supplier payables sorted highest balance first with FIFO aging brackets."}
						</p>
					</div>
				</div>

				<div className="flex flex-wrap items-center gap-2">
					<div className="inline-flex rounded-xl border bg-muted/50 p-1">
						<button
							type="button"
							onClick={() => setActiveTab("customers")}
							className={`px-3 py-1.5 rounded-lg text-xs font-bold transition-all cursor-pointer ${
								activeTab === "customers"
									? "bg-background text-foreground shadow-2xs"
									: "text-muted-foreground hover:text-foreground"
							}`}
						>
							Customer Receivables
						</button>
						<button
							type="button"
							onClick={() => setActiveTab("vendors")}
							className={`px-3 py-1.5 rounded-lg text-xs font-bold transition-all cursor-pointer ${
								activeTab === "vendors"
									? "bg-background text-foreground shadow-2xs"
									: "text-muted-foreground hover:text-foreground"
							}`}
						>
							Vendor Payables
						</button>
					</div>
					<TooltipProvider>
						<Tooltip>
							<TooltipTrigger
								render={
									<Button
										variant="outline"
										size="icon"
										aria-label="Print Aging Report"
										onClick={() => window.print()}
										className="size-9 cursor-pointer"
									/>
								}
							>
								<Printer className="size-3.5" />
							</TooltipTrigger>
							<TooltipContent className="text-xs">Print Aging Report</TooltipContent>
						</Tooltip>
					</TooltipProvider>
				</div>
			</div>

			{activeTab === "vendors" ? (
				<VendorAgingPanel />
			) : (
			<>
			{/* 4 RECOVERY KPI METRIC CARDS */}
			<div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
				{/* Total Market Receivables */}
				<div className="rounded-2xl border-2 border-primary/30 bg-primary/5 p-4 shadow-xs space-y-1">
					<span className="text-[11px] font-bold uppercase tracking-wider text-primary block">
						Total Outstanding Receivables
					</span>
					<div className="flex items-baseline justify-between">
						<span className="text-2xl sm:text-3xl font-mono font-black text-foreground">
							Rs. {totalReceivables.toLocaleString()}
						</span>
						<Badge variant="outline" className="text-[10px] font-mono">
							{filteredRows.length} Accounts
						</Badge>
					</div>
					<p className="text-[11px] text-muted-foreground">Total money owed by wholesale dealers</p>
				</div>

				{/* 0 - 7 Days (Current Week) */}
				<div className="rounded-2xl border bg-card p-4 shadow-xs space-y-1">
					<span className="text-[11px] font-bold uppercase tracking-wider text-emerald-700 dark:text-emerald-400 block">
						0 – 7 Days (Current Week)
					</span>
					<div className="flex items-baseline justify-between">
						<span className="text-2xl font-mono font-black text-emerald-600 dark:text-emerald-400">
							Rs. {total0To7.toLocaleString()}
						</span>
						<Badge variant="secondary" className="text-[10px] bg-emerald-50 text-emerald-700">
							Normal Cycle
						</Badge>
					</div>
					<p className="text-[11px] text-muted-foreground">Bills issued within last 7 days</p>
				</div>

				{/* 8 - 28 Days (Follow-up) */}
				<div className="rounded-2xl border bg-card p-4 shadow-xs space-y-1">
					<span className="text-[11px] font-bold uppercase tracking-wider text-amber-700 dark:text-amber-400 block">
						8 – 28 Days (Due for Follow-up)
					</span>
					<div className="flex items-baseline justify-between">
						<span className="text-2xl font-mono font-black text-amber-600 dark:text-amber-400">
							Rs. {total8To28.toLocaleString()}
						</span>
						<Badge variant="secondary" className="text-[10px] bg-amber-50 text-amber-700">
							Action Needed
						</Badge>
					</div>
					<p className="text-[11px] text-muted-foreground">8–15, 16–22 &amp; 23–28 day brackets</p>
				</div>

				{/* 28+ Days (Overdue & Critical) */}
				<div className="rounded-2xl border bg-card p-4 shadow-xs space-y-1">
					<span className="text-[11px] font-bold uppercase tracking-wider text-rose-700 dark:text-rose-400 block">
						28+ Days (Critical Overdue)
					</span>
					<div className="flex items-baseline justify-between">
						<span className="text-2xl font-mono font-black text-rose-600 dark:text-rose-400">
							Rs. {totalAbove28.toLocaleString()}
						</span>
						<Badge variant="destructive" className="text-[10px]">
							Credit Hold Risk
						</Badge>
					</div>
					<p className="text-[11px] text-muted-foreground">Overdue debt past 28 days</p>
				</div>
			</div>

			{/* FILTER CONTROLS BAR */}
			<div className="rounded-2xl border bg-card p-4 shadow-xs flex flex-wrap items-center justify-between gap-4">
				{/* Days bracket quick filter on the LEFT */}
				<div className="flex items-center gap-1 bg-muted/60 p-0.5 rounded-lg border">
					{(["All", "7+", "15+", "22+", "28+"] as const).map((bracket) => (
						<button
							key={bracket}
							type="button"
							onClick={() => {
								setFilterMinDays(bracket);
								setCurrentPage(1);
							}}
							className={`px-3 py-1.5 text-xs font-semibold rounded-md transition-all cursor-pointer ${
								filterMinDays === bracket
									? "bg-background text-foreground shadow-2xs font-bold"
									: "text-muted-foreground hover:text-foreground"
							}`}
						>
							{bracket === "All" ? "All Ages" : `${bracket} Days`}
						</button>
					))}
				</div>

				{/* Search customer box on the RIGHT */}
				<div className="relative w-full sm:w-72">
					<Search className="size-3.5 absolute left-2.5 top-1/2 -translate-y-1/2 text-muted-foreground" />
					<Input
						value={searchQuery}
						onChange={(e) => {
							setSearchQuery(e.target.value);
							setCurrentPage(1);
						}}
						placeholder="Search dealer, city, route..."
						className="h-8.5 text-xs pl-8 bg-background"
					/>
				</div>
			</div>

			{/* AGING DATA TABLE */}
			<div className="rounded-2xl border bg-card shadow-xs overflow-hidden flex flex-col">
				<div className="overflow-x-auto">
					<table className="w-full text-left text-xs">
						<thead className="bg-muted/40 text-muted-foreground font-semibold border-b">
							<tr>
								<th className="py-2.5 px-3.5 min-w-[180px]">Customer Name & City</th>
								<th className="py-2.5 px-3.5 min-w-[140px]">Route / Sector</th>
								<th className="py-2.5 px-3.5 min-w-[120px]">Collector</th>
								<th className="py-2.5 px-3.5 text-right font-mono font-bold min-w-[110px]">
									Total Balance
								</th>
								<th className="py-2.5 px-3.5 text-right text-emerald-700 dark:text-emerald-400 min-w-[90px]">
									0–7 Days
								</th>
								<th className="py-2.5 px-3.5 text-right text-sky-700 dark:text-sky-400 min-w-[90px]">
									8–15 Days
								</th>
								<th className="py-2.5 px-3.5 text-right text-amber-700 dark:text-amber-400 min-w-[90px]">
									16–22 Days
								</th>
								<th className="py-2.5 px-3.5 text-right text-orange-700 dark:text-orange-400 min-w-[90px]">
									23–28 Days
								</th>
								<th className="py-2.5 px-3.5 text-right text-rose-700 dark:text-rose-400 min-w-[90px]">
									28+ Days
								</th>
								<th className="py-2.5 px-3.5 text-center min-w-[140px]">Actions</th>
							</tr>
						</thead>
						<tbody className="divide-y divide-border">
							{filteredRows.length === 0 ? (
								<tr>
									<td colSpan={10} className="py-12 text-center text-muted-foreground">
										No customer receivables found matching active filters.
									</td>
								</tr>
							) : (
								filteredRows.map((row) => {
									return (
										<tr
											key={row.id}
											className={`hover:bg-muted/30 transition-colors font-mono ${
												row.bucketAbove28 > 0 ? "bg-rose-500/5" : ""
											}`}
										>
											{/* Customer Name */}
											<td className="py-3 px-3.5 font-sans">
												<div className="font-bold text-foreground">
													{row.customerName}
												</div>
												<div className="text-[11px] text-muted-foreground flex items-center gap-2">
													<span>{row.city}</span>
													<span>•</span>
													<span>{row.phone}</span>
												</div>
											</td>

											{/* Route */}
											<td className="py-3 px-3.5 font-sans text-muted-foreground">
												<span className="font-medium text-foreground block">
													{row.route}
												</span>
												<span className="text-[10px] text-muted-foreground">
													Last Paid: {row.lastPaymentDate}
												</span>
											</td>

											{/* Collector */}
											<td className="py-3 px-3.5 font-sans font-medium text-foreground whitespace-nowrap">
												{row.salesman}
											</td>

											{/* Total Balance */}
											<td className="py-3 px-3.5 text-right font-black text-foreground text-sm">
												Rs. {row.totalBalance.toLocaleString()}
											</td>

											{/* 0-7 Days */}
											<td className="py-3 px-3.5 text-right text-emerald-700 dark:text-emerald-400 font-semibold">
												{row.bucket0To7 > 0 ? `Rs. ${row.bucket0To7.toLocaleString()}` : "—"}
											</td>

											{/* 8-15 Days */}
											<td className="py-3 px-3.5 text-right text-sky-700 dark:text-sky-400 font-semibold">
												{row.bucket8To15 > 0 ? `Rs. ${row.bucket8To15.toLocaleString()}` : "—"}
											</td>

											{/* 16-22 Days */}
											<td className="py-3 px-3.5 text-right text-amber-700 dark:text-amber-400 font-semibold">
												{row.bucket16To22 > 0 ? `Rs. ${row.bucket16To22.toLocaleString()}` : "—"}
											</td>

											{/* 23-28 Days */}
											<td className="py-3 px-3.5 text-right text-orange-700 dark:text-orange-400 font-bold">
												{row.bucket23To28 > 0 ? `Rs. ${row.bucket23To28.toLocaleString()}` : "—"}
											</td>

											{/* 28+ Days */}
											<td className="py-3 px-3.5 text-right text-rose-600 dark:text-rose-400 font-black">
												{row.bucketAbove28 > 0 ? `Rs. ${row.bucketAbove28.toLocaleString()}` : "—"}
											</td>

											{/* Actions */}
											<td className="py-3 px-3.5 text-center font-sans">
												<TooltipProvider>
													<div className="flex items-center justify-center gap-1.5">
														<Tooltip>
															<TooltipTrigger
																render={
																	<Button
																		size="icon-sm"
																		variant="outline"
																		aria-label="Send overdue WhatsApp reminder"
																		onClick={() => handleSendOverdueWhatsApp(row)}
																		className="size-7 border-emerald-600/30 text-emerald-700 dark:text-emerald-400 bg-emerald-50 dark:bg-emerald-950/30 hover:bg-emerald-100 cursor-pointer"
																	/>
																}
															>
																<MessageCircle className="size-3.5 text-emerald-600" />
															</TooltipTrigger>
															<TooltipContent className="text-xs">Remind</TooltipContent>
														</Tooltip>

														<Tooltip>
															<TooltipTrigger
																render={
																	<Button
																		size="icon-sm"
																		variant="ghost"
																		aria-label="View Ledger"
																		className="size-7 cursor-pointer text-muted-foreground hover:text-foreground"
																		render={<Link href={`/dashboard/ledger?customerId=${encodeURIComponent(row.id)}`} />}
																	/>
																}
															>
																<BookOpen className="size-3.5" />
															</TooltipTrigger>
															<TooltipContent className="text-xs">Ledger</TooltipContent>
														</Tooltip>
													</div>
												</TooltipProvider>
											</td>
										</tr>
									);
								})
							)}
						</tbody>
					</table>
				</div>

				{/* Report Summary Footer */}
				<div className="p-4 border-t bg-muted/15 flex flex-col sm:flex-row sm:items-center justify-between text-xs font-semibold gap-2">
					<span className="text-muted-foreground font-sans">
						Total Active Accounts: <strong>{totalCount}</strong>
						{totalCount > filteredRows.length ? ` (showing ${filteredRows.length})` : ""}
					</span>
					<div className="flex flex-wrap items-center gap-4 font-mono">
						<span>0-7d: <strong className="text-emerald-600">Rs. {total0To7.toLocaleString()}</strong></span>
						<span>8-15d: <strong className="text-sky-600">Rs. {total8To15.toLocaleString()}</strong></span>
						<span>16-22d: <strong className="text-amber-600">Rs. {total16To22.toLocaleString()}</strong></span>
						<span>23-28d: <strong className="text-orange-600">Rs. {total23To28.toLocaleString()}</strong></span>
						<span>28d+: <strong className="text-rose-600">Rs. {totalAbove28.toLocaleString()}</strong></span>
						<span>Grand Total: <strong className="text-foreground text-sm font-black">Rs. {totalReceivables.toLocaleString()}</strong></span>
					</div>
				</div>
			</div>

			{/* 12-Item Server Pagination */}
			{totalPages > 1 && (
				<Pagination className="justify-center sm:justify-end">
					<PaginationContent>
						<PaginationItem>
							<PaginationPrevious
								href="#"
								onClick={(e) => {
									e.preventDefault();
									if (currentPage > 1) setCurrentPage((p) => p - 1);
								}}
								className={currentPage === 1 ? "pointer-events-none opacity-50" : "cursor-pointer"}
							/>
						</PaginationItem>

						{Array.from({ length: totalPages }, (_, i) => i + 1).map((page) => (
							<PaginationItem key={page}>
								<PaginationLink
									href="#"
									isActive={page === currentPage}
									onClick={(e) => {
										e.preventDefault();
										setCurrentPage(page);
									}}
									className="cursor-pointer"
								>
									{page}
								</PaginationLink>
							</PaginationItem>
						))}

						<PaginationItem>
							<PaginationNext
								href="#"
								onClick={(e) => {
									e.preventDefault();
									if (currentPage < totalPages) setCurrentPage((p) => p + 1);
								}}
								className={currentPage === totalPages ? "pointer-events-none opacity-50" : "cursor-pointer"}
							/>
						</PaginationItem>
					</PaginationContent>
				</Pagination>
			)}
			</>
			)}
		</div>
	);
}
