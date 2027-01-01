"use client";
import { purchasePaymentIssue } from "@/lib/payment-checks";
import { submitOnce } from "@/lib/api/submit-once";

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
	AlertTriangle,
	Lock,
	Search,
	X,
} from "lucide-react";
import { toast } from "sonner";
import type { ExcelImportRow } from "./types";
import type { VendorProfile } from "@/components/Vendors/types";
import type { ProductItem } from "@/components/Products/types";
import { BRANCHES, type BranchId } from "@/components/Counter/types";
import { fetchBankAccounts, type BankAccountItem } from "@/lib/api/bank-accounts/bank-accounts-api";
import type { ParsedBillResult } from "@/lib/purchases/bill-parser";

interface ExcelPurchaseImportProps {
	vendors: VendorProfile[];
	productsList?: ProductItem[];
	onSuccess: () => void;
}

// Words that appear on almost every spare-part line, so they must not decide a match
// (otherwise "Clutch Plate" would happily match "Pressure Plate").
const MATCH_STOP_WORDS = new Set([
	"crown",
	"set",
	"kit",
	"pcs",
	"pc",
	"with",
	"for",
	"and",
	"the",
	"of",
	"new",
	"honda",
	"yamaha",
	"suzuki",
	"tvs",
	"universal",
	"uni",
	"type",
	"model",
	"auto",
	"parts",
	"spare",
	"genuine",
	"oem",
	"no",
	"crlf",
]);

function normalizePartName(value: string): string {
	return value
		.toLowerCase()
		.replace(/[^a-z0-9]+/g, " ")
		.trim();
}

/**
 * Vendor bills are often bilingual: the English part name on the first line and an
 * Urdu translation below it (sometimes just "-"). Keep the English part so the
 * product column stays readable and matches the catalog.
 */
function cleanBillName(value: string): string {
	const lines = (value || "")
		.split(/\r?\n/)
		.map((l) => l.trim())
		.filter((l) => l && l !== "-");
	if (lines.length === 0) return "";
	const withLatin = lines.filter((l) => /[A-Za-z]{2,}/.test(l));
	const best = withLatin.length > 0 ? withLatin[0] : lines[0];
	return best.replace(/\s+/g, " ").trim();
}

function significantTokens(value: string): string[] {
	return normalizePartName(value)
		.split(" ")
		.filter((t) => t.length >= 2 && !MATCH_STOP_WORDS.has(t));
}

/**
 * Match a bill line to a catalog product.
 *
 * Only exact SKU / exact name, or a *full* token containment in one direction is accepted.
 * This stops two different parts (e.g. clutch plate vs pressure plate) from silently
 * being linked to the same catalog product - which used to overwrite one cost price with
 * the other item's rate.
 */
function matchCatalogProduct(
	item: { productName: string; sku?: string; bikeModel?: string },
	catalog: ProductItem[]
): ProductItem | undefined {
	if (!catalog || catalog.length === 0) return undefined;
	const skuClean = (item.sku || "").trim().toLowerCase();
	if (skuClean) {
		const bySku = catalog.find((p) => p.sku.toLowerCase() === skuClean);
		if (bySku) return bySku;
	}

	const nameClean = normalizePartName(item.productName || "");
	if (!nameClean) return undefined;

	const exactName = catalog.find((p) => normalizePartName(p.name) === nameClean);
	if (exactName) return exactName;

	const itemTokens = significantTokens(item.productName || "");
	if (itemTokens.length === 0) return undefined;

	let bestMatch: ProductItem | undefined;
	let bestScore = 0;

	for (const p of catalog) {
		const productTokens = significantTokens(`${p.name} ${p.bikeModel || ""}`);
		if (productTokens.length === 0) continue;

		const everyItemWordOnProduct = itemTokens.every((t) => productTokens.includes(t));
		const everyProductWordOnBill =
			productTokens.length >= 2 && productTokens.every((t) => itemTokens.includes(t));

		if (!everyItemWordOnProduct && !everyProductWordOnBill) continue;

		const score = itemTokens.filter((t) => productTokens.includes(t)).length;
		if (score > bestScore) {
			bestScore = score;
			bestMatch = p;
		}
	}

	return bestScore > 0 ? bestMatch : undefined;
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
	const [paymentMode, setPaymentMode] = useState<"Cash" | "Online / Bank">("Cash");
	const [bankAccounts, setBankAccounts] = useState<BankAccountItem[]>([]);
	const [bankAccountId, setBankAccountId] = useState<string>("");
	const [discountMode, setDiscountMode] = useState<"percent" | "fixed">("percent");
	const [discountInput, setDiscountInput] = useState<string>("0");
	const [remarks, setRemarks] = useState<string>("");
	const [billTotals, setBillTotals] = useState<{ gross?: number; discount?: number; net?: number }>({});
	const [editingPickerRowId, setEditingPickerRowId] = useState<string | null>(null);
	const [pickerSearch, setPickerSearch] = useState<string>("");
	const [pickerResults, setPickerResults] = useState<ProductItem[] | null>(null);
	const [isSearchingPicker, setIsSearchingPicker] = useState<boolean>(false);

	useEffect(() => {
		const todayPkt = new Date(Date.now() + 5 * 60 * 60 * 1000).toISOString().split("T")[0];
		setPurchaseDate(todayPkt);
		fetchBankAccounts(true)
			.then((res) => {
				if (res.success && Array.isArray(res.data)) {
					setBankAccounts(res.data);
				}
			})
			.catch(() => {});
	}, []);

	useEffect(() => {
		if (propProducts && propProducts.length > 0) {
			setCatalogProducts(propProducts);
		} else {
			fetch("/api/products?all=true")
				.then((r) => r.json())
				.then((d) => {
					const list = d.data || d.products;
					if (Array.isArray(list)) setCatalogProducts(list);
				})
				.catch((err) => console.error("Failed to fetch catalog products:", err));
		}
		// Trade schemes are always needed for the Net Scheme button, even when the
		// catalog itself was passed in as a prop.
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
						// Only live schemes may change a bill rate
						if (s.productId && s.status === "Active" && !map.has(s.productId)) {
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

		// Prefer the discount amount the bill actually prints: bills round it to the
		// rupee, so re-deriving from a % would leave the net a few paisa off.
		if (parsed.discountAmount && parsed.discountAmount > 0) {
			setDiscountMode("fixed");
			setDiscountInput(String(parsed.discountAmount));
		} else if (parsed.discountPercent && parsed.discountPercent > 0) {
			setDiscountMode("percent");
			setDiscountInput(String(parsed.discountPercent));
		} else {
			setDiscountMode("percent");
			setDiscountInput("0");
		}

		setBillTotals({
			gross: parsed.grossTotal,
			discount: parsed.discountAmount,
			net: parsed.netTotal,
		});

		const usedProductIds = new Set<string>();

		const mapped: ExcelImportRow[] = parsed.items.map((item, idx) => {
			const matched = matchCatalogProduct(item, catalogProducts);

			// A catalog product may only be filled by one bill line. If a product would be
			// used twice (same part billed on two lines), leave the later line unlinked so
			// the admin links it explicitly instead of silently merging two costs together.
			const alreadyUsed = matched ? usedProductIds.has(matched.id) : false;
			if (matched && !alreadyUsed) usedProductIds.add(matched.id);
			const linkedProduct = alreadyUsed ? undefined : matched;

			return {
				id: `row-${idx}-${Date.now()}`,
				productId: linkedProduct?.id,
				productName: linkedProduct?.name || cleanBillName(item.productName),
				sku: linkedProduct?.sku || item.sku || `SKU-${idx + 101}`,
				bikeModel: linkedProduct?.bikeModel || item.bikeModel || "Universal",
				listPrice: item.listPrice,
				discountPercent: item.discountPercent || 0,
				purchaseRate: item.purchaseRate,
				quantity: item.quantity,
				freeQuantity: item.freeQuantity,
				isNetScheme: false,
				isFixedRate: Boolean(linkedProduct?.isFixedRate),
				schemeNote: item.freeQuantity > 0 ? `+${item.freeQuantity} Free` : undefined,
				lineTotal: item.lineTotal,
				needsReview: item.needsReview || !linkedProduct,
			};
		});

		setBankAccountId("");
		setPaidAmount(0);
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
					const normalRate = Number((lp * (1 - dp / 100)).toFixed(2));

					if (updated.isNetScheme) {
						// Keep the bonus pack intact: the net rate follows the new list rate
						const paid = Math.max(1, Number(updated.savedQuantity ?? updated.quantity) || 1);
						const free = Math.max(0, Number(updated.savedFreeQuantity ?? 0));
						const units = paid + free;
						updated.purchaseRate = Number(((normalRate * paid) / units).toFixed(2));
						updated.quantity = units;
					} else {
						updated.purchaseRate = normalRate;
					}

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
							isFixedRate: Boolean(matched.isFixedRate),
							needsReview: r.quantity <= 0 || r.purchaseRate < 0,
						}
					: r
			)
		);
		setEditingPickerRowId(null);
		setPickerSearch("");
		setPickerResults(null);
	};

	const handleClearCatalogProduct = (rowId: string) => {
		setRows((prev) =>
			prev.map((r) =>
				r.id === rowId
					? {
							...r,
							productId: undefined,
							needsReview: true,
						}
					: r
			)
		);
		setEditingPickerRowId(rowId);
		setPickerSearch("");
		setPickerResults(null);
	};

	const handleRunPickerSearch = async (queryText: string) => {
		const trimmed = queryText.trim();
		if (!trimmed) {
			setPickerResults(null);
			return;
		}
		setIsSearchingPicker(true);
		try {
			const res = await fetch(`/api/products?search=${encodeURIComponent(trimmed)}&limit=25`);
			const json = await res.json();
			if (res.ok && json.success && Array.isArray(json.data)) {
				setPickerResults(json.data);
				return;
			}
		} catch {
			// Fallback to local catalogProducts below
		} finally {
			setIsSearchingPicker(false);
		}
		const tokens = trimmed.toLowerCase().split(/\s+/).filter(Boolean);
		setPickerResults(
			catalogProducts
				.filter((p) => {
					const hay = `${p.name} ${p.sku} ${p.bikeModel}`.toLowerCase();
					return tokens.every((t) => hay.includes(t));
				})
				.slice(0, 25)
		);
	};

	type NetSchemeTarget =
		| { ok: true; rate: number; units: number; money: number; note: string }
		| { ok: false; reason: string };

	/**
	 * Work out a correct net-scheme rate for one row.
	 *
	 * Rule: the money on the line must never change when a bonus is converted.
	 *   net rate = line money / (paid qty + free qty)
	 * so 100 pcs @ Rs. 112 + 1 free  ->  101 pcs @ Rs. 110.89 (same Rs. 11,200).
	 * The net rate is never allowed to go above the list rate.
	 */
	const computeNetScheme = (r: ExcelImportRow): NetSchemeTarget => {
		const paidQty = Math.max(0, Math.floor(Number(r.quantity) || 0));
		const money = Number((Number(r.purchaseRate || 0) * paidQty).toFixed(2));
		if (paidQty <= 0 || money <= 0) {
			return { ok: false, reason: "Quantity or rate is missing." };
		}

		// 1. Free / FOC quantity is already on the bill -> spread it over the units
		const freeQty = Math.max(0, Math.floor(Number(r.freeQuantity) || 0));
		if (freeQty > 0) {
			const units = paidQty + freeQty;
			const rate = Number((money / units).toFixed(2));
			return { ok: true, rate, units, money, note: `Net Scheme (${paidQty}+${freeQty})` };
		}

		// 2. No free quantity -> use the trade scheme linked to the catalog product
		const scheme = r.productId ? tradeSchemesMap.get(r.productId) : undefined;
		if (!scheme) {
			return {
				ok: false,
				reason: "No free quantity on the bill and no trade scheme linked to this item.",
			};
		}

		const listRate = Number(r.listPrice ?? r.purchaseRate ?? 0);

		if (scheme.schemeType === "net_rate" && scheme.netSchemeRate > 0) {
			if (listRate > 0 && scheme.netSchemeRate >= listRate) {
				return {
					ok: false,
					reason: `Saved net rate Rs. ${scheme.netSchemeRate} is not lower than the list rate Rs. ${listRate}.`,
				};
			}
			const rate = Number(scheme.netSchemeRate.toFixed(2));
			return {
				ok: true,
				rate,
				units: paidQty,
				money: Number((rate * paidQty).toFixed(2)),
				note: "Catalog Net Rate",
			};
		}

		if (scheme.schemeType === "buy_x_get_y" && scheme.buyQuantity > 0 && scheme.freeQuantity > 0) {
			const bundles = Math.floor(paidQty / scheme.buyQuantity);
			if (bundles <= 0) {
				return {
					ok: false,
					reason: `Quantity is less than the scheme pack (buy ${scheme.buyQuantity} get ${scheme.freeQuantity}).`,
				};
			}
			const bonusUnits = bundles * scheme.freeQuantity;
			const units = paidQty + bonusUnits;
			const rate = Number((money / units).toFixed(2));
			return {
				ok: true,
				rate,
				units,
				money,
				note: `Net Scheme (${paidQty}+${bonusUnits})`,
			};
		}

		return { ok: false, reason: "This trade scheme cannot be applied to the bill." };
	};

	const applyNetScheme = (
		r: ExcelImportRow,
		target: Extract<NetSchemeTarget, { ok: true }>
	): ExcelImportRow => ({
		...r,
		isNetScheme: true,
		savedPurchaseRate: r.purchaseRate,
		savedQuantity: r.quantity,
		savedFreeQuantity: r.freeQuantity || 0,
		purchaseRate: target.rate,
		quantity: target.units,
		freeQuantity: 0,
		lineTotal: target.money,
		schemeNote: target.note,
	});

	const restoreNetScheme = (r: ExcelImportRow): ExcelImportRow => {
		if (!r.isNetScheme) return r;
		const rate = r.savedPurchaseRate ?? r.purchaseRate;
		const qty = r.savedQuantity ?? r.quantity;
		const free = r.savedFreeQuantity ?? 0;
		return {
			...r,
			isNetScheme: false,
			purchaseRate: rate,
			quantity: qty,
			freeQuantity: free,
			lineTotal: Number((rate * qty).toFixed(2)),
			schemeNote: free > 0 ? `+${free} Free` : undefined,
		};
	};

	const toggleNetScheme = (id: string) => {
		const row = rows.find((r) => r.id === id);
		if (!row) return;

		let nextRow: ExcelImportRow;
		if (row.isNetScheme) {
			nextRow = restoreNetScheme(row);
		} else {
			const target = computeNetScheme(row);
			if (!target.ok) {
				toast.error(`${row.productName}: ${target.reason}`);
				return;
			}
			nextRow = applyNetScheme(row, target);
		}

		setDraftInputs((prev) => {
			const copy = { ...prev };
			delete copy[`${id}:purchaseRate`];
			delete copy[`${id}:listPrice`];
			return copy;
		});
		setRows((prev) => prev.map((r) => (r.id === id ? nextRow : r)));
	};

	const netSchemeCount = rows.filter((r) => r.isNetScheme).length;
	const allNetScheme = rows.length > 0 && rows.every((r) => r.isNetScheme);

	const toggleAllNetScheme = () => {
		if (allNetScheme) {
			setDraftInputs({});
			setRows((prev) => prev.map(restoreNetScheme));
			toast.success("Net scheme reset on all items");
			return;
		}

		const skipped: string[] = [];
		const nextRows = rows.map((r) => {
			if (r.isNetScheme) return r;
			const target = computeNetScheme(r);
			if (!target.ok) {
				skipped.push(r.productName);
				return r;
			}
			return applyNetScheme(r, target);
		});

		setDraftInputs({});
		setRows(nextRows);

		const appliedCount = nextRows.filter((r) => r.isNetScheme).length;
		if (skipped.length > 0) {
			toast.warning(
				`${appliedCount} item(s) set to net scheme. ${skipped.length} skipped: ${skipped
					.slice(0, 3)
					.join(", ")}${skipped.length > 3 ? " and more" : ""}`
			);
		} else {
			toast.success(`Total net scheme applied to ${appliedCount} item(s)`);
		}
	};

	const removeRow = (id: string) => {
		setRows((prev) => prev.filter((r) => r.id !== id));
	};

	const toggleRowFixedRate = (id: string) => {
		setRows((prev) => prev.map((r) => (r.id === id ? { ...r, isFixedRate: !r.isFixedRate } : r)));
	};

	// Totals
	const totalBilledQty = rows.reduce((sum, r) => sum + r.quantity, 0);
	const totalFreeQty = rows.reduce((sum, r) => sum + r.freeQuantity, 0);
	const totalDeliveredQty = totalBilledQty + totalFreeQty;
	const grossSubtotal = Number(rows.reduce((sum, r) => sum + r.lineTotal, 0).toFixed(2));
	const discountableSubtotal = Number(
		rows.reduce((sum, r) => (r.isFixedRate ? sum : sum + r.lineTotal), 0).toFixed(2)
	);
	const rawDiscountVal = parseFloat(discountInput.replace(/[^0-9.]/g, "")) || 0;
	const discountValue =
		discountMode === "percent"
			? Math.min(discountableSubtotal, Number(((discountableSubtotal * Math.max(0, rawDiscountVal)) / 100).toFixed(2)))
			: Math.min(grossSubtotal, Math.max(0, rawDiscountVal));
	const totalBillAmount = Math.max(0, Number((grossSubtotal - discountValue).toFixed(2)));

	const fileNetTotal =
		billTotals.net && billTotals.net > 0 ? Number(billTotals.net.toFixed(2)) : undefined;
	const billTotalMismatch =
		fileNetTotal !== undefined && Math.abs(totalBillAmount - fileNetTotal) > 1;

	const applyBillDiscountFromFile = () => {
		if (fileNetTotal === undefined) return;
		const flat = Number((grossSubtotal - fileNetTotal).toFixed(2));
		if (flat < 0 || flat > grossSubtotal) {
			toast.error("Cannot match the bill total with the current line items.");
			return;
		}
		setDiscountMode("fixed");
		setDiscountInput(String(flat));
		toast.success(`Bill discount set to Rs. ${flat.toLocaleString()} to match the file total.`);
	};

	const paymentIssue = purchasePaymentIssue(paidAmount, totalBillAmount,
		paidAmount > 0 ? paymentMode : "Cash",
		paidAmount > 0 && paymentMode === "Online / Bank"
			? bankAccounts.find(b => b.id === bankAccountId && b.isActive)?.id : null);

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
		const unlinkedRow = rows.find((r) => !r.productId);
		if (unlinkedRow) {
			const msg = `Item "${unlinkedRow.productName}" is not linked to a catalog product. Please link or remove all unlinked rows before importing.`;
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
		if (isSubmitting || isParsing) return;
		if (paymentIssue) {
			setErrorMessage(paymentIssue);
			toast.error(paymentIssue);
			return;
		}

		setIsSubmitting(true);
		setErrorMessage(null);
		const vendor = vendors.find((v) => v.id === selectedVendorId);
		const finalInv = invoiceNumber || `BILL-${Date.now().toString().slice(-5)}`;

		try {
			const res = await submitOnce("/api/purchases", {
				method: "POST",
				headers: { "Content-Type": "application/json" },
				body: JSON.stringify({
					vendorId: selectedVendorId,
					vendorName: vendor?.name || "Vendor Supplier",
					invoiceNumber: finalInv,
					purchaseDate: purchaseDate || undefined,
					branchId: targetBranchId,
					paidAmount: paidAmount || 0,
					paymentMode: paidAmount > 0 ? paymentMode : "Cash",
					bankAccountId: paidAmount > 0 && paymentMode === "Online / Bank" ? bankAccountId || null : null,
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
						isFixedRate: Boolean(r.isFixedRate),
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
			const serverTotal = Number(data.purchase?.totalAmount ?? totalBillAmount);
			const serverPaid = Number(data.purchase?.paidAmount ?? (paidAmount || 0));
			const serverDue = Number(data.purchase?.balanceDue ?? Math.max(0, serverTotal - serverPaid));
			setSavedSummary({
				invoiceNumber: data.purchase?.invoiceNumber || finalInv,
				vendorName: vendor?.name || "Vendor",
				vendorPhone: vendor?.phone,
				purchaseDate: purchaseDate || new Date().toISOString().split("T")[0],
				netTotal: serverTotal,
				paidAmount: serverPaid,
				balanceDue: serverDue,
				totalUnits: totalDeliveredQty,
			});
			setBankAccountId("");
			setPaidAmount(0);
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
									window.open(`https://wa.me/${waPhone}?text=${encodeURIComponent(msg)}`, "_blank", "noopener,noreferrer");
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
								Amount Paid to Vendor (PKR)
							</label>
							<Input
								type="number"
								min="0" step="0.01"
								inputMode="decimal"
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
						{paidAmount > 0 && (
							<>
								<div className="space-y-1.5">
									<label className="text-xs font-semibold text-foreground">
										Payment Mode
									</label>
									<select
										value={paymentMode}
										onChange={(e) => {
											setBankAccountId("");
											setPaymentMode(e.target.value as "Cash" | "Online / Bank");
										}}
										className="w-full h-9 px-2 rounded-lg border text-xs bg-background focus:outline-none focus:ring-1 focus:ring-primary"
									>
										<option value="Cash">Cash</option>
										<option value="Online / Bank">Online / Bank</option>
									</select>
								</div>
								{paymentMode === "Online / Bank" && (
									<div className="space-y-1.5">
										<label className="text-xs font-semibold text-foreground">
											Bank Account *
										</label>
										<select
											value={bankAccountId}
											onChange={(e) => setBankAccountId(e.target.value)}
											className="w-full h-9 px-2 rounded-lg border text-xs bg-background focus:outline-none focus:ring-1 focus:ring-primary"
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
							</>
						)}
					</div>

					{/* Live Parsed Preview Table */}
					<div>
						<div className="flex flex-wrap items-center justify-between gap-2 pb-2">
							<div className="min-w-0">
								<h4 className="text-xs font-bold text-foreground">
									Parsed Bill Items ({rows.length} lines)
								</h4>
								<span className="text-[11px] text-muted-foreground">
									Verify catalog match, rates, and quantities before saving
								</span>
							</div>
							<div className="flex items-center gap-2">
								{netSchemeCount > 0 && (
									<span className="text-[11px] font-semibold text-amber-600 dark:text-amber-400 whitespace-nowrap">
										{netSchemeCount} on net scheme
									</span>
								)}
								<Button
									type="button"
									size="sm"
									variant={allNetScheme ? "default" : "outline"}
									onClick={toggleAllNetScheme}
									title="Apply / reset net scheme on every item at once"
									className="h-8 px-3 text-[11px] font-bold gap-1.5 cursor-pointer"
								>
									<Zap
										className={`size-3.5 ${allNetScheme ? "fill-current" : ""}`}
									/>
									{allNetScheme ? "Reset Net Scheme (All)" : "Total Net Scheme (All Items)"}
								</Button>
							</div>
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
												<div className="flex items-center gap-1.5 flex-wrap">
													<span className="text-[10px] font-mono text-muted-foreground">
														{row.sku} • {row.bikeModel}
													</span>
													{row.schemeNote && (
														<span className="text-[10px] font-semibold text-amber-700 dark:text-amber-300 bg-amber-500/10 border border-amber-500/30 rounded px-1">
															{row.schemeNote}
														</span>
													)}
													<button
														type="button"
														onClick={() => toggleRowFixedRate(row.id)}
														className={`text-[9.5px] font-bold px-2 py-0.5 rounded-full border transition-colors cursor-pointer inline-flex items-center gap-1 ${
															row.isFixedRate
																? "bg-amber-600 text-white border-amber-700 shadow-2xs"
																: "bg-muted/40 hover:bg-muted text-muted-foreground border-border hover:border-amber-400"
														}`}
														title={
															row.isFixedRate
																? "Fixed Rate ON — Overall bill % discount will NOT apply to this item."
																: "Click to mark Fixed Rate (exempt from overall bill % discount)"
														}
													>
														<Lock className="size-2.5" />
														<span>{row.isFixedRate ? "Fixed (No Disc)" : "Fixed"}</span>
													</button>
													{row.productId && (
														<div className="inline-flex items-center gap-1">
															<button
																type="button"
																onClick={() => {
																	if (editingPickerRowId === row.id) {
																		setEditingPickerRowId(null);
																		setPickerSearch("");
																		setPickerResults(null);
																	} else {
																		setEditingPickerRowId(row.id);
																		setPickerSearch("");
																		setPickerResults(null);
																	}
																}}
																className="text-[9.5px] font-semibold px-2 py-0.5 rounded-full border border-sky-500/40 bg-sky-500/10 text-sky-700 dark:text-sky-300 hover:bg-sky-500/20 cursor-pointer inline-flex items-center gap-1"
																title="Change linked catalog product"
															>
																<Search className="size-2.5" />
																<span>{editingPickerRowId === row.id ? "Close" : "Change"}</span>
															</button>
															<button
																type="button"
																onClick={() => handleClearCatalogProduct(row.id)}
																className="text-[9.5px] font-semibold px-1.5 py-0.5 rounded-full border border-rose-500/40 bg-rose-500/10 text-rose-700 dark:text-rose-300 hover:bg-rose-500/20 cursor-pointer inline-flex items-center"
																title="Unlink / remove wrong product match"
															>
																<X className="size-2.5" />
															</button>
														</div>
													)}
												</div>
												{(!row.productId || editingPickerRowId === row.id) && (
													<div className="mt-1.5 rounded-lg border border-amber-500/40 bg-amber-500/5 p-1.5 space-y-1">
														<div className="flex items-center gap-1">
															<div className="relative flex-1">
																<Search className="size-3 text-muted-foreground absolute left-2 top-1/2 -translate-y-1/2" />
																<Input
																	type="text"
																	value={editingPickerRowId === row.id ? pickerSearch : ""}
																	onFocus={() => {
																		if (editingPickerRowId !== row.id) {
																			setEditingPickerRowId(row.id);
																			setPickerSearch("");
																			setPickerResults(null);
																		}
																	}}
																	onChange={(e) => {
																		setEditingPickerRowId(row.id);
																		setPickerSearch(e.target.value);
																		if (!e.target.value.trim()) setPickerResults(null);
																	}}
																	onKeyDown={(e) => {
																		if (e.key === "Enter") {
																			e.preventDefault();
																			handleRunPickerSearch(
																				editingPickerRowId === row.id ? pickerSearch : ""
																			);
																		}
																	}}
																	placeholder="Type product name (e.g. brake shoe) and click Search..."
																	className="h-7 pl-6 text-[11px] bg-background"
																/>
															</div>
															<Button
																type="button"
																size="xs"
																disabled={
																	isSearchingPicker ||
																	!(editingPickerRowId === row.id ? pickerSearch.trim() : "")
																}
																onClick={() =>
																	handleRunPickerSearch(
																		editingPickerRowId === row.id ? pickerSearch : ""
																	)
																}
																className="h-7 px-2.5 text-[10px] font-bold gap-1 cursor-pointer"
															>
																{isSearchingPicker && editingPickerRowId === row.id ? (
																	<Loader2 className="size-3 animate-spin" />
																) : (
																	<Search className="size-3" />
																)}
																Search
															</Button>
															{row.productId && (
																<button
																	type="button"
																	onClick={() => {
																		setEditingPickerRowId(null);
																		setPickerSearch("");
																		setPickerResults(null);
																	}}
																	className="h-7 px-2 text-[10px] font-semibold rounded border bg-background hover:bg-muted cursor-pointer"
																>
																	Cancel
																</button>
															)}
														</div>
														{editingPickerRowId === row.id && pickerResults !== null && (
															<div className="max-h-44 overflow-y-auto rounded border bg-background divide-y">
																{pickerResults.length === 0 ? (
																	<div className="px-2.5 py-2 text-[10px] text-muted-foreground">
																		No matching catalog items found.
																	</div>
																) : (
																	pickerResults.map((p) => (
																		<button
																			key={p.id}
																			type="button"
																			onClick={() => handleAssignCatalogProduct(row.id, p.id)}
																			className="w-full px-2.5 py-1.5 text-left text-[11px] hover:bg-primary/10 flex items-center justify-between gap-2 cursor-pointer"
																		>
																			<div className="min-w-0">
																				<div className="font-semibold text-foreground truncate">{p.name}</div>
																				<div className="text-[10px] font-mono text-muted-foreground">
																					{p.sku} • {p.bikeModel}
																				</div>
																			</div>
																			<span className="text-[10px] font-mono font-bold text-primary shrink-0">
																				Cost: Rs. {Number(p.costPrice || 0).toLocaleString()}
																			</span>
																		</button>
																	))
																)}
															</div>
														)}
													</div>
												)}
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
					{billTotalMismatch && (
						<div className="mb-3 rounded-xl border border-amber-500/40 bg-amber-500/10 p-3 flex flex-col sm:flex-row sm:items-center justify-between gap-2 text-[11px] text-amber-800 dark:text-amber-300">
							<div className="flex items-start gap-2">
								<AlertTriangle className="size-4 shrink-0 text-amber-600 mt-0.5" />
								<span>
									<strong className="font-bold">
										Net bill does not match the uploaded file.
									</strong>{" "}
									File says{" "}
									<strong className="font-mono">
										Rs. {fileNetTotal?.toLocaleString()}
									</strong>{" "}
									— current settings give{" "}
									<strong className="font-mono">
										Rs. {totalBillAmount.toLocaleString()}
									</strong>{" "}
									(difference{" "}
									<strong className="font-mono">
										Rs. {(totalBillAmount - (fileNetTotal ?? 0)).toLocaleString()}
									</strong>
									).
								</span>
							</div>
							<Button
								type="button"
								size="xs"
								variant="outline"
								onClick={applyBillDiscountFromFile}
								className="h-7 shrink-0 text-[11px] font-bold cursor-pointer"
							>
								Use Bill Discount
							</Button>
						</div>
					)}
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
									setBankAccountId("");
									setPaidAmount(0);
									setRows([]);
									setFileName(null);
									setBillTotals({});
								}}
								className="text-xs cursor-pointer text-muted-foreground hover:text-rose-600"
							>
								Clear Table
							</Button>
							{paymentIssue && <p role="status" className="text-xs text-amber-700">{paymentIssue}</p>}
							<Button
								type="button"
								size="sm"
								disabled={isSubmitting || isParsing || !selectedVendorId || rows.length === 0 || !!paymentIssue}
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
