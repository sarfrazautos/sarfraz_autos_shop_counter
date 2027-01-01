"use client";
import { purchasePaymentIssue } from "@/lib/payment-checks";
import { submitOnce } from "@/lib/api/submit-once";

import React, { useState, useEffect } from "react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Badge } from "@/components/ui/badge";
import {
	ShoppingCart,
	FileSpreadsheet,
	Plus,
	Search,
	Trash2,
	Building2,
	Store,
	FileText,
	CheckCircle2,
	Loader2,
	Zap,
	Gift,
	Paperclip,
	ArrowLeft,
	MessageCircle,
	Lock,
} from "lucide-react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { ExcelPurchaseImport } from "./excel-purchase-import";
import { LastPurchaseBadge } from "./last-purchase-badge";
import type { PurchaseItem } from "./types";
import { toast } from "sonner";
import type { VendorProfile } from "@/components/Vendors/types";
import type { ProductItem } from "@/components/Products/types";
import { BRANCHES, type BranchId } from "@/components/Counter/types";
import { fetchBankAccounts, type BankAccountItem } from "@/lib/api/bank-accounts/bank-accounts-api";

interface PurchaseEntryFormProps {
	editPurchaseId?: string;
}

export function PurchaseEntryForm({ editPurchaseId }: PurchaseEntryFormProps = {}) {
	const isEditMode = Boolean(editPurchaseId);
	const router = useRouter();

	// Tabs
	const [activeTab, setActiveTab] = useState<"excel" | "manual">(isEditMode ? "manual" : "excel");

	// Vendors & Products
	const [vendors, setVendors] = useState<VendorProfile[]>([]);
	const [productsList, setProductsList] = useState<ProductItem[]>([]);
	const [isLoadingMeta, setIsLoadingMeta] = useState(true);

	// Manual Entry State
	const [selectedVendorId, setSelectedVendorId] = useState<string>("");
	const [billNumber, setBillNumber] = useState<string>("");
	const [purchaseDate, setPurchaseDate] = useState<string>("");
	const branchId = "main";
	const [paidAmount, setPaidAmount] = useState<number>(0);
	const [paymentMode, setPaymentMode] = useState<"Cash" | "Online / Bank">("Cash");
	const [bankAccounts, setBankAccounts] = useState<BankAccountItem[]>([]);
	const [bankAccountId, setBankAccountId] = useState<string>("");
	const [discountMode, setDiscountMode] = useState<"percent" | "fixed">("percent");
	const [discountInput, setDiscountInput] = useState<string>("0");
	const [billAttachmentUrl, setBillAttachmentUrl] = useState<string | null>(null);
	const [remarks, setRemarks] = useState<string>("");

	// Cart lines for manual entry
	const [items, setItems] = useState<PurchaseItem[]>([]);
	const [productSearch, setProductSearch] = useState<string>("");
	const [isSubmitting, setIsSubmitting] = useState(false);
	const [isLoadingDeficit, setIsLoadingDeficit] = useState(false);
	const [isLoadingReorder, setIsLoadingReorder] = useState(false);
	const [error, setError] = useState<string | null>(null);
	const [successMsg, setSuccessMsg] = useState<string | null>(null);
	const [savedBillSummary, setSavedBillSummary] = useState<{
		invoiceNumber: string;
		vendorName: string;
		vendorPhone?: string;
		purchaseDate: string;
		netTotal: number;
		paidAmount: number;
		balanceDue: number;
		totalUnits: number;
	} | null>(null);

	// Load Vendors & Products
	useEffect(() => {
		const todayPkt = new Date(Date.now() + 5 * 60 * 60 * 1000).toISOString().split("T")[0];
		setPurchaseDate(todayPkt);
		const loadData = async () => {
			setIsLoadingMeta(true);
			try {
				const [vRes, pRes] = await Promise.all([
					fetch("/api/vendors?limit=100"),
					fetch("/api/products?all=true"),
				]);
				fetchBankAccounts(true)
					.then((bRes) => {
						if (bRes.success && Array.isArray(bRes.data)) {
							setBankAccounts(bRes.data);
						}
					})
					.catch(() => {});
				const vData = await vRes.json();
				const pData = await pRes.json();

				if (vData.vendors) {
					setVendors(vData.vendors);
					if (!editPurchaseId && vData.vendors.length > 0) {
						setSelectedVendorId(vData.vendors[0].id);
					}
				}
				const loadedProducts = pData.data || pData.products;
				if (Array.isArray(loadedProducts)) {
					setProductsList(loadedProducts);
				}

				if (editPurchaseId) {
					const editRes = await fetch(`/api/purchases/${encodeURIComponent(editPurchaseId)}`);
					const editJson = await editRes.json();
					if (!editRes.ok || !editJson.success || !editJson.data) {
						throw new Error(editJson.error || "Purchase bill not found");
					}
					const p = editJson.data;
					setSelectedVendorId(p.vendorId || "");
					setBillNumber(p.invoiceNumber || "");
					if (p.purchaseDate) {
						setPurchaseDate(new Date(p.purchaseDate).toISOString().split("T")[0]);
					}
					setPaidAmount(Number(p.paidAmount || 0));
					const mode = p.discountMode === "fixed" ? "fixed" : "percent";
					setDiscountMode(mode);
					const sub = Number(p.subtotalAmount || 0);
					const discountableSub = Array.isArray(p.items)
						? p.items.reduce(
								(s: number, it: { isFixedRate?: boolean; lineTotal?: number }) =>
									it.isFixedRate ? s : s + Number(it.lineTotal || 0),
								0
						  )
						: sub;
					const discBase = discountableSub > 0 ? discountableSub : sub;
					const discAmt = Number(p.discountAmount || 0);
					if (mode === "percent" && discBase > 0 && discAmt > 0) {
						setDiscountInput(String(Number(((discAmt / discBase) * 100).toFixed(2))));
					} else {
						setDiscountInput(String(discAmt || 0));
					}
					setBillAttachmentUrl(p.billAttachmentUrl || null);
					setRemarks(p.remarks || "");
					if (Array.isArray(p.items)) {
						setItems(
							p.items.map((it: {
								productId: string;
								productName: string;
								sku: string;
								bikeModel: string;
								purchaseRate: number;
								quantity: number;
								freeQuantity: number;
								isNetScheme?: boolean;
								isFixedRate?: boolean;
								schemeNote?: string | null;
								lineTotal: number;
							}) => ({
								productId: it.productId,
								productName: it.productName,
								sku: it.sku,
								bikeModel: it.bikeModel,
								listPrice: Number(it.purchaseRate || 0),
								discountPercent: 0,
								catalogCost: Number(it.purchaseRate || 0),
								purchaseRate: Number(it.purchaseRate || 0),
								quantity: Number(it.quantity || 1),
								freeQuantity: Number(it.freeQuantity || 0),
								isNetScheme: Boolean(it.isNetScheme),
								isFixedRate: Boolean(it.isFixedRate),
								schemeNote: it.schemeNote || undefined,
								lineTotal: Number(it.lineTotal || 0),
							}))
						);
					}
				} else if (typeof window !== "undefined" && new URLSearchParams(window.location.search).get("fromReorder") === "true") {
					const rRes = await fetch("/api/reorder-list");
					const rData = await rRes.json();
					if (rRes.ok && rData.success && Array.isArray(rData.data) && rData.data.length > 0) {
						const mapped: PurchaseItem[] = rData.data.map((it: {
							productId: string;
							productName: string;
							sku: string;
							bikeModel: string;
							costPrice: number;
							requestedQty: number;
						}) => {
							const cost = Number(it.costPrice) || 0;
							const qty = Math.max(1, Number(it.requestedQty) || 1);
							return {
								productId: it.productId,
								productName: it.productName,
								sku: it.sku,
								bikeModel: it.bikeModel,
								listPrice: cost,
								discountPercent: 0,
								catalogCost: cost,
								purchaseRate: cost,
								quantity: qty,
								freeQuantity: 0,
								isNetScheme: false,
								schemeNote: "From Reorder List",
								lineTotal: Number((cost * qty).toFixed(2)),
							};
						});
						setItems(mapped);
					}
				}
			} catch (err) {
				console.error("Failed to load metadata:", err);
			} finally {
				setIsLoadingMeta(false);
			}
		};
		loadData();
	}, [editPurchaseId]);

	// Filter products for quick search with multi-token + name/SKU relevance ranking
	const [searchLimit, setSearchLimit] = useState(15);
	const trimmedQuery = productSearch.trim().toLowerCase();
	const searchTokens = trimmedQuery ? trimmedQuery.split(/\s+/).filter(Boolean) : [];
	const allMatchingProducts = searchTokens.length > 0
		? productsList
				.filter((p) => {
					const name = p.name.toLowerCase();
					const sku = p.sku.toLowerCase();
					const bike = p.bikeModel.toLowerCase();
					const cat = (p.category || "").toLowerCase();
					return searchTokens.every(
						(t) => name.includes(t) || sku.includes(t) || bike.includes(t) || cat.includes(t)
					);
				})
				.sort((a, b) => {
					const score = (p: ProductItem) => {
						const n = p.name.toLowerCase();
						const s = p.sku.toLowerCase();
						if (s === trimmedQuery || n === trimmedQuery) return 0;
						if (n.startsWith(trimmedQuery) || s.startsWith(trimmedQuery)) return 1;
						if (n.includes(trimmedQuery) || s.includes(trimmedQuery)) return 2;
						if (searchTokens.every((t) => n.includes(t) || s.includes(t))) return 3;
						return 4;
					};
					return score(a) - score(b) || a.name.localeCompare(b.name);
				})
		: [];
	const filteredProducts = allMatchingProducts.slice(0, searchLimit);

	const handleAddProductToCart = (prod: ProductItem) => {
		const catalogCost = prod.costPrice ? Number(prod.costPrice) : Number((prod.price * 0.85).toFixed(2));
		const newItem: PurchaseItem = {
			productId: prod.id,
			productName: prod.name,
			sku: prod.sku,
			bikeModel: prod.bikeModel,
			listPrice: catalogCost,
			discountPercent: 0,
			catalogCost,
			purchaseRate: catalogCost,
			quantity: 1,
			freeQuantity: 0,
			isNetScheme: false,
			isFixedRate: Boolean(prod.isFixedRate),
			lineTotal: catalogCost,
		};
		setItems((prev) => [newItem, ...prev]);
		setProductSearch("");
	};

	const getNormalRate = (item: PurchaseItem): number => {
		const lp = Number(item.listPrice ?? item.catalogCost ?? item.purchaseRate ?? 0);
		const dp = Math.max(0, Math.min(100, Number(item.discountPercent ?? 0)));
		return Number((lp * (1 - dp / 100)).toFixed(2));
	};

	const handleUpdateItem = (index: number, field: keyof PurchaseItem, val: any) => {
		setItems((prev) => {
			const updated = [...prev];
			const current = { ...updated[index], [field]: val };

			if (field === "listPrice" || field === "discountPercent") {
				const normalRate = getNormalRate(current);
				if (current.isNetScheme) {
					// Keep the bonus pack intact: the net rate follows the new list rate
					const paidQty = Math.max(1, Number(current.savedQuantity ?? current.quantity) || 1);
					const freeQty = Math.max(0, Number(current.savedFreeQuantity ?? 0));
					const units = paidQty + freeQty;
					current.quantity = units;
					current.purchaseRate = Number(((normalRate * paidQty) / units).toFixed(2));
				} else {
					current.purchaseRate = normalRate;
				}
			} else if (field === "purchaseRate") {
				if (!current.listPrice) {
					current.listPrice = Number(val) || 0;
				}
			}

			// On a net-scheme line the rate is the agreed price, so quantity only
			// changes the line total - never silently re-derives the rate.
			current.lineTotal = Number((current.purchaseRate * current.quantity).toFixed(2));
			updated[index] = current;
			return updated;
		});
	};

	const toggleNetScheme = (index: number) => {
		const currentRow = items[index];
		if (!currentRow) return;

		if (!currentRow.isNetScheme && Math.max(0, Math.floor(Number(currentRow.freeQuantity) || 0)) <= 0) {
			// Nothing to convert - a net scheme needs free/bonus pieces
			setError("Net scheme needs a free quantity on this line. Enter the FOC pieces first.");
			return;
		}

		setError(null);
		setItems((prev) => {
			const updated = [...prev];
			const current = updated[index];
			if (!current) return prev;

			if (current.isNetScheme) {
				const backRate = current.savedPurchaseRate ?? getNormalRate(current);
				const backQty = Math.max(1, Number(current.savedQuantity ?? current.quantity) || 1);
				const backFree = Math.max(0, Number(current.savedFreeQuantity ?? 0));
				updated[index] = {
					...current,
					isNetScheme: false,
					purchaseRate: backRate,
					quantity: backQty,
					freeQuantity: backFree,
					lineTotal: Number((backRate * backQty).toFixed(2)),
					schemeNote: backFree > 0 ? `+${backFree} Free` : undefined,
				};
				return updated;
			}

			const paidQty = Math.max(1, Math.floor(Number(current.quantity) || 0));
			const freeQty = Math.max(0, Math.floor(Number(current.freeQuantity) || 0));
			const money = Number((getNormalRate(current) * paidQty).toFixed(2));
			const units = paidQty + freeQty;
			const netRate = Number((money / units).toFixed(2));

			updated[index] = {
				...current,
				isNetScheme: true,
				savedPurchaseRate: getNormalRate(current),
				savedQuantity: paidQty,
				savedFreeQuantity: freeQty,
				purchaseRate: netRate,
				quantity: units,
				freeQuantity: 0,
				lineTotal: money,
				schemeNote: `Net Scheme (${paidQty}+${freeQty})`,
			};
			return updated;
		});
	};

	const handleRemoveItem = (index: number) => {
		setItems((prev) => prev.filter((_, i) => i !== index));
	};

	const toggleFixedRate = (index: number) => {
		setItems((prev) =>
			prev.map((it, i) => (i === index ? { ...it, isFixedRate: !it.isFixedRate } : it))
		);
	};

	const handleLoadReorderQueue = async () => {
		setIsLoadingReorder(true);
		setError(null);
		try {
			const res = await fetch("/api/reorder-list");
			const data = await res.json();
			if (!res.ok || !data.success) {
				setError(data.error || "Failed to load reorder list");
				return;
			}
			const rows = data.data || [];
			if (rows.length === 0) {
				setError("Your Vendor Reorder List is currently empty. Add items from Stock Alerts or Counter POS.");
				return;
			}
			const existingKeys = new Set(items.map((it) => it.productId));
			const newItems: PurchaseItem[] = rows
				.filter((r: { productId: string }) => !existingKeys.has(r.productId))
				.map((it: {
					productId: string;
					productName: string;
					sku: string;
					bikeModel: string;
					costPrice: number;
					requestedQty: number;
				}) => {
					const cost = Number(it.costPrice) || 0;
					const qty = Math.max(1, Number(it.requestedQty) || 1);
					return {
						productId: it.productId,
						productName: it.productName,
						sku: it.sku,
						bikeModel: it.bikeModel,
						listPrice: cost,
						discountPercent: 0,
						catalogCost: cost,
						purchaseRate: cost,
						quantity: qty,
						freeQuantity: 0,
						isNetScheme: false,
						schemeNote: "From Reorder List",
						lineTotal: Number((cost * qty).toFixed(2)),
					};
				});
			if (newItems.length === 0) {
				setError("All queued reorder items are already in this bill.");
				return;
			}
			setItems((prev) => [...newItems, ...prev]);
		} catch {
			setError("Network error loading reorder list");
		} finally {
			setIsLoadingReorder(false);
		}
	};

	// 1-Click Special Entry: Load all Negative / Unpurchased Sold Stock for active branch
	const handleLoadDeficitStock = async () => {
		setIsLoadingDeficit(true);
		setError(null);
		setSuccessMsg(null);
		try {
			const res = await fetch(`/api/purchases/deficit-items?branchId=${encodeURIComponent(branchId)}`);
			const data = await res.json();
			if (!res.ok || !data.success) {
				throw new Error(data.error || "Failed to load sold/minus stock items");
			}
			const loaded: PurchaseItem[] = (data.items || []).map((it: any) => {
				const matchedProd = productsList.find((p) => p.id === it.productId);
				return {
					productId: it.productId,
					productName: it.productName,
					sku: it.sku,
					bikeModel: it.bikeModel,
					purchaseRate: Number(it.purchaseRate) || 0,
					quantity: Number(it.quantity) || 1,
					freeQuantity: 0,
					isNetScheme: false,
					isFixedRate: Boolean(matchedProd?.isFixedRate),
					schemeNote: it.schemeNote || "Sold / Minus Stock",
					lineTotal: Number(it.lineTotal) || 0,
				};
			});

			if (loaded.length === 0) {
				setSuccessMsg("All stock is balanced! No negative or unpurchased sold items found in this branch.");
				setTimeout(() => setSuccessMsg(null), 4000);
				return;
			}

			setItems(loaded);
			setRemarks((prev) => prev.trim() || `Special Entry: Auto-loaded ${loaded.length} minus/sold stock items`);
			setSuccessMsg(`Loaded ${loaded.length} sold / minus stock items! Review rates/discount and click Save.`);
			setTimeout(() => setSuccessMsg(null), 5000);
		} catch (err: any) {
			setError(err.message || "Failed to load minus/sold stock");
		} finally {
			setIsLoadingDeficit(false);
		}
	};

	// Totals
	const totalBilledQty = items.reduce((sum, it) => sum + it.quantity, 0);
	const totalFreeQty = items.reduce((sum, it) => sum + it.freeQuantity, 0);
	const totalDelivered = totalBilledQty + totalFreeQty;
	const grossSubtotal = Number(items.reduce((sum, it) => sum + it.lineTotal, 0).toFixed(2));
	const discountableSubtotal = Number(
		items.reduce((sum, it) => (it.isFixedRate ? sum : sum + it.lineTotal), 0).toFixed(2)
	);
	const fixedSubtotal = Number((grossSubtotal - discountableSubtotal).toFixed(2));
	const rawDiscountVal = parseFloat(discountInput.replace(/[^0-9.]/g, "")) || 0;
	const discountValue =
		discountMode === "percent"
			? Math.min(discountableSubtotal, Number(((discountableSubtotal * Math.max(0, rawDiscountVal)) / 100).toFixed(2)))
			: Math.min(grossSubtotal, Number(Math.max(0, rawDiscountVal).toFixed(2)));
	const totalBillPKR = Math.max(0, Number((grossSubtotal - discountValue).toFixed(2)));

	// Submit Manual Purchase
	const paymentIssue = purchasePaymentIssue(paidAmount, totalBillPKR,
		!isEditMode && paidAmount > 0 ? paymentMode : "Cash",
		!isEditMode && paidAmount > 0 && paymentMode === "Online / Bank"
			? bankAccounts.find(b => b.id === bankAccountId && b.isActive)?.id : null);

	const handleSubmitManualPurchase = async () => {
		if (items.length === 0) {
			const msg = "Please add at least one spare part.";
			setError(msg);
			toast.error(msg);
			return;
		}
		if (!selectedVendorId) {
			const msg = "Please select a vendor.";
			setError(msg);
			toast.error(msg);
			return;
		}

		const emptyQtyItem = items.find((it) => !it.quantity || it.quantity <= 0);
		if (emptyQtyItem) {
			const msg = `Billed Qty is empty for "${emptyQtyItem.productName}". Please enter a quantity greater than 0.`;
			setError(msg);
			toast.error(msg);
			return;
		}

		const invalidRateItem = items.find((it) => it.purchaseRate === undefined || it.purchaseRate === null || it.purchaseRate < 0);
		if (invalidRateItem) {
			const msg = `Cost Rate is invalid for "${invalidRateItem.productName}".`;
			setError(msg);
			toast.error(msg);
			return;
		}
		if (isSubmitting) return;
		if (paymentIssue) {
			setError(paymentIssue);
			toast.error(paymentIssue);
			return;
		}

		setIsSubmitting(true);
		setError(null);
		const vendor = vendors.find((v) => v.id === selectedVendorId);

		try {
			const endpoint = isEditMode && editPurchaseId
				? `/api/purchases/${encodeURIComponent(editPurchaseId)}`
				: "/api/purchases";
			const res = await submitOnce(endpoint, {
				method: isEditMode ? "PATCH" : "POST",
				headers: {
					"Content-Type": "application/json",
				},
				body: JSON.stringify({
					vendorId: selectedVendorId,
					invoiceNumber: billNumber || undefined,
					purchaseDate: purchaseDate || undefined,
					branchId,
					paidAmount: paidAmount || 0,
					paymentMode: !isEditMode && paidAmount > 0 ? paymentMode : "Cash",
					bankAccountId: !isEditMode && paidAmount > 0 && paymentMode === "Online / Bank" ? bankAccountId || null : null,
					discountMode,
					discountInput: rawDiscountVal,
					discountAmount: discountValue,
					billAttachmentUrl,
					remarks: remarks || (isEditMode ? "Edited purchase bill" : "Manual purchase entry"),
					items,
				}),
			});

			const data = await res.json();
			if (!res.ok) throw new Error(data.error || "Failed to record purchase bill");

			if (isEditMode) {
				toast.success(data.message || "Purchase bill updated successfully!");
				router.push("/dashboard/purchases");
				return;
			}

			const okMsg = `Purchase bill #${data.purchase.invoiceNumber} recorded successfully! Stock added to inventory.`;
			setSuccessMsg(okMsg);
			toast.success(okMsg);
			setSavedBillSummary({
				invoiceNumber: data.purchase.invoiceNumber,
				vendorName: data.purchase.vendorName || vendor?.name || "Vendor",
				vendorPhone: vendor?.phone,
				purchaseDate: purchaseDate || new Date().toISOString().split("T")[0],
				netTotal: Number(data.purchase.totalAmount ?? totalBillPKR),
				paidAmount: Number(data.purchase.paidAmount ?? (paidAmount || 0)),
				balanceDue: Number(data.purchase.balanceDue ?? Math.max(0, totalBillPKR - (paidAmount || 0))),
				totalUnits: totalDelivered,
			});
			setBankAccountId("");
			setPaidAmount(0);
			setItems([]);
		} catch (err: any) {
			setError(err.message || "Failed to submit purchase");
		} finally {
			setIsSubmitting(false);
		}
	};

	return (
		<div className="space-y-6 rounded-2xl bg-rose-200/80 dark:bg-rose-950/50 border-2 border-rose-300 dark:border-rose-800 p-4 sm:p-5">
			{/* Header */}
			<div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
				<div className="flex items-center gap-3">
					<Link href="/dashboard/purchases">
						<Button variant="ghost" size="icon" className="size-8 cursor-pointer">
							<ArrowLeft className="size-4" />
						</Button>
					</Link>
					<div>
						<h1 className="font-heading font-black text-xl text-foreground flex items-center gap-2">
							<ShoppingCart className="size-5 text-primary" />
							{isEditMode
								? `Edit Purchase Bill ${billNumber ? `#${billNumber}` : ""}`
								: "Enter Purchase Bill & Inward Stock"}
						</h1>
						<p className="text-xs text-muted-foreground mt-0.5">
							{isEditMode
								? "Update vendor, discount, or line items — stock & vendor Khata sync automatically"
								: "Record vendor invoices, upload factory spreadsheets, and automatically update warehouse inventory"}
						</p>
					</div>
				</div>

				{/* Tab Switcher */}
				{!isEditMode && (
				<div className="flex items-center p-1 bg-muted rounded-xl border">
					<button
						type="button"
						onClick={() => setActiveTab("excel")}
						className={`px-3 py-1.5 rounded-lg text-xs font-bold transition-all flex items-center gap-1.5 cursor-pointer ${
							activeTab === "excel"
								? "bg-background text-foreground shadow-2xs"
								: "text-muted-foreground hover:text-foreground"
						}`}
					>
						<FileSpreadsheet className="size-3.5 text-emerald-600" />
						Upload PDF / Excel Bill
					</button>
					<button
						type="button"
						onClick={() => setActiveTab("manual")}
						className={`px-3 py-1.5 rounded-lg text-xs font-bold transition-all flex items-center gap-1.5 cursor-pointer ${
							activeTab === "manual"
								? "bg-background text-foreground shadow-2xs"
								: "text-muted-foreground hover:text-foreground"
						}`}
					>
						<Plus className="size-3.5 text-primary" />
						Manual Item Entry
					</button>
				</div>
				)}
			</div>

			{/* TAB 1: PDF / EXCEL BILL UPLOAD */}
			{activeTab === "excel" && (
				<ExcelPurchaseImport
					vendors={vendors}
					productsList={productsList}
					onSuccess={() => {
						router.push("/dashboard/purchases");
					}}
				/>
			)}

			{/* TAB 2: MANUAL ITEM ENTRY */}
			{activeTab === "manual" && (
				<div className="space-y-5 animate-in fade-in">
					{/* Status alerts */}
					{error && (
						<div className="p-3.5 rounded-xl border border-rose-500/30 bg-rose-500/10 text-rose-700 dark:text-rose-300 text-xs">
							{error}
						</div>
					)}
					{successMsg && (
						<div className="p-3.5 rounded-xl border border-emerald-500/30 bg-emerald-500/10 text-emerald-700 dark:text-emerald-300 text-xs flex flex-col sm:flex-row sm:items-center justify-between gap-3">
							<div className="flex items-center gap-2">
								<CheckCircle2 className="size-4 shrink-0 text-emerald-600" />
								<span>{successMsg}</span>
							</div>
							{savedBillSummary && (
								<div className="flex items-center gap-2 shrink-0">
									<Button
										type="button"
										size="xs"
										variant="outline"
										onClick={() => {
											const rawPhone = (savedBillSummary.vendorPhone || "").replace(/[^0-9]/g, "");
											const waPhone = rawPhone.startsWith("0") ? `92${rawPhone.slice(1)}` : rawPhone;
											const msg =
												`Assalam-o-Alaikum ${savedBillSummary.vendorName},\n` +
												`We have recorded Purchase Bill #${savedBillSummary.invoiceNumber} (${savedBillSummary.purchaseDate}).\n` +
												`• Total Units: ${savedBillSummary.totalUnits}\n` +
												`• Net Bill Amount: Rs. ${savedBillSummary.netTotal.toLocaleString()}\n` +
												`• Paid: Rs. ${savedBillSummary.paidAmount.toLocaleString()}\n` +
												`• Balance Payable: Rs. ${savedBillSummary.balanceDue.toLocaleString()}\n\n` +
												`Thank you — Sarfraz Autos`;
											window.open(`https://wa.me/${waPhone}?text=${encodeURIComponent(msg)}`, "_blank", "noopener,noreferrer");
										}}
										className="h-7 text-[11px] font-bold gap-1.5 border-emerald-500/40 bg-emerald-600 text-white hover:bg-emerald-700 cursor-pointer"
									>
										<MessageCircle className="size-3.5" />
										Send WhatsApp to Vendor
									</Button>
									<Button
										type="button"
										size="xs"
										variant="outline"
										onClick={() => router.push("/dashboard/purchases")}
										className="h-7 text-[11px] font-semibold cursor-pointer"
									>
										View Purchases
									</Button>
								</div>
							)}
						</div>
					)}

					{/* POS-Style 2-Column Workspace: Left Search+Cart (8 cols), Right Vendor+Bill+Save (4 cols) */}
					<div className="grid grid-cols-1 lg:grid-cols-12 gap-5 items-start">
						{/* LEFT COLUMN: Catalog Search + Purchase Items Cart */}
						<div className="lg:col-span-8 space-y-4 min-w-0">
							{/* Search Spare Part from Catalog + 1-Click Load Minus Stock */}
							<div className="rounded-2xl border bg-card p-5 shadow-xs space-y-3">
						<div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2">
							<h3 className="font-heading font-bold text-sm text-foreground flex items-center gap-2">
								<Search className="size-4 text-primary" />
								Search & Add Spare Parts from Catalog
							</h3>
							<div className="flex flex-wrap items-center gap-2">
								<Button
									type="button"
									size="sm"
									variant="outline"
									disabled={isLoadingReorder}
									onClick={handleLoadReorderQueue}
									className="h-8 px-3 gap-1.5 text-xs font-bold border-primary/40 bg-primary/10 text-primary hover:bg-primary/20 cursor-pointer shrink-0"
									title="Load items queued from Stock Alerts or Counter POS"
								>
									{isLoadingReorder ? (
										<Loader2 className="size-3.5 animate-spin" />
									) : (
										<Plus className="size-3.5" />
									)}
									Load Reorder List
								</Button>
								<Button
									type="button"
									size="sm"
									variant="outline"
									disabled={isLoadingDeficit}
									onClick={handleLoadDeficitStock}
									className="h-8 px-3 gap-1.5 text-xs font-bold border-amber-500/40 bg-amber-500/10 text-amber-800 dark:text-amber-300 hover:bg-amber-500/20 cursor-pointer shrink-0"
									title="Auto-load all items with minus/sold stock in this shop"
								>
									{isLoadingDeficit ? (
										<Loader2 className="size-3.5 animate-spin" />
									) : (
										<Zap className="size-3.5 text-amber-600 fill-amber-500" />
									)}
									Load Minus / Sold Stock (1-Click)
								</Button>
							</div>
						</div>
						<div className="relative">
							<Search className="size-4 absolute left-3 top-2.5 text-muted-foreground" />
							<Input
								placeholder="Search product by name, SKU, or bike model to add to purchase bill..."
								value={productSearch}
								onChange={(e) => {
									setProductSearch(e.target.value);
									setSearchLimit(15);
								}}
								className="pl-9 h-9 text-xs bg-background"
							/>
						</div>

						{/* Search Autocomplete */}
						{filteredProducts.length > 0 && (
							<div className="rounded-xl border bg-popover shadow-md overflow-hidden">
								<div className="px-3 py-1.5 bg-muted/40 border-b flex items-center justify-between text-[11px] text-muted-foreground font-medium">
									<span>
										Showing <strong>{filteredProducts.length}</strong> of{" "}
										<strong>{allMatchingProducts.length}</strong> matching items
									</span>
									<span>Scroll or Load More</span>
								</div>
								<div className="max-h-80 overflow-y-auto divide-y divide-border">
									{filteredProducts.map((p) => (
										<div
											key={p.id}
											className="p-2.5 hover:bg-muted/50 flex items-center justify-between gap-3 transition-colors cursor-pointer"
											onClick={() => handleAddProductToCart(p)}
										>
											<div>
												<span className="font-semibold text-xs text-foreground block">
													{p.name}
												</span>
												<div className="flex items-center gap-2 text-[11px] text-muted-foreground mt-0.5">
													<span>SKU: {p.sku}</span>
													<span>•</span>
													<span>Model: {p.bikeModel}</span>
													<span>•</span>
													<span>Retail: Rs. {p.price}</span>
												</div>
											</div>
											<Button size="xs" type="button" className="h-6 text-[10px] gap-1 cursor-pointer shrink-0">
												<Plus className="size-2.5" />
												Add to Bill
											</Button>
										</div>
									))}
								</div>
								{allMatchingProducts.length > filteredProducts.length && (
									<div className="p-2 border-t bg-muted/20 text-center">
										<Button
											type="button"
											variant="outline"
											size="xs"
											onClick={() => setSearchLimit((prev) => prev + 15)}
											className="h-7 px-4 text-xs font-semibold cursor-pointer"
										>
											Load More ({allMatchingProducts.length - filteredProducts.length} more)
										</Button>
									</div>
								)}
							</div>
						)}
					</div>

					{/* Purchase Items Table */}
					<div className="rounded-2xl border bg-card shadow-xs overflow-hidden">
						<div className="p-4 border-b bg-muted/20 flex items-center justify-between">
							<h3 className="font-heading font-bold text-sm text-foreground">
								Purchase Items ({items.length} items)
							</h3>
							<span className="text-[11px] text-muted-foreground">
								Billed Qty + Free Bonus will be added to warehouse stock
							</span>
						</div>

						{items.length === 0 ? (
							<div className="py-12 text-center text-xs text-muted-foreground space-y-1">
								<ShoppingCart className="size-8 mx-auto opacity-30" />
								<p className="font-medium">No items added to this bill yet.</p>
								<p className="text-[11px]">Use the search bar above to add spare parts.</p>
							</div>
						) : (
							<div className="overflow-x-auto">
								<table className="w-full text-xs text-left">
									<thead className="bg-muted/40 text-muted-foreground font-semibold border-b">
										<tr>
											<th className="py-2 px-3 w-8">#</th>
											<th className="py-2 px-3 min-w-[200px]">Product & Past Price</th>
											<th className="py-2 px-3 w-28 text-right">List Price</th>
											<th className="py-2 px-3 w-20 text-center">Disc %</th>
											<th className="py-2 px-3 w-28 text-right">Net Cost</th>
											<th className="py-2 px-3 w-28 text-center">Billed Qty</th>
											<th className="py-2 px-3 w-24 text-center">Free Bonus</th>
											<th className="py-2 px-3 w-24 text-center">Net Scheme</th>
											<th className="py-2 px-3 w-28 text-right">Total (PKR)</th>
											<th className="py-2 px-2 w-8 text-center"></th>
										</tr>
									</thead>
									<tbody className="divide-y divide-border">
										{items.map((it, idx) => (
											<tr key={idx} className="hover:bg-muted/20">
												<td className="py-2.5 px-3 font-mono text-muted-foreground text-center">
													{idx + 1}
												</td>
												{/* Product Name & Last Purchase Reminder */}
												<td className="py-2.5 px-3">
													<div className="font-semibold text-foreground text-xs">
														{it.productName}
													</div>
													<div className="flex items-center gap-2 mt-0.5 flex-wrap">
														<span className="text-[10px] font-mono text-muted-foreground">
															{it.sku} • {it.bikeModel}
														</span>
														{it.catalogCost !== undefined && it.catalogCost > 0 && (
															<span className="text-[10px] font-mono text-muted-foreground bg-muted px-1.5 py-0.2 rounded">
																Catalog Cost: Rs. {it.catalogCost}
															</span>
														)}
														{it.productId && (
															<LastPurchaseBadge productId={it.productId} />
														)}
														<button
															type="button"
															onClick={() => toggleFixedRate(idx)}
															className={`text-[9.5px] font-bold px-2 py-0.5 rounded-full border transition-colors cursor-pointer inline-flex items-center gap-1 ${
																it.isFixedRate
																	? "bg-amber-600 text-white border-amber-700 shadow-2xs"
																	: "bg-muted/40 hover:bg-muted text-muted-foreground border-border hover:border-amber-400"
															}`}
															title={
																it.isFixedRate
																	? "Fixed Rate ON — Overall bill % discount will NOT apply to this item. Click to allow discount."
																	: "Click to mark Fixed Rate (exempt from overall bill % discount)"
															}
														>
															<Lock className="size-2.5" />
															<span>{it.isFixedRate ? "Fixed (No Disc)" : "Fixed"}</span>
														</button>
													</div>
												</td>
												{/* List Price Input */}
												<td className="py-2.5 px-3 text-right">
													<Input
														type="text"
														inputMode="decimal"
														placeholder="0"
														value={(it.listPrice ?? it.purchaseRate) > 0 ? String(it.listPrice ?? it.purchaseRate) : ""}
														onChange={(e) => {
															const cleaned = e.target.value.replace(/[^0-9.]/g, "");
															handleUpdateItem(
																idx,
																"listPrice",
																cleaned === "" ? 0 : parseFloat(cleaned) || 0
															);
														}}
														className="h-8 w-24 ml-auto text-xs font-mono text-right"
													/>
												</td>
												{/* Per-item Discount % */}
												<td className="py-2.5 px-3 text-center">
													<Input
														type="text"
														inputMode="decimal"
														placeholder="0"
														value={(it.discountPercent ?? 0) > 0 ? String(it.discountPercent) : ""}
														onChange={(e) => {
															const cleaned = e.target.value.replace(/[^0-9.]/g, "");
															handleUpdateItem(
																idx,
																"discountPercent",
																cleaned === "" ? 0 : parseFloat(cleaned) || 0
															);
														}}
														className="h-8 w-16 mx-auto text-xs font-mono text-center"
													/>
												</td>
												{/* Net Cost Rate Input */}
												<td className="py-2.5 px-3 text-right">
													<Input
														type="text"
														inputMode="decimal"
														placeholder="0"
														value={it.purchaseRate > 0 ? String(it.purchaseRate) : ""}
														onChange={(e) => {
															const cleaned = e.target.value.replace(/[^0-9.]/g, "");
															handleUpdateItem(
																idx,
																"purchaseRate",
																cleaned === "" ? 0 : parseFloat(cleaned) || 0
															);
														}}
														className="h-8 w-24 ml-auto text-xs font-mono font-bold text-right"
													/>
												</td>
												{/* Quantity */}
												<td className="py-2.5 px-3 text-center">
													<Input
														type="text"
														inputMode="numeric"
														placeholder="0"
														value={it.quantity > 0 ? String(it.quantity) : ""}
														onChange={(e) => {
															const cleaned = e.target.value.replace(/[^0-9]/g, "");
															handleUpdateItem(
																idx,
																"quantity",
																cleaned === "" ? 0 : parseInt(cleaned, 10) || 0
															);
														}}
														className={`h-8 w-28 mx-auto text-xs font-mono text-center font-bold ${
															it.quantity <= 0 ? "border-rose-500 focus-visible:ring-rose-500/30" : ""
														}`}
													/>
												</td>
												{/* Free Bonus */}
												<td className="py-2.5 px-3 text-center">
													<Input
														type="text"
														inputMode="numeric"
														placeholder="0"
														value={it.freeQuantity > 0 ? String(it.freeQuantity) : ""}
														onChange={(e) => {
															const cleaned = e.target.value.replace(/[^0-9]/g, "");
															handleUpdateItem(
																idx,
																"freeQuantity",
																cleaned === "" ? 0 : parseInt(cleaned, 10) || 0
															);
														}}
														disabled={it.isNetScheme}
														className="h-8 w-24 mx-auto text-xs font-mono text-center disabled:opacity-50"
													/>
												</td>
												{/* Net Scheme Toggle */}
												<td className="py-2.5 px-3 text-center">
													<button
														type="button"
														onClick={() => toggleNetScheme(idx)}
														className={`text-[10px] font-bold px-2 py-1 rounded border transition-colors cursor-pointer flex items-center justify-center gap-1 mx-auto ${
															it.isNetScheme
																? "bg-amber-500/20 border-amber-500 text-amber-700 dark:text-amber-300 font-black shadow-2xs"
																: "bg-muted hover:bg-muted/80 text-muted-foreground border-border"
														}`}
													>
														<Zap
															className={`size-2.5 ${
																it.isNetScheme ? "fill-amber-500 text-amber-500" : ""
															}`}
														/>
														{it.isNetScheme ? "Net Rate" : "Normal"}
													</button>
												</td>
												{/* Total */}
												<td className="py-2.5 px-3 text-right font-mono font-bold text-foreground">
													Rs. {it.lineTotal.toLocaleString()}
												</td>
												{/* Delete */}
												<td className="py-2.5 px-2 text-center">
													<button
														type="button"
														onClick={() => handleRemoveItem(idx)}
														className="text-muted-foreground hover:text-rose-600 cursor-pointer p-1"
													>
														<Trash2 className="size-3.5" />
													</button>
												</td>
											</tr>
										))}
									</tbody>
								</table>
							</div>
						)}
					</div>
				</div>

						{/* RIGHT COLUMN: Vendor Info + Bill Calculation + Save (POS Style) */}
						<div className="lg:col-span-4 space-y-4 lg:sticky lg:top-4">
							{/* Vendor & Invoice Information */}
							<div className="rounded-2xl border bg-card p-4 shadow-xs space-y-3">
								<h3 className="font-heading font-bold text-sm text-foreground flex items-center gap-2">
									<Building2 className="size-4 text-primary" />
									Vendor &amp; Invoice Details
								</h3>
								<div className="space-y-2.5">
									<div className="space-y-1">
										<label className="text-[11px] font-semibold text-foreground">Supplier / Vendor *</label>
										<select
											value={selectedVendorId}
											onChange={e => { setBankAccountId(""); setSelectedVendorId(e.target.value); }}
											className="w-full h-9 px-2 rounded-lg border text-xs bg-background focus:outline-none focus:ring-1 focus:ring-primary"
										>
											{vendors.map((v) => (
												<option key={v.id} value={v.id}>
													{v.name} ({v.city})
												</option>
											))}
										</select>
									</div>
									<div className="grid grid-cols-2 gap-2">
										<div className="space-y-1">
											<label className="text-[11px] font-semibold text-foreground">Vendor Bill #</label>
											<Input
												placeholder="e.g. CRW-9812"
												value={billNumber}
												onChange={(e) => setBillNumber(e.target.value)}
												className="h-9 text-xs font-mono"
											/>
										</div>
										<div className="space-y-1">
											<label htmlFor="purchase-dc-date" className="text-[11px] font-semibold text-foreground block">
												Purchase / DC Date
											</label>
											<Input
												id="purchase-dc-date"
												type="date"
												value={purchaseDate}
												onChange={(e) => setPurchaseDate(e.target.value)}
												className="h-9 text-xs font-mono font-semibold"
											/>
										</div>
									</div>
								</div>
							</div>

							{/* Bill Calculation & Payment Summary */}
							<div className="rounded-2xl border bg-card p-4 shadow-xs space-y-3">
								<h3 className="font-heading font-bold text-sm text-foreground">
									Bill Summary &amp; Payment
								</h3>
								<div className="grid grid-cols-3 gap-2 text-center p-2.5 rounded-xl bg-muted/40 border text-xs">
									<div>
										<span className="text-[10px] text-muted-foreground block">Billed Qty</span>
										<strong className="font-mono">{totalBilledQty}</strong>
									</div>
									<div>
										<span className="text-[10px] text-muted-foreground block">Free Bonus</span>
										<strong className="font-mono text-emerald-600">+{totalFreeQty}</strong>
									</div>
									<div>
										<span className="text-[10px] text-muted-foreground block">Total Inward</span>
										<strong className="font-mono">{totalDelivered}</strong>
									</div>
								</div>

								<div className="space-y-2 text-xs">
									<div className="flex items-center justify-between">
										<span className="text-muted-foreground">Gross Subtotal</span>
										<span className="font-mono font-bold">Rs. {grossSubtotal.toLocaleString()}</span>
									</div>
									{fixedSubtotal > 0 && (
										<div className="flex items-center justify-between text-[11px] bg-amber-500/10 border border-amber-500/30 rounded-lg px-2 py-1 text-amber-800 dark:text-amber-300 font-semibold">
											<span className="flex items-center gap-1">
												<Lock className="size-3" />
												Fixed (No % Disc): Rs. {fixedSubtotal.toLocaleString()}
											</span>
											<span className="font-mono text-[10px]">
												% on Rs. {discountableSubtotal.toLocaleString()}
											</span>
										</div>
									)}
									<div className="flex items-center justify-between gap-2">
										<div className="flex items-center gap-1.5">
											<span className="text-muted-foreground">Bill Discount</span>
											<div className="inline-flex items-center bg-muted p-0.5 rounded border">
												<button
													type="button"
													onClick={() => setDiscountMode("percent")}
													className={`px-1.5 py-0.5 text-[10px] font-bold rounded cursor-pointer ${
														discountMode === "percent"
															? "bg-primary text-primary-foreground"
															: "text-muted-foreground"
													}`}
												>
													%
												</button>
												<button
													type="button"
													onClick={() => setDiscountMode("fixed")}
													className={`px-1.5 py-0.5 text-[10px] font-bold rounded cursor-pointer ${
														discountMode === "fixed"
															? "bg-background text-foreground shadow-2xs"
															: "text-muted-foreground"
													}`}
												>
													Rs.
												</button>
											</div>
										</div>
										<Input
											type="text"
											value={discountInput}
											onChange={(e) => setDiscountInput(e.target.value)}
											placeholder={discountMode === "percent" ? "5" : "500"}
											className="h-7 w-20 text-xs font-mono font-bold text-right bg-background"
										/>
									</div>
									{discountValue > 0 && (
										<div className="flex items-center justify-between text-emerald-600 font-mono font-semibold">
											<span>Discount Applied</span>
											<span>-Rs. {discountValue.toLocaleString()}</span>
										</div>
									)}
									<div className="p-3 rounded-xl bg-rose-500/10 border border-rose-500/20 flex items-center justify-between">
										<span className="font-bold text-xs uppercase text-rose-700 dark:text-rose-300">
											Net Purchase Bill
										</span>
										<strong className="font-mono font-black text-rose-600 dark:text-rose-400 text-lg">
											Rs. {totalBillPKR.toLocaleString()}
										</strong>
									</div>
									<div className="space-y-1 pt-1">
										<label className="text-[11px] font-semibold text-foreground">
											Amount Paid to Vendor (PKR)
										</label>
										<Input
											type="number"
											min="0" step="0.01"
											placeholder="0 (Unpaid on Credit)"
											value={paidAmount || ""}
											onChange={e => {
												const paid = Number(e.target.value);
												if (!paid) setBankAccountId("");
												setPaidAmount(paid);
											}}
											className="h-9 text-xs font-mono font-bold"
										/>
									</div>
									{isEditMode && paidAmount > 0 && <p className="text-xs">Corrections keep the original payment method. New payments here use cash.</p>}
									{!isEditMode && paidAmount > 0 && (
										<div className="grid grid-cols-1 gap-2 pt-1">
											<div className="space-y-1">
												<label className="text-[11px] font-semibold text-foreground">
													Payment Mode
												</label>
												<select
													value={paymentMode}
													onChange={(e) => {
														setBankAccountId("");
														setPaymentMode(e.target.value as "Cash" | "Online / Bank");
													}}
													className="w-full h-9 px-2 rounded-lg border text-xs bg-background focus:outline-none"
												>
													<option value="Cash">Cash</option>
													<option value="Online / Bank">Online / Bank</option>
												</select>
											</div>
											{paymentMode === "Online / Bank" && (
												<div className="space-y-1">
													<label className="text-[11px] font-semibold text-foreground">
														Bank Account *
													</label>
													<select
														value={bankAccountId}
														onChange={(e) => setBankAccountId(e.target.value)}
														className="w-full h-9 px-2 rounded-lg border text-xs bg-background focus:outline-none"
													>
														<option value="">Select bank account...</option>
														{bankAccounts.map((b) => (
															<option key={b.id} value={b.id}>
																{b.bankName} — {b.accountNumber}
															</option>
														))}
													</select>
												</div>
											)}
										</div>
									)}
								</div>

								<div className="flex flex-col gap-2 pt-2">
									{paymentIssue && <p role="status" className="text-xs text-amber-700">{paymentIssue}</p>}
									<Button
										type="button"
										size="sm"
										disabled={isSubmitting || !selectedVendorId || items.length === 0 || !!paymentIssue}
										onClick={handleSubmitManualPurchase}
										className="w-full text-xs font-bold gap-2 cursor-pointer bg-primary text-primary-foreground shadow-sm h-10"
									>
										{isSubmitting ? (
											<Loader2 className="size-4 animate-spin" />
										) : (
											<CheckCircle2 className="size-4" />
										)}
										{isEditMode ? "Save Purchase Changes" : "Save Purchase Bill & Add to Stock"}
									</Button>
									{items.length > 0 && (
										<Button
											type="button"
											variant="ghost"
											size="sm"
											onClick={() => { setItems([]); setBankAccountId(""); setPaidAmount(0); }}
											className="w-full text-xs cursor-pointer text-muted-foreground hover:text-rose-600"
										>
											Clear Items
										</Button>
									)}
								</div>
							</div>
						</div>
					</div>
				</div>
			)}
		</div>
	);
}
