"use client";

import { useState, useMemo } from "react";
import { useQuery } from "@tanstack/react-query";
import { queryKeys } from "@/lib/query-keys";
import { fetchAgingReport } from "@/lib/api/reports/reports-api";
import { AgingPanel } from "./aging-panel";
import {
	Clock,
	Printer,
	MessageCircle,
	BookOpen,
} from "lucide-react";
import { Button } from "@/components/ui/button";
import {
	Tooltip,
	TooltipContent,
	TooltipProvider,
	TooltipTrigger,
} from "@/components/ui/tooltip";
import { type CustomerAgingRow } from "./types";
import { VendorAgingPanel } from "./vendor-aging-panel";
import { Tabs, TabsList, TabsTrigger } from "@/components/ui/tabs";
import Link from "next/link";

export function AgingReportView() {
	const [activeTab, setActiveTab] = useState<"customers" | "vendors">("customers");
	const selectedRoute = "All Routes";
	const selectedSalesman = "All Collectors";
	const [searchQuery, setSearchQuery] = useState("");
	const [filterMinDays, setFilterMinDays] = useState<"All" | "7+" | "15+" | "22+" | "28+">("All");
	const [currentPage, setCurrentPage] = useState(1);

	// TanStack Query for 12-item paginated aging receivables
	const { data: reportResponse, isLoading, isError } = useQuery({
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
		<div className="@container mx-auto flex w-full min-w-0 max-w-[1600px] flex-col gap-5 pb-10">
			<div className="flex flex-wrap items-center justify-between gap-4">
				<div className="flex items-center gap-3">
					<div className="rounded-xl bg-primary/10 p-2.5 text-primary"><Clock className="size-5" /></div>
					<div>
						<h1 className="text-2xl font-semibold tracking-tight">Aging report</h1>
						<p className="text-sm text-muted-foreground">
							{activeTab === "customers" ? "Customer receivables" : "Vendor payables"} by age of balance
						</p>
					</div>
				</div>
				<div className="flex items-center gap-2 print:hidden">
					<Tabs value={activeTab} onValueChange={v=>setActiveTab(v === "vendors" ? "vendors" : "customers")}>
						<TabsList aria-label="Report type">
							<TabsTrigger value="customers">Customers</TabsTrigger>
							<TabsTrigger value="vendors">Vendors</TabsTrigger>
						</TabsList>
					</Tabs>
					<Button variant="outline" onClick={()=>window.print()} aria-label="Print report">
						<Printer /><span className="hidden sm:inline">Print</span>
					</Button>
				</div>
			</div>
			{activeTab === "vendors" ? <VendorAgingPanel /> : (
				<AgingPanel
					total={totalReceivables} count={totalCount}
					amounts={[total0To7,total8To15,total16To22,total23To28,totalAbove28]}
					page={reportResponse?.pagination?.page ?? currentPage} pages={totalPages}
					pageSize={reportResponse?.pagination?.pageSize ?? 12} onPage={setCurrentPage}
					age={filterMinDays} onAge={setFilterMinDays}
					search={searchQuery} onSearch={setSearchQuery}
					loading={isLoading} error={isError}
					rows={filteredRows.map(row => ({
						...row,
						name: row.customerName,
						collector: row.salesman,
						contact: [row.city,row.phone].filter(Boolean).join(" · "),
						actions: (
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
						),
					}))}
				/>
			)}
		</div>
	);
}
