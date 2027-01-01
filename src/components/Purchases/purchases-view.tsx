"use client";
import { correctionFetch } from "@/lib/api/correction";

import React, { useState, useEffect } from "react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Badge } from "@/components/ui/badge";
import { BRAND_HEADER_WITH_BRANCH } from "@/lib/branch-config";
import {
	ShoppingCart,
	Plus,
	Search,
	DollarSign,
	Store,
	FileSpreadsheet,
	RefreshCw,
	X,
	ExternalLink,
	Paperclip,
	Zap,
	Gift,
	PackagePlus,
	Trash2,
	Loader2,
	AlertTriangle,
	Download,
	FileDown,
} from "lucide-react";
import { toast } from "sonner";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { PurchaseTable } from "./purchase-table";
import type { PurchaseRecord } from "./types";
import { BRANCHES } from "@/components/Counter/types";
import { downloadPurchaseBillPdf } from "@/lib/bill-pdf";

export function PurchasesView() {
	const router = useRouter();
	const [purchases, setPurchases] = useState<PurchaseRecord[]>([]);
	const [isLoading, setIsLoading] = useState(true);
	const [searchQuery, setSearchQuery] = useState("");
	const [selectedStatus, setSelectedStatus] = useState("all");
	const [fromDate, setFromDate] = useState("");
	const [toDate, setToDate] = useState("");
	const [page, setPage] = useState(1);
	const [totalPages, setTotalPages] = useState(1);
	const [totals, setTotals] = useState({ amount: 0, due: 0 });
	const [totalCount, setTotalCount] = useState(0);
	const [todayLabel, setTodayLabel] = useState("");

	useEffect(() => {
		setTodayLabel(new Date().toLocaleDateString("en-GB"));
		if (typeof window !== "undefined" && new URLSearchParams(window.location.search).get("fromReorder") === "true") {
			router.replace("/dashboard/purchases/new?fromReorder=true");
		}
	}, [router]);

	// Detail Modal & Delete State
	const [activePurchase, setActivePurchase] = useState<PurchaseRecord | null>(null);
	const [deleteTarget, setDeleteTarget] = useState<PurchaseRecord | null>(null);
	const [isDeleting, setIsDeleting] = useState(false);

	const handleConfirmDelete = async () => {
		if (!deleteTarget) return;
		setIsDeleting(true);
		try {
			const res = await correctionFetch(`/api/purchases/${encodeURIComponent(deleteTarget.id)}`, {
				method: "DELETE",
			});
			const json = await res.json();
			if (!res.ok || !json.success) {
				throw new Error(json.error || "Failed to delete purchase bill");
			}
			toast.success(json.message || "Purchase bill deleted!");
			setDeleteTarget(null);
			if (activePurchase?.id === deleteTarget.id) setActivePurchase(null);
			await fetchPurchases();
		} catch (err: unknown) {
			toast.error(err instanceof Error ? err.message : "Failed to delete purchase bill");
		} finally {
			setIsDeleting(false);
		}
	};

	const readPage = async (page: number) => {
		const params = new URLSearchParams();
		params.set("page", String(page));
		if (searchQuery) params.set("search", searchQuery);
		if (selectedStatus !== "all") params.set("status", selectedStatus);
		if (fromDate) params.set("startDate", fromDate);
		if (toDate) params.set("endDate", toDate);

		const res = await fetch(`/api/purchases?${params.toString()}`);
		const data = await res.json();
		if (!res.ok || !data.pagination || !Array.isArray(data.purchases)) throw new Error("Could not load purchase records.");
		return data;
	};

	const fetchPurchases = async () => {
		setIsLoading(true);
		try {
			const data = await readPage(page);
			if (data.purchases) {
				setPurchases(data.purchases);
			}
			if (data.pagination) {
				setTotalPages(Math.max(1, Number(data.pagination.totalPages || 1)));
				setTotals(data.pagination);
				setTotalCount(Number(data.pagination.totalCount || 0));
			}
		} catch (err) {
			console.error("Failed to fetch purchases:", err);
		} finally {
			setIsLoading(false);
		}
	};

	useEffect(() => {
		const timer = setTimeout(() => {
			fetchPurchases();
		}, 300);
		return () => clearTimeout(timer);
	}, [page, searchQuery, selectedStatus, fromDate, toDate]);

	useEffect(() => {
		setPage(1);
	}, [searchQuery, selectedStatus, fromDate, toDate]);

	const handleDownloadPurchasePdf = async () => {
		const bills: PurchaseRecord[] = [];
		try {
			const first = await readPage(1);
			bills.push(...first.purchases);
			for (let n = 2; n <= first.pagination.totalPages; n++) {
				const next = await readPage(n);
				bills.push(...next.purchases);
			}
			if (new Set(bills.map(b => b.id)).size !== first.pagination.totalCount || bills.length !== first.pagination.totalCount)
				throw new Error("List changed");
		} catch {
			toast.error("Could not verify the complete purchase list. Refresh and try again.");
			return;
		}
		const totalPurchaseAmount = bills.reduce((sum, p) => sum + p.totalAmount, 0);
		const totalDueBalance = bills.reduce((sum, p) => sum + p.balanceDue, 0);
		const { default: jsPDF } = await import("jspdf");
		const { default: autoTable } = await import("jspdf-autotable");

		const todayLabel = new Date().toLocaleDateString("en-GB");
		const periodLabel =
			fromDate || toDate
				? `${fromDate || "Start"} to ${toDate || todayLabel}`
				: `All Dates (up to ${todayLabel})`;

		const doc = new jsPDF({ orientation: "portrait", unit: "mm", format: "a4" });
		doc.setFontSize(15);
		doc.setFont("helvetica", "bold");
		doc.text(`${BRAND_HEADER_WITH_BRANCH} - PURCHASE STATEMENT`, 14, 16);

		doc.setFontSize(9.5);
		doc.setFont("helvetica", "normal");
		doc.text(`Today's Date: ${todayLabel}`, 196, 16, { align: "right" });
		doc.text(`Period: ${periodLabel}`, 196, 22, { align: "right" });
		doc.text(`Bills: ${bills.length}   |   Total Value: Rs. ${totalPurchaseAmount.toLocaleString()}   |   Balance Due: Rs. ${totalDueBalance.toLocaleString()}`, 14, 28);

		autoTable(doc, {
			startY: 34,
			head: [["Date", "Invoice #", "Vendor", "Branch", "Status", "Total", "Paid", "Due"]],
			body: bills.map((p) => [
				p.purchaseDate instanceof Date
					? p.purchaseDate.toISOString().slice(0, 10)
					: String(p.purchaseDate || "").slice(0, 10),
				p.invoiceNumber,
				p.vendorName,
				p.branchName || p.branchId,
				p.paymentStatus,
				`Rs. ${(p.totalAmount || 0).toLocaleString()}`,
				`Rs. ${(p.paidAmount || 0).toLocaleString()}`,
				`Rs. ${(p.balanceDue || 0).toLocaleString()}`,
			]),
			styles: { fontSize: 7.5, cellPadding: 2 },
			headStyles: { fillColor: [24, 24, 27], textColor: 255, fontStyle: "bold" },
		});

		doc.save(`Sarfraz_Autos_Purchases_${todayLabel.replace(/\//g, "-")}.pdf`);
		toast.success("Downloaded Purchase Statement PDF");
	};


	return (
		<div className="space-y-6">
			{/* Page Header */}
			<div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
				<div>
					<div className="flex items-center gap-2">
						<ShoppingCart className="size-6 text-primary" />
						<h1 className="font-heading font-black text-xl text-foreground">
							Purchasing & Inward Stock
						</h1>
						{todayLabel && (
							<Badge variant="outline" className="text-[11px] font-mono">
								Today: {todayLabel}
							</Badge>
						)}
					</div>
					<p className="text-xs text-muted-foreground mt-0.5">
						Vendor bills, factory invoices, Excel stock imports, and supplier accounts
					</p>
				</div>

				<div className="flex items-center gap-2">
					<Link href="/dashboard/vendors">
						<Button
							variant="outline"
							size="sm"
							className="h-8 text-xs font-semibold gap-1.5 cursor-pointer"
						>
							Manage Vendors
						</Button>
					</Link>
					<Link href="/dashboard/purchases/new">
						<Button
							size="sm"
							className="h-8 text-xs font-bold gap-1.5 cursor-pointer bg-primary text-primary-foreground shadow-xs"
						>
							<Plus className="size-3.5" />
							Enter Purchase Bill / Excel
						</Button>
					</Link>
				</div>
			</div>

			{/* KPI Summary Cards */}
			<div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
				{/* Total Purchases Recorded */}
				<div className="rounded-2xl border bg-card p-4 shadow-2xs space-y-1">
					<div className="flex items-center justify-between text-muted-foreground">
						<span className="text-xs font-medium">Recorded Purchase Invoices</span>
						<ShoppingCart className="size-4 text-primary" />
					</div>
					<div className="font-mono font-black text-2xl text-foreground">
						{totalCount}
					</div>
					<p className="text-[11px] text-muted-foreground">Matching bills</p>
				</div>

				{/* Total Purchase Spending */}
				<div className="rounded-2xl border bg-card p-4 shadow-2xs space-y-1">
					<div className="flex items-center justify-between text-muted-foreground">
						<span className="text-xs font-medium">Total Purchases Value</span>
						<DollarSign className="size-4 text-emerald-500" />
					</div>
					<div className="font-mono font-black text-2xl text-emerald-600 dark:text-emerald-400">
						Rs. {totals.amount.toLocaleString()}
					</div>
					<p className="text-[11px] text-muted-foreground">Cumulative inward inventory value</p>
				</div>

				{/* Total Due to Suppliers */}
				<div className="rounded-2xl border bg-card p-4 shadow-2xs space-y-1">
					<div className="flex items-center justify-between text-muted-foreground">
						<span className="text-xs font-medium">Outstanding on original bills</span>
						<DollarSign className="size-4 text-rose-500" />
					</div>
					<div className="font-mono font-black text-2xl text-rose-600 dark:text-rose-400">
						Rs. {totals.due.toLocaleString()}
					</div>
					<p className="text-[11px] text-muted-foreground">Excludes later supplier payments</p>
				</div>
			</div>

			{/* Filters Bar */}
			<div className="rounded-2xl border bg-card p-3 shadow-2xs flex items-center justify-between gap-3 flex-wrap">
				<div className="relative flex-1 min-w-[240px]">
					<Search className="size-4 absolute left-3 top-2.5 text-muted-foreground" />
					<Input
						placeholder="Search by vendor name or bill / invoice number..."
						value={searchQuery}
						onChange={(e) => setSearchQuery(e.target.value)}
						className="pl-9 h-9 text-xs bg-background"
					/>
				</div>

				<div className="flex items-center gap-2 flex-wrap">
					{/* Payment Status Filter */}
					<select
						value={selectedStatus}
						onChange={(e) => setSelectedStatus(e.target.value)}
						className="h-9 px-2.5 rounded-lg border text-xs bg-background focus:outline-none"
					>
						<option value="all">All Payment Status</option>
						<option value="Paid">Paid</option>
						<option value="Partial">Partial</option>
						<option value="Unpaid">Unpaid (Credit)</option>
					</select>

					<div className="flex items-center gap-1.5">
						<span className="text-[11px] font-semibold text-muted-foreground">From</span>
						<Input
							type="date"
							value={fromDate}
							onChange={(e) => setFromDate(e.target.value)}
							className="h-9 text-xs font-mono bg-background w-34"
						/>
					</div>
					<div className="flex items-center gap-1.5">
						<span className="text-[11px] font-semibold text-muted-foreground">To</span>
						<Input
							type="date"
							value={toDate}
							onChange={(e) => setToDate(e.target.value)}
							className="h-9 text-xs font-mono bg-background w-34"
						/>
					</div>
					{(fromDate || toDate) && (
						<Button
							type="button"
							variant="ghost"
							size="sm"
							onClick={() => {
								setFromDate("");
								setToDate("");
							}}
							className="h-9 px-2 text-xs text-muted-foreground cursor-pointer"
						>
							Clear
						</Button>
					)}
					<Button
						type="button"
						variant="outline"
						size="sm"
						onClick={handleDownloadPurchasePdf}
						disabled={purchases.length === 0}
						className="h-9 px-2.5 text-xs font-semibold gap-1.5 cursor-pointer"
					>
						<Download className="size-3.5" />
						PDF
					</Button>

					<Button
						type="button"
						variant="ghost"
						size="sm"
						onClick={fetchPurchases}
						className="h-9 px-3 text-xs text-muted-foreground hover:text-foreground cursor-pointer gap-1.5"
					>
						<RefreshCw className="size-3.5" />
						Refresh
					</Button>
				</div>
			</div>

			{/* Purchase Table Card */}
			<div className="rounded-2xl border bg-card shadow-xs overflow-hidden">
				<PurchaseTable
					purchases={purchases}
					isLoading={isLoading}
					onViewDetails={(p) => setActivePurchase(p)}
					onDeletePurchase={(p) => setDeleteTarget(p)}
				/>
				{totalPages > 1 && (
					<div className="flex items-center justify-between pt-3 px-1 text-xs text-muted-foreground">
						<span>
							Page <strong className="text-foreground">{page}</strong> of{" "}
							<strong className="text-foreground">{totalPages}</strong> ({totalCount} total bills)
						</span>
						<div className="flex items-center gap-2">
							<Button
								type="button"
								variant="outline"
								size="sm"
								disabled={page <= 1 || isLoading}
								onClick={() => setPage((p) => Math.max(1, p - 1))}
								className="h-7 text-xs cursor-pointer"
							>
								Previous
							</Button>
							<Button
								type="button"
								variant="outline"
								size="sm"
								disabled={page >= totalPages || isLoading}
								onClick={() => setPage((p) => Math.min(totalPages, p + 1))}
								className="h-7 text-xs cursor-pointer"
							>
								Next
							</Button>
						</div>
					</div>
				)}
			</div>

			{/* Purchase Bill Details Modal */}
			{activePurchase && (
				<div
					className="fixed inset-0 z-50 bg-black/60 backdrop-blur-xs flex items-center justify-center p-4 animate-in fade-in"
					onClick={() => setActivePurchase(null)}
				>
					<div
						className="bg-card border rounded-2xl max-w-2xl w-full max-h-[90vh] shadow-2xl flex flex-col overflow-hidden animate-in zoom-in-95"
						onClick={(e) => e.stopPropagation()}
					>
						{/* Modal Header */}
						<div className="p-4 border-b flex items-center justify-between bg-muted/30">
							<div className="flex items-center gap-2.5">
								<div className="size-9 rounded-xl bg-primary/10 flex items-center justify-center text-primary">
									<ShoppingCart className="size-4" />
								</div>
								<div>
									<h3 className="font-heading font-bold text-sm text-foreground flex items-center gap-2">
										<span>Purchase Bill #{activePurchase.invoiceNumber}</span>
										<Badge variant="outline" className="text-[10px] py-0 px-1.5 font-bold">
											{activePurchase.paymentStatus}
										</Badge>
									</h3>
									<p className="text-[11px] text-muted-foreground">
										Supplier: {activePurchase.vendorName} • Receiving Branch:{" "}
										{activePurchase.branchShortName || activePurchase.branchId}
									</p>
								</div>
							</div>
							<div className="flex items-center gap-2">
								<Button
									type="button"
									variant="outline"
									size="sm"
									onClick={() => downloadPurchaseBillPdf(activePurchase)}
									className="h-8 px-2.5 text-xs gap-1.5 font-semibold text-rose-600 border-rose-500/30 hover:bg-rose-500/10 hover:text-rose-700 cursor-pointer"
									title="Download Purchase Bill PDF"
								>
									<FileDown className="size-3.5" />
									Download PDF
								</Button>
								<button
									type="button"
									onClick={() => setActivePurchase(null)}
									className="size-7 rounded-lg hover:bg-muted text-muted-foreground hover:text-foreground flex items-center justify-center cursor-pointer"
								>
									<X className="size-4" />
								</button>
							</div>
						</div>

						{/* Items List */}
						<div className="p-4 flex-1 overflow-y-auto space-y-4">
							<div className="rounded-xl border overflow-hidden">
								<table className="w-full text-xs text-left">
									<thead className="bg-muted/40 text-muted-foreground font-semibold border-b">
										<tr>
											<th className="py-2 px-3">#</th>
											<th className="py-2 px-3">Product Name & SKU</th>
											<th className="py-2 px-3 text-right">Cost Rate</th>
											<th className="py-2 px-3 text-center">Billed Qty</th>
											<th className="py-2 px-3 text-center">Free Bonus</th>
											<th className="py-2 px-3 text-right">Line Total</th>
										</tr>
									</thead>
									<tbody className="divide-y divide-border">
										{(activePurchase.items || []).map((it, idx) => (
											<tr key={idx} className="hover:bg-muted/20">
												<td className="py-2 px-3 font-mono text-muted-foreground text-center">
													{idx + 1}
												</td>
												<td className="py-2 px-3">
													<span className="font-semibold text-foreground block">
														{it.productName}
													</span>
													<div className="flex items-center gap-1.5 mt-0.5">
														<span className="text-[10px] font-mono text-muted-foreground">
															{it.sku} • {it.bikeModel}
														</span>
														{it.isNetScheme && (
															<Badge className="text-[9px] py-0 px-1 bg-amber-500/15 text-amber-700 dark:text-amber-300 border border-amber-500/30 flex items-center gap-0.5 font-bold">
																<Zap className="size-2 text-amber-500 fill-amber-500" />
																Net Scheme
															</Badge>
														)}
														{it.freeQuantity > 0 && (
															<Badge className="text-[9px] py-0 px-1 bg-emerald-500/15 text-emerald-700 dark:text-emerald-300 border border-emerald-500/30 flex items-center gap-0.5 font-bold">
																<Gift className="size-2 text-emerald-600" />
																+{it.freeQuantity} Free
															</Badge>
														)}
													</div>
												</td>
												<td className="py-2 px-3 text-right font-mono font-semibold">
													Rs. {it.purchaseRate.toLocaleString()}
												</td>
												<td className="py-2 px-3 text-center font-mono font-bold">
													{it.quantity}
												</td>
												<td className="py-2 px-3 text-center font-mono text-emerald-600 font-bold">
													{it.freeQuantity > 0 ? `+${it.freeQuantity}` : "—"}
												</td>
												<td className="py-2 px-3 text-right font-mono font-bold text-foreground">
													Rs. {it.lineTotal.toLocaleString()}
												</td>
											</tr>
										))}
									</tbody>
								</table>
							</div>

							{/* Bill Remarks / Notes */}
							{activePurchase.remarks && (
								<div className="p-3 rounded-xl bg-muted/30 border text-xs text-muted-foreground space-y-1">
									<strong className="text-foreground">Remarks:</strong>
									<p>{activePurchase.remarks}</p>
								</div>
							)}

							{/* Bill Attachment Link */}
							{activePurchase.billAttachmentUrl && (
								<div className="p-3 rounded-xl bg-sky-500/10 border border-sky-500/30 flex items-center justify-between text-xs">
									<div className="flex items-center gap-2 text-sky-700 dark:text-sky-300 font-semibold">
										<Paperclip className="size-3.5" />
										<span>Vendor Original Paper Bill / Slip Attached</span>
									</div>
									<a
										href={activePurchase.billAttachmentUrl}
										target="_blank"
										rel="noopener noreferrer"
										className="inline-flex items-center gap-1 text-primary hover:underline font-bold"
									>
										<span>View Attachment</span>
										<ExternalLink className="size-3" />
									</a>
								</div>
							)}
						</div>

						{/* Modal Footer Totals */}
						<div className="p-4 border-t bg-muted/20 flex items-center justify-between text-xs">
							<div>
								<span className="text-muted-foreground block text-[11px]">
									Total Bill Amount:
								</span>
								<strong className="font-mono font-black text-foreground text-sm">
									Rs. {activePurchase.totalAmount.toLocaleString()}
								</strong>
							</div>

							<div>
								<span className="text-muted-foreground block text-[11px]">Amount Paid:</span>
								<strong className="font-mono font-bold text-emerald-600 text-sm">
									Rs. {activePurchase.paidAmount.toLocaleString()}
								</strong>
							</div>

							<div>
								<span className="text-muted-foreground block text-[11px]">
									Balance Due (Khata):
								</span>
								<strong className="font-mono font-bold text-rose-600 text-sm">
									Rs. {activePurchase.balanceDue.toLocaleString()}
								</strong>
							</div>

							<Button
								type="button"
								variant="outline"
								size="sm"
								onClick={() => setActivePurchase(null)}
								className="h-8 text-xs cursor-pointer"
							>
								Close
							</Button>
						</div>
					</div>
				</div>
			)}

			{/* Delete Confirmation Modal */}
			{deleteTarget && (
				<div
					className="fixed inset-0 z-50 bg-black/60 backdrop-blur-xs flex items-center justify-center p-4"
					onClick={() => !isDeleting && setDeleteTarget(null)}
				>
					<div
						className="bg-card border rounded-2xl max-w-md w-full p-5 shadow-2xl space-y-4"
						onClick={(e) => e.stopPropagation()}
					>
						<div className="flex items-start gap-3">
							<div className="size-10 rounded-xl bg-rose-500/10 text-rose-600 flex items-center justify-center shrink-0">
								<AlertTriangle className="size-5" />
							</div>
							<div>
								<h3 className="font-heading font-bold text-base text-foreground">
									Delete Purchase Bill #{deleteTarget.invoiceNumber}?
								</h3>
								<p className="text-xs text-muted-foreground mt-1">
									Vendor: <strong>{deleteTarget.vendorName}</strong> • Total:{" "}
									<strong>Rs. {deleteTarget.totalAmount.toLocaleString()}</strong>
								</p>
							</div>
						</div>

						<div className="rounded-xl border border-rose-500/30 bg-rose-500/10 p-3 text-xs text-rose-700 dark:text-rose-300">
							This will permanently delete this purchase bill, deduct its received stock quantities from{" "}
							<strong>{deleteTarget.branchShortName || deleteTarget.branchId}</strong>, and reverse the vendor&apos;s Khata balance.
						</div>

						<div className="flex items-center justify-end gap-2 pt-2">
							<Button
								type="button"
								variant="outline"
								size="sm"
								disabled={isDeleting}
								onClick={() => setDeleteTarget(null)}
								className="h-8 text-xs cursor-pointer"
							>
								Cancel
							</Button>
							<Button
								type="button"
								variant="destructive"
								size="sm"
								disabled={isDeleting}
								onClick={handleConfirmDelete}
								className="h-8 text-xs font-bold gap-1.5 cursor-pointer"
							>
								{isDeleting ? <Loader2 className="size-3.5 animate-spin" /> : <Trash2 className="size-3.5" />}
								{isDeleting ? "Deleting..." : "Yes, Delete Bill"}
							</Button>
						</div>
					</div>
				</div>
			)}
		</div>
	);
}
