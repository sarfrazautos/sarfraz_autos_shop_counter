"use client";

import React, { useState, useEffect, useCallback } from "react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Badge } from "@/components/ui/badge";
import {
	ShieldAlert,
	Printer,
	Send,
	Loader2,
	Search,
	CheckCircle2,
	RefreshCw,
} from "lucide-react";
import { toast } from "sonner";
import { escapeHtml } from "@/lib/security/html-escape";

export interface ClaimItemRecord {
	id: string;
	returnId: string;
	returnNumber: string;
	productId: string;
	productName: string;
	sku: string;
	bikeModel: string;
	customerId: string;
	customerName: string;
	branchId: string;
	branchName: string;
	quantity: number;
	unitRate: number;
	lineTotal: number;
	reason: string;
	status: "Pending" | "Sent to Company" | string;
	sentAt: string | null;
	companyNote: string;
	claimDate: string;
}

interface ClaimSummary {
	pendingCount: number;
	pendingQty: number;
	pendingValue: number;
	sentCount: number;
	sentQty: number;
	sentValue: number;
}

interface ClaimManagementPanelProps {
	onPendingCountChange?: (count: number) => void;
}

export function ClaimManagementPanel({ onPendingCountChange }: ClaimManagementPanelProps) {
	const [claims, setClaims] = useState<ClaimItemRecord[]>([]);
	const [summary, setSummary] = useState<ClaimSummary>({
		pendingCount: 0,
		pendingQty: 0,
		pendingValue: 0,
		sentCount: 0,
		sentQty: 0,
		sentValue: 0,
	});
	const [isLoading, setIsLoading] = useState(true);
	const [isUpdating, setIsUpdating] = useState(false);

	// Filters
	const [statusFilter, setStatusFilter] = useState<"Pending" | "Sent to Company" | "all">("Pending");
	const [fromDate, setFromDate] = useState<string>("");
	const [toDate, setToDate] = useState<string>("");
	const [search, setSearch] = useState<string>("");
	const [companyNote, setCompanyNote] = useState<string>("");
	const [selectedIds, setSelectedIds] = useState<Set<string>>(new Set());

	const fetchClaims = useCallback(async () => {
		setIsLoading(true);
		try {
			const params = new URLSearchParams();
			params.set("status", statusFilter);
			if (fromDate) params.set("fromDate", fromDate);
			if (toDate) params.set("toDate", toDate);
			if (search.trim()) params.set("search", search.trim());

			const res = await fetch(`/api/claims?${params.toString()}`);
			const json = await res.json();
			if (res.ok && json.success && Array.isArray(json.data)) {
				setClaims(json.data);
				if (json.summary) {
					setSummary(json.summary);
					if (statusFilter === "Pending" || statusFilter === "all") {
						onPendingCountChange?.(Number(json.summary.pendingCount || 0));
					}
				}
				setSelectedIds(new Set());
			} else {
				toast.error(json.error || "Failed to load claim items");
			}
		} catch {
			toast.error("Failed to load claim items");
		} finally {
			setIsLoading(false);
		}
	}, [statusFilter, fromDate, toDate, search, onPendingCountChange]);

	useEffect(() => {
		let cancelled = false;
		const params = new URLSearchParams();
		params.set("status", statusFilter);
		if (fromDate) params.set("fromDate", fromDate);
		if (toDate) params.set("toDate", toDate);
		if (search.trim()) params.set("search", search.trim());

		fetch(`/api/claims?${params.toString()}`)
			.then((res) => res.json())
			.then((json) => {
				if (cancelled) return;
				if (json.success && Array.isArray(json.data)) {
					setClaims(json.data);
					if (json.summary) {
						setSummary(json.summary);
						if (statusFilter === "Pending" || statusFilter === "all") {
							onPendingCountChange?.(Number(json.summary.pendingCount || 0));
						}
					}
					setSelectedIds(new Set());
				}
			})
			.catch(() => {
				if (!cancelled) toast.error("Failed to load claim items");
			})
			.finally(() => {
				if (!cancelled) setIsLoading(false);
			});

		return () => {
			cancelled = true;
		};
	}, [statusFilter, fromDate, toDate, search, onPendingCountChange]);

	const toggleSelectAll = () => {
		if (selectedIds.size === claims.length && claims.length > 0) {
			setSelectedIds(new Set());
		} else {
			setSelectedIds(new Set(claims.map((c) => c.id)));
		}
	};

	const toggleRow = (id: string) => {
		setSelectedIds((prev) => {
			const next = new Set(prev);
			if (next.has(id)) next.delete(id);
			else next.add(id);
			return next;
		});
	};

	const handleMarkSentToCompany = async () => {
		const targetIds =
			selectedIds.size > 0
				? Array.from(selectedIds)
				: claims.filter((c) => c.status !== "Sent to Company").map((c) => c.id);

		if (targetIds.length === 0) {
			toast.error("Select at least one Pending claim item to mark as Sent to Company.");
			return;
		}

		if (
			selectedIds.size === 0 &&
			!window.confirm(
				`No rows are checked. Mark ALL ${targetIds.length} visible Pending claim item(s) as Sent to Company?`
			)
		) {
			return;
		}

		setIsUpdating(true);
		try {
			const res = await fetch("/api/claims", {
				method: "PATCH",
				headers: { "Content-Type": "application/json" },
				body: JSON.stringify({
					ids: targetIds,
					status: "Sent to Company",
					companyNote: companyNote.trim() || undefined,
				}),
			});
			const json = await res.json();
			if (!res.ok || !json.success) {
				throw new Error(json.error || "Failed to update claim items");
			}
			toast.success(json.message || "Claims marked as Sent to Company!");
			setCompanyNote("");
			await fetchClaims();
		} catch (err: unknown) {
			toast.error(err instanceof Error ? err.message : "Failed to update claim items");
		} finally {
			setIsUpdating(false);
		}
	};

	const handlePrintCompanyClaimSlip = () => {
		const targetRows =
			selectedIds.size > 0 ? claims.filter((c) => selectedIds.has(c.id)) : claims;

		if (targetRows.length === 0) {
			toast.error("No claim items to print.");
			return;
		}

		const win = window.open("", "_blank", "width=860,height=720");
		if (!win) {
			toast.error("Popup blocked. Please allow popups to print the Company Claim Slip.");
			return;
		}

		const totalQty = targetRows.reduce((s, r) => s + r.quantity, 0);
		const totalAmt = targetRows.reduce((s, r) => s + r.lineTotal, 0);
		const rangeLabel =
			fromDate || toDate
				? `${fromDate || "Start"} to ${toDate || "Today"}`
				: "All Dates";

		const rowsHtml = targetRows
			.map(
				(item, idx) => `
				<tr>
					<td style="text-align:center;">${idx + 1}</td>
					<td style="font-family:monospace;">${escapeHtml(item.returnNumber)}</td>
					<td>${new Date(item.claimDate).toLocaleDateString("en-GB")}</td>
					<td>${escapeHtml(item.customerName)}</td>
					<td style="font-family:monospace;">${escapeHtml(item.sku)}</td>
					<td><b>${escapeHtml(item.productName)}</b></td>
					<td>${escapeHtml(item.bikeModel)}</td>
					<td style="text-align:center;font-weight:bold;">${item.quantity}</td>
					<td style="text-align:right;">${item.unitRate.toLocaleString()}</td>
					<td style="text-align:right;font-weight:bold;">${item.lineTotal.toLocaleString()}</td>
					<td>${escapeHtml(item.reason || "-")}</td>
				</tr>`
			)
			.join("");

		win.document.write(`
			<html>
			<head>
				<title>Company Claim Slip - Sarfraz Autos</title>
				<style>
					body { font-family: Arial, sans-serif; font-size: 11px; padding: 20px; color: #111; }
					h2 { margin: 0 0 4px 0; font-size: 16px; letter-spacing: 0.4px; }
					.meta { display: flex; justify-content: space-between; margin-bottom: 12px; padding-bottom: 8px; border-bottom: 2px solid #222; font-size: 11px; }
					table { width: 100%; border-collapse: collapse; margin-top: 8px; }
					th, td { border: 1px solid #cbd5e1; padding: 6px 7px; text-align: left; }
					th { background: #f1f5f9; font-size: 10px; text-transform: uppercase; }
					.totals { margin-top: 12px; display: flex; justify-content: flex-end; gap: 24px; font-size: 12px; font-weight: bold; }
					.sig { margin-top: 36px; display: flex; justify-content: space-between; font-size: 11px; }
					.sig div { border-top: 1px solid #333; padding-top: 4px; width: 180px; text-align: center; }
					@media print { body { padding: 8px; } }
				</style>
			</head>
			<body>
				<h2>SARFARAZ AUTOS — COMPANY WARRANTY / CLAIM SLIP</h2>
				<div class="meta">
					<div>
						<div><strong>Filter Status:</strong> ${escapeHtml(statusFilter)}</div>
						<div><strong>Date Range:</strong> ${escapeHtml(rangeLabel)}</div>
						${companyNote.trim() ? `<div><strong>Dispatch Note:</strong> ${escapeHtml(companyNote.trim())}</div>` : ""}
					</div>
					<div style="text-align:right;">
						<div><strong>Printed:</strong> ${new Date().toLocaleString("en-GB")}</div>
						<div><strong>Total Lines:</strong> ${targetRows.length}</div>
					</div>
				</div>
				<table>
					<thead>
						<tr>
							<th style="text-align:center;">Sr.</th>
							<th>Return #</th>
							<th>Date</th>
							<th>Customer</th>
							<th>Code / SKU</th>
							<th>Item Name</th>
							<th>Model</th>
							<th style="text-align:center;">Qty</th>
							<th style="text-align:right;">Rate</th>
							<th style="text-align:right;">Amount</th>
							<th>Defect / Reason</th>
						</tr>
					</thead>
					<tbody>${rowsHtml}</tbody>
				</table>
				<div class="totals">
					<span>Total Claim Qty: ${totalQty} pcs</span>
					<span>Total Claim Value: Rs. ${totalAmt.toLocaleString()}</span>
				</div>
				<div class="sig">
					<div>Prepared By</div>
					<div>Company / Vendor Receiver</div>
				</div>
				<script>window.print();</script>
			</body>
			</html>
		`);
		win.document.close();
	};

	return (
		<div className="space-y-4">
			{/* Summary Cards */}
			<div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
				<div className="rounded-2xl border bg-card p-4 shadow-xs flex items-center justify-between">
					<div>
						<div className="text-[11px] font-semibold text-muted-foreground uppercase tracking-wider">
							Pending Claim Stock
						</div>
						<div className="text-xl font-black font-mono text-amber-600 mt-1">
							{summary.pendingQty} pcs{" "}
							<span className="text-xs font-semibold text-muted-foreground">
								({summary.pendingCount} lines)
							</span>
						</div>
						<div className="text-xs font-mono font-bold text-foreground mt-0.5">
							Rs. {summary.pendingValue.toLocaleString()}
						</div>
					</div>
					<div className="size-10 rounded-xl bg-amber-500/10 text-amber-600 flex items-center justify-center">
						<ShieldAlert className="size-5" />
					</div>
				</div>

				<div className="rounded-2xl border bg-card p-4 shadow-xs flex items-center justify-between">
					<div>
						<div className="text-[11px] font-semibold text-muted-foreground uppercase tracking-wider">
							Sent to Company
						</div>
						<div className="text-xl font-black font-mono text-emerald-600 mt-1">
							{summary.sentQty} pcs{" "}
							<span className="text-xs font-semibold text-muted-foreground">
								({summary.sentCount} lines)
							</span>
						</div>
						<div className="text-xs font-mono font-bold text-foreground mt-0.5">
							Rs. {summary.sentValue.toLocaleString()}
						</div>
					</div>
					<div className="size-10 rounded-xl bg-emerald-500/10 text-emerald-600 flex items-center justify-center">
						<CheckCircle2 className="size-5" />
					</div>
				</div>
			</div>

			{/* Filter & Bulk Action Toolbar */}
			<div className="rounded-2xl border bg-card p-4 shadow-xs space-y-3">
				<div className="flex flex-wrap items-end gap-3">
					<div className="space-y-1">
						<label className="text-[11px] font-semibold text-muted-foreground">Status</label>
						<select
							value={statusFilter}
							onChange={(e) => setStatusFilter(e.target.value as "Pending" | "Sent to Company" | "all")}
							className="h-9 px-2.5 rounded-lg border text-xs bg-background font-semibold"
						>
							<option value="Pending">Pending Claims</option>
							<option value="Sent to Company">Sent to Company</option>
							<option value="all">All Claims</option>
						</select>
					</div>

					<div className="space-y-1">
						<label className="text-[11px] font-semibold text-muted-foreground">From Date</label>
						<Input
							type="date"
							value={fromDate}
							onChange={(e) => setFromDate(e.target.value)}
							className="h-9 w-36 text-xs font-mono"
						/>
					</div>

					<div className="space-y-1">
						<label className="text-[11px] font-semibold text-muted-foreground">To Date</label>
						<Input
							type="date"
							value={toDate}
							onChange={(e) => setToDate(e.target.value)}
							className="h-9 w-36 text-xs font-mono"
						/>
					</div>

					<div className="space-y-1 flex-1 min-w-[200px]">
						<label className="text-[11px] font-semibold text-muted-foreground">Search</label>
						<div className="relative">
							<Search className="size-3.5 text-muted-foreground absolute left-2.5 top-1/2 -translate-y-1/2" />
							<Input
								placeholder="Return #, customer, part name, SKU..."
								value={search}
								onChange={(e) => setSearch(e.target.value)}
								className="h-9 pl-8 text-xs"
							/>
						</div>
					</div>

					<Button
						type="button"
						variant="outline"
						size="sm"
						onClick={() => fetchClaims()}
						className="h-9 text-xs gap-1.5 cursor-pointer"
					>
						<RefreshCw className="size-3.5" />
						Refresh
					</Button>
				</div>

				<div className="flex flex-wrap items-center justify-between gap-3 pt-3 border-t">
					<div className="flex items-center gap-2 flex-1 min-w-[240px]">
						<Input
							placeholder="Optional dispatch / company note (e.g. Sent via Faisal Movers)..."
							value={companyNote}
							onChange={(e) => setCompanyNote(e.target.value)}
							className="h-9 text-xs max-w-md"
						/>
					</div>

					<div className="flex items-center gap-2">
						<Button
							type="button"
							variant="outline"
							size="sm"
							onClick={handlePrintCompanyClaimSlip}
							disabled={claims.length === 0}
							className="h-9 text-xs gap-1.5 font-semibold cursor-pointer"
						>
							<Printer className="size-3.5" />
							Print Company Claim Slip ({selectedIds.size > 0 ? selectedIds.size : claims.length})
						</Button>

						{statusFilter !== "Sent to Company" && (
							<Button
								type="button"
								size="sm"
								onClick={handleMarkSentToCompany}
								disabled={isUpdating || claims.length === 0}
								className="h-9 text-xs gap-1.5 font-bold cursor-pointer bg-purple-600 hover:bg-purple-700 text-white"
							>
								{isUpdating ? (
									<Loader2 className="size-3.5 animate-spin" />
								) : (
									<Send className="size-3.5" />
								)}
								Mark Sent to Company
							</Button>
						)}
					</div>
				</div>
			</div>

			{/* Claims Table */}
			<div className="rounded-2xl border bg-card shadow-xs overflow-hidden">
				{isLoading ? (
					<div className="py-12 text-center text-xs text-muted-foreground">
						<Loader2 className="size-5 animate-spin mx-auto mb-2 text-primary" />
						Loading claim items...
					</div>
				) : claims.length === 0 ? (
					<div className="py-12 text-center text-xs text-muted-foreground">
						No claim items found for the selected filters.
					</div>
				) : (
					<div className="overflow-x-auto">
						<table className="w-full text-xs text-left">
							<thead className="bg-muted/40 text-muted-foreground font-semibold border-b">
								<tr>
									<th className="py-2.5 px-3 w-8">
										<input
											type="checkbox"
											checked={selectedIds.size === claims.length && claims.length > 0}
											onChange={toggleSelectAll}
											className="cursor-pointer"
										/>
									</th>
									<th className="py-2.5 px-3">Return #</th>
									<th className="py-2.5 px-3">Date</th>
									<th className="py-2.5 px-3">Customer</th>
									<th className="py-2.5 px-3">Product &amp; SKU</th>
									<th className="py-2.5 px-3 text-center">Qty</th>
									<th className="py-2.5 px-3 text-right">Amount</th>
									<th className="py-2.5 px-3">Reason / Note</th>
									<th className="py-2.5 px-3">Status</th>
								</tr>
							</thead>
							<tbody className="divide-y">
								{claims.map((item) => (
									<tr key={item.id} className="hover:bg-muted/20">
										<td className="py-2.5 px-3">
											<input
												type="checkbox"
												checked={selectedIds.has(item.id)}
												onChange={() => toggleRow(item.id)}
												className="cursor-pointer"
											/>
										</td>
										<td className="py-2.5 px-3 font-mono font-bold text-primary">
											{item.returnNumber}
										</td>
										<td className="py-2.5 px-3 text-muted-foreground">
											{new Date(item.claimDate).toLocaleDateString("en-GB", {
												day: "2-digit",
												month: "short",
												year: "numeric",
											})}
										</td>
										<td className="py-2.5 px-3">
											<div className="font-semibold text-foreground">{item.customerName}</div>
											<div className="text-[10px] text-muted-foreground">{item.branchName}</div>
										</td>
										<td className="py-2.5 px-3">
											<div className="font-semibold text-foreground">{item.productName}</div>
											<div className="text-[10px] font-mono text-muted-foreground">
												{item.sku} • {item.bikeModel}
											</div>
										</td>
										<td className="py-2.5 px-3 text-center font-mono font-bold">
											{item.quantity}
										</td>
										<td className="py-2.5 px-3 text-right font-mono font-bold">
											Rs. {item.lineTotal.toLocaleString()}
										</td>
										<td className="py-2.5 px-3 text-muted-foreground max-w-[180px] truncate">
											{item.companyNote || item.reason || "—"}
										</td>
										<td className="py-2.5 px-3">
											{item.status === "Sent to Company" ? (
												<Badge className="bg-emerald-500/15 text-emerald-700 border-emerald-500/30 text-[10px]">
													Sent to Company
												</Badge>
											) : (
												<Badge className="bg-amber-500/15 text-amber-700 border-amber-500/30 text-[10px]">
													Pending
												</Badge>
											)}
										</td>
									</tr>
								))}
							</tbody>
						</table>
					</div>
				)}
			</div>
		</div>
	);
}
