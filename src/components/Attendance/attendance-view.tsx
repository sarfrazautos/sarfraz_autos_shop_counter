"use client";

import { BRANCH_DISPLAY_NAME } from "@/lib/branch-config";
import { useState, useMemo } from "react";
import { useQuery, useMutation, useQueryClient } from "@tanstack/react-query";
import { queryKeys } from "@/lib/query-keys";
import { fetchTeamMembers } from "@/lib/api/team/team-api";
import { fetchTodayAttendance, markAttendance } from "@/lib/api/attendance/attendance-api";
import Link from "next/link";
import { Card } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { CalendarCheck, History, CheckCheck, RefreshCw } from "lucide-react";

import {
	type AttendanceRecord,
	type AttendanceStatus,

} from "./types";
import { AttendanceFilters, AttendanceStats } from "./attendance-stats";
import { AttendanceTable } from "./attendance-table";

export function AttendanceView() {
	const queryClient = useQueryClient();

	const [selectedStatus, setSelectedStatus] = useState<string>("all");
	const [searchQuery, setSearchQuery] = useState("");
	const [isMarkingAll, setIsMarkingAll] = useState(false);

	const { data: team, isLoading: loadingTeam, isError: teamError } = useQuery({ queryKey: queryKeys.team.all, queryFn: () => fetchTeamMembers() });
	const { data: attData, dataUpdatedAt, isLoading, isError } = useQuery({
		queryKey: [...queryKeys.attendance.all, "today"],
		queryFn: fetchTodayAttendance,
		refetchInterval: 60000,
	});

	const records = useMemo<AttendanceRecord[]>(() => {
		if (!attData?.data) return [];
		return (
				[...(team?.data ?? []).filter(m => !attData.data.some(a => a.employeeId === m.id)).map(m => ({
					id: "pending-" + m.id, employeeId: m.id, employeeName: m.name, employeeRole: m.role,
					branchId: "main" as const, branchName: BRANCH_DISPLAY_NAME, status: "unmarked" as const,
					checkInTime: "--", checkOutTime: "--", shiftTiming: "--", notes: "", overtimeHours: 0,
				})), ...attData.data.map((r) => ({
					id: r.id,
					employeeId: r.employeeId,
					employeeName: r.name,
					employeeRole: r.role,
					branchId: "main" as const, branchName: BRANCH_DISPLAY_NAME,
					status: r.status as AttendanceStatus,
					checkInTime: r.checkIn,
					checkOutTime: r.checkOut,
					shiftTiming: r.shift,
					notes: r.notes,
					overtimeHours: r.overtime,
				}))]
			);
	}, [attData, team]);

	const markMutation = useMutation({
		mutationFn: markAttendance,
		onError: (error) => window.alert(error.message),
		onSuccess: () => {
			queryClient.invalidateQueries({ queryKey: queryKeys.attendance.all });
		},
	});

	const todayDateString = dataUpdatedAt ? new Date(dataUpdatedAt).toLocaleDateString("en-GB", {
		timeZone: "Asia/Karachi", weekday: "short", day: "2-digit", month: "short", year: "numeric",
	}) : "Today";

	const handleStatusChange = (
		recordId: string,
		status: AttendanceStatus,
		checkInTime?: string,
		checkOutTime?: string
	) => {
		const target = records.find((r) => r.id === recordId);
		if (target && status !== "unmarked") {
			markMutation.mutate({
				employeeId: target.employeeId,
				branchId: target.branchId,
				status,
				checkInTime: checkInTime || target.checkInTime,
				checkOutTime: checkOutTime || target.checkOutTime,
				notes: target.notes,
			});
		}

	};

	const deleteAttendanceMut = useMutation({
		mutationFn: async (recordId: string) => {
			const res = await fetch(`/api/attendance/${encodeURIComponent(recordId)}`, {
				method: "DELETE",
			});
			const json = await res.json().catch(() => ({}));
			if (!res.ok || !json.success) {
				throw new Error(json.error || "Failed to delete attendance entry");
			}
			return json;
		},
		onSuccess: () => {
			queryClient.invalidateQueries({ queryKey: queryKeys.attendance.all });
		},
		onError: (err: Error) => {
			alert(err.message || "Failed to delete attendance entry");
			queryClient.invalidateQueries({ queryKey: queryKeys.attendance.all });
		},
	});

	const handleDeleteRecord = (recordId: string) => {
		deleteAttendanceMut.mutate(recordId);
	};

	const filteredRecords = useMemo(() => {
		return records.filter((r) => {
			const matchesStatus = selectedStatus === "all" || r.status === selectedStatus;

			const query = searchQuery.trim().toLowerCase();
			if (!query) return matchesStatus;

			const matchesQuery =
				r.employeeName.toLowerCase().includes(query) ||
				r.employeeRole.toLowerCase().includes(query) ||
				r.branchName.toLowerCase().includes(query) ||
				r.notes.toLowerCase().includes(query);

			return matchesStatus && matchesQuery;
		});
	}, [records, selectedStatus, searchQuery]);

	const handleMarkAllPresent = async () => {
		const targets = filteredRecords.filter((r) => r.status === "unmarked");
		if (targets.length === 0) return;
		setIsMarkingAll(true);
		const now = new Date().toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" });
		const pktToday = new Date(Date.now() + 5 * 60 * 60 * 1000).toISOString().split("T")[0];
		try {
			await Promise.all(
				targets.map((r) =>
					markAttendance({
						employeeId: r.employeeId,
						branchId: r.branchId,
						attendanceDate: pktToday,
						status: "present",
						onlyIfUnmarked: true,
						checkInTime: r.checkInTime === "--" ? now : r.checkInTime,
					})
				)
			);
			await queryClient.invalidateQueries({ queryKey: queryKeys.attendance.all });
		} catch (err) {
			alert(err instanceof Error ? err.message : "Failed to mark all staff present");
		} finally {
			setIsMarkingAll(false);
		}
	};

	const pending = filteredRecords.filter(r => r.status === "unmarked").length;
	const loading = loadingTeam || isLoading;
	const failed = teamError || isError;

	return (
		<div className="@container flex w-full min-w-0 flex-col gap-5 pb-6">
			<header className="flex flex-wrap items-center justify-between gap-3">
				<div className="flex items-center gap-3">
					<div className="grid size-11 place-items-center rounded-xl bg-primary/10 text-primary"><CalendarCheck className="size-6" /></div>
					<div>
						<h1 className="text-2xl font-semibold tracking-tight">Attendance</h1>
						<p className="text-sm text-muted-foreground">{todayDateString} &middot; {BRANCH_DISPLAY_NAME}</p>
					</div>
				</div>
				<div className="flex flex-wrap gap-2">
					<Button variant="outline" render={<Link href="/dashboard/attendance/history" />}><History /> History</Button>
					<Button onClick={handleMarkAllPresent} disabled={failed || loading || isMarkingAll || !pending}>
						{isMarkingAll ? <RefreshCw className="animate-spin" /> : <CheckCheck />}
						Mark unmarked present ({pending})
					</Button>
				</div>
			</header>
			{failed ? <p role="alert">Could not load attendance. Please refresh.</p> : loading ? (
				<p role="status">Loading attendance...</p>
			) : (
				<>
					<AttendanceStats records={records} />
					<Card className="min-w-0 gap-0 overflow-hidden py-0">
						<div className="flex flex-wrap items-center gap-3 border-b p-4">
							<h2 className="mr-auto font-semibold">Staff roster ({filteredRecords.length})</h2>
							<AttendanceFilters search={searchQuery} onSearch={setSearchQuery} status={selectedStatus} onStatus={setSelectedStatus} />
						</div>
						<AttendanceTable records={filteredRecords} onStatusChange={handleStatusChange} onDeleteRecord={handleDeleteRecord} />
					</Card>
				</>
			)}
		</div>
	);
}
