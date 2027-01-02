"use client";

import { BRANCH_DISPLAY_NAME } from "@/lib/branch-config";
import { useState, useMemo } from "react";
import { useQuery } from "@tanstack/react-query";
import { queryKeys } from "@/lib/query-keys";
import { fetchAttendanceRecords } from "@/lib/api/attendance/attendance-api";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Avatar, AvatarFallback, AvatarImage } from "@/components/ui/avatar";
import {
	Table,
	TableBody,
	TableCell,
	TableHead,
	TableHeader,
	TableRow,
} from "@/components/ui/table";
import {
	Tooltip,
	TooltipContent,
	TooltipProvider,
	TooltipTrigger,
} from "@/components/ui/tooltip";
import {
	Dialog,
	DialogContent,
	DialogHeader,
	DialogTitle,
	DialogDescription,
	DialogFooter,
	DialogClose,
} from "@/components/ui/dialog";
import Link from "next/link";
import { AttendanceFilters, AttendanceStats } from "./attendance-stats";
import { Card } from "@/components/ui/card";
import {
	History,
	CheckCircle2,
	Clock,
	Hourglass,
	CalendarOff,
	AlertCircle,
	FileTextIcon,
	CalendarDays,
} from "lucide-react";

import type { AttendanceHistoryEntry } from "./history-types";
import type { AttendanceStatus, BranchId } from "./types";

export function AttendanceHistoryView() {
	const selectedBranch: BranchId = "all";
	const [page, setPage] = useState(1);
	const [selectedDate, setSelectedDate] = useState<string>("all");
	const [selectedStatus, setSelectedStatus] = useState<string>("all");
	const [searchQuery, setSearchQuery] = useState("");
	const [activeDetailRecord, setActiveDetailRecord] = useState<AttendanceHistoryEntry | null>(null);


	const { data: attData, isLoading, isError } = useQuery({
		queryKey: queryKeys.attendance.list({
			page,
			branchId: selectedBranch,
			status: selectedStatus,
			date: selectedDate !== "all" ? selectedDate : undefined,
		}),
		queryFn: () =>
			fetchAttendanceRecords({
				page,
				branchId: selectedBranch,
				status: selectedStatus,
				date: selectedDate !== "all" ? selectedDate : undefined,
				allDates: selectedDate === "all",
			}),
		staleTime: 1000 * 60 * 3,
	});

	const historyRecords: AttendanceHistoryEntry[] = useMemo(() => {
		if (!attData?.data || attData.data.length === 0) return [];
		return attData.data.map((item) => {
			const d = item.date ? new Date(item.date) : new Date();
			return {
				id: item.id,
				date: item.date,
				formattedDate: isNaN(d.getTime())
					? item.date
					: d.toLocaleDateString("en-GB", {
							day: "2-digit",
							month: "short",
							year: "numeric",
					  }),
				dayOfWeek: isNaN(d.getTime())
					? ""
					: d.toLocaleDateString("en-US", { weekday: "long" }),
				employeeId: item.employeeId,
				employeeName: item.name,
				employeeRole: item.role,
				avatarUrl: undefined,
				branchId: "main" as const, branchName: BRANCH_DISPLAY_NAME,
				status: (item.status as AttendanceStatus) || "present",
				checkInTime: item.checkIn || "--",
				checkOutTime: item.checkOut || "--",
				shiftHours: item.shift || "0 hrs",
				notes: item.notes || "No notes",
			};
		});
	}, [attData]);

	const getStatusBadge = (status: AttendanceStatus) => {
		switch (status) {
			case "present":
				return (
					<Badge
						className="border-0 bg-emerald-500/15 text-emerald-700 hover:bg-emerald-500/25 dark:bg-emerald-500/10 dark:text-emerald-400 font-medium"
						variant="outline"
					>
						<CheckCircle2 className="size-3 mr-1" />
						Present
					</Badge>
				);
			case "late":
				return (
					<Badge
						className="border-0 bg-amber-500/15 text-amber-700 hover:bg-amber-500/25 dark:bg-amber-500/10 dark:text-amber-400 font-medium"
						variant="outline"
					>
						<Clock className="size-3 mr-1" />
						Late
					</Badge>
				);
			case "half-day":
				return (
					<Badge
						className="border-0 bg-sky-500/15 text-sky-700 hover:bg-sky-500/25 dark:bg-sky-500/10 dark:text-sky-400 font-medium"
						variant="outline"
					>
						<Hourglass className="size-3 mr-1" />
						Half Day
					</Badge>
				);
			case "on-leave":
				return (
					<Badge
						className="border-0 bg-purple-500/15 text-purple-700 hover:bg-purple-500/25 dark:bg-purple-500/10 dark:text-purple-400 font-medium"
						variant="outline"
					>
						<CalendarOff className="size-3 mr-1" />
						Leave
					</Badge>
				);
			case "absent":
				return (
					<Badge
						className="border-0 bg-rose-500/15 text-rose-700 hover:bg-rose-500/25 dark:bg-rose-500/10 dark:text-rose-400 font-medium"
						variant="outline"
					>
						<AlertCircle className="size-3 mr-1" />
						Absent
					</Badge>
				);
			default:
				return <Badge variant="secondary">{status}</Badge>;
		}
	};

	const filteredRecords = useMemo(() => {
		return historyRecords.filter((r) => {
			const matchesBranch = selectedBranch === "all" || r.branchId === selectedBranch;
			const matchesDate = selectedDate === "all" || r.date === selectedDate;
			const matchesStatus = selectedStatus === "all" || r.status === selectedStatus;

			const q = searchQuery.trim().toLowerCase();
			if (!q) return matchesBranch && matchesDate && matchesStatus;

			const matchesQuery =
				r.employeeName.toLowerCase().includes(q) ||
				r.employeeRole.toLowerCase().includes(q) ||
				r.branchName.toLowerCase().includes(q) ||
				r.formattedDate.toLowerCase().includes(q) ||
				r.notes.toLowerCase().includes(q);

			return matchesBranch && matchesDate && matchesStatus && matchesQuery;
		});
	}, [historyRecords, selectedBranch, selectedDate, selectedStatus, searchQuery]);

	const pagination = attData?.pagination;
	const reset = () => {
		setPage(1);
		setSearchQuery("");
		setSelectedDate("all");
		setSelectedStatus("all");
	};

	return (
		<div className="@container flex w-full min-w-0 flex-col gap-5 pb-6">
			<header className="flex flex-wrap items-center justify-between gap-3">
				<div className="flex items-center gap-3">
					<div className="grid size-11 place-items-center rounded-xl bg-primary/10 text-primary"><History className="size-6" /></div>
					<div>
						<h1 className="text-2xl font-semibold tracking-tight">Attendance history</h1>
						<p className="text-sm text-muted-foreground">{BRANCH_DISPLAY_NAME}</p>
					</div>
				</div>
				<Button variant="outline" render={<Link href="/dashboard/attendance" />}><CalendarDays /> Today</Button>
			</header>
			{attData && <AttendanceStats history records={filteredRecords} />}
			<Card className="min-w-0 gap-0 overflow-hidden py-0">
				<div className="flex flex-wrap items-center gap-3 border-b p-4">
					<AttendanceFilters history search={searchQuery} onSearch={setSearchQuery} status={selectedStatus}
						onStatus={value => { setSelectedStatus(value); setPage(1); }} />
					<Input type="date" aria-label="Attendance date" className="h-9 w-44"
						value={selectedDate === "all" ? "" : selectedDate}
						onChange={e => { setSelectedDate(e.target.value || "all"); setPage(1); }} />
					<Button variant="ghost" disabled={!searchQuery && selectedDate === "all" && selectedStatus === "all"} onClick={reset}>Reset</Button>
				</div>
				<Table className="min-w-[760px]">
					<TableHeader>
						<TableRow className="border-b bg-muted/40 hover:bg-muted/40">
							<TableHead className="h-12 px-3 text-left font-medium text-muted-foreground text-sm w-[120px]">
								Date
							</TableHead>
							<TableHead className="h-12 px-3 text-left font-medium text-muted-foreground text-sm min-w-[180px]">
								Staff member
							</TableHead>
							<TableHead className="h-12 px-3 text-left font-medium text-muted-foreground text-sm w-[100px]">
								Status
							</TableHead>
							<TableHead className="h-12 px-3 text-left font-medium text-muted-foreground text-sm w-[120px]">
								Check-in / out
							</TableHead>
							<TableHead className="h-12 px-3 text-left font-medium text-muted-foreground text-sm w-[90px]">
								Shift
							</TableHead>
							<TableHead className="h-12 px-3 text-left font-medium text-muted-foreground text-sm">
								Notes
							</TableHead>
							<TableHead className="h-12 px-3 text-center font-medium text-muted-foreground text-sm w-[70px]">
								Details
							</TableHead>
						</TableRow>
					</TableHeader>
					<TableBody>
						{filteredRecords.length > 0 ? (
							filteredRecords.map((record) => {
								const initials = record.employeeName
									.split(" ")
									.map((p) => p[0])
									.slice(0, 2)
									.join("")
									.toUpperCase();

								return (
									<TableRow className="hover:bg-muted/50 transition-colors" key={record.id}>
										{/* Date */}
										<TableCell className="h-16 px-3">
											<div className="flex flex-col">
												<span className="font-semibold text-xs text-foreground tabular-nums">
													{record.formattedDate}
												</span>
												<span className="text-xs text-muted-foreground">
													{record.dayOfWeek}
												</span>
											</div>
										</TableCell>

										{/* Staff Member */}
										<TableCell className="h-16 px-3">
											<div className="flex items-center gap-2.5 min-w-0">
												<Avatar className="size-8 border shadow-2xs shrink-0">
													<AvatarImage src={record.avatarUrl} alt={record.employeeName} />
													<AvatarFallback className="text-xs font-semibold">{initials}</AvatarFallback>
												</Avatar>
												<div className="min-w-0">
													<p className="font-medium text-xs sm:text-sm text-foreground truncate">{record.employeeName}</p>
													<p className="text-xs text-muted-foreground truncate">{record.employeeRole}</p>
												</div>
											</div>
										</TableCell>


										{/* Status */}
										<TableCell className="h-16 px-3">
											{getStatusBadge(record.status)}
										</TableCell>

										{/* Times */}
										<TableCell className="h-16 px-3 text-xs">
											<div className="flex flex-col gap-0.5 tabular-nums text-xs">
												<span className="text-foreground">In: {record.checkInTime}</span>
												<span className="text-muted-foreground">Out: {record.checkOutTime}</span>
											</div>
										</TableCell>

										{/* Shift Hours */}
										<TableCell className="h-16 px-3 text-xs font-medium text-foreground tabular-nums">
											{record.shiftHours}
										</TableCell>

										{/* Notes */}
										<TableCell className="h-16 max-w-[200px] px-3 text-muted-foreground text-xs">
											<TooltipProvider>
												<Tooltip>
													<TooltipTrigger render={<span className="block cursor-help truncate hover:text-foreground transition-colors" />}>
														{record.notes}
													</TooltipTrigger>
													<TooltipContent className="max-w-xs text-xs">
														{record.notes}
													</TooltipContent>
												</Tooltip>
											</TooltipProvider>
										</TableCell>

										{/* View Action */}
										<TableCell className="h-16 px-3 text-center">
											<TooltipProvider>
												<Tooltip>
													<TooltipTrigger
														render={
															<Button
																aria-label="View details"
																className="h-8 w-8 text-muted-foreground hover:text-foreground cursor-pointer"
																onClick={() => setActiveDetailRecord(record)}
																size="icon"
																variant="outline"
															/>
														}
													>
														<FileTextIcon className="size-3.5" />
													</TooltipTrigger>
													<TooltipContent className="text-xs">View Log Details</TooltipContent>
												</Tooltip>
											</TooltipProvider>
										</TableCell>
									</TableRow>
								);
							})
						) : (
							<TableRow>
								<TableCell colSpan={7} className="h-44 text-center">
									<div className="flex flex-col items-center justify-center gap-2 text-muted-foreground">
										<History className="size-7" />
										<p role="status">{isLoading ? "Loading attendance..." : isError ? "Could not load attendance. Please refresh." : searchQuery ? "No matches on this page" : "No records found"}</p>
									</div>
								</TableCell>
							</TableRow>
						)}
					</TableBody>
				</Table>
				{pagination && (
					<footer className="flex flex-wrap items-center justify-between gap-3 border-t p-4 text-sm">
						<span className="text-muted-foreground">{pagination.totalCount} records across all pages</span>
						<div className="flex items-center gap-2">
							<Button size="sm" variant="outline" disabled={page <= 1} onClick={() => setPage(page - 1)}>Previous</Button>
							<span className="tabular-nums">{page} / {Math.max(1, pagination.totalPages)}</span>
							<Button size="sm" variant="outline" disabled={!pagination.hasNextPage} onClick={() => setPage(page + 1)}>Next</Button>
						</div>
					</footer>
				)}
			</Card>

			{/* Details Modal */}
			<Dialog open={!!activeDetailRecord} onOpenChange={(open) => !open && setActiveDetailRecord(null)}>
				<DialogContent className="sm:max-w-md">
					<DialogHeader>
						<DialogTitle className="text-base font-semibold">Attendance details</DialogTitle>
						<DialogDescription>{activeDetailRecord?.branchName}</DialogDescription>
					</DialogHeader>

					{activeDetailRecord && (
						<div className="space-y-4 py-2 text-sm">
							<div className="flex items-center gap-3 p-3 rounded-lg bg-muted/50 border border-border/60">
								<Avatar className="size-11 border">
									<AvatarImage src={activeDetailRecord.avatarUrl} alt={activeDetailRecord.employeeName} />
									<AvatarFallback>{activeDetailRecord.employeeName.slice(0, 2).toUpperCase()}</AvatarFallback>
								</Avatar>
								<div>
									<h4 className="font-semibold text-foreground">{activeDetailRecord.employeeName}</h4>
									<p className="text-xs text-muted-foreground">{activeDetailRecord.employeeRole}</p>
								</div>
							</div>

							<div className="grid grid-cols-2 gap-3 text-xs">
								<div className="p-2.5 rounded-md border bg-card">
									<p className="text-muted-foreground font-medium">Log Date</p>
									<p className="font-semibold text-foreground mt-0.5">{activeDetailRecord.formattedDate} ({activeDetailRecord.dayOfWeek})</p>
								</div>
								<div className="p-2.5 rounded-md border bg-card">
									<p className="text-muted-foreground font-medium">Branch</p>
									<p className="font-semibold text-foreground mt-0.5">{activeDetailRecord.branchName}</p>
								</div>
								<div className="p-2.5 rounded-md border bg-card">
									<p className="text-muted-foreground font-medium">Status</p>
									<div className="mt-0.5">{getStatusBadge(activeDetailRecord.status)}</div>
								</div>
								<div className="p-2.5 rounded-md border bg-card">
									<p className="text-muted-foreground font-medium">Shift</p>
									<p className="font-semibold text-foreground mt-0.5 tabular-nums">{activeDetailRecord.shiftHours}</p>
								</div>
								<div className="p-2.5 rounded-md border bg-card">
									<p className="text-muted-foreground font-medium">Punched In</p>
									<p className="font-semibold text-foreground mt-0.5 tabular-nums">{activeDetailRecord.checkInTime}</p>
								</div>
								<div className="p-2.5 rounded-md border bg-card">
									<p className="text-muted-foreground font-medium">Punched Out</p>
									<p className="font-semibold text-foreground mt-0.5 tabular-nums">{activeDetailRecord.checkOutTime}</p>
								</div>
							</div>

							<div className="p-3 rounded-md border bg-card text-xs">
								<p className="text-muted-foreground font-medium mb-1">Notes</p>
								<p className="text-foreground leading-relaxed">{activeDetailRecord.notes}</p>
							</div>
						</div>
					)}

					<DialogFooter>
						<DialogClose render={<Button size="sm" variant="outline" className="cursor-pointer">Close</Button>} />
					</DialogFooter>
				</DialogContent>
			</Dialog>
		</div>
	);
}
