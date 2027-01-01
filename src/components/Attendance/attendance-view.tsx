"use client";

import { BRANCH_DISPLAY_NAME } from "@/lib/branch-config";
import { useState, useMemo, useEffect } from "react";
import { useQuery, useMutation, useQueryClient } from "@tanstack/react-query";
import { queryKeys } from "@/lib/query-keys";
import { fetchTeamMembers } from "@/lib/api/team/team-api";
import { fetchTodayAttendance, markAttendance } from "@/lib/api/attendance/attendance-api";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import {
	CalendarCheck,
	Search,
	Calendar as CalendarIcon,
	CheckCheck,
	Building2,
	RefreshCw,
} from "lucide-react";

import {
	type AttendanceRecord,
	type AttendanceStatus,
	type BranchId,
} from "./types";
import { AttendanceStats } from "./attendance-stats";
import { AttendanceTable } from "./attendance-table";

export function AttendanceView() {
	const queryClient = useQueryClient();

	const [selectedBranch, setSelectedBranch] = useState<BranchId>("all");
	const [selectedStatus, setSelectedStatus] = useState<string>("all");
	const [searchQuery, setSearchQuery] = useState("");
	const [isMarkingAll, setIsMarkingAll] = useState(false);
	const [todayDateString, setTodayDateString] = useState("Today's Roster");

	const { data: team } = useQuery({ queryKey: queryKeys.team.all, queryFn: () => fetchTeamMembers() });
	const { data: attData } = useQuery({
		queryKey: [...queryKeys.attendance.all, "today"],
		queryFn: fetchTodayAttendance,
		refetchInterval: 60000,
	});

	const [records, setRecords] = useState<AttendanceRecord[]>([]);

	useEffect(() => {
		if (attData?.data) {
			setRecords(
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
		}
	}, [attData, team]);

	const markMutation = useMutation({
		mutationFn: (payload: any) => markAttendance(payload),
		onError: (error) => window.alert(error.message),
		onSuccess: () => {
			queryClient.invalidateQueries({ queryKey: queryKeys.attendance.all });
		},
	});

	useEffect(() => {
		setTodayDateString(
			new Date().toLocaleDateString("en-GB", {
				weekday: "short",
				day: "2-digit",
				month: "short",
				year: "numeric",
			})
		);
	}, []);


	const handleStatusChange = (
		recordId: string,
		status: AttendanceStatus,
		checkInTime?: string,
		checkOutTime?: string
	) => {
		const target = records.find((r) => r.id === recordId);
		if (target) {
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

	const filteredRecords = useMemo(() => {
		return records.filter((r) => {
			const matchesBranch = selectedBranch === "all" || r.branchId === selectedBranch;
			const matchesStatus = selectedStatus === "all" || r.status === selectedStatus;

			const query = searchQuery.trim().toLowerCase();
			if (!query) return matchesBranch && matchesStatus;

			const matchesQuery =
				r.employeeName.toLowerCase().includes(query) ||
				r.employeeRole.toLowerCase().includes(query) ||
				r.branchName.toLowerCase().includes(query) ||
				r.notes.toLowerCase().includes(query);

			return matchesBranch && matchesStatus && matchesQuery;
		});
	}, [records, selectedBranch, selectedStatus, searchQuery]);

	return (
		<div className="flex flex-col gap-6">
			{/* Top Header */}
			<div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-4">
				<div>
					<div className="flex items-center gap-2">
						<h1 className="font-heading text-2xl font-bold tracking-tight text-foreground">
							Daily Attendance & Shift Roster
						</h1>
						<Badge variant="outline" className="text-xs font-normal">
							Live Tracker
						</Badge>
					</div>
					<div className="flex items-center gap-2 text-xs text-muted-foreground mt-1">
						<CalendarIcon className="size-3.5" />
						<span>Today: {todayDateString}</span>
						<span>•</span>
						<span>{BRANCH_DISPLAY_NAME}</span>
					</div>
				</div>

				<div className="flex items-center gap-2">
					<Button
						variant="outline"
						size="sm"
						onClick={handleMarkAllPresent}
						disabled={isMarkingAll}
						className="gap-2 cursor-pointer"
					>
						{isMarkingAll ? (
							<RefreshCw className="size-3.5 animate-spin" />
						) : (
							<CheckCheck className="size-3.5 text-emerald-600" />
						)}
						Mark Unmarked Staff Present
					</Button>
				</div>
			</div>

			{/* KPI Summary Cards */}
			<AttendanceStats records={records} />

			{/* Filter Bar */}
			<div className="flex flex-col md:flex-row md:items-center justify-between gap-3 pt-2">
				{/* Search Bar */}
				<div className="relative flex-1 max-w-md">
					<Search className="absolute left-3 top-1/2 -translate-y-1/2 size-4 text-muted-foreground pointer-events-none" />
					<Input
						placeholder="Search by staff name, role, branch or remarks..."
						value={searchQuery}
						onChange={(e) => setSearchQuery(e.target.value)}
						className="pl-9 h-9 text-sm"
					/>
				</div>

			</div>

			{/* Attendance Table */}
			<AttendanceTable
				records={filteredRecords}
				onStatusChange={handleStatusChange}
				onDeleteRecord={handleDeleteRecord}
			/>
		</div>
	);
}
