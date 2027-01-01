"use client";
import { correctionFetch } from "@/lib/api/correction";
import { useQueryClient } from "@tanstack/react-query";
import { submitOnce } from "@/lib/api/submit-once";

import React, { useState, useEffect, useMemo, useCallback, useRef } from "react";
import { BRANCH_LABEL, BRAND_NAME_UPPER, BRAND_NAME_WITH_BRANCH, resolveBranchLabel } from "@/lib/branch-config";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Badge } from "@/components/ui/badge";
import {
	RotateCcw,
	Search,
	Plus,
	Trash2,
	Loader2,
	Printer,
	MessageCircle,
	Calendar as CalendarIcon,
	FileText,
	RefreshCw,
	ShieldAlert,
	Zap,
	Lock,
	Pencil,
	FileDown,
} from "lucide-react";
import { downloadSaleReturnPdf } from "@/lib/bill-pdf";
import {
	Dialog,
	DialogContent,
	DialogHeader,
	DialogTitle,
	DialogDescription,
	DialogFooter,
} from "@/components/ui/dialog";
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
import { format } from "date-fns";
import { toast } from "sonner";
import { Calendar } from "@/components/ui/calendar";
import { Popover, PopoverContent, PopoverTrigger } from "@/components/ui/popover";
import { escapeHtml } from "@/lib/security/html-escape";
import { CustomerSearchSelect } from "@/components/Counter/customer-search-select";
import { calculateNetRate } from "@/components/Counter/counter-view";
import { ClaimManagementPanel } from "./claim-management-panel";
import { fetchBankAccounts, type BankAccountItem } from "@/lib/api/bank-accounts/bank-accounts-api";
import type { ProductItem } from "@/components/Products/types";
import type { CustomerProfile } from "@/components/Counter/types";

interface BranchOption {
	id: string;
	name: string;
	shortName: string;
	address?: string;
	phone?: string | null;
}

interface ReturnCartItem {
	productId: string;
	productName: string;
	sku: string;
	bikeModel: string;
	unitRate: number;
	standardRate: number;
	quantity: number;
	tradeScheme?: ProductItem["tradeScheme"];
	isNetScheme: boolean;
	isFixedRate: boolean;
}

interface SaleReturnRecord {
	id: string;
	returnNumber: string;
	orderId?: string | null;
	invoiceNumber?: string | null;
	customerId: string;
	customerName: string;
	branchId: string;
	branchName: string;
	returnType?: string;
	refundMode: string;
	courierCollectionStatus?: string;
	refundResponsibility?: string;
	courierAdjustmentAmount?: string;
	bankAccountId?: string | null;
	totalItems: number;
	totalQuantity: number;
	totalAmount: number;
	reason: string;
	createdByUserId: string;
	returnDate: string;
	items: {
		id: string;
		productId: string;
		productName: string;
		sku: string;
		bikeModel: string;
		unitRate: number;
		quantity: number;
		lineTotal: number;
	}[];
}

export function SaleReturnsView() {
	const queryClient = useQueryClient();
	const [customers, setCustomers] = useState<CustomerProfile[]>([]);
	const [products, setProducts] = useState<ProductItem[]>([]);
	const [returns, setReturns] = useState<SaleReturnRecord[]>([]);
	const [isLoading, setIsLoading] = useState(false);
	const [hasLoadedHistory, setHasLoadedHistory] = useState(false);
	const [historyPage, setHistoryPage] = useState(1);
	const [historyTotalPages, setHistoryTotalPages] = useState(1);
	const [historyTotalCount, setHistoryTotalCount] = useState(0);
	const HISTORY_PAGE_SIZE = 12;

	const getPaginationItems = (current: number, total: number): (number | "ellipsis")[] => {
		if (total <= 7) return Array.from({ length: total }, (_, i) => i + 1);
		if (current <= 4) return [1, 2, 3, 4, 5, "ellipsis", total];
		if (current >= total - 3) return [1, "ellipsis", total - 4, total - 3, total - 2, total - 1, total];
		return [1, "ellipsis", current - 1, current, current + 1, "ellipsis", total];
	};

	// Form state
	const [invoiceLookup, setInvoiceLookup] = useState("");
	const [isLookingUpInv, setIsLookingUpInv] = useState(false);
	const [isCod, setIsCod] = useState(false);
	const [courierAction, setCourierAction] = useState("");
	const [linkedOrderId, setLinkedOrderId] = useState<string | null>(null);
	const [linkedInvoiceNo, setLinkedInvoiceNo] = useState<string | null>(null);
	const [customerId, setCustomerId] = useState<string>("walkin");
	const branchId = "main";
	const [isStaffUser, setIsStaffUser] = useState(false);
	const [activeTab, setActiveTab] = useState<"returns" | "claims">("returns");
	const [pendingClaimsCount, setPendingClaimsCount] = useState<number>(0);
	const [returnType, setReturnType] = useState<"Normal Return" | "Claim">("Normal Return");
	const [deductReplacementStock, setDeductReplacementStock] = useState(false);
	const [refundMode, setRefundMode] = useState<
		"Ledger Credit" | "Cash Refund" | "Bank Refund" | "Stock Replacement"
	>("Cash Refund");
	const [bankAccounts, setBankAccounts] = useState<BankAccountItem[]>([]);
	const [selectedBankId, setSelectedBankId] = useState<string>("");
	const [returnDate, setReturnDate] = useState<string>("");
	const [isDatePickerOpen, setIsDatePickerOpen] = useState(false);
	const [reason, setReason] = useState<string>("");
	const [productSearch, setProductSearch] = useState<string>("");
	const [cart, setCart] = useState<ReturnCartItem[]>([]);
	const [discountType, setDiscountType] = useState<"percent" | "amount">("percent");
	const [discountInput, setDiscountInput] = useState<string>("");
	const [isSubmitting, setIsSubmitting] = useState(false);

	const productByIdRef = useRef<Map<string, ProductItem>>(new Map());
	useEffect(() => {
		productByIdRef.current = new Map(products.map((p) => [p.id, p]));
	}, [products]);

	// History search
	const [historySearch, setHistorySearch] = useState("");

	// Edit & Delete Dialog state
	const [editingReturn, setEditingReturn] = useState<SaleReturnRecord | null>(null);
	const [editCustomerId, setEditCustomerId] = useState("walkin");
	const [editReturnType, setEditReturnType] = useState<"Normal Return" | "Claim">("Normal Return");
	const [editDeductReplacementStock, setEditDeductReplacementStock] = useState(false);
	const [editRefundMode, setEditRefundMode] = useState<
		"Ledger Credit" | "Cash Refund" | "Bank Refund" | "Stock Replacement"
	>("Cash Refund");
	const [editBankAccountId, setEditBankAccountId] = useState("");
	const [editReturnDate, setEditReturnDate] = useState("");
	const [editReason, setEditReason] = useState("");
	const [editDiscountAmount, setEditDiscountAmount] = useState<string>("0");
	const [editItems, setEditItems] = useState<
		{ productId: string; productName: string; sku: string; bikeModel: string; unitRate: number; quantity: number }[]
	>([]);
	const [editProductSearch, setEditProductSearch] = useState("");
	const [isSavingEdit, setIsSavingEdit] = useState(false);

	const [deleteTarget, setDeleteTarget] = useState<SaleReturnRecord | null>(null);
	const [isDeletingReturn, setIsDeletingReturn] = useState(false);

	const selectedReturnDateObj = useMemo(() => {
		if (!returnDate) return undefined;
		const [y, m, d] = returnDate.split("-").map(Number);
		if (!y || !m || !d) return undefined;
		return new Date(y, m - 1, d);
	}, [returnDate]);

	const fetchReturns = useCallback(async (search = "", page = 1) => {
		setIsLoading(true);
		try {
			const params = new URLSearchParams();
			params.set("page", String(page));
			if (search.trim()) params.set("search", search.trim());
			const res = await fetch(`/api/sale-returns?${params.toString()}`);
			const json = await res.json();
			if (json.success && Array.isArray(json.data)) {
				setReturns(json.data);
				setHasLoadedHistory(true);
				if (json.pagination) {
					setHistoryPage(json.pagination.page || page);
					setHistoryTotalPages(json.pagination.totalPages || 1);
					setHistoryTotalCount(json.pagination.totalCount ?? json.data.length);
				} else {
					setHistoryTotalPages(1);
					setHistoryTotalCount(json.data.length);
				}
			}
		} catch {
			toast.error("Failed to load sale returns");
		} finally {
			setIsLoading(false);
		}
	}, []);

	const loadInvoiceIntoForm = useCallback(async (invOrId: string) => {
		const key = invOrId.trim().replace(/^#/, "");
		if (!key) return;
		setIsLookingUpInv(true);
		try {
			const res = await fetch(`/api/orders/${encodeURIComponent(key)}`);
			const json = await res.json();
			if (!res.ok || !json.success || !json.data) {
				toast.error(`Invoice "${key}" not found.`);
				return;
			}
			const ord = json.data;
			if (ord.status === "Cancelled") return toast.error("Cancelled invoices cannot be returned.");
			setDeductReplacementStock(false);
			setInvoiceLookup(ord.invoiceNumber || key);
			setIsCod(ord.paymentMethod === "COD / Courier");
			setSelectedBankId("");
			setCourierAction("");
			setLinkedOrderId(ord.id);
			setLinkedInvoiceNo(ord.invoiceNumber);
			if (ord.customerId && ord.customerId !== "walkin") {
				setCustomerId(ord.customerId);
				setRefundMode("Ledger Credit");
			} else {
				setCustomerId("walkin");
				setRefundMode("Cash Refund");
			}
			const invSubtotal = Number(ord.subtotalAmount ?? ord.totalAmount ?? 0);
			const invDiscount = Number(ord.discountAmount ?? 0);
			const invDiscountable = Array.isArray(ord.items)
				? ord.items.reduce(
						(s: number, it: { isFixedRate?: boolean; total?: number; rate?: number; quantity?: number }) =>
							it.isFixedRate ? s : s + Number(it.total ?? (Number(it.rate || 0) * Number(it.quantity || 0))),
						0
				  )
				: invSubtotal;
			const discBase = invDiscountable > 0 ? invDiscountable : invSubtotal;
			if (invDiscount > 0 && discBase > 0) {
				const rawPct = (invDiscount / discBase) * 100;
				const roundedPct = Number(rawPct.toFixed(2));
				const recomputedFromPct = Number(((discBase * roundedPct) / 100).toFixed(2));
				if (Math.abs(recomputedFromPct - invDiscount) <= 0.05) {
					setDiscountType("percent");
					setDiscountInput(String(roundedPct));
				} else {
					setDiscountType("amount");
					setDiscountInput(String(Number(invDiscount.toFixed(2))));
				}
			} else {
				setDiscountInput("");
			}
			if (Array.isArray(ord.items)) {
				let freeBonusLinesCount = 0;
				setCart(
					ord.items
						.filter((it: { productId?: string; isFreeBonus?: boolean }) => {
							if (!it.productId) return false;
							if (it.isFreeBonus) {
								freeBonusLinesCount += 1;
								return false;
							}
							return true;
						})
						.map(
							(it: {
								productId: string;
								name?: string;
								productName?: string;
								sku?: string;
								bikeModel?: string;
								rate?: number;
								unitRate?: number;
								quantity?: number;
								freeQuantity?: number;
								isFixedRate?: boolean;
							}) => {
								const catalogProd = productByIdRef.current.get(it.productId);
								const itemRate = Number(it.rate ?? it.unitRate ?? 0);
								const paidQty = Number(it.quantity ?? 1);
								const freeQty = Number(it.freeQuantity ?? 0);
								if (freeQty > 0) freeBonusLinesCount += 1;
								const effectiveRate =
									freeQty > 0 && paidQty > 0
										? Number(((itemRate * paidQty) / (paidQty + freeQty)).toFixed(2))
										: itemRate;
								const stdRate = Number(catalogProd?.price || itemRate);
								const scheme = catalogProd?.tradeScheme || null;
								const netRate = scheme ? calculateNetRate(stdRate, scheme) : stdRate;
								const isNet = Boolean(scheme && Math.abs(itemRate - netRate) < 0.05) || freeQty > 0;
								return {
									productId: it.productId,
									productName: it.name || it.productName || "Spare Part",
									sku: it.sku || "SKU",
									bikeModel: it.bikeModel || "Universal",
									unitRate: effectiveRate,
									standardRate: stdRate,
									quantity: paidQty + freeQty,
									tradeScheme: scheme,
									isNetScheme: isNet,
									isFixedRate: Boolean(it.isFixedRate ?? catalogProd?.isFixedRate),
								};
							}
						)
				);
				if (freeBonusLinesCount > 0) {
					toast.info(
						`Invoice includes ${freeBonusLinesCount} free/bonus item(s); unit rates were adjusted to effective net rate.`
					);
				}
			}
			toast.success(`Loaded Invoice #${ord.invoiceNumber} items into Sale Return`);
		} catch {
			toast.error("Failed to look up invoice.");
		} finally {
			setIsLookingUpInv(false);
		}
	}, []);

	useEffect(() => {
		let cancelled = false;
		Promise.all([
			fetch("/api/customers?all=true").then((r) => r.json()),
			fetch("/api/products?all=true").then((r) => r.json()),
			fetch("/api/auth/me").then((r) => r.json()),
		])
			.then(([cJson, pJson, meJson]) => {
				if (cancelled) return;
				const todayPkt = new Date(Date.now() + 5 * 60 * 60 * 1000).toISOString().split("T")[0];
				setReturnDate((prev) => prev || todayPkt);
				setIsStaffUser(meJson?.user?.userType === "staff");
				const custList = cJson.data || cJson.customers;
				if (Array.isArray(custList)) setCustomers(custList);
				const prodList = pJson.data || pJson.products;
				if (Array.isArray(prodList)) setProducts(prodList);
			})
			.catch((err) => console.error("Failed to load sale return metadata:", err));

		fetch("/api/claims?status=Pending")
			.then((r) => r.json())
			.then((cData) => {
				if (!cancelled && cData.success && cData.summary) {
					setPendingClaimsCount(Number(cData.summary.pendingCount || 0));
				}
			})
			.catch(() => {});

		fetchBankAccounts(true)
			.then((bRes) => {
				if (!cancelled && bRes.success && Array.isArray(bRes.data)) {
					setBankAccounts(bRes.data);
				}
			})
			.catch(() => {});

		if (typeof window !== "undefined") {
			const orderIdParam = new URLSearchParams(window.location.search).get("orderId");
			if (orderIdParam) {
				Promise.resolve().then(() => {
					if (!cancelled) loadInvoiceIntoForm(orderIdParam);
				});
			}
		}

		return () => {
			cancelled = true;
		};
	}, [loadInvoiceIntoForm]);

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

	const addProductToReturn = (p: ProductItem) => {
		setCart((prev) => {
			const existing = prev.find((c) => c.productId === p.id);
			if (existing) {
				const updated = { ...existing, quantity: existing.quantity + 1 };
				return [updated, ...prev.filter((c) => c.productId !== p.id)];
			}
			const stdRate = Number(p.price || 0);
			return [
				{
					productId: p.id,
					productName: p.name,
					sku: p.sku,
					bikeModel: p.bikeModel,
					unitRate: stdRate,
					standardRate: stdRate,
					quantity: 1,
					tradeScheme: p.tradeScheme || null,
					isNetScheme: false,
					isFixedRate: Boolean(p.isFixedRate),
				},
				...prev,
			];
		});
		setProductSearch("");
	};

	const eligibleSchemeCount = cart.filter((c) => Boolean(c.tradeScheme)).length;
	const allNetSchemeActive =
		eligibleSchemeCount > 0 && cart.filter((c) => Boolean(c.tradeScheme)).every((c) => c.isNetScheme);

	const toggleItemFixedRate = (prodId: string) => {
		setCart((prev) =>
			prev.map((item) =>
				item.productId === prodId ? { ...item, isFixedRate: !item.isFixedRate } : item
			)
		);
	};

	const toggleItemNetScheme = (prodId: string) => {
		setCart((prev) =>
			prev.map((item) => {
				if (item.productId !== prodId || !item.tradeScheme) return item;
				const nextActive = !item.isNetScheme;
				const nextRate = nextActive
					? calculateNetRate(item.standardRate, item.tradeScheme)
					: item.standardRate;
				return {
					...item,
					isNetScheme: nextActive,
					unitRate: nextRate,
				};
			})
		);
	};

	const toggleAllNetScheme = (enable: boolean) => {
		setCart((prev) =>
			prev.map((item) => {
				if (!item.tradeScheme) return item;
				const nextRate = enable
					? calculateNetRate(item.standardRate, item.tradeScheme)
					: item.standardRate;
				return {
					...item,
					isNetScheme: enable,
					unitRate: nextRate,
				};
			})
		);
		toast.success(
			enable
				? "Applied Net Scheme rate to all eligible return items"
				: "Reverted all return items to standard rate"
		);
	};

	const totalReturnQty = cart.reduce((s, c) => s + c.quantity, 0);
	const grossReturnAmount = Number(
		cart.reduce((s, c) => s + c.unitRate * c.quantity, 0).toFixed(2)
	);
	const discountableReturnAmount = Number(
		cart.reduce((s, c) => (c.isFixedRate ? s : s + c.unitRate * c.quantity), 0).toFixed(2)
	);
	const fixedReturnAmount = Number((grossReturnAmount - discountableReturnAmount).toFixed(2));
	const parsedDiscountVal = parseFloat(discountInput) || 0;
	const discountAmount = useMemo(() => {
		if (parsedDiscountVal <= 0 || grossReturnAmount <= 0) return 0;
		if (discountType === "percent") {
			return Math.min(
				discountableReturnAmount,
				Number(((discountableReturnAmount * parsedDiscountVal) / 100).toFixed(2))
			);
		}
		return Math.min(grossReturnAmount, Number(parsedDiscountVal.toFixed(2)));
	}, [parsedDiscountVal, discountType, grossReturnAmount, discountableReturnAmount]);
	const totalReturnAmount = Math.max(0, Number((grossReturnAmount - discountAmount).toFixed(2)));

	const openEditReturnDialog = (ret: SaleReturnRecord) => {
		setEditingReturn(ret);
		setEditCustomerId(ret.customerId || "walkin");
		setEditReturnType(ret.returnType === "Claim" ? "Claim" : "Normal Return");
		const wasReplacement =
			ret.returnType === "Claim" &&
			(ret.refundMode === "Stock Replacement" || /\[Replacement from Stock\]/i.test(ret.reason || ""));
		setEditDeductReplacementStock(wasReplacement);
		setEditRefundMode(
			ret.refundMode === "Stock Replacement"
				? "Stock Replacement"
				: ret.refundMode === "Ledger Credit"
				? "Ledger Credit"
				: ret.refundMode === "Bank Refund"
				? "Bank Refund"
				: "Cash Refund"
		);
		setEditBankAccountId(ret.bankAccountId || "");
		setEditReturnDate(ret.returnDate ? new Date(ret.returnDate).toISOString().split("T")[0] : "");
		const grossSum = ret.items.reduce((s, i) => s + Number(i.unitRate || 0) * Number(i.quantity || 0), 0);
		const inferredDisc = Math.max(0, Number((grossSum - Number(ret.totalAmount || 0)).toFixed(2)));
		setEditDiscountAmount(inferredDisc > 0 ? String(inferredDisc) : "0");
		setEditReason(
			(ret.reason || "")
				.replace(/\s*\[Disc:\s*-Rs\.[^\]]+\]/gi, "")
				.replace(/\s*\[Replacement from Stock\]/gi, "")
				.trim()
		);
		setEditItems(
			ret.items.map((it) => ({
				productId: it.productId,
				productName: it.productName,
				sku: it.sku,
				bikeModel: it.bikeModel,
				unitRate: Number(it.unitRate || 0),
				quantity: Number(it.quantity || 1),
			}))
		);
		setEditProductSearch("");
	};

	const editMatchingProducts = useMemo(() => {
		const term = editProductSearch.trim().toLowerCase();
		if (!term) return [];
		return products
			.filter(
				(p) =>
					p.name.toLowerCase().includes(term) ||
					p.sku.toLowerCase().includes(term) ||
					p.bikeModel.toLowerCase().includes(term)
			)
			.slice(0, 8);
	}, [products, editProductSearch]);

	const missingEditBank = editRefundMode === "Bank Refund" && !bankAccounts.some(b => b.isActive && b.id === editBankAccountId);
	const handleSaveEditReturn = async (e: React.FormEvent) => {
		e.preventDefault();
		if (missingEditBank) return toast.error("Choose an active refund bank.");
		if (!editingReturn) return;
		if (editItems.length === 0) {
			toast.error("Sale return must have at least one item.");
			return;
		}
		if (editRefundMode === "Ledger Credit" && editCustomerId === "walkin") {
			toast.error("Walk-in returns must use Cash Refund, Bank Refund, or Stock Replacement.");
			return;
		}

		setIsSavingEdit(true);
		try {
			const payload = {
					customerId: editCustomerId,
					branchId,
					returnType: editReturnType,
					deductReplacementStock: editReturnType === "Claim" ? editDeductReplacementStock : false,
					refundMode: editRefundMode,
					bankAccountId: editRefundMode === "Bank Refund" ? editBankAccountId || null : null,
					returnDate: editReturnDate || undefined,
					reason: editReason,
					discountAmount: parseFloat(editDiscountAmount) || 0,
					items: editItems.map((it) => ({
						productId: it.productId,
						quantity: Math.max(1, Math.round(it.quantity || 1)),
						unitRate: Math.max(0, Number(it.unitRate || 0)),
					})),
			};
			const submit = (confirmedAmount?: number) => correctionFetch(`/api/sale-returns/${encodeURIComponent(editingReturn.id)}`, {
				method: "PATCH",
				headers: { "Content-Type": "application/json" },
				body: JSON.stringify({ ...payload, confirmedAmount }),
			});
			let res = await submit();
			let json = await res.json();
			if (!res.ok && typeof json.confirmedAmount === "number") {
				if (!window.confirm(json.error)) return;
				res = await submit(json.confirmedAmount);
				json = await res.json();
			}
			if (!res.ok || !json.success) {
				throw new Error(json.error || "Failed to update sale return");
			}
			toast.success(json.message || "Sale return updated!");
			setEditingReturn(null);
			await fetchReturns(historySearch);
			fetch("/api/claims?status=Pending")
				.then((r) => r.json())
				.then((cData) => {
					if (cData.success && cData.summary) {
						setPendingClaimsCount(Number(cData.summary.pendingCount || 0));
					}
				})
				.catch(() => {});
		} catch (err: unknown) {
			toast.error(err instanceof Error ? err.message : "Failed to update sale return");
		} finally {
			setIsSavingEdit(false);
		}
	};

	const handleConfirmDeleteReturn = async () => {
		if (!deleteTarget) return;
		setIsDeletingReturn(true);
		try {
			const res = await correctionFetch(`/api/sale-returns/${encodeURIComponent(deleteTarget.id)}`, {
				method: "DELETE",
			});
			const json = await res.json();
			if (!res.ok || !json.success) {
				throw new Error(json.error || "Failed to delete sale return");
			}
			toast.success(json.message || "Sale return deleted.");
			setDeleteTarget(null);
			await fetchReturns(historySearch);
			fetch("/api/claims?status=Pending")
				.then((r) => r.json())
				.then((cData) => {
					if (cData.success && cData.summary) {
						setPendingClaimsCount(Number(cData.summary.pendingCount || 0));
					}
				})
				.catch(() => {});
		} catch (err: unknown) {
			toast.error(err instanceof Error ? err.message : "Failed to delete sale return");
		} finally {
			setIsDeletingReturn(false);
		}
	};

	useEffect(() => {
		setSelectedBankId("");
	}, [linkedOrderId, customerId, refundMode, courierAction]);

	const missingBank = refundMode === "Bank Refund" && (!isCod || courierAction === "Shop refund")
		&& !bankAccounts.some(b => b.isActive && b.id === selectedBankId);
	const handleSubmitReturn = async (e: React.FormEvent) => {
		e.preventDefault();
		if (missingBank) return toast.error("Choose an active refund bank.");
		if (cart.length === 0) {
			toast.error("Please add at least one returned item.");
			return;
		}
		if (cart.some((c) => !c.quantity || c.quantity <= 0)) {
			toast.error("All returned item quantities must be greater than 0.");
			return;
		}
		const needsDecision = isCod && refundMode !== "Stock Replacement";
		if (needsDecision && !courierAction) return toast.error("Confirm what happened to the delivery payment.");
		const courierHandles = needsDecision && courierAction !== "Shop refund";
		if (needsDecision && !window.confirm((courierHandles ? courierAction + ". Reduce courier dues using the proportional fee." : "The buyer paid the courier. The shop will issue " + refundMode + ".") + " Posted courier returns cannot be edited or deleted. Continue?")) return;
		if (!courierHandles && refundMode === "Ledger Credit" && customerId === "walkin") {
			toast.error("Walk-in returns must use Cash Refund, Bank Refund, or Stock Replacement.");
			return;
		}

		if (invoiceLookup.trim().replace(/^#/, "") !== (linkedInvoiceNo || "")) {
			toast.error("Load the invoice before saving or clear the invoice field for an unlinked return.");
			return;
		}
		setIsSubmitting(true);
		try {
			const payload = {
					orderId: linkedOrderId,
					invoiceNumber: linkedInvoiceNo,
					customerId,
					branchId,
					returnType,
					deductReplacementStock: returnType === "Claim" ? deductReplacementStock : false,
					refundMode: courierHandles ? "Courier Return" : refundMode,
					courierAction: needsDecision ? courierAction : undefined,
					bankAccountId: !courierHandles && refundMode === "Bank Refund" ? selectedBankId || null : null,
					returnDate: returnDate || undefined,
					reason: reason || undefined,
					discountAmount,
					items: cart.map((c) => ({
						productId: c.productId,
						quantity: c.quantity,
						unitRate: c.unitRate,
					})),
			};
			const submit = (confirmedAmount?: number) => submitOnce("/api/sale-returns", {
				method: "POST",
				headers: { "Content-Type": "application/json" },
				body: JSON.stringify({ ...payload, confirmedAmount }),
			});
			let res = await submit();
			let json = await res.json();
			if (!res.ok && typeof json.confirmedAmount === "number") {
				if (!window.confirm(json.error)) return;
				res = await submit(json.confirmedAmount);
				json = await res.json();
			}
			if (!res.ok || !json.success) {
				throw new Error(json.error || "Failed to save sale return");
			}
			void queryClient.invalidateQueries({ queryKey: ["couriers"] });
			toast.success(json.message || "Sale return recorded!");
			const wasClaim = returnType === "Claim";
			setCart([]);
			setReason("");
			setDiscountInput("");
			setIsCod(false);
			setSelectedBankId("");
			setCourierAction("");
			setLinkedOrderId(null);
			setLinkedInvoiceNo(null);
			setInvoiceLookup("");
			setReturnType("Normal Return");
			setDeductReplacementStock(false);
			if (refundMode === "Stock Replacement") {
				setRefundMode(customerId !== "walkin" ? "Ledger Credit" : "Cash Refund");
			}
			if (wasClaim) {
				setPendingClaimsCount((prev) => prev + cart.length);
			}
			await fetchReturns(historySearch);
		} catch (err: unknown) {
			toast.error(err instanceof Error ? err.message : "Failed to save sale return");
		} finally {
			setIsSubmitting(false);
		}
	};

	const handlePrintReturnSlip = (ret: SaleReturnRecord) => {
		const win = window.open("", "_blank", "width=420,height=640");
		if (!win) return;
		const dateStr = new Date(ret.returnDate).toLocaleDateString("en-GB", {
			day: "2-digit",
			month: "short",
			year: "numeric",
		});
		const rowsHtml = ret.items
			.map(
				(it, idx) => `
      <tr>
        <td style="border:1px solid #000;padding:4px;text-align:center;">${idx + 1}</td>
        <td style="border:1px solid #000;padding:4px;">
          <strong>${escapeHtml(it.productName)}</strong><br/>
          <span style="font-size:10px;color:#444;">${escapeHtml(it.sku)} • Rs. ${it.unitRate.toLocaleString()}</span>
        </td>
        <td style="border:1px solid #000;padding:4px;text-align:center;font-weight:bold;">${it.quantity}</td>
        <td style="border:1px solid #000;padding:4px;text-align:right;font-weight:bold;">Rs. ${it.lineTotal.toLocaleString()}</td>
      </tr>`
			)
			.join("");

		win.document.write(`<!DOCTYPE html>
<html>
<head>
  <title>Sale Return ${escapeHtml(ret.returnNumber)}</title>
  <style>
    @page { size: 80mm auto; margin: 0mm; }
    * { box-sizing: border-box; }
    body { font-family: Arial, sans-serif; width: 68mm; max-width: 68mm; margin: 0; padding: 2mm 3mm 2mm 1.5mm; font-size: 11px; color: #000; }
    table { width: 100%; border-collapse: collapse; margin-top: 6px; }
    th { border: 1px solid #000; background: #eee; padding: 4px; font-size: 10px; }
  </style>
</head>
<body>
  <div style="text-align:center;border-bottom:1.5px solid #000;padding-bottom:4px;">
    <div style="font-size:15px;font-weight:900;">${escapeHtml(BRAND_NAME_UPPER)}</div>
    <div style="font-size:11px;font-weight:bold;">SALE RETURN CREDIT SLIP</div>
    ${BRANCH_LABEL ? `<div style="font-size:10px;color:#444;">${escapeHtml(BRANCH_LABEL)}</div>` : ""}
  </div>
  <div style="margin-top:6px;font-size:11px;line-height:1.4;">
    <div><strong>Return #:</strong> ${escapeHtml(ret.returnNumber)}</div>
    <div><strong>Date:</strong> ${escapeHtml(dateStr)}</div>
    <div><strong>Customer:</strong> ${escapeHtml(ret.customerName)}</div>
    ${ret.invoiceNumber ? `<div><strong>Orig. Inv #:</strong> ${escapeHtml(ret.invoiceNumber)}</div>` : ""}
    <div><strong>Branch:</strong> ${escapeHtml(resolveBranchLabel(ret.branchName))} • <strong>Mode:</strong> ${escapeHtml(ret.refundMode)}</div>
    ${ret.reason ? `<div><strong>Reason:</strong> ${escapeHtml(ret.reason)}</div>` : ""}
  </div>
  <table>
    <thead>
      <tr>
        <th style="width:22px;">#</th>
        <th style="text-align:left;">Item</th>
        <th style="width:32px;">Qty</th>
        <th style="text-align:right;width:62px;">Amount</th>
      </tr>
    </thead>
    <tbody>${rowsHtml}</tbody>
    <tfoot>
      <tr>
        <td colspan="2" style="border:1px solid #000;padding:4px;font-weight:bold;text-align:right;">Total Returned:</td>
        <td style="border:1px solid #000;padding:4px;font-weight:900;text-align:center;">${ret.totalQuantity}</td>
        <td style="border:1px solid #000;padding:4px;font-weight:900;text-align:right;">Rs. ${ret.totalAmount.toLocaleString()}</td>
      </tr>
    </tfoot>
  </table>
  <script>window.onload = () => { window.print(); };</script>
</body>
</html>`);
		win.document.close();
	};

	const sendWhatsAppReturn = (ret: SaleReturnRecord) => {
		const cust = customers.find((c) => c.id === ret.customerId);
		const rawPhone = (cust?.phone || "").replace(/[^0-9]/g, "");
		const waPhone = rawPhone.startsWith("0") ? `92${rawPhone.slice(1)}` : rawPhone;
		const msg =
			`Assalam-o-Alaikum ${ret.customerName},\n` +
			`Sale Return Confirmation — ${BRAND_NAME_WITH_BRANCH}:\n` +
			`• Return #: ${ret.returnNumber}\n` +
			`• Qty Returned: ${ret.totalQuantity} pcs\n` +
			`• Return Credit/Refund: Rs. ${ret.totalAmount.toLocaleString()} (${ret.refundMode})\n\n` +
			`JazakAllah!`;
		window.open(`https://wa.me/${waPhone}?text=${encodeURIComponent(msg)}`, "_blank", "noopener,noreferrer");
	};

	return (
		<div className="space-y-6 pb-16 rounded-2xl bg-purple-200/80 dark:bg-purple-950/50 border-2 border-purple-300 dark:border-purple-800 p-4 sm:p-5">
			{/* Header */}
			<div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4 border-b pb-4">
				<div>
					<div className="flex items-center gap-2">
						<RotateCcw className="size-6 text-primary" />
						<h1 className="font-heading font-black text-xl text-foreground">
							Sale Returns & Stock Restoration
						</h1>
					</div>
					<p className="text-xs text-muted-foreground mt-0.5">
						Process returned spare parts, add quantities back to shop stock, or log damaged items to Claim Pool
					</p>
				</div>
				<div className="flex flex-wrap items-center gap-2 self-start sm:self-auto">
					<div className="flex items-center p-1 bg-muted rounded-xl border">
						<button
							type="button"
							onClick={() => setActiveTab("returns")}
							className={`px-3 py-1.5 rounded-lg text-xs font-bold transition-all cursor-pointer ${
								activeTab === "returns"
									? "bg-background text-foreground shadow-2xs"
									: "text-muted-foreground hover:text-foreground"
							}`}
						>
							Sale Return &amp; History
						</button>
						<button
							type="button"
							onClick={() => setActiveTab("claims")}
							className={`px-3 py-1.5 rounded-lg text-xs font-bold transition-all flex items-center gap-1.5 cursor-pointer ${
								activeTab === "claims"
									? "bg-background text-foreground shadow-2xs"
									: "text-muted-foreground hover:text-foreground"
							}`}
						>
							<ShieldAlert className="size-3.5 text-amber-600" />
							Claim Management
							{pendingClaimsCount > 0 && (
								<Badge className="bg-amber-500 text-white text-[10px] px-1.5 py-0 h-4">
									{pendingClaimsCount}
								</Badge>
							)}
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
										onClick={() => fetchReturns(historySearch)}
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

			{activeTab === "claims" ? (
				<ClaimManagementPanel onPendingCountChange={setPendingClaimsCount} />
			) : (
			<>
			{/* POS-Style 2-Column Sale Return Workspace: Left Search+Cart (8 cols), Right Customer+Refund+Confirm (4 cols) */}
			<form onSubmit={handleSubmitReturn} className="grid grid-cols-1 lg:grid-cols-12 gap-5 items-start">
				{/* LEFT COLUMN: Invoice Lookup + Product Search + Return Cart */}
				<div className="lg:col-span-8 space-y-4 rounded-2xl border bg-card p-5 shadow-xs min-w-0">
					{/* Optional Invoice Lookup */}
					<div className="flex flex-col sm:flex-row sm:items-center gap-2 pb-4 border-b">
						<div className="flex items-center gap-2 flex-1 max-w-md">
							<FileText className="size-4 text-muted-foreground shrink-0" />
							<Input
								placeholder="Optional: Enter Invoice # (e.g. SA-12345) to load items..."
								value={invoiceLookup}
								onChange={(e) => setInvoiceLookup(e.target.value)}
								className="h-9 text-xs font-mono"
							/>
							<Button
								type="button"
								size="sm"
								variant="outline"
								disabled={isLookingUpInv || !invoiceLookup.trim()}
								onClick={() => loadInvoiceIntoForm(invoiceLookup)}
								className="h-9 text-xs font-semibold cursor-pointer shrink-0"
							>
								{isLookingUpInv ? <Loader2 className="size-3.5 animate-spin" /> : "Load Invoice"}
							</Button>
						</div>
						{linkedInvoiceNo && (
							<Badge variant="secondary" className="text-xs font-mono">
								Linked Invoice: #{linkedInvoiceNo}
							</Badge>
						)}
					</div>

					{/* Product Search */}
					<div className="relative">
						<Search className="size-4 absolute left-3 top-2.5 text-muted-foreground" />
						<Input
							placeholder="Search spare part by name, SKU, or bike model to add to return..."
							value={productSearch}
							onChange={(e) => setProductSearch(e.target.value)}
							className="pl-9 h-9 text-xs"
						/>
						{matchingProducts.length > 0 && (
							<div className="mt-1 rounded-xl border bg-popover shadow-md max-h-60 overflow-y-auto divide-y">
								{matchingProducts.map((p) => (
									<div
										key={p.id}
										onClick={() => addProductToReturn(p)}
										className="p-2.5 hover:bg-muted/50 flex items-center justify-between cursor-pointer text-xs"
									>
										<div>
											<span className="font-semibold text-foreground block">{p.name}</span>
											<span className="text-[11px] text-muted-foreground">
												{p.sku} • {p.bikeModel} • Rate: Rs. {p.price}
											</span>
										</div>
										<Button type="button" size="xs" className="h-6 text-[10px] gap-1">
											<Plus className="size-2.5" /> Add
										</Button>
									</div>
								))}
							</div>
						)}
					</div>

				{/* Return Cart Table */}
				{eligibleSchemeCount > 0 && (
					<div className="flex flex-wrap items-center justify-between gap-2 rounded-xl border bg-amber-500/5 border-amber-500/20 px-3 py-2">
						<span className="text-[11px] font-semibold text-amber-800 dark:text-amber-300 flex items-center gap-1.5">
							<Zap className="size-3.5 text-amber-600" />
							{eligibleSchemeCount} item(s) have an active Trade Scheme
						</span>
						<Button
							type="button"
							size="xs"
							variant={allNetSchemeActive ? "outline" : "default"}
							onClick={() => toggleAllNetScheme(!allNetSchemeActive)}
							className={`h-7 text-[11px] font-bold gap-1.5 cursor-pointer ${
								allNetSchemeActive
									? "border-amber-500 text-amber-700 hover:bg-amber-500/10"
									: "bg-amber-600 hover:bg-amber-700 text-white"
							}`}
						>
							<Zap className="size-3" />
							{allNetSchemeActive ? "Revert All to Normal Rate" : "Apply Net Scheme to All"}
						</Button>
					</div>
				)}
				<div className="rounded-xl border overflow-hidden">
					<table className="w-full text-xs text-left">
						<thead className="bg-muted/50 text-muted-foreground font-semibold border-b">
							<tr>
								<th className="py-2.5 px-3">Returned Product</th>
								<th className="py-2.5 px-3 text-right">Return Rate (PKR)</th>
								<th className="py-2.5 px-3 text-center w-28">Return Qty</th>
								<th className="py-2.5 px-3 text-right">Line Total</th>
								<th className="py-2.5 px-2 w-10"></th>
							</tr>
						</thead>
						<tbody className="divide-y">
							{cart.length === 0 ? (
								<tr>
									<td colSpan={5} className="py-8 text-center text-muted-foreground">
										Load an invoice above or search products to record a Sale Return.
									</td>
								</tr>
							) : (
								cart.map((item, lineIndex) => (
									<tr key={item.productId + "-" + lineIndex} className="hover:bg-muted/20">
										<td className="py-2.5 px-3">
											<div className="font-semibold text-foreground">{item.productName}</div>
											<div className="text-[10px] text-muted-foreground">
												{item.sku} • {item.bikeModel}
											</div>
											<div className="mt-1 flex items-center gap-1.5 flex-wrap">
												{item.tradeScheme && (
													<>
														<button
															type="button"
															onClick={() => toggleItemNetScheme(item.productId)}
															className={`inline-flex items-center gap-1 px-2 py-0.5 rounded text-[10px] font-bold border transition-all cursor-pointer ${
																item.isNetScheme
																	? "bg-amber-500 text-white border-amber-600 shadow-2xs"
																	: "bg-muted/70 text-foreground border-border hover:bg-amber-500/10 hover:border-amber-400"
															}`}
														>
															<Zap className="size-2.5" />
															{item.isNetScheme ? "Net Scheme Active" : "Apply Net Scheme"}
														</button>
														{item.isNetScheme && (
															<span className="text-[10px] text-muted-foreground line-through font-mono">
																Rs. {item.standardRate.toLocaleString()}
															</span>
														)}
													</>
												)}
												<button
													type="button"
													onClick={() => toggleItemFixedRate(item.productId)}
													className={`inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[9.5px] font-bold border transition-all cursor-pointer ${
														item.isFixedRate
															? "bg-amber-600 text-white border-amber-700 shadow-2xs"
															: "bg-muted/40 hover:bg-muted text-muted-foreground border-border hover:border-amber-400"
													}`}
													title={
														item.isFixedRate
															? "Fixed Rate ON — % return discount will NOT apply to this item."
															: "Click to mark Fixed Rate (exempt from % return discount)"
													}
												>
													<Lock className="size-2.5" />
													<span>{item.isFixedRate ? "Fixed (No Disc)" : "Fixed"}</span>
												</button>
											</div>
										</td>
										<td className="py-2.5 px-3 text-right">
											<Input
												type="text"
												inputMode="decimal"
												placeholder="0"
												value={item.unitRate > 0 ? String(item.unitRate) : ""}
												onChange={(e) => {
													const cleaned = e.target.value.replace(/[^0-9.]/g, "");
													const val = cleaned === "" ? 0 : parseFloat(cleaned) || 0;
													setCart((prev) =>
														prev.map((c, index) => index === lineIndex ? { ...c, unitRate: val } : c
														)
													);
												}}
												className="h-8 w-24 ml-auto text-right font-mono font-bold text-xs"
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
														prev.map((c, index) => index === lineIndex ? { ...c, quantity: val } : c
														)
													);
												}}
												className={`h-8 w-20 mx-auto text-center font-mono font-bold text-xs ${
													item.quantity <= 0 ? "border-rose-500" : ""
												}`}
											/>
										</td>
										<td className="py-2.5 px-3 text-right font-mono font-bold">
											Rs. {(item.unitRate * item.quantity).toLocaleString()}
										</td>
										<td className="py-2.5 px-2 text-center">
											<button
												type="button"
												onClick={() =>
													setCart((prev) => prev.filter((_, index) => index !== lineIndex))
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
				</div>

				{/* RIGHT COLUMN: Customer & Branch + Refund Summary + Confirm (POS Style) */}
				<div className="lg:col-span-4 space-y-4 lg:sticky lg:top-4">
					<div className="rounded-2xl border bg-card p-4 shadow-xs space-y-3">
						<h3 className="font-heading font-bold text-sm text-foreground">
							Customer &amp; Return Details
						</h3>
						<div className="space-y-2.5">
							<div className="space-y-1">
								<label className="text-[11px] font-semibold text-foreground">Return Type *</label>
								<div className="grid grid-cols-2 gap-1.5 p-1 bg-muted rounded-lg border">
									<button
										type="button"
										onClick={() => {
											setReturnType("Normal Return");
											setDeductReplacementStock(false);
											if (refundMode === "Stock Replacement") {
												setRefundMode(customerId !== "walkin" ? "Ledger Credit" : "Cash Refund");
											}
										}}
										className={`h-8 rounded-md text-[11px] font-bold transition-all cursor-pointer ${
											returnType === "Normal Return"
												? "bg-background text-foreground shadow-2xs"
												: "text-muted-foreground hover:text-foreground"
										}`}
									>
										Normal Return
									</button>
									<button
										type="button"
										onClick={() => setReturnType("Claim")}
										className={`h-8 rounded-md text-[11px] font-bold transition-all cursor-pointer ${
											returnType === "Claim"
												? "bg-amber-500 text-white shadow-2xs"
												: "text-muted-foreground hover:text-foreground"
										}`}
									>
										Claim (Damaged)
									</button>
								</div>
								<p className="text-[10px] text-muted-foreground">
									{returnType === "Claim"
										? deductReplacementStock
											? "Broken piece goes to Claim Pool AND replacement piece is deducted from shop stock."
											: "Logged to Claim Pool for company replacement — sellable stock is NOT changed."
										: "Restores returned quantities back to shop sellable stock."}
								</p>
								{returnType === "Claim" && (
									<label className="mt-2 flex items-start gap-2 rounded-lg border border-amber-500/40 bg-amber-500/10 p-2.5 cursor-pointer select-none">
										<input
											type="checkbox"
											checked={deductReplacementStock}
											onChange={(e) => {
												const checked = e.target.checked;
												setDeductReplacementStock(checked);
												if (checked) {
													setRefundMode("Stock Replacement");
												} else if (refundMode === "Stock Replacement") {
													setRefundMode(customerId !== "walkin" ? "Ledger Credit" : "Cash Refund");
												}
											}}
											className="mt-0.5 size-3.5 accent-amber-600 cursor-pointer"
										/>
										<div className="space-y-0.5">
											<span className="text-[11px] font-bold text-amber-900 dark:text-amber-200 block leading-tight">
												Replacement given from new stock (minus from shop stock)
											</span>
											<span className="text-[10px] text-amber-800/80 dark:text-amber-300/80 block leading-snug">
												Check this when handing a brand-new piece from shelf stock (walk-in or credit).
											</span>
										</div>
									</label>
								)}
							</div>
							<div className="space-y-1">
								<label className="text-[11px] font-semibold text-foreground">Customer *</label>
								<CustomerSearchSelect
									selectedCustomerId={customerId}
									onSelectCustomer={(customer) => {
										const nextId = customer.id || "walkin";
										setCustomerId(nextId);
										if (nextId !== "walkin") {
											setRefundMode("Ledger Credit");
											const custDisc = Number(customer.defaultDiscountPercent || 0);
											if (custDisc > 0) {
												setDiscountType("percent");
												setDiscountInput(String(custDisc));
											}
										} else {
											setRefundMode("Cash Refund");
											setDiscountInput("");
										}
									}}
								/>
							</div>
							<div className="space-y-1">
								<label className="text-[11px] font-semibold text-foreground">Return Date</label>
								<Popover open={isDatePickerOpen} onOpenChange={setIsDatePickerOpen}>
									<PopoverTrigger
										render={
											<Button
												type="button"
												variant="outline"
												data-empty={!selectedReturnDateObj}
												className="w-full h-9 justify-start text-left text-xs font-mono font-semibold bg-background text-foreground data-[empty=true]:text-muted-foreground cursor-pointer"
											/>
										}
									>
										<CalendarIcon className="size-3.5 mr-1.5 text-muted-foreground shrink-0" />
										{selectedReturnDateObj ? format(selectedReturnDateObj, "dd MMM yyyy") : <span>Pick a date</span>}
									</PopoverTrigger>
									<PopoverContent className="w-auto p-0" align="start">
										<Calendar
											mode="single"
											selected={selectedReturnDateObj}
											onSelect={(d) => {
												if (d) {
													setReturnDate(format(d, "yyyy-MM-dd"));
													setIsDatePickerOpen(false);
												}
											}}
											disabled={(d) => d > new Date()}
										/>
									</PopoverContent>
								</Popover>
							</div>
							<div className="space-y-1">
								<label className="text-[11px] font-semibold text-foreground">Return Reason / Note</label>
								<Input
									placeholder="e.g. Wrong model / damaged box"
									value={reason}
									onChange={(e) => setReason(e.target.value)}
									className="h-9 text-xs"
								/>
							</div>
						</div>
					</div>

					<div className="rounded-2xl border bg-card p-4 shadow-xs space-y-3">
						<h3 className="font-heading font-bold text-sm text-foreground">
							Refund Summary &amp; Action
						</h3>
						{isCod && refundMode !== "Stock Replacement" && <label className="block text-xs font-semibold">
							Delivery payment
							<select className="block w-full rounded border bg-background p-2" value={courierAction} onChange={e => setCourierAction(e.target.value)}>
								<option value="">Choose what happened</option>
								<option>Not collected</option>
								<option>Courier refunded</option>
								<option value="Shop refund">Buyer paid courier, shop refunds buyer</option>
							</select>
							{courierAction && courierAction !== "Shop refund" && <span>Reduce courier dues after reversing the proportional fee. No shop refund or customer credit.</span>}
							{courierAction === "Shop refund" && <span>Courier dues stay unchanged. Choose how the shop refunds the customer.</span>}
						</label>}
						{(!isCod || courierAction === "Shop refund" || refundMode === "Stock Replacement") && (<>
						<div className="space-y-1">
							<label className="text-[11px] font-semibold text-foreground">Refund / Adjustment *</label>
							<select
								value={refundMode}
								onChange={(e) => {
									const nextMode = e.target.value as
										| "Ledger Credit"
										| "Cash Refund"
										| "Bank Refund"
										| "Stock Replacement";
									setRefundMode(nextMode);
									setDeductReplacementStock(nextMode === "Stock Replacement");
								}}
								className="w-full h-9 px-2.5 rounded-lg border text-xs bg-background font-semibold"
							>
								{returnType === "Claim" && (
									<option value="Stock Replacement">Stock Replacement (No Refund / No Khata Minus)</option>
								)}
								{customerId !== "walkin" && (
									<option value="Ledger Credit">Credit to Customer Khata</option>
								)}
								<option value="Cash Refund">Cash Refund</option>
								<option value="Bank Refund">Bank Refund</option>
							</select>
						</div>
						</>)}
						{(!isCod || courierAction === "Shop refund") && refundMode === "Bank Refund" && (
							<div className="space-y-1">
								<label className="text-[11px] font-semibold text-foreground">
									Select Bank Account (for Refund Outflow)
								</label>
								<select
									value={selectedBankId}
									onChange={(e) => setSelectedBankId(e.target.value)}
									className="w-full h-9 px-2.5 rounded-lg border text-xs bg-background font-semibold"
								>
									<option value="">-- Select Bank Account --</option>
									{bankAccounts.map((b) => (
										<option key={b.id} value={b.id}>
											{b.bankName} — {b.accountNumber} (Rs. {(b.currentBalance ?? 0).toLocaleString()})
										</option>
									))}
								</select>
							</div>
						)}
						<div className="space-y-1">
							<div className="flex items-center justify-between">
								<label className="text-[11px] font-semibold text-foreground">
									Minus Discount ({discountType === "percent" ? "%" : "Rs."})
								</label>
								<div className="inline-flex rounded-md border bg-muted p-0.5 text-[10px] font-bold">
									<button
										type="button"
										onClick={() => setDiscountType("percent")}
										className={`px-2 py-0.5 rounded cursor-pointer transition-all ${
											discountType === "percent"
												? "bg-background text-foreground shadow-2xs"
												: "text-muted-foreground"
										}`}
									>
										%
									</button>
									<button
										type="button"
										onClick={() => setDiscountType("amount")}
										className={`px-2 py-0.5 rounded cursor-pointer transition-all ${
											discountType === "amount"
												? "bg-background text-foreground shadow-2xs"
												: "text-muted-foreground"
										}`}
									>
										Rs.
									</button>
								</div>
							</div>
							<div className="relative">
								<Input
									type="text"
									inputMode="decimal"
									placeholder={discountType === "percent" ? "e.g. 11" : "e.g. 500"}
									value={discountInput}
									onChange={(e) => {
										const cleaned = e.target.value.replace(/[^0-9.]/g, "");
										setDiscountInput(cleaned);
									}}
									className="h-9 text-xs font-mono pr-10"
								/>
								<span className="absolute right-3 top-2.5 text-[11px] font-bold text-muted-foreground">
									{discountType === "percent" ? "%" : "PKR"}
								</span>
							</div>
							{fixedReturnAmount > 0 && (
								<div className="flex items-center justify-between text-[10px] bg-amber-500/10 border border-amber-500/30 rounded px-2 py-1 text-amber-800 dark:text-amber-300 font-semibold">
									<span className="flex items-center gap-1">
										<Lock className="size-2.5" />
										Fixed (No % Disc): Rs. {fixedReturnAmount.toLocaleString()}
									</span>
									<span className="font-mono">
										% on Rs. {discountableReturnAmount.toLocaleString()}
									</span>
								</div>
							)}
						</div>
						<div className="p-3 rounded-xl bg-emerald-500/10 border border-emerald-500/20 space-y-1">
							<div className="flex items-center justify-between text-xs text-muted-foreground">
								<span>Returned Qty</span>
								<strong className="font-mono text-foreground">{totalReturnQty} pcs</strong>
							</div>
							{discountAmount > 0 && (
								<>
									<div className="flex items-center justify-between text-xs text-muted-foreground">
										<span>Gross Return</span>
										<span className="font-mono">Rs. {grossReturnAmount.toLocaleString()}</span>
									</div>
									<div className="flex items-center justify-between text-xs text-rose-600 font-semibold">
										<span>
											Discount ({discountType === "percent" ? `${parsedDiscountVal}%` : "Flat"})
										</span>
										<span className="font-mono">- Rs. {discountAmount.toLocaleString()}</span>
									</div>
								</>
							)}
							<div className="flex items-center justify-between pt-0.5">
								<span className="font-bold text-xs uppercase text-emerald-700 dark:text-emerald-400">
									Return Credit / Refund
								</span>
								<strong className="font-mono font-black text-emerald-600 text-lg">
									Rs. {totalReturnAmount.toLocaleString()}
								</strong>
							</div>
						</div>
						{missingBank && <p role="status" className="text-xs text-amber-700">Choose an active refund bank.</p>}
						<Button type="submit" disabled={isSubmitting || cart.length === 0 || missingBank || (isCod && refundMode !== "Stock Replacement" && !courierAction)}
							className="w-full h-10 text-xs font-bold gap-2 cursor-pointer"
						>
							{isSubmitting ? <Loader2 className="size-3.5 animate-spin" /> : <RotateCcw className="size-3.5" />}
							Confirm Sale Return &amp; Restore Stock
						</Button>
					</div>
				</div>
			</form>

			{/* Sale Return History */}
			<div className="rounded-2xl border bg-card shadow-xs overflow-hidden">
				<div className="px-5 py-3.5 border-b flex flex-col sm:flex-row sm:items-center justify-between gap-3 bg-muted/20">
					<h2 className="font-heading font-bold text-sm text-foreground">
						Sale Return History{hasLoadedHistory ? ` (${historyTotalCount})` : ""}
					</h2>
					{hasLoadedHistory && (
						<div className="flex items-center gap-2">
							<Input
								placeholder="Search return #, customer, invoice #..."
								value={historySearch}
								onChange={(e) => setHistorySearch(e.target.value)}
								className="h-8 w-56 text-xs"
							/>
							<Button
								type="button"
								size="sm"
								variant="outline"
								onClick={() => fetchReturns(historySearch, 1)}
								className="h-8 text-xs cursor-pointer"
							>
								Search
							</Button>
							<TooltipProvider>
								<Tooltip>
									<TooltipTrigger
										render={
											<Button
												type="button"
												variant="outline"
												size="icon"
												aria-label="Refresh History"
												disabled={isLoading}
												onClick={() => fetchReturns(historySearch, historyPage)}
												className="size-8 cursor-pointer"
											/>
										}
									>
										{isLoading ? (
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

				{!hasLoadedHistory && !isLoading ? (
					<div className="py-10 px-4 flex justify-center">
						<Button
							type="button"
							size="sm"
							onClick={() => fetchReturns(historySearch, 1)}
							className="h-9 px-5 text-xs font-bold cursor-pointer"
						>
							View Return History
						</Button>
					</div>
				) : isLoading ? (
					<div className="py-12 text-center text-xs text-muted-foreground">
						<Loader2 className="size-5 animate-spin mx-auto mb-2 text-primary" />
						Loading sale returns...
					</div>
				) : returns.length === 0 ? (
					<div className="py-12 text-center text-xs text-muted-foreground">
						No sale returns recorded yet.
					</div>
				) : (
					<div className="overflow-x-auto">
						<table className="w-full text-xs text-left">
							<thead className="bg-muted/40 text-muted-foreground font-semibold border-b">
								<tr>
									<th className="py-2.5 px-4">Return #</th>
									<th className="py-2.5 px-3">Date</th>
									<th className="py-2.5 px-3">Customer & Invoice</th>
									<th className="py-2.5 px-3">Items</th>
									<th className="py-2.5 px-3 text-center">Qty</th>
									<th className="py-2.5 px-3 text-right">Amount</th>
									<th className="py-2.5 px-4 text-right">Actions</th>
								</tr>
							</thead>
							<tbody className="divide-y">
								{returns.map((ret) => (
									<tr key={ret.id} className="hover:bg-muted/20">
										<td className="py-3 px-4 font-mono font-bold text-primary">
											<div>{ret.returnNumber}</div>
											{ret.returnType === "Claim" ? (
												<div className="flex flex-wrap gap-1 mt-0.5">
													<Badge className="bg-amber-500/15 text-amber-700 border-amber-500/30 text-[9px] px-1.5 py-0">
														Claim
													</Badge>
													{(ret.refundMode === "Stock Replacement" ||
														/\[Replacement from Stock\]/i.test(ret.reason || "")) && (
														<Badge className="bg-sky-500/15 text-sky-700 border-sky-500/30 text-[9px] px-1.5 py-0">
															Replaced from Stock
														</Badge>
													)}
												</div>
											) : (
												<Badge variant="outline" className="mt-0.5 text-[9px] px-1.5 py-0">
													Normal
												</Badge>
											)}
										</td>
										<td className="py-3 px-3 text-muted-foreground">
											{new Date(ret.returnDate).toLocaleDateString("en-GB", {
												day: "2-digit",
												month: "short",
												year: "numeric",
											})}
										</td>
										<td className="py-3 px-3">
											<div className="font-semibold text-foreground">{ret.customerName}</div>
											<div className="text-[10px] text-muted-foreground">
												{ret.branchName} • {ret.refundMode}{ret.courierCollectionStatus && <span> · {ret.courierCollectionStatus} · Refund by {ret.refundResponsibility} · Courier reduction Rs. {ret.courierAdjustmentAmount}</span>}
												{ret.invoiceNumber ? ` • Inv #${ret.invoiceNumber}` : ""}
											</div>
										</td>
										<td className="py-3 px-3">
											<div className="max-w-xs truncate">
												{ret.items.map((i) => `${i.productName} (${i.quantity})`).join(", ")}
											</div>
										</td>
										<td className="py-3 px-3 text-center font-mono font-bold">
											{ret.totalQuantity}
										</td>
										<td className="py-3 px-3 text-right font-mono font-bold text-emerald-600">
											Rs. {ret.totalAmount.toLocaleString()}
										</td>
										<td className="py-3 px-4 text-right">
											<div className="inline-flex items-center gap-1.5">
												<Button
													type="button"
													variant="outline"
													size="xs"
													onClick={() => handlePrintReturnSlip(ret)}
													className="h-7 px-2 gap-1 text-[11px] cursor-pointer"
												>
													<Printer className="size-3" />
													Slip
												</Button>
												<Button
													type="button"
													variant="outline"
													size="xs"
													onClick={() => sendWhatsAppReturn(ret)}
													className="h-7 px-2 gap-1 text-[11px] text-emerald-700 border-emerald-500/30 hover:bg-emerald-500/10 cursor-pointer"
												>
													<MessageCircle className="size-3" />
													WA
												</Button>
												<Button
													type="button"
													variant="outline"
													size="xs"
													onClick={() => downloadSaleReturnPdf(ret)}
													className="h-7 px-2 gap-1 text-[11px] text-rose-600 border-rose-500/30 hover:bg-rose-500/10 cursor-pointer"
													title="Download Return / Claim PDF"
												>
													<FileDown className="size-3" />
													PDF
												</Button>
												{!isStaffUser && !ret.courierCollectionStatus && (
													<>
														<Button
															type="button"
															variant="outline"
															size="xs"
															onClick={() => openEditReturnDialog(ret)}
															className="h-7 px-2 text-blue-600 border-blue-500/30 hover:bg-blue-500/10 cursor-pointer"
															title="Edit Sale Return"
														>
															<Pencil className="size-3" />
														</Button>
														<Button
															type="button"
															variant="outline"
															size="xs"
															onClick={() => setDeleteTarget(ret)}
															className="h-7 px-2 text-rose-600 border-rose-500/30 hover:bg-rose-500/10 cursor-pointer"
															title="Delete Sale Return"
														>
															<Trash2 className="size-3" />
														</Button>
													</>
												)}
											</div>
										</td>
									</tr>
								))}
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
						of <strong className="text-foreground">{historyTotalCount}</strong> returns
					</p>

					<Pagination className="justify-center sm:justify-end w-auto mx-0">
						<PaginationContent className="gap-1">
							<PaginationItem>
								<PaginationPrevious
									href="#"
									onClick={(e) => {
										e.preventDefault();
										if (historyPage > 1 && !isLoading) {
											fetchReturns(historySearch, historyPage - 1);
										}
									}}
									className={
										historyPage === 1 || isLoading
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
												if (item !== historyPage && !isLoading) {
													fetchReturns(historySearch, item);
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
										if (historyPage < historyTotalPages && !isLoading) {
											fetchReturns(historySearch, historyPage + 1);
										}
									}}
									className={
										historyPage === historyTotalPages || isLoading
											? "pointer-events-none opacity-50"
											: "cursor-pointer"
									}
								/>
							</PaginationItem>
						</PaginationContent>
					</Pagination>
				</div>
			)}
			</>
			)}

			{/* Edit Sale Return Modal */}
			<Dialog open={Boolean(editingReturn)} onOpenChange={(open) => !open && setEditingReturn(null)}>
				<DialogContent className="w-[95vw] sm:max-w-3xl max-h-[90vh] overflow-y-auto p-5">
					<DialogHeader>
						<DialogTitle className="text-base font-bold flex items-center gap-2">
							<Pencil className="size-4 text-primary" />
							Edit Sale Return #{editingReturn?.returnNumber}
						</DialogTitle>
						<DialogDescription className="text-xs">
							Update returned items, quantities, rates, or refund mode. Stock and customer Khata adjust automatically.
						</DialogDescription>
					</DialogHeader>

					<form onSubmit={handleSaveEditReturn} className="space-y-4">
						<div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
							<div className="space-y-1">
								<label className="text-[11px] font-semibold">Customer</label>
								<CustomerSearchSelect
									selectedCustomerId={editCustomerId}
									onSelectCustomer={(c) => {
										const nextId = c.id || "walkin";
										setEditCustomerId(nextId);
										if (nextId === "walkin" && editRefundMode === "Ledger Credit") {
											setEditRefundMode("Cash Refund");
										}
									}}
								/>
							</div>
							<div className="space-y-1">
								<label className="text-[11px] font-semibold">Return Type</label>
								<select
									value={editReturnType}
									onChange={(e) => {
										const nextType = e.target.value as "Normal Return" | "Claim";
										setEditReturnType(nextType);
										if (nextType !== "Claim") {
											setEditDeductReplacementStock(false);
											if (editRefundMode === "Stock Replacement") {
												setEditRefundMode(editCustomerId !== "walkin" ? "Ledger Credit" : "Cash Refund");
											}
										}
									}}
									className="w-full h-9 px-2.5 rounded-lg border text-xs bg-background font-semibold"
								>
									<option value="Normal Return">Normal Return (Restock)</option>
									<option value="Claim">Claim (Damaged / Company Pool)</option>
								</select>
							</div>
							<div className="space-y-1">
								<label className="text-[11px] font-semibold">Refund Mode</label>
								<select
									value={editRefundMode}
									onChange={(e) => {
										const nextMode = e.target.value as
											| "Ledger Credit"
											| "Cash Refund"
											| "Bank Refund"
											| "Stock Replacement";
										setEditBankAccountId("");
										setEditRefundMode(nextMode);
										setEditDeductReplacementStock(nextMode === "Stock Replacement");
									}}
									className="w-full h-9 px-2.5 rounded-lg border text-xs bg-background font-semibold"
								>
									{editReturnType === "Claim" && (
										<option value="Stock Replacement">Stock Replacement (No Refund)</option>
									)}
									{editCustomerId !== "walkin" && (
										<option value="Ledger Credit">Credit to Customer Khata</option>
									)}
									<option value="Cash Refund">Cash Refund</option>
									<option value="Bank Refund">Bank Refund</option>
								</select>
							</div>
							{editReturnType === "Claim" && (
								<label className="sm:col-span-2 flex items-start gap-2 rounded-lg border border-amber-500/40 bg-amber-500/10 p-2.5 cursor-pointer select-none">
									<input
										type="checkbox"
										checked={editDeductReplacementStock}
										onChange={(e) => {
											const checked = e.target.checked;
											setEditDeductReplacementStock(checked);
											if (checked) {
												setEditRefundMode("Stock Replacement");
											} else if (editRefundMode === "Stock Replacement") {
												setEditRefundMode(editCustomerId !== "walkin" ? "Ledger Credit" : "Cash Refund");
											}
										}}
										className="mt-0.5 size-3.5 accent-amber-600 cursor-pointer"
									/>
									<span className="text-[11px] font-semibold text-amber-900 dark:text-amber-200 leading-snug">
										Replacement given from new stock (minus from shop sellable stock)
									</span>
								</label>
							)}
							{editRefundMode === "Bank Refund" && (
								<div className="space-y-1 sm:col-span-2">
									<label className="text-[11px] font-semibold">Bank Account</label>
									<select
										value={editBankAccountId}
										onChange={(e) => setEditBankAccountId(e.target.value)}
										className="w-full h-9 px-2.5 rounded-lg border text-xs bg-background font-semibold"
									>
										<option value="">-- Select Bank Account --</option>
										{bankAccounts.map((b) => (
											<option key={b.id} value={b.id}>
												{b.bankName} — {b.accountNumber}
											</option>
										))}
									</select>
								</div>
							)}
							<div className="space-y-1">
								<label className="text-[11px] font-semibold">Return Date</label>
								<Input
									type="date"
									value={editReturnDate}
									onChange={(e) => setEditReturnDate(e.target.value)}
									className="h-9 text-xs font-mono"
								/>
							</div>
							<div className="space-y-1">
								<label className="text-[11px] font-semibold">Minus Discount (PKR)</label>
								<Input
									type="text"
									inputMode="decimal"
									value={editDiscountAmount}
									onChange={(e) => setEditDiscountAmount(e.target.value.replace(/[^0-9.]/g, ""))}
									className="h-9 text-xs font-mono"
								/>
							</div>
							<div className="space-y-1 sm:col-span-2">
								<label className="text-[11px] font-semibold">Reason / Note</label>
								<Input
									value={editReason}
									onChange={(e) => setEditReason(e.target.value)}
									placeholder="Reason for return..."
									className="h-9 text-xs"
								/>
							</div>
						</div>

						{/* Add Product inside Edit */}
						<div className="space-y-1.5">
							<label className="text-[11px] font-semibold">Add Item to Return</label>
							<Input
								value={editProductSearch}
								onChange={(e) => setEditProductSearch(e.target.value)}
								placeholder="Search product name or SKU..."
								className="h-8 text-xs"
							/>
							{editMatchingProducts.length > 0 && (
								<div className="border rounded-lg divide-y max-h-40 overflow-y-auto bg-background">
									{editMatchingProducts.map((p) => (
										<button
											key={p.id}
											type="button"
											onClick={() => {
												setEditItems((prev) => {
													const idx = prev.findIndex((i) => i.productId === p.id);
													if (idx >= 0) {
														return prev.map((i, k) =>
															k === idx ? { ...i, quantity: i.quantity + 1 } : i
														);
													}
													return [
														...prev,
														{
															productId: p.id,
															productName: p.name,
															sku: p.sku,
															bikeModel: p.bikeModel,
															unitRate: Number(p.price || 0),
															quantity: 1,
														},
													];
												});
												setEditProductSearch("");
											}}
											className="w-full px-3 py-1.5 text-left text-xs hover:bg-muted/50 flex items-center justify-between cursor-pointer"
										>
											<span className="truncate font-medium">
												{p.name} ({p.sku})
											</span>
											<span className="font-mono font-bold text-primary shrink-0">
												+ Rs. {Number(p.price || 0).toLocaleString()}
											</span>
										</button>
									))}
								</div>
							)}
						</div>

						<div className="border rounded-xl overflow-x-auto">
							<table className="w-full text-xs text-left">
								<thead className="bg-muted/40 text-muted-foreground border-b">
									<tr>
										<th className="py-2 px-3">Product</th>
										<th className="py-2 px-3 text-right w-28">Rate (PKR)</th>
										<th className="py-2 px-3 text-center w-24">Qty</th>
										<th className="py-2 px-3 text-right w-28">Total</th>
										<th className="py-2 px-2 w-8"></th>
									</tr>
								</thead>
								<tbody className="divide-y">
									{editItems.map((it, idx) => (
										<tr key={it.productId}>
											<td className="py-2 px-3">
												<div className="font-semibold">{it.productName}</div>
												<div className="text-[10px] text-muted-foreground">
													{it.sku} • {it.bikeModel}
												</div>
											</td>
											<td className="py-2 px-3 text-right">
												<Input
													type="text"
													inputMode="decimal"
													value={it.unitRate}
													onChange={(e) => {
														const v = parseFloat(e.target.value.replace(/[^0-9.]/g, "")) || 0;
														setEditItems((prev) =>
															prev.map((row, k) => (k === idx ? { ...row, unitRate: v } : row))
														);
													}}
													className="h-7 w-24 ml-auto text-right font-mono text-xs"
												/>
											</td>
											<td className="py-2 px-3 text-center">
												<Input
													type="number"
													min={1}
													value={it.quantity}
													onChange={(e) => {
														const q = Math.max(1, parseInt(e.target.value, 10) || 1);
														setEditItems((prev) =>
															prev.map((row, k) => (k === idx ? { ...row, quantity: q } : row))
														);
													}}
													className="h-7 w-20 mx-auto text-center font-mono text-xs"
												/>
											</td>
											<td className="py-2 px-3 text-right font-mono font-bold">
												Rs. {(it.unitRate * it.quantity).toLocaleString()}
											</td>
											<td className="py-2 px-2 text-center">
												{editItems.length > 1 && (
													<button
														type="button"
														onClick={() => setEditItems((prev) => prev.filter((_, k) => k !== idx))}
														className="text-muted-foreground hover:text-rose-600 cursor-pointer"
													>
														<Trash2 className="size-3.5" />
													</button>
												)}
											</td>
										</tr>
									))}
								</tbody>
							</table>
						</div>

						<div className="flex items-center justify-between text-xs bg-muted/40 rounded-lg px-3 py-2 border">
							<span className="font-semibold text-muted-foreground">Net Return Credit / Refund:</span>
							<span className="font-mono font-black text-emerald-600 text-sm">
								Rs.{" "}
								{Math.max(
									0,
									editItems.reduce((s, i) => s + i.unitRate * i.quantity, 0) -
										(parseFloat(editDiscountAmount) || 0)
								).toLocaleString()}
							</span>
						</div>

						<DialogFooter>
							<Button type="button" variant="outline" size="sm" onClick={() => setEditingReturn(null)}>
								Cancel
							</Button>
							{missingEditBank && <p role="status" className="text-xs text-amber-700">Choose an active refund bank.</p>}
							<Button type="submit" size="sm" disabled={isSavingEdit || missingEditBank} className="gap-1.5 cursor-pointer">
								{isSavingEdit && <Loader2 className="size-3.5 animate-spin" />}
								Save Changes
							</Button>
						</DialogFooter>
					</form>
				</DialogContent>
			</Dialog>

			{/* Delete Sale Return Confirmation Dialog */}
			<AlertDialog open={Boolean(deleteTarget)} onOpenChange={(open) => !open && setDeleteTarget(null)}>
				<AlertDialogContent>
					<AlertDialogHeader>
						<AlertDialogTitle>Delete Sale Return #{deleteTarget?.returnNumber}?</AlertDialogTitle>
						<AlertDialogDescription>
							Are you sure you want to delete this sale return ({deleteTarget?.customerName} — Rs.{" "}
							{deleteTarget?.totalAmount.toLocaleString()})? This will reverse the returned stock / claim pool,
							customer Khata credit, and any linked bank refund transaction.
						</AlertDialogDescription>
					</AlertDialogHeader>
					<AlertDialogFooter>
						<AlertDialogCancel disabled={isDeletingReturn}>Cancel</AlertDialogCancel>
						<AlertDialogAction
							onClick={(e) => {
								e.preventDefault();
								handleConfirmDeleteReturn();
							}}
							disabled={isDeletingReturn}
							className="bg-rose-600 hover:bg-rose-700 text-white"
						>
							{isDeletingReturn ? "Deleting..." : "Yes, Delete Return"}
						</AlertDialogAction>
					</AlertDialogFooter>
				</AlertDialogContent>
			</AlertDialog>
		</div>
	);
}
