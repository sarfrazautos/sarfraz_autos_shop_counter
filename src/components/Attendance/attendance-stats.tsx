import { Card } from "@/components/ui/card";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Input } from "@/components/ui/input";
import { Search, Users, CheckCircle2, Clock, UserX } from "lucide-react";
import type { AttendanceRecord } from "./types";

export function AttendanceStats({ records, history = false }: {
	records: Pick<AttendanceRecord, "status">[];
	history?: boolean;
}) {
	const count = (status: AttendanceRecord["status"]) => records.filter(r => r.status === status).length;
	const present = count("present");
	const late = count("late");
	const half = count("half-day");
	const absent = count("absent");
	const leave = count("on-leave");
	const rate = records.length ? Math.round(100 * (present + late + half / 2) / records.length) + "%" : "-";
	const cards = [
		{ label: history ? "Records shown" : "Staff today", value: records.length, detail: history ? "Current page" : count("unmarked") + " unmarked", icon: Users },
		{ label: "Present", value: present, detail: history ? "On time" : rate + " attendance", icon: CheckCircle2 },
		{ label: "Late / half day", value: late + half, detail: late + " late, " + half + " half day", icon: Clock },
		{ label: "Absent / leave", value: absent + leave, detail: absent + " absent, " + leave + " on leave", icon: UserX },
	];

	return (
		<div className="grid grid-cols-2 gap-3 @3xl:grid-cols-4">
			{cards.map(({ label, value, detail, icon: Icon }) => (
				<Card key={label} className="gap-1 rounded-xl p-3 shadow-none sm:p-4">
					<div className="flex items-center justify-between gap-1 text-sm font-medium text-muted-foreground">
						{label}<Icon className="size-4 shrink-0" />
					</div>
					<strong className="text-2xl font-semibold tabular-nums">{value}</strong>
					<span className="text-xs text-muted-foreground">{detail}</span>
				</Card>
			))}
		</div>
	);
}

export function AttendanceFilters({ search, onSearch, status, onStatus, history = false }: {
	search: string;
	onSearch: (value: string) => void;
	status: string;
	onStatus: (value: string) => void;
	history?: boolean;
}) {
	const items = [
		{ value: "all", label: "All statuses" },
		...history ? [] : [{ value: "unmarked", label: "Unmarked" }],
		{ value: "present", label: "Present" },
		{ value: "late", label: "Late" },
		{ value: "half-day", label: "Half day" },
		{ value: "on-leave", label: "On leave" },
		{ value: "absent", label: "Absent" },
	];
	return (
		<>
			<div className="relative min-w-0 flex-[1_1_16rem]">
				<Search className="pointer-events-none absolute left-3 top-1/2 size-4 -translate-y-1/2 text-muted-foreground" />
				<Input type="search" className="h-9 pl-9" value={search} onChange={e => onSearch(e.target.value)}
					placeholder={history ? "Search this page" : "Search staff, roles or notes"} aria-label={history ? "Search this page" : "Search staff"} />
			</div>
			<Select items={items} value={status} onValueChange={value => value && onStatus(value)}>
				<SelectTrigger aria-label="Attendance status" className="h-9 w-40"><SelectValue /></SelectTrigger>
				<SelectContent>{items.map(item => <SelectItem key={item.value} value={item.value}>{item.label}</SelectItem>)}</SelectContent>
			</Select>
		</>
	);
}
