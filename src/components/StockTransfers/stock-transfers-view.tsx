"use client";

import React, { useState, useEffect, useMemo } from "react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Badge } from "@/components/ui/badge";
import { useSession } from "@/lib/auth-client";
import { escapeHtml } from "@/lib/security/html-escape";
import {
	ArrowLeftRight,
	ArrowRight,
	Search,
	Plus,
	Trash2,
	CheckCircle2,
	AlertTriangle,
	Loader2,
	Printer,
	Package,
	RefreshCw,
	Calendar as CalendarIcon,
	FileSpreadsheet,
	Edit2,
	Zap,
	X,
} from "lucide-react";
import { toast } from "sonner";
import {
	AlertDialog,
	AlertDialogAction,
	AlertDialogCancel,
	AlertDialogContent,
	AlertDialogDescription,
	AlertDialogFooter,
	AlertDialogHeader,
	AlertDialogTitle,
} from "@/components/ui/alert-dialog";
import { format } from "date-fns";
import { Calendar } from "@/components/ui/calendar";
import { Popover, PopoverContent, PopoverTrigger } from "@/components/ui/popover";
import { BranchSettlementView } from "./branch-settlement-view";
import type {
	BranchOption,
	TransferProductOption,
	TransferCartItem,
	StockTransferRecord,
} from "./types";

export function StockTransfersView() {
	const { data: session } = useSession();

	const [branches, setBranches] = useState<BranchOption[]>([]);
	const [products, setProducts] = useState<TransferProductOption[]>([]);
	const [transfers, setTransfers] = useState<StockTransferRecord[]>([]);
	const [isLoading, setIsLoading] = useState(true);

	const [activeTab, setActiveTab] = useState<"transfers" | "settlement">("transfers");
	const [fromBranchId, setFromBranchId] = useState<string>("");
	const [toBranchId, setToBranchId] = useState<string>("");
	const [transferDate, setTransferDate] = useState<string>("");
	const [isDatePickerOpen, setIsDatePickerOpen] = useState(false);
	const [productSearch, setProductSearch] = useState<string>("");
	const [cart, setCart] = useState<TransferCartItem[]>([]);
	const [remarks, setRemarks] = useState<string>("");

	const selectedTransferDateObj = useMemo(() => {
		if (!transferDate) return undefined;
		const [y, m, d] = transferDate.split("-").map(Number);
		if (!y || !m || !d) return undefined;
		return new Date(y, m - 1, d);
	}, [transferDate]);

	const [isSubmitting, setIsSubmitting] = useState(false);
	const [errorMsg, setErrorMsg] = useState<string | null>(null);
	const [successMsg, setSuccessMsg] = useState<string | null>(null);

	// Edit Transfer Modal state
	const [editingTransfer, setEditingTransfer] = useState<StockTransferRecord | null>(null);
	const [editRemarks, setEditRemarks] = useState("");
	const [editDate, setEditDate] = useState("");
	const [editItems, setEditItems] = useState<
		{ productId: string; productName: string; sku: string; quantity: number; freeQuantity: number; unitCost: number }[]
	>([]);
	const [isSavingEdit, setIsSavingEdit] = useState(false);
	const [deleteTarget, setDeleteTarget] = useState<StockTransferRecord | null>(null);
	const [isDeleting, setIsDeleting] = useState(false);

	const loadAllData = async () => {
		setIsLoading(true);
		try {
			const [bRes, pRes, tRes] = await Promise.all([
				fetch("/api/branches"),
				fetch("/api/products?all=true"),
				fetch("/api/stock-transfers"),
			]);
			const [bJson, pJson, tJson] = await Promise.all([
				bRes.json(),
				pRes.json(),
				tRes.json(),
			]);

			if (bJson.success && Array.isArray(bJson.data)) {
				setBranches(bJson.data);
				if (!fromBranchId && bJson.data.length > 0) {
					setFromBranchId(bJson.data[0].id);
				}
				if (!toBranchId && bJson.data.length > 1) {
					setToBranchId(bJson.data[1].id);
				}
			}

			const loadedProds = pJson.data || pJson.products;
			if (Array.isArray(loadedProds)) {
				setProducts(loadedProds);
			}

			if (tJson.success && Array.isArray(tJson.data)) {
				setTransfers(tJson.data);
			}
		} catch (err) {
			console.error("Failed to load stock transfer data:", err);
		} finally {
			setIsLoading(false);
		}
	};

	useEffect(() => {
		setTransferDate(new Date(Date.now() + 5 * 60 * 60 * 1000).toISOString().split("T")[0]);
		loadAllData();
	}, []);

	const getBranchStock = (prod: TransferProductOption, bId: string) => {
		const found = prod.branches?.find((b) => b.branchId === bId);
		return found ? found.stock : 0;
	};

	const filteredProducts = useMemo(() => {
		const q = productSearch.trim().toLowerCase();
		if (!q) return [];
		return products
			.filter(
				(p) =>
					p.name.toLowerCase().includes(q) ||
					p.sku.toLowerCase().includes(q) ||
					p.bikeModel.toLowerCase().includes(q)
			)
			.slice(0, 10);
	}, [products, productSearch]);

	const handleAddItem = (prod: TransferProductOption) => {
		if (!fromBranchId || !toBranchId) return;
		const fromStock = getBranchStock(prod, fromBranchId);
		const toStock = getBranchStock(prod, toBranchId);

		setCart((prev) => {
			const existing = prev.find((c) => c.productId === prod.id);
			if (existing) {
				return prev.map((c) =>
					c.productId === prod.id ? { ...c, quantity: c.quantity + 1 } : c
				);
			}
			return [
				...prev,
				{
					productId: prod.id,
					productName: prod.name,
					sku: prod.sku,
					bikeModel: prod.bikeModel,
					fromStock,
					toStock,
					unitCost: Number(prod.costPrice || 0),
					discountPercent: 0,
					freeQuantity: 0,
					isNetScheme: false,
					quantity: 1,
				},
			];
		});
		setProductSearch("");
		setErrorMsg(null);
	};

	// Keep fromStock/toStock synced if branch selection changes
	useEffect(() => {
		if (!fromBranchId || !toBranchId || cart.length === 0) return;
		setCart((prev) =>
			prev.map((item) => {
				const prod = products.find((p) => p.id === item.productId);
				if (!prod) return item;
				return {
					...item,
					fromStock: getBranchStock(prod, fromBranchId),
					toStock: getBranchStock(prod, toBranchId),
				};
			})
		);
	}, [fromBranchId, toBranchId, products]);

	const handleSubmitTransfer = async (e: React.FormEvent) => {
		e.preventDefault();
		setErrorMsg(null);
		setSuccessMsg(null);

		if (!fromBranchId || !toBranchId) {
			setErrorMsg("Please select both From and To branches.");
			return;
		}
		if (fromBranchId === toBranchId) {
			setErrorMsg("From Branch and To Branch cannot be the same.");
			return;
		}
		if (cart.length === 0) {
			setErrorMsg("Please add at least one product to transfer.");
			return;
		}

		const emptyQty = cart.find((c) => !c.quantity || c.quantity <= 0);
		if (emptyQty) {
			const msg = `Quantity must be greater than 0 for "${emptyQty.productName}".`;
			setErrorMsg(msg);
			toast.error(msg);
			return;
		}

		setIsSubmitting(true);
		try {
			const res = await fetch("/api/stock-transfers", {
				method: "POST",
				headers: { "Content-Type": "application/json" },
				body: JSON.stringify({
					fromBranchId,
					toBranchId,
					transferDate: transferDate || undefined,
					items: cart.map((c) => ({
						productId: c.productId,
						productName: c.productName,
						sku: c.sku,
						bikeModel: c.bikeModel,
						quantity: c.quantity,
						freeQuantity: c.freeQuantity,
						unitCost: c.unitCost,
						discountPercent: c.discountPercent,
					})),
					remarks,
					transferredBy: session?.user?.name || "Admin",
				}),
			});
			const json = await res.json();
			if (!res.ok || !json.success) {
				throw new Error(json.error || "Failed to record transfer");
			}

			setCart([]);
			setRemarks("");
			setSuccessMsg(json.message || "Stock transferred successfully!");
			await loadAllData();
		} catch (err: any) {
			setErrorMsg(err.message || "Failed to complete stock transfer");
		} finally {
			setIsSubmitting(false);
		}
	};

	const handlePrintSlip = (trf: StockTransferRecord) => {
		const win = window.open("", "_blank", "width=420,height=650");
		if (!win) return;
		const dateStr = new Date(trf.transferDate).toLocaleString("en-GB", {
			day: "2-digit",
			month: "short",
			year: "numeric",
			hour: "2-digit",
			minute: "2-digit",
		});

		const rowsHtml = trf.items
			.map(
				(it, idx) => `
      <tr>
        <td style="border:1px solid #000;padding:4px;text-align:center;">${idx + 1}</td>
        <td style="border:1px solid #000;padding:4px;">
          <strong>${escapeHtml(it.productName)}</strong><br/>
          <span style="font-size:10px;color:#444;">${escapeHtml(it.sku)} | ${escapeHtml(it.bikeModel)}</span>
        </td>
        <td style="border:1px solid #000;padding:4px;text-align:center;font-weight:900;font-size:13px;">${it.quantity}</td>
      </tr>
    `
			)
			.join("");

		win.document.write(`<!DOCTYPE html>
<html>
<head>
  <title>Transfer Slip ${escapeHtml(trf.transferNumber)}</title>
  <style>
    @page { size: 80mm auto; margin: 0mm; }
    * { box-sizing: border-box; }
    body { font-family: Arial, sans-serif; width: 68mm; max-width: 68mm; margin: 0; padding: 2mm 3mm 2mm 1.5mm; font-size: 11px; color: #000; }
    table { width: 100%; border-collapse: collapse; margin-top: 6px; }
    th { border: 1px solid #000; background: #eee; padding: 4px; font-size: 11px; }
  </style>
</head>
<body>
  <div style="text-align:center;border-bottom:1.5px solid #000;padding-bottom:4px;">
    <div style="font-size:15px;font-weight:900;">SARFRAZ AUTOS</div>
    <div style="font-size:11px;font-weight:bold;">BRANCH STOCK TRANSFER SLIP</div>
    <div style="font-size:10px;">(Valued at Purchase Cost — Settlement Ledger Updated)</div>
  </div>
  <div style="margin-top:6px;font-size:11px;line-height:1.4;">
    <div><strong>Transfer #:</strong> ${escapeHtml(trf.transferNumber)}</div>
    <div><strong>Date:</strong> ${escapeHtml(dateStr)}</div>
    <div><strong>From:</strong> ${escapeHtml(trf.fromBranchName)} &rarr; <strong>To:</strong> ${escapeHtml(trf.toBranchName)}</div>
    <div><strong>By:</strong> ${escapeHtml(trf.transferredBy)}</div>
    ${trf.remarks ? `<div><strong>Remarks:</strong> ${escapeHtml(trf.remarks)}</div>` : ""}
  </div>
  <table>
    <thead>
      <tr>
        <th style="width:24px;">#</th>
        <th style="text-align:left;">Item Description</th>
        <th style="width:45px;">Qty</th>
      </tr>
    </thead>
    <tbody>${rowsHtml}</tbody>
    <tfoot>
      <tr>
        <td colspan="2" style="border:1px solid #000;padding:4px;font-weight:bold;text-align:right;">Total Units Moved:</td>
        <td style="border:1px solid #000;padding:4px;font-weight:900;text-align:center;font-size:13px;">${trf.totalQuantity}</td>
      </tr>
      <tr>
        <td colspan="2" style="border:1px solid #000;padding:4px;font-weight:bold;text-align:right;">Total Cost Value:</td>
        <td style="border:1px solid #000;padding:4px;font-weight:900;text-align:center;font-size:12px;">Rs. ${(trf.totalValue || 0).toLocaleString()}</td>
      </tr>
    </tfoot>
  </table>
  <script>window.onload = () => { window.print(); };</script>
</body>
</html>`);
		win.document.close();
	};

	const openEditModal = (trf: StockTransferRecord) => {
		setEditingTransfer(trf);
		setEditRemarks(trf.remarks || "");
		setEditDate(
			new Date(new Date(trf.transferDate).getTime() + 5 * 60 * 60 * 1000)
				.toISOString()
				.split("T")[0]
		);
		setEditItems(
			trf.items.map((it) => {
				const cost = Number(it.unitCost || 0);
				const lineTot = Number(it.lineTotal || 0);
				const billedQty =
					cost > 0 && lineTot > 0 && lineTot < it.quantity * cost
						? Math.max(1, Math.round(lineTot / cost))
						: it.quantity;
				const freeQuantity = Math.max(0, it.quantity - billedQty);
				return {
					productId: it.productId,
					productName: it.productName,
					sku: it.sku,
					quantity: billedQty,
					freeQuantity,
					unitCost: cost,
				};
			})
		);
	};

	const handleConfirmDeleteTransfer = async () => {
		if (!deleteTarget) return;
		setIsDeleting(true);
		try {
			const res = await fetch(`/api/stock-transfers/${encodeURIComponent(deleteTarget.id)}`, {
				method: "DELETE",
			});
			const json = await res.json();
			if (!res.ok || !json.success) {
				throw new Error(json.error || "Failed to delete stock transfer");
			}
			toast.success(json.message || `Transfer #${deleteTarget.transferNumber} deleted.`);
			setDeleteTarget(null);
			await loadAllData();
		} catch (err: unknown) {
			toast.error(err instanceof Error ? err.message : "Failed to delete stock transfer");
		} finally {
			setIsDeleting(false);
		}
	};

	const handleSaveEditTransfer = async (e: React.FormEvent) => {
		e.preventDefault();
		if (!editingTransfer) return;
		if (editItems.some((it) => !it.quantity || it.quantity <= 0)) {
			toast.error("All item quantities must be greater than 0.");
			return;
		}
		setIsSavingEdit(true);
		try {
			const res = await fetch(`/api/stock-transfers/${editingTransfer.id}`, {
				method: "PATCH",
				headers: { "Content-Type": "application/json" },
				body: JSON.stringify({
					transferDate: editDate || undefined,
					remarks: editRemarks,
					items: editItems.map((it) => ({
						productId: it.productId,
						quantity: it.quantity,
						freeQuantity: it.freeQuantity || 0,
						unitCost: it.unitCost,
					})),
				}),
			});
			const json = await res.json();
			if (!res.ok || !json.success) {
				throw new Error(json.error || "Failed to update transfer");
			}
			toast.success(json.message || "Transfer updated!");
			setEditingTransfer(null);
			await loadAllData();
		} catch (err: unknown) {
			toast.error(err instanceof Error ? err.message : "Failed to update transfer");
		} finally {
			setIsSavingEdit(false);
		}
	};

	const getEffectiveCost = (c: TransferCartItem) =>
		c.discountPercent > 0
			? Number((c.unitCost * (1 - c.discountPercent / 100)).toFixed(2))
			: Number(c.unitCost.toFixed(2));

	const fromBranchObj = branches.find((b) => b.id === fromBranchId);
	const toBranchObj = branches.find((b) => b.id === toBranchId);
	const totalCartQty = cart.reduce((s, c) => s + c.quantity + c.freeQuantity, 0);
	const totalCartValue = Number(
		cart.reduce((s, c) => s + getEffectiveCost(c) * c.quantity, 0).toFixed(2)
	);

	return (
		<div className="space-y-6 pb-16">
			{/* Page Header */}
			<div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4 border-b pb-4">
				<div>
					<div className="flex items-center gap-2">
						<ArrowLeftRight className="size-6 text-primary" />
						<h1 className="font-heading font-black text-xl text-foreground">
							Branch-to-Branch Stock Transfers & Settlement
						</h1>
					</div>
					<p className="text-xs text-muted-foreground mt-0.5">
						Transfer stock valued at purchase cost and manage inter-branch receivable/payable settlement
					</p>
				</div>

				<div className="flex items-center gap-2 flex-wrap">
					<div className="inline-flex items-center p-1 bg-muted rounded-xl border">
						<button
							type="button"
							onClick={() => setActiveTab("transfers")}
							className={`px-3 py-1.5 rounded-lg text-xs font-bold transition-all flex items-center gap-1.5 cursor-pointer ${
								activeTab === "transfers"
									? "bg-background text-foreground shadow-2xs"
									: "text-muted-foreground hover:text-foreground"
							}`}
						>
							<ArrowLeftRight className="size-3.5 text-primary" />
							Stock Transfers
						</button>
						<button
							type="button"
							onClick={() => setActiveTab("settlement")}
							className={`px-3 py-1.5 rounded-lg text-xs font-bold transition-all flex items-center gap-1.5 cursor-pointer ${
								activeTab === "settlement"
									? "bg-background text-foreground shadow-2xs"
									: "text-muted-foreground hover:text-foreground"
							}`}
						>
							<FileSpreadsheet className="size-3.5 text-emerald-600" />
							Branch Settlement & Report
						</button>
					</div>

					<Button
						type="button"
						variant="outline"
						size="sm"
						onClick={loadAllData}
						className="h-8 text-xs gap-1.5 cursor-pointer"
					>
						<RefreshCw className="size-3.5" />
						Refresh
					</Button>
				</div>
			</div>

			{activeTab === "settlement" ? (
				<BranchSettlementView />
			) : (
				<>

			{/* Alerts */}
			{errorMsg && (
				<div className="p-3 rounded-xl border border-rose-500/40 bg-rose-500/10 text-rose-700 dark:text-rose-300 text-xs flex items-center gap-2">
					<AlertTriangle className="size-4 shrink-0" />
					<span>{errorMsg}</span>
				</div>
			)}
			{successMsg && (
				<div className="p-3 rounded-xl border border-emerald-500/40 bg-emerald-500/10 text-emerald-700 dark:text-emerald-300 text-xs flex items-center gap-2">
					<CheckCircle2 className="size-4 shrink-0 text-emerald-600" />
					<span>{successMsg}</span>
				</div>
			)}

			{/* New Transfer Card */}
			<form onSubmit={handleSubmitTransfer} className="rounded-2xl border bg-card p-5 shadow-xs space-y-5">
				<div className="grid grid-cols-1 md:grid-cols-4 gap-4 items-end">
					<div className="space-y-1.5">
						<label className="text-xs font-semibold text-foreground">
							From Branch (Sending Stock) *
						</label>
						<select
							value={fromBranchId}
							onChange={(e) => setFromBranchId(e.target.value)}
							className="w-full h-9 px-2.5 rounded-lg border text-xs bg-background font-semibold"
						>
							{branches.map((b) => (
								<option key={b.id} value={b.id}>
									{b.shortName} — {b.name}
								</option>
							))}
						</select>
					</div>

					<div className="space-y-1.5">
						<label className="text-xs font-semibold text-foreground">
							To Branch (Receiving Stock) *
						</label>
						<select
							value={toBranchId}
							onChange={(e) => setToBranchId(e.target.value)}
							className="w-full h-9 px-2.5 rounded-lg border text-xs bg-background font-semibold"
						>
							{branches.map((b) => (
								<option key={b.id} value={b.id}>
									{b.shortName} — {b.name}
								</option>
							))}
						</select>
					</div>

					<div className="space-y-1.5">
						<label className="text-xs font-semibold text-foreground">
							Transfer Date
						</label>
						<Popover open={isDatePickerOpen} onOpenChange={setIsDatePickerOpen}>
							<PopoverTrigger
								render={
									<Button
										type="button"
										variant="outline"
										data-empty={!selectedTransferDateObj}
										className="w-full h-9 justify-start text-left text-xs font-mono font-semibold bg-background text-foreground data-[empty=true]:text-muted-foreground cursor-pointer"
									/>
								}
							>
								<CalendarIcon className="size-3.5 mr-1.5 text-muted-foreground shrink-0" />
								{selectedTransferDateObj ? format(selectedTransferDateObj, "dd MMM yyyy") : <span>Pick a date</span>}
							</PopoverTrigger>
							<PopoverContent className="w-auto p-0" align="start">
								<Calendar
									mode="single"
									selected={selectedTransferDateObj}
									onSelect={(d) => {
										if (d) {
											setTransferDate(format(d, "yyyy-MM-dd"));
											setIsDatePickerOpen(false);
										}
									}}
									disabled={(d) => d > new Date()}
								/>
							</PopoverContent>
						</Popover>
					</div>

					<div className="space-y-1.5">
						<label className="text-xs font-semibold text-foreground">
							Remarks / Rider / Reference
						</label>
						<Input
							value={remarks}
							onChange={(e) => setRemarks(e.target.value)}
							placeholder="e.g. Sent via Tariq for urgent order"
							className="h-9 text-xs"
						/>
					</div>
				</div>

				{/* Product Search */}
				<div className="space-y-2 relative">
					<label className="text-xs font-semibold text-foreground">
						Search Spare Part to Transfer
					</label>
					<div className="relative">
						<Search className="absolute left-3 top-1/2 -translate-y-1/2 size-4 text-muted-foreground" />
						<Input
							value={productSearch}
							onChange={(e) => setProductSearch(e.target.value)}
							placeholder="Search by item name, SKU, or bike model..."
							className="pl-9 h-9 text-xs"
						/>
					</div>

					{filteredProducts.length > 0 && (
						<div className="rounded-xl border bg-popover shadow-lg divide-y max-h-64 overflow-y-auto">
							{filteredProducts.map((prod) => {
								const fStock = getBranchStock(prod, fromBranchId);
								const tStock = getBranchStock(prod, toBranchId);
								return (
									<div
										key={prod.id}
										onClick={() => handleAddItem(prod)}
										className="p-2.5 hover:bg-muted/60 flex items-center justify-between gap-3 cursor-pointer text-xs"
									>
										<div className="min-w-0">
											<div className="font-semibold text-foreground truncate flex items-center gap-2">
												<span>{prod.name}</span>
												<Badge variant="secondary" className="text-[10px] py-0 px-1.5">
													{prod.bikeModel}
												</Badge>
											</div>
											<div className="text-[11px] text-muted-foreground flex flex-wrap items-center gap-2.5 mt-0.5">
												<span className="font-mono">SKU: {prod.sku}</span>
												<span>•</span>
												<span className="font-mono font-bold text-foreground">
													Rs. {Number(prod.price || prod.retailPrice || 0).toLocaleString()} (Wholesale)
												</span>
												{Number(prod.costPrice || 0) > 0 && (
													<>
														<span>•</span>
														<span className="font-mono text-amber-700 dark:text-amber-400 font-semibold">
															Cost: Rs. {Number(prod.costPrice).toLocaleString()}
														</span>
													</>
												)}
												<span>•</span>
												<span className={fStock > 0 ? "text-emerald-600 font-semibold" : "text-rose-600 font-semibold"}>
													{fromBranchObj?.shortName || "From"}: {fStock}
												</span>
												<span>•</span>
												<span className="text-blue-600 font-semibold">
													{toBranchObj?.shortName || "To"}: {tStock}
												</span>
											</div>
										</div>
										<Button type="button" size="xs" className="h-7 px-2.5 gap-1 shrink-0 cursor-pointer">
											<Plus className="size-3" />
											Add
										</Button>
									</div>
								);
							})}
						</div>
					)}
				</div>

				{/* Cart Table */}
				<div className="rounded-xl border overflow-hidden">
					<table className="w-full text-xs text-left">
						<thead className="bg-muted/50 text-muted-foreground font-semibold border-b">
							<tr>
								<th className="py-2.5 px-3">Product</th>
								<th className="py-2.5 px-3 text-center">
									{fromBranchObj?.shortName || "From"} Stock
								</th>
								<th className="py-2.5 px-3 text-center">
									{toBranchObj?.shortName || "To"} Stock
								</th>
								<th className="py-2.5 px-3 text-right">List Cost</th>
								<th className="py-2.5 px-3 text-center">Disc %</th>
								<th className="py-2.5 px-3 text-center w-24">Qty</th>
								<th className="py-2.5 px-3 text-center w-20">Free</th>
								<th className="py-2.5 px-3 text-center">Scheme</th>
								<th className="py-2.5 px-3 text-right">Line Value</th>
								<th className="py-2.5 px-2 w-10"></th>
							</tr>
						</thead>
						<tbody className="divide-y">
							{cart.length === 0 ? (
								<tr>
									<td colSpan={10} className="py-8 text-center text-muted-foreground">
										<Package className="size-6 mx-auto mb-1 opacity-40" />
										Search and add items above to transfer stock between branches.
									</td>
								</tr>
							) : (
								cart.map((item) => (
									<tr key={item.productId} className="hover:bg-muted/20">
										<td className="py-2.5 px-3">
											<div className="font-semibold text-foreground">{item.productName}</div>
											<div className="text-[10px] text-muted-foreground">
												{item.sku} • {item.bikeModel}
											</div>
										</td>
										<td className="py-2.5 px-3 text-center font-mono">
											<span className={item.fromStock - (item.quantity + item.freeQuantity) < 0 ? "text-amber-600 font-bold" : "font-semibold"}>
												{item.fromStock}
											</span>
											<span className="text-muted-foreground text-[10px] ml-1">
												&rarr; {item.fromStock - (item.quantity + item.freeQuantity)}
											</span>
										</td>
										<td className="py-2.5 px-3 text-center font-mono">
											<span className="font-semibold">{item.toStock}</span>
											<span className="text-emerald-600 text-[10px] font-bold ml-1">
												&rarr; {item.toStock + item.quantity + item.freeQuantity}
											</span>
										</td>
										<td className="py-2.5 px-3 text-right">
											<Input
												type="text"
												inputMode="decimal"
												placeholder="0"
												value={item.unitCost > 0 ? String(item.unitCost) : ""}
												onChange={(e) => {
													const cleaned = e.target.value.replace(/[^0-9.]/g, "");
													const val = cleaned === "" ? 0 : parseFloat(cleaned) || 0;
													setCart((prev) =>
														prev.map((c) =>
															c.productId === item.productId ? { ...c, unitCost: val } : c
														)
													);
												}}
												className="h-8 w-24 ml-auto text-right font-mono font-bold text-xs"
											/>
										</td>
										<td className="py-2.5 px-3 text-center">
											<Input
												type="text"
												inputMode="decimal"
												placeholder="0"
												value={item.discountPercent > 0 ? String(item.discountPercent) : ""}
												onChange={(e) => {
													const cleaned = e.target.value.replace(/[^0-9.]/g, "");
													const val = cleaned === "" ? 0 : Math.min(100, parseFloat(cleaned) || 0);
													setCart((prev) =>
														prev.map((c) =>
															c.productId === item.productId ? { ...c, discountPercent: val } : c
														)
													);
												}}
												className="h-8 w-16 mx-auto text-center font-mono text-xs"
											/>
										</td>
										<td className="py-2.5 px-3 text-center">
											<Input
												type="text"
												inputMode="numeric"
												placeholder="0"
												value={item.quantity > 0 ? String(item.quantity) : ""}
												onChange={(e) => {
													const cleaned = e.target.value.replace(/[^0-9]/g, "");
													const val = cleaned === "" ? 0 : parseInt(cleaned, 10) || 0;
													setCart((prev) =>
														prev.map((c) =>
															c.productId === item.productId ? { ...c, quantity: val } : c
														)
													);
												}}
												className={`h-8 w-20 mx-auto text-center font-mono font-bold text-xs ${
													item.quantity <= 0 ? "border-rose-500" : ""
												}`}
											/>
										</td>
										<td className="py-2.5 px-3 text-center">
											<Input
												type="text"
												inputMode="numeric"
												placeholder="0"
												disabled={item.isNetScheme}
												value={item.freeQuantity > 0 ? String(item.freeQuantity) : ""}
												onChange={(e) => {
													const cleaned = e.target.value.replace(/[^0-9]/g, "");
													const val = cleaned === "" ? 0 : parseInt(cleaned, 10) || 0;
													setCart((prev) =>
														prev.map((c) =>
															c.productId === item.productId ? { ...c, freeQuantity: val } : c
														)
													);
												}}
												className="h-8 w-16 mx-auto text-center font-mono text-xs disabled:opacity-50"
											/>
										</td>
										<td className="py-2.5 px-3 text-center">
											<button
												type="button"
												onClick={() =>
													setCart((prev) =>
														prev.map((c) => {
															if (c.productId !== item.productId) return c;
															const nextNet = !c.isNetScheme;
															if (nextNet && (!c.freeQuantity || c.freeQuantity <= 0)) {
																return c;
															}
															const buyQty = c.quantity || 10;
															const freeQty = c.freeQuantity || 0;
															const nextCost = nextNet
																? Number(((c.unitCost * buyQty) / (buyQty + freeQty)).toFixed(2))
																: c.unitCost;
															return {
																...c,
																isNetScheme: nextNet,
																unitCost: nextCost,
																freeQuantity: nextNet ? 0 : c.freeQuantity,
															};
														})
													)
												}
												className={`text-[10px] font-bold px-2 py-1 rounded border cursor-pointer inline-flex items-center gap-1 ${
													item.isNetScheme
														? "bg-amber-500/20 border-amber-500 text-amber-700 dark:text-amber-300"
														: "bg-muted text-muted-foreground border-border"
												}`}
											>
												<Zap className={`size-2.5 ${item.isNetScheme ? "fill-amber-500 text-amber-500" : ""}`} />
												{item.isNetScheme ? "Net" : "Normal"}
											</button>
										</td>
										<td className="py-2.5 px-3 text-right font-mono font-bold text-foreground">
											Rs. {Number((getEffectiveCost(item) * item.quantity).toFixed(2)).toLocaleString()}
										</td>
										<td className="py-2.5 px-2 text-center">
											<button
												type="button"
												onClick={() =>
													setCart((prev) => prev.filter((c) => c.productId !== item.productId))
												}
												className="text-muted-foreground hover:text-rose-600 p-1 cursor-pointer"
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

				<div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 pt-1">
					<div className="text-xs text-muted-foreground font-mono flex items-center gap-3 flex-wrap">
						<span>Total Items: <strong>{cart.length}</strong></span>
						<span>•</span>
						<span>Total Units: <strong className="text-foreground">{totalCartQty}</strong></span>
						<span>•</span>
						<span>Transfer Value (Cost): <strong className="text-emerald-600 font-bold">Rs. {totalCartValue.toLocaleString()}</strong></span>
					</div>
					<Button
						type="submit"
						disabled={isSubmitting || cart.length === 0}
						className="h-9 px-5 text-xs font-bold gap-2 cursor-pointer"
					>
						{isSubmitting ? (
							<>
								<Loader2 className="size-3.5 animate-spin" />
								Transferring...
							</>
						) : (
							<>
								<ArrowLeftRight className="size-3.5" />
								Confirm Branch Transfer
							</>
						)}
					</Button>
				</div>
			</form>

			{/* Transfer History */}
			<div className="rounded-2xl border bg-card shadow-xs overflow-hidden">
				<div className="px-5 py-3.5 border-b flex items-center justify-between bg-muted/20">
					<h2 className="font-heading font-bold text-sm text-foreground">
						Recent Branch Stock Transfers ({transfers.length})
					</h2>
				</div>

				{isLoading ? (
					<div className="py-12 text-center text-xs text-muted-foreground">
						<Loader2 className="size-5 animate-spin mx-auto mb-2 text-primary" />
						Loading transfer history...
					</div>
				) : transfers.length === 0 ? (
					<div className="py-12 text-center text-xs text-muted-foreground">
						No branch-to-branch transfers recorded yet.
					</div>
				) : (
					<div className="overflow-x-auto">
						<table className="w-full text-xs text-left">
							<thead className="bg-muted/40 text-muted-foreground font-semibold border-b">
								<tr>
									<th className="py-2.5 px-4">Transfer #</th>
									<th className="py-2.5 px-3">Date</th>
									<th className="py-2.5 px-3">Route</th>
									<th className="py-2.5 px-3">Items</th>
									<th className="py-2.5 px-3 text-center">Total Qty</th>
									<th className="py-2.5 px-3 text-right">Cost Value</th>
									<th className="py-2.5 px-3">By</th>
									<th className="py-2.5 px-4 text-right">Slip</th>
								</tr>
							</thead>
							<tbody className="divide-y">
								{transfers.map((trf) => (
									<tr key={trf.id} className="hover:bg-muted/20">
										<td className="py-3 px-4 font-mono font-bold text-primary">
											{trf.transferNumber}
										</td>
										<td className="py-3 px-3 text-muted-foreground">
											{new Date(trf.transferDate).toLocaleDateString("en-GB", {
												day: "2-digit",
												month: "short",
												year: "numeric",
											})}
										</td>
										<td className="py-3 px-3">
											<div className="flex items-center gap-1.5 font-semibold">
												<Badge variant="outline" className="text-[10px]">
													{trf.fromBranchName}
												</Badge>
												<ArrowRight className="size-3 text-muted-foreground" />
												<Badge variant="secondary" className="text-[10px]">
													{trf.toBranchName}
												</Badge>
											</div>
											{trf.remarks && (
												<div className="text-[10px] text-muted-foreground mt-0.5">
													{trf.remarks}
												</div>
											)}
										</td>
										<td className="py-3 px-3">
											<div className="max-w-xs truncate text-foreground">
												{trf.items.map((i) => `${i.productName} (${i.quantity})`).join(", ")}
											</div>
										</td>
										<td className="py-3 px-3 text-center font-mono font-bold">
											{trf.totalQuantity}
										</td>
										<td className="py-3 px-3 text-right font-mono font-bold text-emerald-600 dark:text-emerald-400">
											Rs. {(trf.totalValue || 0).toLocaleString()}
										</td>
										<td className="py-3 px-3 text-muted-foreground">
											{trf.transferredBy}
										</td>
										<td className="py-3 px-4 text-right">
											<div className="inline-flex items-center gap-1.5">
												<Button
													type="button"
													variant="outline"
													size="xs"
													onClick={() => openEditModal(trf)}
													className="h-7 px-2.5 gap-1 text-[11px] cursor-pointer"
												>
													<Edit2 className="size-3" />
													Edit
												</Button>
												<Button
													type="button"
													variant="outline"
													size="xs"
													onClick={() => handlePrintSlip(trf)}
													className="h-7 px-2.5 gap-1 text-[11px] cursor-pointer"
												>
													<Printer className="size-3" />
													Print Slip
												</Button>
												<Button
													type="button"
													variant="ghost"
													size="xs"
													onClick={() => setDeleteTarget(trf)}
													className="h-7 px-2 text-rose-600 hover:text-rose-700 hover:bg-rose-500/10 cursor-pointer"
													title="Delete transfer"
												>
													<Trash2 className="size-3.5" />
												</Button>
											</div>
										</td>
									</tr>
								))}
							</tbody>
						</table>
					</div>
				)}
			</div>
				</>
			)}

			{/* Edit Transfer Modal */}
			{editingTransfer && (
				<div
					className="fixed inset-0 z-50 bg-black/60 backdrop-blur-xs flex items-center justify-center p-4"
					onClick={() => setEditingTransfer(null)}
				>
					<form
						onSubmit={handleSaveEditTransfer}
						onClick={(e) => e.stopPropagation()}
						className="bg-card border rounded-2xl max-w-2xl w-full max-h-[88vh] shadow-2xl flex flex-col overflow-hidden"
					>
						<div className="p-4 border-b flex items-center justify-between bg-muted/30">
							<div>
								<h3 className="font-heading font-bold text-sm text-foreground">
									Edit Transfer #{editingTransfer.transferNumber}
								</h3>
								<p className="text-xs text-muted-foreground">
									{editingTransfer.fromBranchName} &rarr; {editingTransfer.toBranchName}
								</p>
							</div>
							<button
								type="button"
								onClick={() => setEditingTransfer(null)}
								className="size-7 rounded-lg hover:bg-muted flex items-center justify-center cursor-pointer"
							>
								<X className="size-4" />
							</button>
						</div>

						<div className="p-4 flex-1 overflow-y-auto space-y-4">
							<div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
								<div>
									<label className="text-[11px] font-semibold text-muted-foreground block mb-1">
										Transfer Date
									</label>
									<Input
										type="date"
										value={editDate}
										onChange={(e) => setEditDate(e.target.value)}
										className="h-8 text-xs font-mono"
									/>
								</div>
								<div>
									<label className="text-[11px] font-semibold text-muted-foreground block mb-1">
										Remarks
									</label>
									<Input
										value={editRemarks}
										onChange={(e) => setEditRemarks(e.target.value)}
										className="h-8 text-xs"
									/>
								</div>
							</div>

							<div className="rounded-xl border overflow-hidden">
								<table className="w-full text-xs text-left">
									<thead className="bg-muted/40 text-muted-foreground font-semibold border-b">
										<tr>
											<th className="py-2 px-3">Product</th>
											<th className="py-2 px-3 text-right">Unit Cost</th>
											<th className="py-2 px-3 text-center">Qty</th>
											<th className="py-2 px-3 text-right">Line Value</th>
										</tr>
									</thead>
									<tbody className="divide-y">
										{editItems.map((it, idx) => (
											<tr key={it.productId}>
												<td className="py-2 px-3">
													<div className="font-semibold text-foreground">{it.productName}</div>
													<span className="text-[10px] font-mono text-muted-foreground">{it.sku}</span>
												</td>
												<td className="py-2 px-3 text-right">
													<Input
														type="text"
														inputMode="decimal"
														value={it.unitCost > 0 ? String(it.unitCost) : ""}
														onChange={(e) => {
															const cleaned = e.target.value.replace(/[^0-9.]/g, "");
															const val = cleaned === "" ? 0 : parseFloat(cleaned) || 0;
															setEditItems((prev) =>
																prev.map((row, i) => (i === idx ? { ...row, unitCost: val } : row))
															);
														}}
														className="h-8 w-24 ml-auto text-right font-mono font-bold text-xs"
													/>
												</td>
												<td className="py-2 px-3 text-center">
													<Input
														type="text"
														inputMode="numeric"
														value={it.quantity > 0 ? String(it.quantity) : ""}
														onChange={(e) => {
															const cleaned = e.target.value.replace(/[^0-9]/g, "");
															const val = cleaned === "" ? 0 : parseInt(cleaned, 10) || 0;
															setEditItems((prev) =>
																prev.map((row, i) => (i === idx ? { ...row, quantity: val } : row))
															);
														}}
														className="h-8 w-20 mx-auto text-center font-mono font-bold text-xs"
													/>
												</td>
												<td className="py-2 px-3 text-right font-mono font-bold">
													Rs. {(it.unitCost * it.quantity).toLocaleString()}
												</td>
											</tr>
										))}
									</tbody>
								</table>
							</div>
						</div>

						<div className="p-4 border-t bg-muted/20 flex items-center justify-between">
							<div className="text-xs font-mono">
								New Value:{" "}
								<strong className="text-emerald-600 text-sm">
									Rs. {editItems.reduce((s, i) => s + i.unitCost * i.quantity, 0).toLocaleString()}
								</strong>
							</div>
							<div className="flex items-center gap-2">
								<Button
									type="button"
									variant="outline"
									size="sm"
									onClick={() => setEditingTransfer(null)}
									className="h-8 text-xs cursor-pointer"
								>
									Cancel
								</Button>
								<Button
									type="submit"
									size="sm"
									disabled={isSavingEdit}
									className="h-8 text-xs font-bold gap-1.5 cursor-pointer"
								>
									{isSavingEdit && <Loader2 className="size-3 animate-spin" />}
									Save Changes
								</Button>
							</div>
						</div>
					</form>
				</div>
			)}

			{/* Delete Confirmation Dialog */}
			<AlertDialog
				open={!!deleteTarget}
				onOpenChange={(open) => !open && !isDeleting && setDeleteTarget(null)}
			>
				<AlertDialogContent>
					<AlertDialogHeader>
						<div className="flex size-10 items-center justify-center rounded-full bg-destructive/10 text-destructive mb-2">
							<AlertTriangle className="size-5" />
						</div>
						<AlertDialogTitle>Are you sure you want to delete this branch transfer?</AlertDialogTitle>
						<AlertDialogDescription>
							This will delete transfer{" "}
							<span className="font-semibold text-foreground">#{deleteTarget?.transferNumber}</span>{" "}
							({deleteTarget?.fromBranchName} → {deleteTarget?.toBranchName}, Rs.{" "}
							{deleteTarget?.totalValue?.toLocaleString()}) and restore stock quantities back to the source branch.
						</AlertDialogDescription>
					</AlertDialogHeader>
					<AlertDialogFooter>
						<AlertDialogCancel
							onClick={() => setDeleteTarget(null)}
							disabled={isDeleting}
							className="cursor-pointer"
						>
							Cancel
						</AlertDialogCancel>
						<AlertDialogAction
							onClick={(e) => {
								e.preventDefault();
								void handleConfirmDeleteTransfer();
							}}
							disabled={isDeleting}
							className="bg-red-600 hover:bg-red-700 text-white font-medium cursor-pointer"
						>
							{isDeleting ? (
								<>
									<Loader2 className="size-3.5 animate-spin mr-1.5" />
									Deleting...
								</>
							) : (
								"Yes, Delete Transfer"
							)}
						</AlertDialogAction>
					</AlertDialogFooter>
				</AlertDialogContent>
			</AlertDialog>
		</div>
	);
}
