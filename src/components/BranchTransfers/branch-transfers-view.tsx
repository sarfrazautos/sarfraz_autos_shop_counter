"use client";
import { submitOnce } from "@/lib/api/submit-once";

import React, { useState, useEffect, useMemo, useRef } from "react";
import { useQueryClient } from "@tanstack/react-query";
import { queryKeys } from "@/lib/query-keys";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Badge } from "@/components/ui/badge";
import {
	Tooltip,
	TooltipContent,
	TooltipProvider,
	TooltipTrigger,
} from "@/components/ui/tooltip";
import {
	Pagination,
	PaginationContent,
	PaginationEllipsis,
	PaginationItem,
	PaginationLink,
	PaginationNext,
	PaginationPrevious,
} from "@/components/ui/pagination";
import {
	ArrowLeftRight,
	Send,
	Download,
	Upload,
	Printer,
	FileSpreadsheet,
	Search,
	Trash2,
	Loader2,
	RefreshCw,
	CheckCircle2,
	AlertTriangle,
	ArrowUpRight,
	ArrowDownLeft,
	Plus,
	Minus,
} from "lucide-react";
import { toast } from "sonner";
import { isLocalShop, BRANCH_DISPLAY_NAME, BRAND_HEADER_WITH_BRANCH } from "@/lib/branch-config";
import { escapeHtml } from "@/lib/security/html-escape";
import type { ProductItem } from "@/components/Products/types";

interface TransferItemRecord {
	id: string;
	productId: string;
	productName: string;
	sku: string;
	bikeModel: string;
	quantity: number;
	unitCost: number;
	lineTotal: number;
}

interface BranchTransferRecord {
	id: string;
	transferNumber: string;
	direction: "OUT" | "IN";
	fromBranch: string;
	toBranch: string;
	totalItems: number;
	totalQuantity: number;
	totalValue: number;
	remarks: string;
	transferredBy: string;
	transferDate: string;
	items: TransferItemRecord[];
}

interface SendCartItem {
	productId: string;
	productName: string;
	sku: string;
	bikeModel: string;
	currentStock: number;
	unitCost: number;
	quantity: number;
}

interface ReceivePreviewItem {
	sku: string;
	productName: string;
	bikeModel: string;
	quantity: number;
	unitCost: number;
	matchedProductId: string | null;
	currentStock: number | null;
}

const ALL_BRANCH_OPTIONS = ["Branch 1", "Branch 2", "Branch 3"];

export function BranchTransfersView() {
	const queryClient = useQueryClient();
	const fileInputRef = useRef<HTMLInputElement>(null);

	const [activeTab, setActiveTab] = useState<"send" | "receive">("send");
	const [products, setProducts] = useState<ProductItem[]>([]);
	const [transfers, setTransfers] = useState<BranchTransferRecord[]>([]);
	const [isLoadingHistory, setIsLoadingHistory] = useState(false);
	const [hasLoadedHistory, setHasLoadedHistory] = useState(false);
	const [historyPage, setHistoryPage] = useState(1);
	const [historyTotalPages, setHistoryTotalPages] = useState(1);
	const [historyTotalCount, setHistoryTotalCount] = useState(0);
	const [isSubmitting, setIsSubmitting] = useState(false);
	const HISTORY_PAGE_SIZE = 12;

	const getPaginationItems = (current: number, total: number): (number | "ellipsis")[] => {
		if (total <= 7) return Array.from({ length: total }, (_, i) => i + 1);
		if (current <= 4) return [1, 2, 3, 4, 5, "ellipsis", total];
		if (current >= total - 3) return [1, "ellipsis", total - 4, total - 3, total - 2, total - 1, total];
		return [1, "ellipsis", current - 1, current, current + 1, "ellipsis", total];
	};

	// Current branch (locked from NEXT_PUBLIC_BRANCH_NAME)
	const currentBranch = BRANCH_DISPLAY_NAME;
	const otherBranchOptions = useMemo(() => {
		const filtered = ALL_BRANCH_OPTIONS.filter(
			(b) => b.toLowerCase() !== currentBranch.toLowerCase()
		);
		return filtered.length > 0 ? filtered : ["Branch 2", "Branch 3"];
	}, [currentBranch]);

	// Send Stock state
	const [toBranch, setToBranch] = useState<string>(otherBranchOptions[0] || "Branch 2");
	const [sendRemarks, setSendRemarks] = useState("");
	const [productSearch, setProductSearch] = useState("");
	const [cart, setCart] = useState<SendCartItem[]>([]);

	// Receive Stock state
	const [importFileName, setImportFileName] = useState("");
	const [importTransferNumber, setImportTransferNumber] = useState("");
	const [importFromBranch, setImportFromBranch] = useState("");
	const [importRemarks, setImportRemarks] = useState("");
	const [importItems, setImportItems] = useState<ReceivePreviewItem[]>([]);
	const [isParsingExcel, setIsParsingExcel] = useState(false);

	const fetchProductsOnly = async () => {
		try {
			const pRes = await fetch("/api/products?all=true").then((r) => r.json());
			const pList = pRes.data || pRes.products;
			if (Array.isArray(pList)) setProducts(pList);
		} catch {
			toast.error("Failed to load products");
		}
	};

	const fetchHistory = async (targetPage = historyPage) => {
		setIsLoadingHistory(true);
		try {
			const tRes = await fetch(`/api/branch-transfers?page=${targetPage}`).then((r) => r.json());
			if (tRes.success && Array.isArray(tRes.data)) {
				setTransfers(tRes.data);
				setHasLoadedHistory(true);
				if (tRes.pagination) {
					setHistoryPage(tRes.pagination.page || targetPage);
					setHistoryTotalPages(tRes.pagination.totalPages || 1);
					setHistoryTotalCount(tRes.pagination.totalCount || tRes.data.length);
				} else {
					setHistoryTotalPages(1);
					setHistoryTotalCount(tRes.data.length);
				}
			} else {
				toast.error(tRes.error || "Failed to load transfer history");
			}
		} catch {
			toast.error("Failed to load transfer history");
		} finally {
			setIsLoadingHistory(false);
		}
	};

	useEffect(() => {
		fetchProductsOnly();
	}, []);

	// Multi-word token search (matches Counter POS & Sale Returns)
	const matchingProducts = useMemo(() => {
		const term = productSearch.trim().toLowerCase();
		if (!term) return [];
		const tokens = term.split(/\s+/).filter(Boolean);
		return products
			.filter((p) => {
				const haystack = `${p.name} ${p.sku} ${p.bikeModel}`.toLowerCase();
				return tokens.every((t) => haystack.includes(t));
			})
			.slice(0, 12);
	}, [products, productSearch]);

	const productsBySku = useMemo(() => {
		return new Map(products.map((p) => [p.sku.trim().toLowerCase(), p]));
	}, [products]);

	const addProductToCart = (p: ProductItem) => {
		setCart((prev) => {
			const existing = prev.find((c) => c.productId === p.id);
			if (existing) {
				const updated = { ...existing, quantity: existing.quantity + 1 };
				return [updated, ...prev.filter((c) => c.productId !== p.id)];
			}
			const unitCost = Number(p.costPrice || p.price || 0);
			return [
				{
					productId: p.id,
					productName: p.name,
					sku: p.sku,
					bikeModel: p.bikeModel,
					currentStock: Number(p.totalStock || 0),
					unitCost,
					quantity: 1,
				},
				...prev,
			];
		});
		setProductSearch("");
	};

	const sendTotalQty = cart.reduce((s, c) => s + (c.quantity || 0), 0);
	const sendTotalValue = cart.reduce((s, c) => s + (c.quantity || 0) * (c.unitCost || 0), 0);

	const handleSendTransfer = async (e: React.FormEvent) => {
		e.preventDefault();
		if (cart.length === 0) {
			toast.error("Add at least one product to send.");
			return;
		}
		if (!toBranch.trim()) {
			toast.error("Select a destination branch.");
			return;
		}

		setIsSubmitting(true);
		try {
			const res = await submitOnce("/api/branch-transfers", {
				method: "POST",
				headers: { "Content-Type": "application/json" },
				body: JSON.stringify({
					mode: "send",
					toBranch: toBranch.trim(),
					remarks: sendRemarks.trim() || undefined,
					items: cart.map((c) => ({
						productId: c.productId,
						sku: c.sku,
						quantity: c.quantity,
						unitCost: c.unitCost,
					})),
				}),
			});
			const json = await res.json();
			if (!res.ok || !json.success) {
				throw new Error(json.error || "Failed to send stock transfer");
			}

			toast.success(json.message || "Stock transfer sent!");
			setCart([]);
			setSendRemarks("");
			await queryClient.invalidateQueries({ queryKey: queryKeys.products.all });
			await fetchProductsOnly();
			await fetchHistory(1);
		} catch (err) {
			toast.error(err instanceof Error ? err.message : "Failed to send stock transfer");
		} finally {
			setIsSubmitting(false);
		}
	};

	const handleDownloadExcel = async (t: BranchTransferRecord) => {
		try {
			const XLSX = await import("xlsx");
			const rows = t.items.map((it) => ({
				"Transfer #": t.transferNumber,
				"From Branch": t.fromBranch,
				"To Branch": t.toBranch,
				Date: new Date(t.transferDate).toISOString().slice(0, 10),
				SKU: it.sku,
				"Product Name": it.productName,
				"Bike Model": it.bikeModel,
				Quantity: it.quantity,
				"Unit Cost": it.unitCost,
				"Line Total": it.lineTotal,
				Notes: t.remarks || "",
			}));

			const ws = XLSX.utils.json_to_sheet(rows);
			const wb = XLSX.utils.book_new();
			XLSX.utils.book_append_sheet(wb, ws, "Branch Transfer");
			XLSX.writeFile(wb, `${t.transferNumber}_${t.toBranch.replace(/\s+/g, "_")}.xlsx`);
		} catch {
			toast.error("Failed to generate Excel file");
		}
	};

	const handlePrintPdfSlip = (t: BranchTransferRecord) => {
		const win = window.open("", "_blank", "width=820,height=720");
		if (!win) {
			toast.error("Popup blocked. Allow popups to print the transfer slip.");
			return;
		}
		const dateStr = new Date(t.transferDate).toLocaleDateString("en-GB", {
			day: "2-digit",
			month: "short",
			year: "numeric",
		});
		const rowsHtml = t.items
			.map(
				(it, idx) => `
				<tr>
					<td style="text-align:center;">${idx + 1}</td>
					<td style="font-family:monospace;">${escapeHtml(it.sku)}</td>
					<td><b>${escapeHtml(it.productName)}</b></td>
					<td>${escapeHtml(it.bikeModel)}</td>
					<td style="text-align:center;font-weight:bold;">${it.quantity}</td>
					<td style="text-align:right;">Rs. ${it.unitCost.toLocaleString()}</td>
					<td style="text-align:right;font-weight:bold;">Rs. ${it.lineTotal.toLocaleString()}</td>
				</tr>`
			)
			.join("");

		win.document.write(`
			<html>
			<head>
				<title>Branch Transfer ${escapeHtml(t.transferNumber)}</title>
				<style>
					body { font-family: Arial, sans-serif; font-size: 11px; padding: 20px; color: #111; }
					h2 { margin: 0 0 6px 0; font-size: 16px; }
					.meta { display: flex; justify-content: space-between; border-bottom: 2px solid #222; padding-bottom: 8px; margin-bottom: 12px; }
					table { width: 100%; border-collapse: collapse; margin-top: 8px; }
					th, td { border: 1px solid #cbd5e1; padding: 6px 7px; text-align: left; }
					th { background: #f1f5f9; font-size: 10px; text-transform: uppercase; }
					.totals { margin-top: 12px; display: flex; justify-content: flex-end; gap: 24px; font-size: 12px; font-weight: bold; }
					.sig { margin-top: 36px; display: flex; justify-content: space-between; }
					.sig div { border-top: 1px solid #333; padding-top: 4px; width: 180px; text-align: center; }
				</style>
			</head>
			<body>
				<h2>${escapeHtml(BRAND_HEADER_WITH_BRANCH)} — BRANCH STOCK TRANSFER SLIP</h2>
				<div class="meta">
					<div>
						<div><strong>Transfer #:</strong> ${escapeHtml(t.transferNumber)}</div>
						<div><strong>From:</strong> ${escapeHtml(t.fromBranch)} &rarr; <strong>To:</strong> ${escapeHtml(t.toBranch)}</div>
						${t.remarks ? `<div><strong>Notes:</strong> ${escapeHtml(t.remarks)}</div>` : ""}
					</div>
					<div style="text-align:right;">
						<div><strong>Date:</strong> ${escapeHtml(dateStr)}</div>
						<div><strong>By:</strong> ${escapeHtml(t.transferredBy)}</div>
					</div>
				</div>
				<table>
					<thead>
						<tr>
							<th style="text-align:center;">Sr.</th>
							<th>SKU</th>
							<th>Product Name</th>
							<th>Model</th>
							<th style="text-align:center;">Qty</th>
							<th style="text-align:right;">Cost</th>
							<th style="text-align:right;">Line Total</th>
						</tr>
					</thead>
					<tbody>${rowsHtml}</tbody>
				</table>
				<div class="totals">
					<span>Total Qty: ${t.totalQuantity} pcs</span>
					<span>Total Value: Rs. ${t.totalValue.toLocaleString()}</span>
				</div>
				<div class="sig">
					<div>Dispatched By (${escapeHtml(t.fromBranch)})</div>
					<div>Received By (${escapeHtml(t.toBranch)})</div>
				</div>
				<script>window.onload = () => window.print();</script>
			</body>
			</html>
		`);
		win.document.close();
	};

	const handleParseImportFile = async (file: File | undefined) => {
		if (!file) return;
		setIsParsingExcel(true);
		setImportFileName(file.name);
		setImportItems([]);
		try {
			const XLSX = await import("xlsx");
			const buffer = await file.arrayBuffer();
			const wb = XLSX.read(buffer, { type: "array" });
			const sheet = wb.Sheets[wb.SheetNames[0]];
			const rows = XLSX.utils.sheet_to_json<Record<string, unknown>>(sheet, { defval: "" });

			if (rows.length === 0) {
				toast.error("Excel file is empty.");
				return;
			}

			let detectedTrf = "";
			let detectedFrom = "";
			let destination = "";
			let detectedNotes = "";

			const parsed: ReceivePreviewItem[] = [];
			for (const r of rows) {
				const sku = String(r["SKU"] ?? r["sku"] ?? r["Item Code"] ?? "").trim();
				const qty = Number(r["Quantity"] ?? r["quantity"] ?? r["Qty"]);
				const number = String(r["Transfer #"] ?? r["transferNumber"] ?? "").trim();
				const sender = String(r["From Branch"] ?? r["fromBranch"] ?? "").trim();
				destination = String(r["To Branch"] ?? r["toBranch"] ?? "").trim();
				if (!isLocalShop(destination)) throw new Error("Check the receiving shop. This file must be addressed to " + currentBranch);
				if (!number || !sender || isLocalShop(sender) || (detectedTrf && number !== detectedTrf) || (detectedFrom && sender !== detectedFrom))
					throw new Error("Use one original transfer file with a matching sender and transfer number on every row.");
				if (!sku || !Number.isSafeInteger(qty) || qty < 1) throw new Error("Check the product codes and quantities on the transfer.");
				detectedTrf = number;
				detectedFrom = sender;
				if (!detectedNotes) {
					detectedNotes = String(r["Notes"] ?? r["remarks"] ?? "").trim();
				}

				const unitCost = Number(r["Unit Cost"] ?? r["unitCost"] ?? r["Cost"] ?? 0) || 0;
				const matched = productsBySku.get(sku.toLowerCase());

				parsed.push({
					sku,
					productName: matched?.name || String(r["Product Name"] ?? sku),
					bikeModel: matched?.bikeModel || String(r["Bike Model"] ?? ""),
					quantity: qty,
					unitCost: unitCost > 0 ? unitCost : Number(matched?.costPrice || 0),
					matchedProductId: matched?.id || null,
					currentStock: matched ? Number(matched.totalStock || 0) : null,
				});
			}

			if (parsed.length === 0) {
				toast.error("No valid SKU/Quantity rows found in the Excel file.");
				return;
			}

			setImportTransferNumber(detectedTrf);
			setImportFromBranch(detectedFrom);
			setImportRemarks(detectedNotes);
			setImportItems(parsed);
		} catch {
			toast.error("Failed to read Excel file.");
		} finally {
			setIsParsingExcel(false);
		}
	};

	const unmatchedImportCount = importItems.filter((i) => !i.matchedProductId).length;
	const importTotalQty = importItems.reduce((s, i) => s + i.quantity, 0);

	const handleConfirmReceive = async () => {
		if (importItems.length === 0) {
			toast.error("Upload a transfer Excel file first.");
			return;
		}
		if (unmatchedImportCount > 0) {
			toast.error(`Cannot import: ${unmatchedImportCount} SKU(s) are not found in this branch's catalog.`);
			return;
		}
		if (!importTransferNumber.trim() || !importFromBranch.trim()) {
			toast.error("Transfer # and From Branch are required.");
			return;
		}

		setIsSubmitting(true);
		try {
			const res = await submitOnce("/api/branch-transfers", {
				method: "POST",
				headers: { "Content-Type": "application/json" },
				body: JSON.stringify({
					mode: "receive",
					transferNumber: importTransferNumber.trim(),
					fromBranch: importFromBranch.trim(),
					toBranch: currentBranch,
					remarks: importRemarks.trim() || undefined,
					items: importItems.map((it) => ({
						productId: it.matchedProductId || undefined,
						sku: it.sku,
						quantity: it.quantity,
						unitCost: it.unitCost,
					})),
				}),
			});
			const json = await res.json();
			if (!res.ok || !json.success) {
				throw new Error(json.error || "Failed to import stock transfer");
			}

			toast.success(json.message || "Stock received and added!");
			setImportItems([]);
			setImportFileName("");
			setImportTransferNumber("");
			setImportRemarks("");
			if (fileInputRef.current) fileInputRef.current.value = "";
			await queryClient.invalidateQueries({ queryKey: queryKeys.products.all });
			await fetchProductsOnly();
			await fetchHistory(1);
		} catch (err) {
			toast.error(err instanceof Error ? err.message : "Failed to import stock transfer");
		} finally {
			setIsSubmitting(false);
		}
	};

	return (
		<div className="w-full space-y-6 pb-16">
			{/* Header */}
			<div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4 border-b pb-4">
				<div className="flex items-center gap-3">
					<div className="size-10 rounded-xl bg-primary/10 text-primary flex items-center justify-center shrink-0">
						<ArrowLeftRight className="size-5" />
					</div>
					<div>
						<h1 className="font-heading font-bold text-xl text-foreground">
							Branch-to-Branch Stock Transfers
						</h1>
						<p className="text-xs text-muted-foreground mt-0.5">
							Send stock with Excel slip via WhatsApp, or import an incoming transfer Excel file to add stock automatically.
						</p>
					</div>
				</div>

				<div className="flex items-center gap-2">
					<div className="inline-flex p-1 bg-muted rounded-lg border">
						<button
							type="button"
							onClick={() => setActiveTab("send")}
							className={`px-3 py-1.5 rounded-lg text-xs font-bold flex items-center gap-1.5 cursor-pointer transition-all ${activeTab === "send"
								? "bg-background text-foreground shadow-2xs"
								: "text-muted-foreground hover:text-foreground"
								}`}
						>
							<ArrowUpRight className="size-3.5 text-amber-600" />
							Send Stock
						</button>
						<button
							type="button"
							onClick={() => setActiveTab("receive")}
							className={`px-3 py-1.5 rounded-lg text-xs font-bold flex items-center gap-1.5 cursor-pointer transition-all ${activeTab === "receive"
								? "bg-background text-foreground shadow-2xs"
								: "text-muted-foreground hover:text-foreground"
								}`}
						>
							<ArrowDownLeft className="size-3.5 text-emerald-600" />
							Receive Stock (Excel)
						</button>
					</div>
					<TooltipProvider>
						<Tooltip>
							<TooltipTrigger
								render={
									<Button
										type="button"
										variant="outline"
										size="icon"
										aria-label="Refresh"
										onClick={() => {
											fetchProductsOnly();
											if (hasLoadedHistory) fetchHistory();
										}}
										className="size-8 cursor-pointer"
									/>
								}
							>
								<RefreshCw className="size-3.5" />
							</TooltipTrigger>
							<TooltipContent className="text-xs">Refresh</TooltipContent>
						</Tooltip>
					</TooltipProvider>
				</div>
			</div>

			{/* TAB 1: SEND STOCK */}
			{activeTab === "send" ? (
				<form onSubmit={handleSendTransfer} className="grid grid-cols-1 lg:grid-cols-12 gap-5 items-start">
					{/* Left: Product Search & Cart */}
					<div className="lg:col-span-8 rounded-2xl border bg-card p-5 shadow-xs space-y-4">
						<div className="relative">
							<Search className="size-4 text-muted-foreground absolute left-3 top-1/2 -translate-y-1/2" />
							<Input
								placeholder="Search product by name, SKU, or bike model (e.g. cd70 light)..."
								value={productSearch}
								onChange={(e) => setProductSearch(e.target.value)}
								className="h-10 pl-9 text-xs"
							/>
							{matchingProducts.length > 0 && (
								<div className="absolute z-20 left-0 right-0 mt-1 rounded-xl border bg-popover shadow-lg max-h-72 overflow-y-auto divide-y">
									{matchingProducts.map((p) => (
										<button
											key={p.id}
											type="button"
											onClick={() => addProductToCart(p)}
											className="w-full px-3.5 py-2.5 text-left hover:bg-muted/60 flex items-center justify-between gap-3 cursor-pointer"
										>
											<div className="min-w-0">
												<div className="text-xs font-bold text-foreground truncate">
													{p.name}
												</div>
												<div className="text-[10.5px] font-mono text-muted-foreground">
													{p.sku} • {p.bikeModel}
												</div>
											</div>
											<div className="text-right shrink-0">
												<div className="text-xs font-mono font-bold text-primary">
													Stock: {p.totalStock}
												</div>
												<div className="text-[10px] font-mono text-muted-foreground">
													Cost: Rs. {Number(p.costPrice || p.price || 0).toLocaleString()}
												</div>
											</div>
										</button>
									))}
								</div>
							)}
						</div>

						<div className="rounded-xl border overflow-x-auto">
							<table className="w-full text-xs text-left">
								<thead className="bg-muted/40 text-muted-foreground font-semibold border-b">
									<tr>
										<th className="py-2.5 px-3">Product &amp; SKU</th>
										<th className="py-2.5 px-2 text-center">Current Stock</th>
										<th className="py-2.5 px-2 text-center w-32">Send Qty</th>
										<th className="py-2.5 px-3 text-right">Unit Cost</th>
										<th className="py-2.5 px-3 text-right">Line Total</th>
										<th className="py-2.5 px-2 w-10"></th>
									</tr>
								</thead>
								<tbody className="divide-y">
									{cart.length === 0 ? (
										<tr>
											<td colSpan={6} className="py-10 text-center text-muted-foreground">
												Search and add spare parts above to send to another branch.
											</td>
										</tr>
									) : (
										cart.map((it) => (
											<tr key={it.productId} className="hover:bg-muted/20">
												<td className="py-2.5 px-3">
													<div className="font-semibold text-foreground">{it.productName}</div>
													<div className="text-[10px] font-mono text-muted-foreground">
														{it.sku} • {it.bikeModel}
													</div>
												</td>
												<td className="py-2.5 px-2 text-center font-mono">
													<span className={it.currentStock - it.quantity < 0 ? "text-rose-600 font-bold" : "text-muted-foreground"}>
														{it.currentStock} &rarr; {it.currentStock - it.quantity}
													</span>
												</td>
												<td className="py-2.5 px-2">
													<div className="flex items-center justify-center gap-1">
														<button
															type="button"
															onClick={() =>
																setCart((prev) =>
																	prev.map((c) =>
																		c.productId === it.productId
																			? { ...c, quantity: Math.max(1, c.quantity - 1) }
																			: c
																	)
																)
															}
															className="size-7 rounded border flex items-center justify-center hover:bg-muted cursor-pointer"
														>
															<Minus className="size-3" />
														</button>
														<Input
															type="number"
															min={1}
															value={it.quantity}
															onChange={(e) => {
																const v = Math.max(1, parseInt(e.target.value, 10) || 1);
																setCart((prev) =>
																	prev.map((c) =>
																		c.productId === it.productId ? { ...c, quantity: v } : c
																	)
																);
															}}
															className="h-7 w-14 text-center font-mono font-bold text-xs px-1"
														/>
														<button
															type="button"
															onClick={() =>
																setCart((prev) =>
																	prev.map((c) =>
																		c.productId === it.productId
																			? { ...c, quantity: c.quantity + 1 }
																			: c
																	)
																)
															}
															className="size-7 rounded border flex items-center justify-center hover:bg-muted cursor-pointer"
														>
															<Plus className="size-3" />
														</button>
													</div>
												</td>
												<td className="py-2.5 px-3 text-right">
													<Input
														type="number"
														min={0}
														step="any"
														value={it.unitCost}
														onChange={(e) => {
															const v = Math.max(0, parseFloat(e.target.value) || 0);
															setCart((prev) =>
																prev.map((c) =>
																	c.productId === it.productId ? { ...c, unitCost: v } : c
																)
															);
														}}
														className="h-7 w-24 text-right font-mono text-xs ml-auto"
													/>
												</td>
												<td className="py-2.5 px-3 text-right font-mono font-bold">
													Rs. {(it.quantity * it.unitCost).toLocaleString()}
												</td>
												<td className="py-2.5 px-2 text-center">
													<button
														type="button"
														onClick={() =>
															setCart((prev) => prev.filter((c) => c.productId !== it.productId))
														}
														className="text-muted-foreground hover:text-rose-600 cursor-pointer p-1"
													>
														<Trash2 className="size-3.5" />
													</button>
												</td>
											</tr>
										))
									)}
								</tbody>
							</table>
						</div>
					</div>

					{/* Right: Branch & Confirm */}
					<div className="lg:col-span-4 rounded-2xl border bg-card p-5 shadow-xs space-y-4">
						<div className="space-y-1.5">
							<label className="text-xs font-semibold text-muted-foreground">From Branch (Current)</label>
							<div className="h-9 px-3 rounded-lg border bg-muted/40 flex items-center text-xs font-bold text-foreground">
								{currentBranch}
							</div>
						</div>

						<div className="space-y-1.5">
							<label className="text-xs font-semibold text-muted-foreground">Send To Branch *</label>
							<select
								value={toBranch}
								onChange={(e) => setToBranch(e.target.value)}
								className="w-full h-9 px-2.5 rounded-lg border text-xs bg-background font-semibold"
							>
								{otherBranchOptions.map((b) => (
									<option key={b} value={b}>
										{b}
									</option>
								))}
							</select>
						</div>

						<div className="space-y-1.5">
							<label className="text-xs font-semibold text-muted-foreground">Notes (Optional)</label>
							<Input
								placeholder="e.g. Sent via bike rider / evening dispatch"
								value={sendRemarks}
								onChange={(e) => setSendRemarks(e.target.value)}
								className="h-9 text-xs"
							/>
						</div>

						<div className="rounded-xl border bg-muted/30 p-3 space-y-1 text-xs">
							<div className="flex justify-between">
								<span className="text-muted-foreground">Total Items:</span>
								<strong className="font-mono">{cart.length}</strong>
							</div>
							<div className="flex justify-between">
								<span className="text-muted-foreground">Total Quantity:</span>
								<strong className="font-mono">{sendTotalQty} pcs</strong>
							</div>
							<div className="flex justify-between pt-1.5 border-t font-bold">
								<span>Total Cost Value:</span>
								<span className="font-mono">Rs. {sendTotalValue.toLocaleString()}</span>
							</div>
						</div>

						<Button
							type="submit"
							disabled={isSubmitting || cart.length === 0}
							className="w-full h-10 text-xs font-bold gap-2 cursor-pointer"
						>
							{isSubmitting ? <Loader2 className="size-4 animate-spin" /> : <Send className="size-4" />}
							Send &amp; Deduct Stock
						</Button>
					</div>
				</form>
			) : (
				/* TAB 2: RECEIVE STOCK (EXCEL IMPORT) */
				<div className="rounded-2xl border bg-card p-5 shadow-xs space-y-4">
					<div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 p-4 rounded-xl border border-dashed border-emerald-500/40 bg-emerald-500/5">
						<div className="flex items-center gap-3">
							<FileSpreadsheet className="size-6 text-emerald-600 shrink-0" />
							<div>
								<div className="text-xs font-bold text-foreground">
									{importFileName ? `Loaded: ${importFileName}` : "Upload Branch Transfer Excel File (.xlsx / .csv)"}
								</div>
								<div className="text-[11px] text-muted-foreground">
									Matches every product by SKU, checks for duplicate Transfer #, and adds quantities to {currentBranch}.
								</div>
							</div>
						</div>

						<div>
							<input
								ref={fileInputRef}
								type="file"
								accept=".xlsx,.xls,.csv"
								onChange={(e) => handleParseImportFile(e.target.files?.[0])}
								className="sr-only"
							/>
							<Button
								type="button"
								size="sm"
								disabled={isParsingExcel || isSubmitting}
								onClick={() => fileInputRef.current?.click()}
								className="h-9 text-xs font-semibold gap-1.5 cursor-pointer bg-emerald-600 hover:bg-emerald-700 text-white"
							>
								{isParsingExcel ? <Loader2 className="size-3.5 animate-spin" /> : <Upload className="size-3.5" />}
								Choose Excel File
							</Button>
						</div>
					</div>

					{importItems.length > 0 && (
						<div className="space-y-4">
							<div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
								<div className="space-y-1">
									<label className="text-[11px] font-semibold text-muted-foreground">Transfer #</label>
									<Input
										value={importTransferNumber}
										readOnly
										className="h-9 text-xs font-mono font-bold"
									/>
								</div>
								<div className="space-y-1">
									<label className="text-[11px] font-semibold text-muted-foreground">From Branch</label>
									<Input
										value={importFromBranch}
										readOnly
										className="h-9 text-xs font-semibold"
									/>
								</div>
								<div className="space-y-1">
									<label className="text-[11px] font-semibold text-muted-foreground">Notes</label>
									<Input
										value={importRemarks}
										onChange={(e) => setImportRemarks(e.target.value)}
										className="h-9 text-xs"
									/>
								</div>
							</div>

							{unmatchedImportCount > 0 ? (
								<div className="p-3 rounded-xl border border-rose-500/30 bg-rose-500/10 text-xs text-rose-700 dark:text-rose-300 flex items-center gap-2">
									<AlertTriangle className="size-4 shrink-0" />
									<span>
										{unmatchedImportCount} SKU(s) are missing from this branch&apos;s catalog. Add them first before importing.
									</span>
								</div>
							) : (
								<div className="p-3 rounded-xl border border-emerald-500/30 bg-emerald-500/10 text-xs text-emerald-700 dark:text-emerald-300 flex items-center gap-2">
									<CheckCircle2 className="size-4 shrink-0" />
									<span>
										All {importItems.length} product(s) ({importTotalQty} pcs) matched! Ready to add stock to <strong>{currentBranch}</strong>.
									</span>
								</div>
							)}

							<div className="rounded-xl border overflow-x-auto">
								<table className="w-full text-xs text-left">
									<thead className="bg-muted/40 text-muted-foreground font-semibold border-b">
										<tr>
											<th className="py-2 px-3">SKU</th>
											<th className="py-2 px-3">Product Name</th>
											<th className="py-2 px-3 text-center">Stock Before &rarr; After</th>
											<th className="py-2 px-3 text-center">Incoming Qty</th>
											<th className="py-2 px-3 text-center">Match</th>
										</tr>
									</thead>
									<tbody className="divide-y">
										{importItems.map((it, idx) => (
											<tr key={idx} className={!it.matchedProductId ? "bg-rose-500/5" : ""}>
												<td className="py-2 px-3 font-mono font-bold text-primary">{it.sku}</td>
												<td className="py-2 px-3 font-medium">{it.productName}</td>
												<td className="py-2 px-3 text-center font-mono">
													{it.currentStock !== null
														? `${it.currentStock} → ${it.currentStock + it.quantity}`
														: "—"}
												</td>
												<td className="py-2 px-3 text-center font-mono font-bold text-emerald-600">
													+{it.quantity}
												</td>
												<td className="py-2 px-3 text-center">
													{it.matchedProductId ? (
														<Badge className="text-[10px] bg-emerald-500/15 text-emerald-700 border-emerald-500/30">
															Matched
														</Badge>
													) : (
														<Badge variant="destructive" className="text-[10px]">
															Missing SKU
														</Badge>
													)}
												</td>
											</tr>
										))}
									</tbody>
								</table>
							</div>

							<div className="flex justify-end">
								<Button
									type="button"
									disabled={isSubmitting || unmatchedImportCount > 0}
									onClick={handleConfirmReceive}
									className="h-10 px-5 text-xs font-bold gap-2 cursor-pointer bg-emerald-600 hover:bg-emerald-700 text-white"
								>
									{isSubmitting ? <Loader2 className="size-4 animate-spin" /> : <CheckCircle2 className="size-4" />}
									Confirm &amp; Add Stock ({importTotalQty} pcs)
								</Button>
							</div>
						</div>
					)}
				</div>
			)}

			{/* TRANSFER HISTORY TABLE */}
			<div className="rounded-2xl border bg-card shadow-xs overflow-hidden">
				<div className="p-4 border-b flex items-center justify-between">
					<div>
						<h2 className="font-bold text-sm text-foreground">Transfer History</h2>
						<p className="text-[11px] text-muted-foreground">
							Download the Excel file to send on WhatsApp — the receiving branch imports it in Receive Stock.
						</p>
					</div>
					{hasLoadedHistory && (
						<div className="flex items-center gap-2">
							<Badge variant="outline" className="text-[11px] font-mono">
								{historyTotalCount} records
							</Badge>
							<TooltipProvider>
								<Tooltip>
									<TooltipTrigger
										render={
											<Button
												type="button"
												variant="outline"
												size="icon"
												aria-label="Refresh History"
												disabled={isLoadingHistory}
												onClick={() => fetchHistory(historyPage)}
												className="size-8 cursor-pointer"
											/>
										}
									>
										{isLoadingHistory ? (
											<Loader2 className="size-3.5 animate-spin" />
										) : (
											<RefreshCw className="size-3.5" />
										)}
									</TooltipTrigger>
									<TooltipContent className="text-xs">Refresh History</TooltipContent>
								</Tooltip>
							</TooltipProvider>
						</div>
					)}
				</div>

				{!hasLoadedHistory && !isLoadingHistory ? (
					<div className="py-10 px-4 flex justify-center">
						<Button
							type="button"
							size="sm"
							onClick={() => fetchHistory(1)}
							className="h-9 px-5 text-xs font-bold cursor-pointer"
						>
							View Transfer History
						</Button>
					</div>
				) : (
				<div className="overflow-x-auto">
					<table className="w-full text-xs text-left">
						<thead className="bg-muted/40 text-muted-foreground font-semibold border-b">
							<tr>
								<th className="py-2.5 px-3">Transfer #</th>
								<th className="py-2.5 px-3">Date</th>
								<th className="py-2.5 px-3">Direction</th>
								<th className="py-2.5 px-3">From &rarr; To</th>
								<th className="py-2.5 px-3 text-center">Items / Qty</th>
								<th className="py-2.5 px-3 text-right">Value</th>
								<th className="py-2.5 px-3">Notes</th>
								<th className="py-2.5 px-3 text-right">Export</th>
							</tr>
						</thead>
						<tbody className="divide-y">
							{isLoadingHistory ? (
								<tr>
									<td colSpan={8} className="py-10 text-center text-muted-foreground">
										<Loader2 className="size-5 animate-spin mx-auto mb-2 text-primary" />
										Loading transfers...
									</td>
								</tr>
							) : transfers.length === 0 ? (
								<tr>
									<td colSpan={8} className="py-10 text-center text-muted-foreground">
										No branch transfers recorded yet.
									</td>
								</tr>
							) : (
								transfers.map((t) => (
									<tr key={t.id} className="hover:bg-muted/20">
										<td className="py-2.5 px-3 font-mono font-bold text-primary whitespace-nowrap">
											{t.transferNumber}
										</td>
										<td className="py-2.5 px-3 text-muted-foreground whitespace-nowrap">
											{new Date(t.transferDate).toLocaleDateString("en-GB", {
												day: "2-digit",
												month: "short",
												year: "numeric",
											})}
										</td>
										<td className="py-2.5 px-3 whitespace-nowrap">
											{t.direction === "IN" ? (
												<Badge className="text-[10px] bg-emerald-500/15 text-emerald-700 border-emerald-500/30 gap-1">
													<ArrowDownLeft className="size-3" />
													Received
												</Badge>
											) : (
												<Badge className="text-[10px] bg-amber-500/15 text-amber-700 border-amber-500/30 gap-1">
													<ArrowUpRight className="size-3" />
													Sent
												</Badge>
											)}
										</td>
										<td className="py-2.5 px-3 whitespace-nowrap font-medium">
											{t.fromBranch} &rarr; {t.toBranch}
										</td>
										<td className="py-2.5 px-3 text-center font-mono">
											{t.totalItems} items / <strong>{t.totalQuantity} pcs</strong>
										</td>
										<td className="py-2.5 px-3 text-right font-mono font-bold">
											Rs. {t.totalValue.toLocaleString()}
										</td>
										<td className="py-2.5 px-3 text-muted-foreground max-w-[180px] truncate">
											{t.remarks || "—"}
										</td>
										<td className="py-2.5 px-3 text-right whitespace-nowrap">
											<div className="inline-flex items-center gap-1.5">
												<Button
													type="button"
													variant="outline"
													size="xs"
													onClick={() => handleDownloadExcel(t)}
													className="h-7 px-2 text-[11px] gap-1 cursor-pointer"
													title="Download Excel for WhatsApp import"
												>
													<Download className="size-3 text-emerald-600" />
													Excel
												</Button>
												<Button
													type="button"
													variant="outline"
													size="xs"
													onClick={() => handlePrintPdfSlip(t)}
													className="h-7 px-2 text-[11px] gap-1 cursor-pointer"
													title="Print Transfer Slip"
												>
													<Printer className="size-3" />
													PDF
												</Button>
											</div>
										</td>
									</tr>
								))
							)}
						</tbody>
					</table>
				</div>
				)}
			</div>

			{hasLoadedHistory && historyTotalPages > 1 && (
				<div className="flex flex-col sm:flex-row items-center justify-between gap-3 pt-1">
					<p className="text-xs text-muted-foreground font-medium">
						Showing{" "}
						<strong className="text-foreground">
							{(historyPage - 1) * HISTORY_PAGE_SIZE + 1}
						</strong>{" "}
						to{" "}
						<strong className="text-foreground">
							{Math.min(historyPage * HISTORY_PAGE_SIZE, historyTotalCount)}
						</strong>{" "}
						of <strong className="text-foreground">{historyTotalCount}</strong> transfers
					</p>

					<Pagination className="justify-center sm:justify-end w-auto mx-0">
						<PaginationContent className="gap-1">
							<PaginationItem>
								<PaginationPrevious
									href="#"
									onClick={(e) => {
										e.preventDefault();
										if (historyPage > 1 && !isLoadingHistory) {
											fetchHistory(historyPage - 1);
										}
									}}
									className={
										historyPage === 1 || isLoadingHistory
											? "pointer-events-none opacity-50"
											: "cursor-pointer"
									}
								/>
							</PaginationItem>

							{getPaginationItems(historyPage, historyTotalPages).map((item, idx) => {
								if (item === "ellipsis") {
									return (
										<PaginationItem key={`ellipsis-${idx}`}>
											<PaginationEllipsis />
										</PaginationItem>
									);
								}
								return (
									<PaginationItem key={item}>
										<PaginationLink
											href="#"
											isActive={item === historyPage}
											onClick={(e) => {
												e.preventDefault();
												if (item !== historyPage && !isLoadingHistory) {
													fetchHistory(item);
												}
											}}
											className="cursor-pointer size-8 text-xs font-semibold"
										>
											{item}
										</PaginationLink>
									</PaginationItem>
								);
							})}

							<PaginationItem>
								<PaginationNext
									href="#"
									onClick={(e) => {
										e.preventDefault();
										if (historyPage < historyTotalPages && !isLoadingHistory) {
											fetchHistory(historyPage + 1);
										}
									}}
									className={
										historyPage === historyTotalPages || isLoadingHistory
											? "pointer-events-none opacity-50"
											: "cursor-pointer"
									}
								/>
							</PaginationItem>
						</PaginationContent>
					</Pagination>
				</div>
			)}
		</div>
	);
}
