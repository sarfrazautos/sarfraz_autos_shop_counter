"use client";

import { useState } from "react";
import Link from "next/link";
import { useQuery } from "@tanstack/react-query";
import {
	Pagination,
	PaginationContent,
	PaginationItem,
	PaginationLink,
	PaginationNext,
	PaginationPrevious,
} from "@/components/ui/pagination";
import { Search, Loader2, Building2 } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { Input } from "@/components/ui/input";

interface VendorAgingRow {
	id: string;
	vendorName: string;
	phone: string;
	city: string;
	totalBalance: number;
	bucket0To7: number;
	bucket8To15: number;
	bucket16To22: number;
	bucket23To28: number;
	bucketAbove28: number;
	lastPaymentDate: string;
	unpaidBillsCount: number;
}

interface VendorAgingResponse {
	success: boolean;
	data: VendorAgingRow[];
	summary: {
		totalPayables: number;
		total0To7: number;
		total8To15: number;
		total16To22: number;
		total23To28: number;
		totalAbove28: number;
		totalOverdue: number;
	};
	pagination: {
		page: number;
		pageSize: number;
		totalCount: number;
		totalPages: number;
	};
}

export function VendorAgingPanel() {
	const [searchQuery, setSearchQuery] = useState("");
	const [filterMinDays, setFilterMinDays] = useState<"All" | "7+" | "15+" | "22+" | "28+">("All");
	const [currentPage, setCurrentPage] = useState(1);

	const { data: reportResponse, isLoading } = useQuery<VendorAgingResponse>({
		queryKey: [
			"reports",
			"aging-vendors",
			{ page: currentPage, search: searchQuery, minDays: filterMinDays },
		],
		queryFn: async () => {
			const params = new URLSearchParams();
			params.set("page", String(currentPage));
			if (searchQuery.trim()) params.set("search", searchQuery.trim());
			if (filterMinDays !== "All") params.set("minDays", filterMinDays);
			const res = await fetch(`/api/reports/aging/vendors?${params.toString()}`);
			if (!res.ok) throw new Error("Failed to load vendor aging report");
			return res.json();
		},
		staleTime: 1000 * 60 * 2,
	});

	const rows = reportResponse?.data || [];
	const summary = reportResponse?.summary;
	const totalPages = reportResponse?.pagination?.totalPages || 1;
	const totalCount = reportResponse?.pagination?.totalCount || 0;

	const totalPayables = summary?.totalPayables ?? 0;
	const total0To7 = summary?.total0To7 ?? 0;
	const total8To15 = summary?.total8To15 ?? 0;
	const total16To22 = summary?.total16To22 ?? 0;
	const total23To28 = summary?.total23To28 ?? 0;
	const total8To28 = total8To15 + total16To22 + total23To28;
	const totalAbove28 = summary?.totalAbove28 ?? 0;

	return (
		<div className="flex flex-col gap-6">
			{/* 4 PAYABLES KPI METRIC CARDS */}
			<div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
				<div className="rounded-2xl border-2 border-primary/30 bg-primary/5 p-4 shadow-xs space-y-1">
					<span className="text-[11px] font-bold uppercase tracking-wider text-primary block">
						Total Vendor Payables
					</span>
					<div className="flex items-baseline justify-between">
						<span className="text-2xl sm:text-3xl font-mono font-black text-foreground">
							Rs. {totalPayables.toLocaleString()}
						</span>
						<Badge variant="outline" className="text-[10px] font-mono">
							{totalCount} Vendors
						</Badge>
					</div>
					<p className="text-[11px] text-muted-foreground">Total amount owed to suppliers</p>
				</div>

				<div className="rounded-2xl border bg-card p-4 shadow-xs space-y-1">
					<span className="text-[11px] font-bold uppercase tracking-wider text-emerald-700 dark:text-emerald-400 block">
						0 – 7 Days (Recent Bills)
					</span>
					<div className="flex items-baseline justify-between">
						<span className="text-2xl font-mono font-black text-emerald-600 dark:text-emerald-400">
							Rs. {total0To7.toLocaleString()}
						</span>
						<Badge variant="secondary" className="text-[10px] bg-emerald-50 text-emerald-700">
							Current
						</Badge>
					</div>
					<p className="text-[11px] text-muted-foreground">Bills entered within last 7 days</p>
				</div>

				<div className="rounded-2xl border bg-card p-4 shadow-xs space-y-1">
					<span className="text-[11px] font-bold uppercase tracking-wider text-amber-700 dark:text-amber-400 block">
						8 – 28 Days (Upcoming Due)
					</span>
					<div className="flex items-baseline justify-between">
						<span className="text-2xl font-mono font-black text-amber-600 dark:text-amber-400">
							Rs. {total8To28.toLocaleString()}
						</span>
						<Badge variant="secondary" className="text-[10px] bg-amber-50 text-amber-700">
							Plan Payment
						</Badge>
					</div>
					<p className="text-[11px] text-muted-foreground">8–15, 16–22 &amp; 23–28 day brackets</p>
				</div>

				<div className="rounded-2xl border bg-card p-4 shadow-xs space-y-1">
					<span className="text-[11px] font-bold uppercase tracking-wider text-rose-700 dark:text-rose-400 block">
						28+ Days (Overdue Payables)
					</span>
					<div className="flex items-baseline justify-between">
						<span className="text-2xl font-mono font-black text-rose-600 dark:text-rose-400">
							Rs. {totalAbove28.toLocaleString()}
						</span>
						<Badge variant="destructive" className="text-[10px]">
							Priority Pay
						</Badge>
					</div>
					<p className="text-[11px] text-muted-foreground">Vendor bills pending over 28 days</p>
				</div>
			</div>

			{/* FILTER BAR */}
			<div className="rounded-2xl border bg-card p-4 shadow-xs flex flex-wrap items-center justify-between gap-4">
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

				<div className="relative w-full sm:w-72">
					<Search className="size-3.5 absolute left-2.5 top-1/2 -translate-y-1/2 text-muted-foreground" />
					<Input
						value={searchQuery}
						onChange={(e) => {
							setSearchQuery(e.target.value);
							setCurrentPage(1);
						}}
						placeholder="Search vendor, city, phone..."
						className="h-8.5 text-xs pl-8 bg-background"
					/>
				</div>
			</div>

			{/* VENDOR AGING TABLE */}
			<div className="rounded-2xl border bg-card shadow-xs overflow-hidden flex flex-col">
				<div className="overflow-x-auto">
					<table className="w-full text-left text-xs">
						<thead className="bg-muted/40 text-muted-foreground font-semibold border-b">
							<tr>
								<th className="py-2.5 px-3.5 min-w-[200px]">Vendor / Supplier</th>
								<th className="py-2.5 px-3.5 min-w-[120px]">Last Paid</th>
								<th className="py-2.5 px-3.5 text-right font-mono font-bold min-w-[115px]">
									Total Payable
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
								<th className="py-2.5 px-3.5 text-center min-w-[100px]">Action</th>
							</tr>
						</thead>
						<tbody className="divide-y divide-border">
							{isLoading ? (
								<tr>
									<td colSpan={9} className="py-12 text-center text-muted-foreground">
										<Loader2 className="size-5 animate-spin mx-auto mb-2 text-primary" />
										Loading vendor aging report...
									</td>
								</tr>
							) : rows.length === 0 ? (
								<tr>
									<td colSpan={9} className="py-12 text-center text-muted-foreground">
										No vendor payables found matching active filters.
									</td>
								</tr>
							) : (
								rows.map((row) => (
									<tr
										key={row.id}
										className={`hover:bg-muted/30 transition-colors font-mono ${
											row.bucketAbove28 > 0 ? "bg-rose-500/5" : ""
										}`}
									>
										<td className="py-3 px-3.5 font-sans">
											<div className="font-bold text-foreground flex items-center gap-1.5">
												<Building2 className="size-3.5 text-muted-foreground shrink-0" />
												<span>{row.vendorName}</span>
											</div>
											<div className="text-[11px] text-muted-foreground">
												{[row.city, row.phone].filter(Boolean).join(" • ") || "Supplier"}
											</div>
										</td>
										<td className="py-3 px-3.5 font-sans text-muted-foreground whitespace-nowrap">
											{row.lastPaymentDate}
										</td>
										<td className="py-3 px-3.5 text-right font-black text-foreground text-sm">
											Rs. {row.totalBalance.toLocaleString()}
										</td>
										<td className="py-3 px-3.5 text-right text-emerald-700 dark:text-emerald-400 font-semibold">
											{row.bucket0To7 > 0 ? `Rs. ${row.bucket0To7.toLocaleString()}` : "—"}
										</td>
										<td className="py-3 px-3.5 text-right text-sky-700 dark:text-sky-400 font-semibold">
											{row.bucket8To15 > 0 ? `Rs. ${row.bucket8To15.toLocaleString()}` : "—"}
										</td>
										<td className="py-3 px-3.5 text-right text-amber-700 dark:text-amber-400 font-semibold">
											{row.bucket16To22 > 0 ? `Rs. ${row.bucket16To22.toLocaleString()}` : "—"}
										</td>
										<td className="py-3 px-3.5 text-right text-orange-700 dark:text-orange-400 font-bold">
											{row.bucket23To28 > 0 ? `Rs. ${row.bucket23To28.toLocaleString()}` : "—"}
										</td>
										<td className="py-3 px-3.5 text-right text-rose-600 dark:text-rose-400 font-black">
											{row.bucketAbove28 > 0 ? `Rs. ${row.bucketAbove28.toLocaleString()}` : "—"}
										</td>
										<td className="py-3 px-3.5 text-center font-sans">
											<Button
												size="xs"
												variant="outline"
												className="h-7 px-2.5 text-[11px] font-semibold cursor-pointer"
												render={<Link href="/dashboard/vendors" />}
											>
												Vendor Ledger
											</Button>
										</td>
									</tr>
								))
							)}
						</tbody>
					</table>
				</div>

				{/* Footer Summary */}
				<div className="p-4 border-t bg-muted/15 flex flex-col sm:flex-row sm:items-center justify-between text-xs font-semibold gap-2">
					<span className="text-muted-foreground font-sans">
						Total Payable Vendors: <strong>{totalCount}</strong>
						{totalCount > rows.length ? ` (showing ${rows.length})` : ""}
					</span>
					<div className="flex flex-wrap items-center gap-4 font-mono">
						<span>0-7d: <strong className="text-emerald-600">Rs. {total0To7.toLocaleString()}</strong></span>
						<span>8-15d: <strong className="text-sky-600">Rs. {total8To15.toLocaleString()}</strong></span>
						<span>16-22d: <strong className="text-amber-600">Rs. {total16To22.toLocaleString()}</strong></span>
						<span>23-28d: <strong className="text-orange-600">Rs. {total23To28.toLocaleString()}</strong></span>
						<span>28d+: <strong className="text-rose-600">Rs. {totalAbove28.toLocaleString()}</strong></span>
						<span>Grand Total: <strong className="text-foreground text-sm font-black">Rs. {totalPayables.toLocaleString()}</strong></span>
					</div>
				</div>
			</div>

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
		</div>
	);
}
