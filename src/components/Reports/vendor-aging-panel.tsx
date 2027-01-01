"use client";

import { useState } from "react";
import Link from "next/link";
import { useQuery } from "@tanstack/react-query";
import { AgingPanel } from "./aging-panel";
import { Button } from "@/components/ui/button";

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

	const { data: reportResponse, isLoading, isError } = useQuery<VendorAgingResponse>({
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
	const totalAbove28 = summary?.totalAbove28 ?? 0;

	return (
		<AgingPanel vendor
			total={totalPayables} count={totalCount}
			amounts={[total0To7,total8To15,total16To22,total23To28,totalAbove28]}
			page={reportResponse?.pagination?.page ?? currentPage} pages={totalPages}
			pageSize={reportResponse?.pagination?.pageSize ?? 12} onPage={setCurrentPage}
			age={filterMinDays} onAge={setFilterMinDays}
			search={searchQuery} onSearch={setSearchQuery}
			loading={isLoading} error={isError}
			rows={rows.map(row => ({
				...row,
				name: row.vendorName,
				contact: [row.city,row.phone].filter(Boolean).join(" · "),
				actions: (
					<Button size="sm" variant="outline" render={<Link href="/dashboard/vendors" />}>Ledger</Button>
				),
			}))}
		/>
	);
}
