"use client";

import { useState } from "react";
import { CalendarDays, Download, FileArchive, FileSpreadsheet, HardDriveDownload, Loader2 } from "lucide-react";
import { BRANCH_DISPLAY_NAME } from "@/lib/branch-config";
import { archives, reports, type Download as DownloadKind } from "@/lib/backup-options";
import { Card } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";

export function BackupView() {
	const [busy, setBusy] = useState<DownloadKind | null>(null);
	const [notice, setNotice] = useState("");
	const [error, setError] = useState("");
	const [from, setFrom] = useState("");
	const [to, setTo] = useState("");
	const invalid = from && to && from > to;
	const ready = (!from && !to) || (from && to && !invalid);

	function dates(start: string, end: string) {
		setFrom(start);
		setTo(end);
		setNotice("");
		setError("");
	}

	async function download(kind: DownloadKind) {
		if (busy || !ready) return;
		setBusy(kind);
		setNotice("");
		setError("");
		try {
			const response = await fetch("/api/backup", {
				method: "POST", headers: { "Content-Type": "application/json" },
				body: JSON.stringify(from ? { kind, from, to } : { kind }), cache: "no-store", redirect: "error",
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
						<li key={id} className="flex items-center justify-between gap-3 px-5 py-4">
							<div>
								<p className="text-sm font-medium">{name}</p>
								<p className="mt-1 text-xs text-muted-foreground">{description}</p>
							</div>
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
				<div className="flex flex-wrap items-center justify-between gap-2">
					<h2 className="flex items-center gap-2 font-semibold"><CalendarDays className="size-5 text-primary" /> Export period</h2>
					<Button variant={!from && !to ? "secondary" : "outline"} size="sm" disabled={!!busy}
						aria-pressed={!from && !to} onClick={() => dates("", "")}>All dates</Button>
				</div>
				<div className="grid items-end gap-3 @md:grid-cols-2 @3xl:grid-cols-[1fr_1fr_auto]">
					<div className="grid min-w-0 gap-2">
						<Label htmlFor="export-from">From</Label>
						<Input id="export-from" type="date" value={from} max={to || undefined} disabled={!!busy}
							onChange={e => dates(e.target.value, to)} />
					</div>
					<div className="grid min-w-0 gap-2">
						<Label htmlFor="export-to">To</Label>
						<Input id="export-to" type="date" value={to} min={from || undefined} disabled={!!busy}
							onChange={e => dates(from, e.target.value)} />
					</div>
					<Button className="@md:col-span-2 @3xl:col-span-1" disabled={!!busy || !ready} onClick={() => download("all")}>
						{busy === "all" ? <Loader2 className="animate-spin" /> : <Download />} Export all (ZIP)
					</Button>
				</div>
				{!ready && <p role="alert" className="text-sm text-destructive">{invalid ? "The end date must be on or after the start date." : "Select both dates or choose All dates."}</p>}
				<p className="text-sm text-muted-foreground">The period applies to every download, including both dates in Pakistan time. Balances and stock show current values.</p>
				<p className="border-t pt-3 text-sm">Export all includes shop records, Excel reports and linked files. Login credentials are excluded. Keep these password-free files on a secure drive.</p>
			</Card>
			<div className="space-y-1 text-sm">
				<p role="status" className="break-words">{busy ? "Preparing download. Keep this page open." : notice}</p>
				{error && <p role="alert" className="text-destructive">{error}</p>}
			</div>
			<div className="grid grid-cols-1 items-start gap-5 @4xl:grid-cols-2">
				{list(reports, "Excel reports")}
				{list(archives, "Linked files")}
			</div>

		</div>
	);
}
