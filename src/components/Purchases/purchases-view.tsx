"use client";
import { correctionFetch } from "@/lib/api/correction";

import React, { useState, useEffect } from "react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Card } from "@/components/ui/card";
import { Skeleton } from "@/components/ui/skeleton";
import { Dialog, DialogContent, DialogHeader, DialogTitle, DialogDescription } from "@/components/ui/dialog";
import { AlertDialog, AlertDialogContent, AlertDialogHeader, AlertDialogTitle, AlertDialogDescription, AlertDialogFooter, AlertDialogCancel } from "@/components/ui/alert-dialog";
import { Select, SelectTrigger, SelectValue, SelectContent, SelectItem } from "@/components/ui/select";
import { Table, TableHeader, TableHead, TableBody, TableRow, TableCell } from "@/components/ui/table";
import { Badge } from "@/components/ui/badge";
import { BRAND_HEADER_WITH_BRANCH } from "@/lib/branch-config";
import {
	ShoppingCart,
	Plus,
	Search,
	Wallet,
	Store,
	Receipt,
	RefreshCw,
	ExternalLink,
	Paperclip,
	PackagePlus,
	Trash2,
	Loader2,
	Download,
	FileDown,
} from "lucide-react";
import { toast } from "sonner";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { PaymentBadge, PurchaseTable } from "./purchase-table";
import type { PurchaseRecord } from "./types";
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
	const [loadError, setLoadError] = useState(false);
	const requestVersion = React.useRef(0);

	useEffect(() => {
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
		const version = ++requestVersion.current;
		setIsLoading(true);
		setLoadError(false);
		try {
			const data = await readPage(page);
			if (version !== requestVersion.current) return;
			if (data.purchases) {
				setPurchases(data.purchases);
			}
			if (data.pagination) {
				setTotalPages(Math.max(1, Number(data.pagination.totalPages || 1)));
				setTotals(data.pagination);
				setTotalCount(Number(data.pagination.totalCount || 0));
			}
		} catch (err) {
			if (version === requestVersion.current) setLoadError(true);
			console.error("Failed to fetch purchases:", err);
		} finally {
			if (version === requestVersion.current) setIsLoading(false);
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
		<div className="@container flex min-w-0 w-full flex-col gap-5 pb-8">
			<header className="flex flex-wrap items-center justify-between gap-3">
				<div className="flex items-center gap-3">
					<div className="grid size-11 place-items-center rounded-xl bg-primary/10 text-primary"><ShoppingCart className="size-6" /></div>
					<h1 className="text-2xl font-semibold tracking-tight">Purchase bills</h1>
				</div>
				<div className="flex flex-wrap gap-2">
					<Button variant="outline" render={<Link href="/dashboard/vendors" />}><Store />Vendors</Button>
					<Button variant="outline" onClick={handleDownloadPurchasePdf} disabled={isLoading || loadError || !purchases.length}>
						<Download />Statement PDF
					</Button>
					<Button render={<Link href="/dashboard/purchases/new" />}><Plus />New bill or Excel import</Button>
				</div>
			</header>

			<Card className="grid grid-cols-2 gap-px bg-border py-0 @2xl:grid-cols-3">
				{[
					{ label: "Matching bills", icon: Receipt, value: totalCount, count: true },
					{ label: "Purchase total", icon: PackagePlus, value: totals.amount },
					{ label: "Due on original bills", icon: Wallet, value: totals.due, hint: "Excludes later vendor payments" },
				].map(({ label, icon: Icon, value, count, hint }) => (
					<div key={label} className={`min-w-0 bg-card px-5 py-4 ${hint ? "col-span-2 @2xl:col-span-1" : ""}`}>
						<div className="flex items-center gap-2 text-sm text-muted-foreground"><Icon className="size-4 shrink-0" />{label}</div>
						{isLoading ? <Skeleton className="mt-1.5 h-7 w-1/2" /> :
							<p className="mt-1.5 text-xl font-semibold tracking-tight tabular-nums wrap-anywhere">
								{loadError ? <>&mdash;</> : <>{!count && <span className="text-sm font-medium text-muted-foreground">Rs. </span>}{value.toLocaleString()}</>}
							</p>}
						{hint && <p className="mt-0.5 text-xs text-muted-foreground">{hint}</p>}
					</div>
				))}
			</Card>

			<Card className="min-w-0 gap-0 py-0">
				<div className="flex flex-wrap items-center gap-3 border-b p-4">
					<div className="relative min-w-0 flex-[1_1_16rem]">
						<Search className="pointer-events-none absolute left-3 top-2.5 size-4 text-muted-foreground" />
						<Input type="search" aria-label="Search bills" className="h-9 pl-9" placeholder="Vendor or invoice number"
							value={searchQuery} onChange={e => setSearchQuery(e.target.value)} />
					</div>
					<Select value={selectedStatus} onValueChange={value => { if (value) setSelectedStatus(value); }}>
						<SelectTrigger aria-label="Payment status" className="h-9! min-w-36">
							<SelectValue>{selectedStatus === "all" ? "All statuses" : selectedStatus}</SelectValue>
						</SelectTrigger>
						<SelectContent>
							<SelectItem value="all">All statuses</SelectItem>
							{["Paid", "Partial", "Unpaid"].map(status => <SelectItem key={status} value={status}>{status}</SelectItem>)}
						</SelectContent>
					</Select>
					<label className="flex items-center gap-2 text-sm text-muted-foreground">From
						<Input type="date" value={fromDate} onChange={e => setFromDate(e.target.value)} className="h-9 w-40 text-foreground" />
					</label>
					<label className="flex items-center gap-2 text-sm text-muted-foreground">To
						<Input type="date" value={toDate} onChange={e => setToDate(e.target.value)} className="h-9 w-40 text-foreground" />
					</label>
					{(fromDate || toDate || searchQuery || selectedStatus !== "all") &&
						<Button variant="ghost" onClick={() => { setFromDate(""); setToDate(""); setSearchQuery(""); setSelectedStatus("all"); }}>Clear filters</Button>}
					<Button variant="outline" className="h-9" disabled={isLoading} onClick={fetchPurchases}><RefreshCw />Refresh</Button>
				</div>
				{loadError ? <p role="alert" className="py-12 text-center">Unable to load bills. Try refreshing.</p> :
					<PurchaseTable purchases={purchases} isLoading={isLoading} onViewDetails={setActivePurchase} onDeletePurchase={setDeleteTarget} />}
				{!loadError && totalPages > 1 && (
					<nav aria-label="Purchase bills" className="flex flex-wrap items-center justify-center gap-3 border-t p-3 text-sm">
						<Button variant="outline" size="sm" disabled={page <= 1 || isLoading} onClick={() => setPage(p => p - 1)}>Previous</Button>
						<span className="tabular-nums">{page} / {totalPages}</span>
						<Button variant="outline" size="sm" disabled={page >= totalPages || isLoading} onClick={() => setPage(p => p + 1)}>Next</Button>
					</nav>
				)}
			</Card>

			{activePurchase && (
				<Dialog open onOpenChange={open => { if (!open) setActivePurchase(null); }}>
					<DialogContent className="max-h-[90dvh] overflow-y-auto sm:max-w-5xl">
						<DialogHeader className="min-w-0 pr-7">
							<div className="flex flex-wrap items-center gap-3">
								<DialogTitle className="wrap-anywhere">Bill #{activePurchase.invoiceNumber}</DialogTitle>
								<PaymentBadge status={activePurchase.paymentStatus} />
								<Button variant="outline" size="sm" className="ml-auto" onClick={() => downloadPurchaseBillPdf(activePurchase)}><FileDown />Download PDF</Button>
							</div>
							<DialogDescription className="wrap-anywhere">
								{activePurchase.vendorName} &middot; {activePurchase.branchShortName || activePurchase.branchId} &middot; {new Date(activePurchase.purchaseDate).toLocaleDateString("en-GB")}
							</DialogDescription>
						</DialogHeader>
						<div className="min-w-0 overflow-hidden rounded-xl border">
							<Table className="tabular-nums">
								<TableHeader className="bg-muted/50">
									<TableRow className="[&_th]:px-3 [&_th]:text-xs [&_th]:text-muted-foreground">
										<TableHead>#</TableHead><TableHead>Product</TableHead>
										<TableHead className="text-right">Cost (Rs.)</TableHead>
										<TableHead className="text-right">Billed qty</TableHead>
										<TableHead className="text-right">Free qty</TableHead>
										<TableHead className="text-right">Total (Rs.)</TableHead>
									</TableRow>
								</TableHeader>
								<TableBody>
									{activePurchase.items?.map((item, index) => (
										<TableRow key={item.id ?? index} className="[&_td]:p-3">
											<TableCell className="text-muted-foreground">{index + 1}</TableCell>
											<TableCell className="min-w-48 whitespace-normal wrap-anywhere">
												<p className="font-medium">{item.productName}</p>
												<p className="mt-1 text-xs text-muted-foreground">{[item.sku, item.bikeModel].filter(Boolean).join(" / ")} {item.isNetScheme && <Badge variant="secondary">Net scheme</Badge>}</p>
											</TableCell>
											<TableCell className="text-right">{item.purchaseRate.toLocaleString()}</TableCell>
											<TableCell className="text-right">{item.quantity}</TableCell>
											<TableCell className="text-right">{item.freeQuantity > 0 ? item.freeQuantity : <>&mdash;</>}</TableCell>
											<TableCell className="text-right font-semibold">{item.lineTotal.toLocaleString()}</TableCell>
										</TableRow>
									))}
								</TableBody>
							</Table>
						</div>
						{(activePurchase.discountAmount ?? 0) > 0 && (
							<div className="flex flex-wrap justify-end gap-x-6 gap-y-2 text-sm text-muted-foreground tabular-nums">
								{activePurchase.subtotalAmount != null && <span>Subtotal <strong className="text-foreground">Rs. {activePurchase.subtotalAmount.toLocaleString()}</strong></span>}
								<span>Bill discount <strong className="text-foreground">&minus;Rs. {activePurchase.discountAmount?.toLocaleString()}</strong></span>
							</div>
						)}
						{activePurchase.remarks && <p className="text-sm wrap-anywhere"><strong>Notes</strong> {activePurchase.remarks}</p>}
						{activePurchase.billAttachmentUrl && <a className="inline-flex items-center gap-2 text-sm font-medium text-primary hover:underline"
							href={activePurchase.billAttachmentUrl} target="_blank" rel="noopener noreferrer"><Paperclip className="size-4" />View original bill<ExternalLink className="size-3" /></a>}
						<div className="flex flex-wrap items-center justify-between gap-4 border-t pt-4">
							{[
								{ label: "Bill total", amount: activePurchase.totalAmount },
								{ label: "Paid on bill", amount: activePurchase.paidAmount },
								{ label: "Due on bill", amount: activePurchase.balanceDue },
							].map(({ label, amount }) => (
								<div key={label}><p className="text-xs text-muted-foreground">{label}</p><p className="font-semibold tabular-nums">Rs. {amount.toLocaleString()}</p></div>
							))}
							<Button variant="outline" onClick={() => setActivePurchase(null)}>Close</Button>
						</div>
					</DialogContent>
				</Dialog>
			)}

			{deleteTarget && (
				<AlertDialog open onOpenChange={open => { if (!open && !isDeleting) setDeleteTarget(null); }}>
					<AlertDialogContent>
						<AlertDialogHeader>
							<AlertDialogTitle>Delete bill #{deleteTarget.invoiceNumber}?</AlertDialogTitle>
							<AlertDialogDescription>
								This permanently deletes the Rs. {deleteTarget.totalAmount.toLocaleString()} bill from {deleteTarget.vendorName}, removes the received stock from {deleteTarget.branchShortName || deleteTarget.branchId} and reverses the bill on the vendor ledger.
							</AlertDialogDescription>
						</AlertDialogHeader>
						<AlertDialogFooter>
							<AlertDialogCancel disabled={isDeleting}>Cancel</AlertDialogCancel>
							<Button variant="destructive" disabled={isDeleting} onClick={handleConfirmDelete}>
								{isDeleting ? <Loader2 className="animate-spin" /> : <Trash2 />}{isDeleting ? "Deleting..." : "Delete bill"}
							</Button>
						</AlertDialogFooter>
					</AlertDialogContent>
				</AlertDialog>
			)}
		</div>
	);
}
