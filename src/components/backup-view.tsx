"use client";

import { useState, useSyncExternalStore } from "react";
import { CalendarDays, Download, FileArchive, FileSpreadsheet, HardDriveDownload, Loader2 } from "lucide-react";
import { BRANCH_DISPLAY_NAME } from "@/lib/branch-config";
import { archives, periods, quickDates, reports, validSelection, type Period, type Option, type Download as DownloadKind } from "@/lib/backup-options";
import { getTodayPktDateString } from "@/lib/date-utils";
import { Checkbox } from "@/components/ui/checkbox";
import { Card } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { format, parseISO } from "date-fns";
import { Calendar } from "@/components/ui/calendar";
import { Popover, PopoverContent, PopoverTrigger } from "@/components/ui/popover";
import { Label } from "@/components/ui/label";

const storageKey = "shop-counter:backup-selection:" + BRANCH_DISPLAY_NAME;
const selectionEvent = "backup-selection-change";

function subscribe(refresh: () => void) {
	window.addEventListener("storage", refresh);
	window.addEventListener(selectionEvent, refresh);
	return () => {
		window.removeEventListener("storage", refresh);
		window.removeEventListener(selectionEvent, refresh);
	};
}

function readSelection() {
	try {
		return localStorage.getItem(storageKey) ?? "[]";
	} catch {
		return "[]";
	}
}

function parseSelection(raw: string): Option[] {
	try {
		const saved: unknown = JSON.parse(raw);
		return validSelection(saved) ? saved : [];
	} catch {
		return [];
	}
}

function subscribeDay(refresh: () => void) {
	const timer = window.setInterval(refresh, 30_000);
	window.addEventListener("focus", refresh);
	return () => {
		window.clearInterval(timer);
		window.removeEventListener("focus", refresh);
	};
}

function ExportDate({ id, value, today, min, max, disabled, onChange }: {
	id: string; value: string; today: string; min?: string; max?: string;
	disabled: boolean; onChange: (date: string) => void;
}) {
	const [open, setOpen] = useState(false);
	const selected = value ? parseISO(value) : undefined;
	return (
		<Popover open={open} onOpenChange={setOpen}>
			<PopoverTrigger id={id} disabled={disabled}
				render={<Button variant="outline" className="w-full justify-between font-normal" />}>
				{selected ? format(selected, "dd MMM yyyy") : "Select date"}
				<CalendarDays className="text-muted-foreground" />
			</PopoverTrigger>
			<PopoverContent align="start" className="w-auto p-0">
				<Calendar mode="single" required autoFocus selected={selected}
					today={parseISO(today)} defaultMonth={selected ?? parseISO(min || max || today)}
					disabled={min ? { before: parseISO(min) } : max ? { after: parseISO(max) } : undefined}
					onSelect={day => {
						onChange(format(day, "yyyy-MM-dd"));
						setOpen(false);
					}} />
			</PopoverContent>
		</Popover>
	);
}

export function BackupView({ initialToday }: { initialToday: string }) {
	const today = useSyncExternalStore(subscribeDay, getTodayPktDateString, () => initialToday);
	const saved = useSyncExternalStore(subscribe, readSelection, () => "[]");
	const [temporary, setTemporary] = useState<Option[] | null>(null);
	const selected = temporary ?? parseSelection(saved);

	function choose(next: Option[]) {
		try {
			localStorage.setItem(storageKey, JSON.stringify(next));
			window.dispatchEvent(new Event(selectionEvent));
			setTemporary(null);
		} catch {
			setTemporary(next);
		}
	}
	const [busy, setBusy] = useState<DownloadKind | null>(null);
	const [notice, setNotice] = useState("");
	const [error, setError] = useState("");
	const [custom, setCustom] = useState<[string, string]>(["", ""]);
	const [period, setPeriod] = useState<Period>("Today");
	const [from, to] = period === "Custom" ? custom : quickDates(period, today);
	const invalid = from && to && from > to;
	const ready = period === "All dates" || (from && to && !invalid);

	function dates(start: string, end: string) {
		setPeriod("Custom");
		setCustom([start, end]);
		setNotice("");
		setError("");
	}

	async function download(kind: DownloadKind) {
		if (busy || !ready || (kind === "selected" && !selected.length)) return;
		setBusy(kind);
		setNotice("");
		setError("");
		try {
			const response = await fetch("/api/backup", {
				method: "POST", headers: { "Content-Type": "application/json" },
				body: JSON.stringify({ kind, selected: kind === "selected" ? selected : undefined,
					from: from || undefined, to: to || undefined }), cache: "no-store", redirect: "error",
			});
			if (!response.ok) {
				const message = await response.json().catch(() => null);
				setError(message?.error || "Download failed. Sign in as admin and try again.");
				return;
			}
			const file = response.headers.get("content-disposition")?.match(/filename="([^"]+)"/)?.[1];
			const blob = await response.blob();
			if (!file || blob.size < 22) throw new Error();
			const trailer = new DataView(await blob.slice(-22).arrayBuffer());
			if (trailer.getUint32(0, true) !== 0x06054b50) throw new Error();
			const link = document.createElement("a");
			link.href = URL.createObjectURL(blob);
			link.download = file;
			link.click();
			window.setTimeout(() => URL.revokeObjectURL(link.href), 60_000);
			const skipped = Number(response.headers.get("X-Skipped-Links"));
			setNotice("Download requested. Check your browser downloads for " + file);
			if (skipped) setError("Partial ZIP. Unsupported file links skipped: " + skipped);
		} catch {
			setError("Download interrupted. Please retry and check your connection.");
		} finally {
			setBusy(null);
		}
	}

	function list(items: typeof reports | typeof archives, label: string) {
		return (
			<Card className="min-w-0 gap-0 rounded-xl py-0">
				<h2 className="flex items-center gap-2 border-b p-5 font-semibold">
					{items === reports ? <FileSpreadsheet className="size-5" /> : <FileArchive className="size-5" />}
					{label}
				</h2>
				<ul className="divide-y">
					{Object.entries(items).map(([id, [name, description]]) => (
						<li key={id} className="flex items-center gap-3 px-5 py-4 has-[[aria-checked=true]]:bg-primary/5">
							<Checkbox id={"backup-" + id} disabled={!!busy} checked={selected.includes(id as Option)}
								onCheckedChange={checked => choose(checked ? [...selected, id as Option] : selected.filter(item => item !== id))} />
							<Label htmlFor={"backup-" + id} className="min-w-0 flex-1 cursor-pointer flex-col items-start gap-1">
								<span className="text-sm font-medium">{name}</span>
								<span className="text-xs font-normal text-muted-foreground">{description}</span>
							</Label>
							<Button size="sm" variant="outline" disabled={!!busy || !ready}
								aria-label={"Download " + name} onClick={() => download(id as DownloadKind)}>
								{busy === id ? <Loader2 className="animate-spin" /> : <Download />}
								{items === reports ? "Excel" : "ZIP"}
							</Button>
						</li>
					))}
				</ul>
			</Card>
		);
	}

	return (
		<div className="@container flex w-full min-w-0 flex-col gap-5 pb-8">
			<header className="flex flex-wrap items-center gap-3">
				<div className="grid size-11 place-items-center rounded-xl bg-primary/10 text-primary"><HardDriveDownload className="size-6" /></div>
				<h1 className="text-2xl font-semibold tracking-tight">Backup &amp; Export</h1>
				<Badge variant="secondary">{BRANCH_DISPLAY_NAME}</Badge>
			</header>
			<Card className="gap-4 rounded-xl p-5">
				<h2 className="flex items-center gap-2 font-semibold"><CalendarDays className="size-5 text-primary" /> Export period</h2>
				<div role="group" aria-label="Quick dates" className="flex flex-wrap gap-2">
					{periods.map(choice => (
						<Button key={choice} variant={period === choice ? "default" : "outline"} size="sm"
							disabled={!!busy} aria-pressed={period === choice}
							onClick={() => {
								setPeriod(choice);
								setNotice("");
								setError("");
							}}>
							{choice}
						</Button>
					))}
				</div>
				<div className="grid items-end gap-3 @md:grid-cols-2 @3xl:grid-cols-[1fr_1fr_auto]">
					<div className="grid min-w-0 gap-2">
						<Label htmlFor="export-from">From</Label>
						<ExportDate id="export-from" today={today} value={from} max={to} disabled={!!busy}
							onChange={day => dates(day, to)} />
					</div>
					<div className="grid min-w-0 gap-2">
						<Label htmlFor="export-to">To</Label>
						<ExportDate id="export-to" today={today} value={to} min={from} disabled={!!busy}
							onChange={day => dates(from, day)} />
					</div>
					<Button variant="outline" className="@md:col-span-2 @3xl:col-span-1" disabled={!!busy || !ready} onClick={() => download("all")}>
						{busy === "all" ? <Loader2 className="animate-spin" /> : <Download />} Export all (ZIP)
					</Button>
				</div>
				{!ready && <p role="alert" className="text-sm text-destructive">{invalid ? "The end date must be on or after the start date." : "Select both dates or choose All dates."}</p>}
			</Card>
			<div className="flex flex-wrap items-center justify-between gap-3">
				<div>
					<h2 className="font-semibold">Custom download</h2>
					<p className="text-sm text-muted-foreground">Select the reports or files you want to download.</p>
				</div>
				<div className="flex flex-wrap items-center gap-2">
					<Button variant="ghost" disabled={!!busy || !selected.length} onClick={() => choose([])}>Clear</Button>
					<Button disabled={!!busy || !ready || !selected.length} onClick={() => download("selected")}>
						{busy === "selected" ? <Loader2 className="animate-spin" /> : <Download />}
						Download selected ({selected.length})
					</Button>
				</div>
			</div>
			<div className="space-y-1 text-sm empty:hidden">
				{(busy || notice) && <p role="status" className="break-words">{busy ? "Preparing download. Keep this page open." : notice}</p>}
				{error && <p role="alert" className="text-destructive">{error}</p>}
			</div>
			<div className="grid grid-cols-1 items-start gap-5 @4xl:grid-cols-2">
				{list(reports, "Excel reports")}
				{list(archives, "Linked files")}
			</div>

		</div>
	);
}
