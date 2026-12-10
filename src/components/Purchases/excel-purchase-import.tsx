"use client";

import React, { useState, useRef, useEffect } from "react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import {
	FileSpreadsheet,
	CheckCircle2,
	AlertCircle,
	Trash2,
	Zap,
	Loader2,
	Building2,
	Store,
	FileText,
	MessageCircle,
	Calendar,
} from "lucide-react";
import { toast } from "sonner";
import type { ExcelImportRow } from "./types";
import type { VendorProfile } from "@/components/Vendors/types";
import type { ProductItem } from "@/components/Products/types";
import { BRANCHES, type BranchId } from "@/components/Counter/types";
import type { ParsedBillResult } from "@/lib/purchases/bill-parser";

interface ExcelPurchaseImportProps {
	vendors: VendorProfile[];
	productsList?: ProductItem[];
	onSuccess: () => void;
}

function matchCatalogProduct(
	item: { productName: string; sku?: string; bikeModel?: string },
	catalog: ProductItem[]
): ProductItem | undefined {
	if (!catalog || catalog.length === 0) return undefined;
	const skuClean = (item.sku || "").trim().toLowerCase();
	const nameClean = (item.productName || "").trim().toLowerCase();

	if (skuClean) {
		const bySku = catalog.find((p) => p.sku.toLowerCase() === skuClean);
		if (bySku) return bySku;
	}
	if (nameClean) {
		const exactName = catalog.find((p) => p.name.toLowerCase() === nameClean);
		if (exactName) return exactName;

		const partial = catalog.find(
			(p) => p.name.toLowerCase().includes(nameClean) || nameClean.includes(p.name.toLowerCase())
		);
		if (partial) return partial;

		// Token overlap match (helpful when PDF strips spaces or appends model)
		const tokens = nameClean.split(/\s+/).filter((t) => t.length >= 3);
		if (tokens.length > 0) {
			let bestMatch: ProductItem | undefined;
			let bestScore = 0;
			for (const p of catalog) {
				const pLower = `${p.name} ${p.bikeModel}`.toLowerCase();
				const score = tokens.filter((t) => pLower.includes(t)).length;
				if (score > bestScore && score >= Math.max(1, Math.floor(tokens.length * 0.6))) {
					bestScore = score;
					bestMatch = p;
				}
			}
			return bestMatch;
		}
	}
	return undefined;
}

export function ExcelPurchaseImport({
	vendors,
	productsList: propProducts,
	onSuccess,
}: ExcelPurchaseImportProps) {
	const fileInputRef = useRef<HTMLInputElement | null>(null);

	const [catalogProducts, setCatalogProducts] = useState<ProductItem[]>(propProducts || []);
	const [tradeSchemesMap, setTradeSchemesMap] = useState<
		Map<string, { schemeType: string; buyQuantity: number; freeQuantity: number; netSchemeRate: number }>
	>(new Map());
	const [draftInputs, setDraftInputs] = useState<Record<string, string>>({});
	const [isDragging, setIsDragging] = useState(false);
	const [fileName, setFileName] = useState<string | null>(null);
	const [rows, setRows] = useState<ExcelImportRow[]>([]);
	const [isParsing, setIsParsing] = useState(false);
	const [isSubmitting, setIsSubmitting] = useState(false);
	const [errorMessage, setErrorMessage] = useState<string | null>(null);
	const [successNotice, setSuccessNotice] = useState<string | null>(null);
	const [savedSummary, setSavedSummary] = useState<{
		invoiceNumber: string;
		vendorName: string;
		vendorPhone?: string;
		purchaseDate: string;
		netTotal: number;
		paidAmount: number;
		balanceDue: number;
		totalUnits: number;
	} | null>(null);

	// Purchase metadata
	const [selectedVendorId, setSelectedVendorId] = useState<string>(vendors[0]?.id || "");
	const [invoiceNumber, setInvoiceNumber] = useState<string>("");
	const [purchaseDate, setPurchaseDate] = useState<string>("");
	const [targetBranchId, setTargetBranchId] = useState<BranchId>("main");
	const [paidAmount, setPaidAmount] = useState<number>(0);
	const [discountMode, setDiscountMode] = useState<"percent" | "fixed">("percent");
	const [discountInput, setDiscountInput] = useState<string>("0");
	const [remarks, setRemarks] = useState<string>("");

	useEffect(() => {
		const todayPkt = new Date(Date.now() + 5 * 60 * 60 * 1000).toISOString().split("T")[0];
		setPurchaseDate(todayPkt);
	}, []);

	useEffect(() => {
		if (propProducts && propProducts.length > 0) {
			setCatalogProducts(propProducts);
			return;
		}
		fetch("/api/products?all=true")
			.then((r) => r.json())
			.then((d) => {
				const list = d.data || d.products;
				if (Array.isArray(list)) setCatalogProducts(list);
			})
			.catch((err) => console.error("Failed to fetch catalog products:", err));
		fetch("/api/trade-schemes")
			.then((r) => r.json())
			.then((d) => {
				const list = d.data || d.schemes;
				if (Array.isArray(list)) {
					const map = new Map<
						string,
						{ schemeType: string; buyQuantity: number; freeQuantity: number; netSchemeRate: number }
					>();
					for (const s of list) {
						if (s.productId && s.isActive !== false && !map.has(s.productId)) {
							map.set(s.productId, {
								schemeType: s.schemeType,
								buyQuantity: Number(s.buyQuantity || 0),
								freeQuantity: Number(s.freeQuantity || 0),
								netSchemeRate: Number(s.netSchemeRate || 0),
							});
						}
					}
					setTradeSchemesMap(map);
				}
			})
			.catch(() => {});
	}, [propProducts]);

	useEffect(() => {
		if (!selectedVendorId && vendors.length > 0) {
			setSelectedVendorId(vendors[0].id);
		}
	}, [vendors, selectedVendorId]);

	const applyParsedResult = (parsed: ParsedBillResult, uploadedName: string) => {
		if (!parsed.items || parsed.items.length === 0) {
			setErrorMessage(
				"No line items could be detected in this file. Please ensure it has Product, Qty, and Rate columns."
			);
			return;
		}

		if (parsed.invoiceNumber) setInvoiceNumber(parsed.invoiceNumber);
		if (parsed.purchaseDate) setPurchaseDate(parsed.purchaseDate);
		if (parsed.remarks) setRemarks(parsed.remarks);

		if (parsed.discountPercent && parsed.discountPercent > 0) {
			setDiscountMode("percent");
			setDiscountInput(String(parsed.discountPercent));
		} else if (parsed.discountAmount && parsed.discountAmount > 0) {
			setDiscountMode("fixed");
			setDiscountInput(String(parsed.discountAmount));
		} else {
			setDiscountInput("0");
		}

		const mapped: ExcelImportRow[] = parsed.items.map((item, idx) => {
			const matched = matchCatalogProduct(item, catalogProducts);
			return {
				id: `row-${idx}-${Date.now()}`,
				productId: matched?.id,
				productName: matched?.name || item.productName,
				sku: matched?.sku || item.sku || `SKU-${idx + 101}`,
				bikeModel: matched?.bikeModel || item.bikeModel || "Universal",
				listPrice: item.listPrice,
				discountPercent: item.discountPercent || 0,
				purchaseRate: item.purchaseRate,
				quantity: item.quantity,
				freeQuantity: item.freeQuantity,
				isNetScheme: false,
				schemeNote: item.freeQuantity > 0 ? `+${item.freeQuantity} Free` : undefined,
				lineTotal: item.lineTotal,
				needsReview: item.needsReview || !matched,
			};
		});

		setRows(mapped);
		setDraftInputs({});
		toast.success(`Parsed ${mapped.length} items from ${uploadedName}`);
	};

	const handleFile = async (file: File) => {
		if (!file) return;
		setIsParsing(true);
		setErrorMessage(null);
		setSuccessNotice(null);
		setSavedSummary(null);
		setFileName(file.name);

		try {
			const isPdf = file.name.toLowerCase().endsWith(".pdf") || file.type === "application/pdf";
			const endpoint = isPdf ? "/api/purchases/parse-pdf" : "/api/purchases/parse-excel";
			const formData = new FormData();
			formData.append("file", file);
			const res = await fetch(endpoint, {
				method: "POST",
				body: formData,
			});
			const data = await res.json();
			if (!res.ok || !data.parsed) {
				throw new Error(data.error || `Failed to parse ${isPdf ? "PDF" : "spreadsheet"} bill`);
			}
			applyParsedResult(data.parsed, file.name);
		} catch (err: any) {
			console.error("Error reading purchase file:", err);
			const msg =
				err?.message ||
				"Failed to read file. Please ensure it is a valid .pdf, .xlsx, .xls, or .csv file.";
			setErrorMessage(msg);
			toast.error(msg);
		} finally {
			setIsParsing(false);
		}
	};

	const handleRowChange = (id: string, field: keyof ExcelImportRow, value: any) => {
		setRows((prev) =>
			prev.map((r) => {
				if (r.id !== id) return r;
				const updated = { ...r, [field]: value };

				if (field === "listPrice" || field === "discountPercent") {
					const lp = Number(updated.listPrice ?? updated.purchaseRate ?? 0);
					const dp = Math.max(0, Math.min(100, Number(updated.discountPercent ?? 0)));
					updated.purchaseRate = Number((lp * (1 - dp / 100)).toFixed(2));
					setDraftInputs((d) => {
						const copy = { ...d };
						delete copy[`${id}:purchaseRate`];
						return copy;
					});
				}

				updated.lineTotal = Number((updated.purchaseRate * updated.quantity).toFixed(2));
				updated.needsReview = updated.quantity <= 0 || updated.purchaseRate < 0 || !updated.productId;
				return updated;
			})
		);
	};

	const setDecimalDraftAndRow = (
		rowId: string,
		field: "listPrice" | "discountPercent" | "purchaseRate",
		rawValue: string
	) => {
		const cleaned = rawValue.replace(/[^0-9.]/g, "");
		const firstDot = cleaned.indexOf(".");
		const normalized =
			firstDot >= 0
				? `${cleaned.slice(0, firstDot + 1)}${cleaned.slice(firstDot + 1).replace(/\./g, "")}`
				: cleaned;
		setDraftInputs((prev) => ({ ...prev, [`${rowId}:${field}`]: normalized }));
		const num = normalized === "" || normalized === "." ? 0 : parseFloat(normalized) || 0;
		handleRowChange(rowId, field, num);
	};

	const clearDecimalDraft = (rowId: string, field: "listPrice" | "discountPercent" | "purchaseRate") => {
		setDraftInputs((prev) => {
			if (!(`${rowId}:${field}` in prev)) return prev;
			const copy = { ...prev };
			delete copy[`${rowId}:${field}`];
			return copy;
		});
	};

	const handleAssignCatalogProduct = (rowId: string, productId: string) => {
		const matched = catalogProducts.find((p) => p.id === productId);
		if (!matched) return;
		setRows((prev) =>
			prev.map((r) =>
				r.id === rowId
					? {
							...r,
							productId: matched.id,
							productName: matched.name,
							sku: matched.sku,
							bikeModel: matched.bikeModel,
							needsReview: r.quantity <= 0 || r.purchaseRate < 0,
						}
					: r
			)
		);
	};

	const applyNetSchemeToRow = (r: ExcelImportRow, nextNet: boolean): ExcelImportRow => {
		if (nextNet) {
			if (r.isNetScheme) return r;
			const origRate = r.purchaseRate;
			const origBuyQty = r.quantity;
			const origFreeQty = r.freeQuantity || 0;

			if (origFreeQty > 0 && origBuyQty > 0) {
				const totalUnits = origBuyQty + origFreeQty;
				const billedTotal = Number((origRate * origBuyQty).toFixed(2));
				const newRate = Number((billedTotal / totalUnits).toFixed(2));
				return {
					...r,
					isNetScheme: true,
					savedPurchaseRate: origRate,
					savedQuantity: origBuyQty,
					savedFreeQuantity: origFreeQty,
					purchaseRate: newRate,
					quantity: totalUnits,
					freeQuantity: 0,
					lineTotal: billedTotal,
					schemeNote: `Net Scheme (${origBuyQty}+${origFreeQty})`,
				};
			}

			const scheme = r.productId ? tradeSchemesMap.get(r.productId) : undefined;
			if (scheme) {
				let newRate = origRate;
				if ((scheme.schemeType === "net_rate" || scheme.schemeType === "flat_discount") && scheme.netSchemeRate > 0) {
					newRate = Number(scheme.netSchemeRate.toFixed(2));
				} else if (scheme.schemeType === "buy_x_get_y" && scheme.buyQuantity > 0 && scheme.freeQuantity > 0) {
					newRate = Number(((origRate * scheme.buyQuantity) / (scheme.buyQuantity + scheme.freeQuantity)).toFixed(2));
				}
				return {
					...r,
					isNetScheme: true,
					savedPurchaseRate: origRate,
					savedQuantity: origBuyQty,
					savedFreeQuantity: origFreeQty,
					purchaseRate: newRate,
					lineTotal: Number((newRate * origBuyQty).toFixed(2)),
					schemeNote: "Catalog Net Scheme",
				};
			}

			return {
				...r,
				isNetScheme: true,
				savedPurchaseRate: origRate,
				savedQuantity: origBuyQty,
				savedFreeQuantity: origFreeQty,
				schemeNote: "Net Rate",
			};
		}

		if (!r.isNetScheme) return r;
		const restoredRate = r.savedPurchaseRate ?? r.purchaseRate;
		const restoredQty = r.savedQuantity ?? r.quantity;
		const restoredFree = r.savedFreeQuantity ?? r.freeQuantity;
		return {
			...r,
			isNetScheme: false,
			purchaseRate: restoredRate,
			quantity: restoredQty,
			freeQuantity: restoredFree,
			lineTotal: Number((restoredRate * restoredQty).toFixed(2)),
			schemeNote: restoredFree > 0 ? `+${restoredFree} Free` : undefined,
		};
	};

	const toggleNetScheme = (id: string) => {
		setDraftInputs((prev) => {
			const copy = { ...prev };
			delete copy[`${id}:purchaseRate`];
			return copy;
		});
		setRows((prev) => prev.map((r) => (r.id === id ? applyNetSchemeToRow(r, !r.isNetScheme) : r)));
	};

	const allNetScheme = rows.length > 0 && rows.every((r) => r.isNetScheme);
	const toggleAllNetScheme = () => {
		const targetState = !allNetScheme;
		setDraftInputs({});
		setRows((prev) => prev.map((r) => applyNetSchemeToRow(r, targetState)));
	};

	const removeRow = (id: string) => {
		setRows((prev) => prev.filter((r) => r.id !== id));
	};

	// Totals
	const totalBilledQty = rows.reduce((sum, r) => sum + r.quantity, 0);
	const totalFreeQty = rows.reduce((sum, r) => sum + r.freeQuantity, 0);
	const totalDeliveredQty = totalBilledQty + totalFreeQty;
	const grossSubtotal = Number(rows.reduce((sum, r) => sum + r.lineTotal, 0).toFixed(2));
	const rawDiscountVal = parseFloat(discountInput.replace(/[^0-9.]/g, "")) || 0;
	const discountValue =
		discountMode === "percent"
			? Math.min(grossSubtotal, Number(((grossSubtotal * Math.max(0, rawDiscountVal)) / 100).toFixed(2)))
			: Math.min(grossSubtotal, Math.max(0, rawDiscountVal));
	const totalBillAmount = Math.max(0, Number((grossSubtotal - discountValue).toFixed(2)));

	const handleImportToDatabase = async () => {
		if (rows.length === 0) {
			const msg = "No items to import. Please upload a PDF or Excel file first.";
			setErrorMessage(msg);
			toast.error(msg);
			return;
		}
		if (!selectedVendorId) {
			const msg = "Please select a vendor / supplier.";
			setErrorMessage(msg);
			toast.error(msg);
			return;
		}
		const emptyQtyRow = rows.find((r) => !r.quantity || r.quantity <= 0);
		if (emptyQtyRow) {
			const msg = `Billed Qty is empty for "${emptyQtyRow.productName}". Please enter a quantity greater than 0.`;
			setErrorMessage(msg);
			toast.error(msg);
			return;
		}

		setIsSubmitting(true);
		setErrorMessage(null);
		const vendor = vendors.find((v) => v.id === selectedVendorId);
		const finalInv = invoiceNumber || `BILL-${Date.now().toString().slice(-5)}`;

		try {
			const res = await fetch("/api/purchases", {
				method: "POST",
				headers: { "Content-Type": "application/json" },
				body: JSON.stringify({
					vendorId: selectedVendorId,
					vendorName: vendor?.name || "Vendor Supplier",
					invoiceNumber: finalInv,
					purchaseDate: purchaseDate || undefined,
					branchId: targetBranchId,
					paidAmount: paidAmount || 0,
					discountMode,
					discountInput: rawDiscountVal,
					discountAmount: discountValue,
					remarks: remarks || `Imported from ${fileName || "vendor bill"}`,
					items: rows.map((r) => ({
						productId: r.productId,
						productName: r.productName,
						sku: r.sku,
						bikeModel: r.bikeModel,
						listPrice: r.listPrice,
						discountPercent: r.discountPercent,
						purchaseRate: r.purchaseRate,
						quantity: r.quantity,
						freeQuantity: r.freeQuantity,
						isNetScheme: r.isNetScheme,
						schemeNote: r.schemeNote,
					})),
				}),
			});

			const data = await res.json();
			if (!res.ok) {
				throw new Error(data.error || "Failed to import purchase into inventory");
			}

			const okMsg = `Imported ${rows.length} spare parts (${totalDeliveredQty} pieces) into ${targetBranchId} inventory!`;
			setSuccessNotice(okMsg);
			toast.success(okMsg);
			setSavedSummary({
				invoiceNumber: data.purchase?.invoiceNumber || finalInv,
				vendorName: vendor?.name || "Vendor",
				vendorPhone: vendor?.phone,
				purchaseDate: purchaseDate || new Date().toISOString().split("T")[0],
				netTotal: totalBillAmount,
				paidAmount: paidAmount || 0,
				balanceDue: Math.max(0, totalBillAmount - (paidAmount || 0)),
				totalUnits: totalDeliveredQty,
			});
			setRows([]);
			setFileName(null);
		} catch (err: any) {
			const msg = err.message || "Failed to import purchase bill";
			setErrorMessage(msg);
			toast.error(msg);
		} finally {
			setIsSubmitting(false);
		}
	};

	return (
		<div className="space-y-5">
			{/* Dropzone Card */}
			<div
				onDragOver={(e) => {
					e.preventDefault();
					setIsDragging(true);
				}}
				onDragLeave={() => setIsDragging(false)}
				onDrop={(e) => {
					e.preventDefault();
					setIsDragging(false);
					if (e.dataTransfer.files && e.dataTransfer.files[0]) {
						handleFile(e.dataTransfer.files[0]);
					}
				}}
				onClick={() => fileInputRef.current?.click()}
				className={`rounded-2xl border-2 border-dashed p-8 text-center transition-all cursor-pointer ${
					isDragging
						? "border-primary bg-primary/10 scale-[1.01]"
						: "border-muted-foreground/30 hover:border-primary/60 bg-muted/20 hover:bg-muted/40"
				}`}
			>
				<input
					ref={fileInputRef}
					type="file"
					accept=".pdf,.xlsx,.xls,.csv"
					className="hidden"
					onChange={(e) => {
						if (e.target.files && e.target.files[0]) {
							handleFile(e.target.files[0]);
						}
					}}
				/>

				<div className="flex flex-col items-center justify-center gap-2 max-w-md mx-auto">
					<div className="size-14 rounded-2xl bg-emerald-500/10 border border-emerald-500/20 text-emerald-600 flex items-center justify-center shadow-xs">
						<FileSpreadsheet className="size-7" />
					</div>
					<h3 className="font-heading font-bold text-sm text-foreground">
						{fileName ? fileName : "Upload Vendor PDF or Excel / CSV Bill"}
					</h3>
					<p className="text-xs text-muted-foreground">
						Drag & drop your supplier PDF or Excel bill, or{" "}
						<span className="text-primary font-semibold underline">browse file</span> (.pdf, .xlsx,
						.xls, .csv)
					</p>
					<span className="text-[11px] font-mono text-muted-foreground bg-muted px-2 py-0.5 rounded border mt-1">
						Auto-detects: SO/Bill #, Date, Item, Model, Buy Qty, FOC, Rate & Discount
					</span>
				</div>
			</div>

			{isParsing && (
				<div className="p-4 rounded-xl border bg-card flex items-center justify-center gap-2 text-xs text-primary font-semibold">
					<Loader2 className="size-4 animate-spin" />
					<span>Parsing bill rows, dates, and discounts...</span>
				</div>
			)}

			{errorMessage && (
				<div className="p-3.5 rounded-xl border border-rose-500/30 bg-rose-500/10 text-rose-700 dark:text-rose-300 text-xs flex items-center gap-2">
					<AlertCircle className="size-4 shrink-0 text-rose-600" />
					<span>{errorMessage}</span>
				</div>
			)}

			{successNotice && (
				<div className="p-3.5 rounded-xl border border-emerald-500/30 bg-emerald-500/10 text-emerald-700 dark:text-emerald-300 text-xs flex flex-col sm:flex-row sm:items-center justify-between gap-3">
					<div className="flex items-center gap-2">
						<CheckCircle2 className="size-4 shrink-0 text-emerald-600" />
						<span>{successNotice}</span>
					</div>
					{savedSummary && (
						<div className="flex items-center gap-2 shrink-0">
							<Button
								type="button"
								size="xs"
								onClick={() => {
									const rawPhone = (savedSummary.vendorPhone || "").replace(/[^0-9]/g, "");
									const waPhone = rawPhone.startsWith("0") ? `92${rawPhone.slice(1)}` : rawPhone;
									const msg =
										`Assalam-o-Alaikum ${savedSummary.vendorName},\n` +
										`We have recorded Purchase Bill #${savedSummary.invoiceNumber} (${savedSummary.purchaseDate}).\n` +
										`• Total Units: ${savedSummary.totalUnits}\n` +
										`• Net Bill Amount: Rs. ${savedSummary.netTotal.toLocaleString()}\n` +
										`• Paid: Rs. ${savedSummary.paidAmount.toLocaleString()}\n` +
										`• Balance Payable: Rs. ${savedSummary.balanceDue.toLocaleString()}\n\n` +
										`Thank you — Sarfraz Autos`;
									window.open(`https://wa.me/${waPhone}?text=${encodeURIComponent(msg)}`, "_blank");
								}}
								className="h-7 text-[11px] font-bold gap-1.5 bg-emerald-600 hover:bg-emerald-700 text-white cursor-pointer"
							>
								<MessageCircle className="size-3.5" />
								Send WhatsApp to Vendor
							</Button>
							<Button
								type="button"
								size="xs"
								variant="outline"
								onClick={onSuccess}
								className="h-7 text-[11px] font-semibold cursor-pointer"
							>
								View Purchases
							</Button>
						</div>
					)}
				</div>
			)}

			{rows.length > 0 && (
				<div className="rounded-2xl border bg-card shadow-xs overflow-hidden space-y-4 p-5 animate-in fade-in">
					{/* Header Purchase Settings */}
					<div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-5 gap-3.5 pb-4 border-b">
						<div className="space-y-1.5">
							<label className="text-xs font-semibold text-foreground flex items-center gap-1.5">
								<Building2 className="size-3 text-muted-foreground" />
								Supplier / Vendor *
							</label>
							<select
								value={selectedVendorId}
								onChange={(e) => setSelectedVendorId(e.target.value)}
								className="w-full h-9 px-2 rounded-lg border text-xs bg-background focus:outline-none focus:ring-1 focus:ring-primary"
							>
								{vendors.map((v) => (
									<option key={v.id} value={v.id}>
										{v.name} ({v.city})
									</option>
								))}
							</select>
						</div>

						<div className="space-y-1.5">
							<label className="text-xs font-semibold text-foreground flex items-center gap-1.5">
								<FileText className="size-3 text-muted-foreground" />
								Vendor Bill / SO #
							</label>
							<Input
								placeholder="e.g. 1697"
								value={invoiceNumber}
								onChange={(e) => setInvoiceNumber(e.target.value)}
								className="h-9 text-xs font-mono"
							/>
						</div>

						<div className="space-y-1.5">
							<label className="text-xs font-semibold text-foreground flex items-center gap-1.5">
								<Calendar className="size-3 text-muted-foreground" />
								Purchase / DC Date
							</label>
							<Input
								type="date"
								value={purchaseDate}
								onChange={(e) => setPurchaseDate(e.target.value)}
								className="h-9 text-xs font-mono font-semibold"
							/>
						</div>

						<div className="space-y-1.5">
							<label className="text-xs font-semibold text-foreground flex items-center gap-1.5">
								<Store className="size-3 text-muted-foreground" />
								Receiving Branch *
							</label>
							<select
								value={targetBranchId}
								onChange={(e) => setTargetBranchId(e.target.value as BranchId)}
								className="w-full h-9 px-2 rounded-lg border text-xs bg-background focus:outline-none focus:ring-1 focus:ring-primary"
							>
								{BRANCHES.map((b) => (
									<option key={b.id} value={b.id}>
										{b.name}
									</option>
								))}
							</select>
						</div>

						<div className="space-y-1.5">
							<label className="text-xs font-semibold text-foreground">
								Cash Paid to Vendor (PKR)
							</label>
							<Input
								type="text"
								inputMode="decimal"
								placeholder="0 (Unpaid on Credit)"
								value={paidAmount > 0 ? String(paidAmount) : ""}
								onChange={(e) => {
									const cleaned = e.target.value.replace(/[^0-9.]/g, "");
									setPaidAmount(cleaned === "" ? 0 : parseFloat(cleaned) || 0);
								}}
								className="h-9 text-xs font-mono font-bold"
							/>
						</div>
					</div>

					{/* Live Parsed Preview Table */}
					<div>
						<div className="flex items-center justify-between pb-2">
							<h4 className="text-xs font-bold text-foreground">
								Parsed Bill Items ({rows.length} lines)
							</h4>
							<span className="text-[11px] text-muted-foreground">
								Verify catalog match, rates, and quantities before saving
							</span>
						</div>

						<div className="overflow-x-auto rounded-xl border">
							<table className="w-full text-xs text-left">
								<thead className="bg-muted/40 text-muted-foreground font-semibold border-b">
									<tr>
										<th className="py-2 px-3 w-8">#</th>
										<th className="py-2 px-3 min-w-[220px]">Product & Catalog Match</th>
										<th className="py-2 px-3 w-28 text-right">List Rate</th>
										<th className="py-2 px-3 w-20 text-center">Disc %</th>
										<th className="py-2 px-3 w-28 text-right">Net Cost</th>
										<th className="py-2 px-3 w-28 text-center">Buy Qty</th>
										<th className="py-2 px-3 w-24 text-center">FOC / Free</th>
										<th className="py-2 px-3 w-28 text-center">
											<button
												type="button"
												onClick={toggleAllNetScheme}
												className={`inline-flex items-center gap-1 px-2 py-0.5 rounded border text-[10px] font-bold cursor-pointer transition-colors ${
													allNetScheme
														? "bg-amber-500/20 border-amber-500 text-amber-700 dark:text-amber-300"
														: "bg-background hover:bg-muted text-foreground border-border"
												}`}
												title="Apply or reset Net Scheme for all rows"
											>
												<Zap className="size-2.5" />
												{allNetScheme ? "All Net" : "Net Scheme"}
											</button>
										</th>
										<th className="py-2 px-3 w-28 text-right">Total (PKR)</th>
										<th className="py-2 px-2 w-8 text-center"></th>
									</tr>
								</thead>
								<tbody className="divide-y divide-border">
									{rows.map((row, index) => (
										<tr
											key={row.id}
											className={`hover:bg-muted/20 ${
												!row.productId ? "bg-amber-500/5" : ""
											}`}
										>
											<td className="py-2 px-3 font-mono text-muted-foreground text-center">
												{index + 1}
											</td>
											<td className="py-2 px-3 space-y-1">
												<Input
													value={row.productName}
													onChange={(e) =>
														handleRowChange(row.id, "productName", e.target.value)
													}
													className="h-7 text-xs font-medium"
												/>
												<div className="flex items-center gap-1.5">
													<span className="text-[10px] font-mono text-muted-foreground">
														{row.sku} • {row.bikeModel}
													</span>
													{!row.productId && (
														<select
															value=""
															onChange={(e) => handleAssignCatalogProduct(row.id, e.target.value)}
															className="h-6 px-1.5 rounded border border-amber-500/50 bg-amber-500/10 text-[10px] font-semibold text-amber-800 dark:text-amber-300"
														>
															<option value="">Link catalog item...</option>
															{catalogProducts.map((p) => (
																<option key={p.id} value={p.id}>
																	{p.name} ({p.sku})
																</option>
															))}
														</select>
													)}
												</div>
											</td>
											<td className="py-2 px-3 text-right">
												<Input
													type="text"
													inputMode="decimal"
													placeholder="0"
													value={
														draftInputs[`${row.id}:listPrice`] ??
														((row.listPrice ?? row.purchaseRate) > 0
															? String(row.listPrice ?? row.purchaseRate)
															: "")
													}
													onChange={(e) => setDecimalDraftAndRow(row.id, "listPrice", e.target.value)}
													onBlur={() => clearDecimalDraft(row.id, "listPrice")}
													className="h-8 w-24 ml-auto text-xs font-mono text-right"
												/>
											</td>
											<td className="py-2 px-3 text-center">
												<Input
													type="text"
													inputMode="decimal"
													placeholder="0"
													value={
														draftInputs[`${row.id}:discountPercent`] ??
														((row.discountPercent ?? 0) > 0 ? String(row.discountPercent) : "")
													}
													onChange={(e) => setDecimalDraftAndRow(row.id, "discountPercent", e.target.value)}
													onBlur={() => clearDecimalDraft(row.id, "discountPercent")}
													className="h-8 w-16 mx-auto text-xs font-mono text-center"
												/>
											</td>
											<td className="py-2 px-3 text-right">
												<Input
													type="text"
													inputMode="decimal"
													placeholder="0"
													value={
														draftInputs[`${row.id}:purchaseRate`] ??
														(row.purchaseRate > 0 ? String(row.purchaseRate) : "")
													}
													onChange={(e) => setDecimalDraftAndRow(row.id, "purchaseRate", e.target.value)}
													onBlur={() => clearDecimalDraft(row.id, "purchaseRate")}
													className="h-8 w-24 ml-auto text-xs font-mono font-bold text-right"
												/>
											</td>
											<td className="py-2 px-3 text-center">
												<Input
													type="text"
													inputMode="numeric"
													placeholder="0"
													value={row.quantity > 0 ? String(row.quantity) : ""}
													onChange={(e) => {
														const cleaned = e.target.value.replace(/[^0-9]/g, "");
														handleRowChange(
															row.id,
															"quantity",
															cleaned === "" ? 0 : parseInt(cleaned, 10) || 0
														);
													}}
													className={`h-8 w-24 mx-auto text-xs font-mono text-center font-bold ${
														row.quantity <= 0 ? "border-rose-500" : ""
													}`}
												/>
											</td>
											<td className="py-2 px-3 text-center">
												<Input
													type="text"
													inputMode="numeric"
													placeholder="0"
													value={row.freeQuantity > 0 ? String(row.freeQuantity) : ""}
													onChange={(e) => {
														const cleaned = e.target.value.replace(/[^0-9]/g, "");
														handleRowChange(
															row.id,
															"freeQuantity",
															cleaned === "" ? 0 : parseInt(cleaned, 10) || 0
														);
													}}
													disabled={row.isNetScheme}
													className="h-8 w-20 mx-auto text-xs font-mono text-center disabled:opacity-50"
												/>
											</td>
											<td className="py-2 px-3 text-center">
												<button
													type="button"
													onClick={() => toggleNetScheme(row.id)}
													className={`text-[10px] font-bold px-2 py-1 rounded border transition-colors cursor-pointer flex items-center justify-center gap-1 mx-auto ${
														row.isNetScheme
															? "bg-amber-500/20 border-amber-500 text-amber-700 dark:text-amber-300"
															: "bg-muted hover:bg-muted/80 text-muted-foreground border-border"
													}`}
												>
													<Zap
														className={`size-2.5 ${
															row.isNetScheme ? "fill-amber-500 text-amber-500" : ""
														}`}
													/>
													{row.isNetScheme ? "Net Rate" : "Normal"}
												</button>
											</td>
											<td className="py-2 px-3 text-right font-mono font-bold text-foreground">
												Rs. {row.lineTotal.toLocaleString()}
											</td>
											<td className="py-2 px-2 text-center">
												<button
													type="button"
													onClick={() => removeRow(row.id)}
													className="text-muted-foreground hover:text-rose-600 cursor-pointer p-1"
													title="Remove item"
												>
													<Trash2 className="size-3.5" />
												</button>
											</td>
										</tr>
									))}
								</tbody>
							</table>
						</div>
					</div>

					{/* Summary Calculation & Big Apply Button */}
					<div className="pt-3 border-t flex flex-col sm:flex-row sm:items-center justify-between gap-4">
						<div className="flex items-center gap-4 text-xs flex-wrap">
							<div>
								<span className="text-muted-foreground block text-[11px]">Billed Quantity:</span>
								<strong className="font-mono text-foreground text-sm">
									{totalBilledQty} units
								</strong>
							</div>
							<div>
								<span className="text-muted-foreground block text-[11px]">Free Bonus (FOC):</span>
								<strong className="font-mono text-emerald-600 text-sm">
									+{totalFreeQty} Free
								</strong>
							</div>
							<div>
								<span className="text-muted-foreground block text-[11px]">Total Stock Inward:</span>
								<strong className="font-mono text-foreground text-sm">
									{totalDeliveredQty} pieces
								</strong>
							</div>
							<div className="border-l pl-4">
								<span className="text-muted-foreground block text-[11px]">Gross Total:</span>
								<strong className="font-mono text-foreground text-sm">
									Rs. {grossSubtotal.toLocaleString()}
								</strong>
							</div>
							<div className="border-l pl-4 space-y-1">
								<div className="flex items-center gap-1.5">
									<span className="text-muted-foreground text-[11px]">Bill Discount:</span>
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
								<div className="flex items-center gap-1.5">
									<Input
										type="text"
										value={discountInput}
										onChange={(e) => setDiscountInput(e.target.value)}
										placeholder="0"
										className="h-7 w-20 text-xs font-mono font-bold text-right bg-background"
									/>
									{discountValue > 0 && (
										<span className="text-[11px] font-mono font-bold text-emerald-600">
											(-Rs. {discountValue.toLocaleString()})
										</span>
									)}
								</div>
							</div>
							<div className="border-l pl-4">
								<span className="text-muted-foreground block text-[11px]">Net Bill Value:</span>
								<strong className="font-mono font-black text-rose-600 dark:text-rose-400 text-base">
									Rs. {totalBillAmount.toLocaleString()}
								</strong>
							</div>
						</div>

						<div className="flex items-center gap-2">
							<Button
								type="button"
								variant="ghost"
								size="sm"
								onClick={() => {
									setRows([]);
									setFileName(null);
								}}
								className="text-xs cursor-pointer text-muted-foreground hover:text-rose-600"
							>
								Clear Table
							</Button>
							<Button
								type="button"
								size="sm"
								disabled={isSubmitting || rows.length === 0}
								onClick={handleImportToDatabase}
								className="text-xs font-bold gap-2 cursor-pointer bg-primary text-primary-foreground shadow-sm h-9 px-4"
							>
								{isSubmitting ? (
									<Loader2 className="size-4 animate-spin" />
								) : (
									<CheckCircle2 className="size-4" />
								)}
								Apply & Import into Inventory
							</Button>
						</div>
					</div>
				</div>
			)}
		</div>
	);
}
