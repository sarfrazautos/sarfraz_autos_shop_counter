"use client";
import { amountIssue, receiptIssue } from "@/lib/payment-checks";
import { correctionFetch } from "@/lib/api/correction";

import { useState, useMemo, useEffect, useRef } from "react";
import { useQuery, useMutation, useQueryClient } from "@tanstack/react-query";
import { queryKeys } from "@/lib/query-keys";
import { fetchLedgerAccounts, addLedgerTransaction } from "@/lib/api/ledger/ledger-api";
import { fetchBankAccounts, type BankAccountItem } from "@/lib/api/bank-accounts/bank-accounts-api";
import { updateCustomer } from "@/lib/api/customers/customers-api";
import { BRANCH_LABEL, BRAND_HEADER_WITH_BRANCH, BRAND_NAME_UPPER, BRAND_NAME_WITH_BRANCH } from "@/lib/branch-config";
import { computeFifoAgingBuckets, getDaysAgoInfo } from "@/lib/aging-utils";
import {
	BookOpen,
	Search,
	Plus,
	Printer,
	Download,
	MessageCircle,
	ArrowUpRight,
	ArrowDownLeft,
	CreditCard,
	Phone,
	MapPin,
	UserCheck,
	FileText,
	CheckCircle2,
	PlusCircle,
	ChevronsUpDown,
	X,
	Users,
	Loader2,
	UserPlus,
	Paperclip,
	ExternalLink,
	Landmark,
	Edit2,
	Receipt,
	AlertTriangle,
	Building2,
	Trash2,
} from "lucide-react";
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
import { VendorLedgerView } from "@/components/Vendors/vendor-ledger-view";
import { InvoiceSheet } from "@/components/Orders/invoice-sheet";
import type { OrderRecord } from "@/components/Orders/types";
import { CustomerFormDialog } from "@/components/Customers/customer-form-dialog";
import type { CustomerProfile } from "@/components/Counter/types";
import { CustomerLedgerSkeleton } from "@/components/Skeletons";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { Input } from "@/components/ui/input";
import { toast } from "@/components/ui/toast";
import {
	Select,
	SelectContent,
	SelectItem,
	SelectTrigger,
	SelectValue,
} from "@/components/ui/select";
import {
	Dialog,
	DialogContent,
	DialogHeader,
	DialogTitle,
	DialogDescription,
	DialogFooter,
} from "@/components/ui/dialog";
import { cn } from "@/lib/utils";
import { useSession } from "@/lib/auth-client";
import { escapeHtml } from "@/lib/security/html-escape";
import type { CustomerLedgerAccount, LedgerTransaction } from "./types";

const EMPTY_ACCOUNT: CustomerLedgerAccount = {
	id: "none",
	name: "No Customer Selected",
	phone: "--",
	city: "--",
	route: "--",
	salesman: "--",
	currentBalance: 0,
	openingBalance: 0,
	creditLimit: 0,
	lastPaymentDate: "--",
	transactions: [],
};

export function LedgerView() {
	const queryClient = useQueryClient();

	const [ledgerMode, setLedgerMode] = useState<"customer" | "vendor">("customer");
	const [selectedCustomerId, setSelectedCustomerId] = useState<string>("");
	const [selectedSalesman, setSelectedSalesman] = useState<string>("all");
	const [customerSearchTerm, setCustomerSearchTerm] = useState<string>("");
	const [isDropdownOpen, setIsDropdownOpen] = useState(false);
	const [isAddCustomerOpen, setIsAddCustomerOpen] = useState(false);
	const [customerToEdit, setCustomerToEdit] = useState<CustomerProfile | null>(null);
	const [selectedSlipUrl, setSelectedSlipUrl] = useState<string | null>(null);
	const [invoiceOrder, setInvoiceOrder] = useState<OrderRecord | null>(null);
	const [isInvoiceOpen, setIsInvoiceOpen] = useState(false);
	const [loadingVoucherId, setLoadingVoucherId] = useState<string | null>(null);
	const [deleteTargetTx, setDeleteTargetTx] = useState<{ id: string; voucherNo: string } | null>(null);
	const [isDeletingTx, setIsDeletingTx] = useState(false);
	const [invoiceLookupError, setInvoiceLookupError] = useState<string | null>(null);
	const [fromDate, setFromDate] = useState<string>("");
	const [toDate, setToDate] = useState<string>("");
	const [todayLabel, setTodayLabel] = useState<string>("");

	useEffect(() => {
		setTodayLabel(new Date().toLocaleDateString("en-GB"));
		const params = new URLSearchParams(window.location.search);
		const urlCustomerId = params.get("customerId")?.trim();
		if (urlCustomerId) {
			setSelectedCustomerId(urlCustomerId);
		}
	}, []);
	const [fallbackVoucherTx, setFallbackVoucherTx] = useState<{
		id: string;
		voucherNo: string;
		date: string;
		type: string;
		description?: string;
		debit: number;
		credit: number;
		runningBalance: number;
		collectorName?: string;
	} | null>(null);

	const handleViewLedgerInvoice = async (tx: {
		id: string;
		voucherNo: string;
		orderId?: string | null;
		date?: string;
		type?: string;
		description?: string;
		debit?: number;
		credit?: number;
		runningBalance?: number;
		balance?: number;
		collectorName?: string;
		collectorOrCashier?: string;
	}) => {
		setInvoiceLookupError(null);
		setLoadingVoucherId(tx.id);
		try {
			const lookupKey = tx.orderId || tx.voucherNo;
			const res = await fetch(`/api/orders/${encodeURIComponent(lookupKey)}`);
			const json = await res.json();
			if (!res.ok || !json.success || !json.data) {
				setFallbackVoucherTx({
					id: tx.id,
					voucherNo: tx.voucherNo,
					date: tx.date || "--",
					type: tx.type || "Legacy Invoice",
					description: tx.description,
					debit: Number(tx.debit || 0),
					credit: Number(tx.credit || 0),
					runningBalance: Number(tx.balance ?? tx.runningBalance ?? 0),
					collectorName: tx.collectorOrCashier || tx.collectorName,
				});
				return;
			}
			setInvoiceOrder(json.data);
			setIsInvoiceOpen(true);
		} catch {
			setFallbackVoucherTx({
				id: tx.id,
				voucherNo: tx.voucherNo,
				date: tx.date || "--",
				type: tx.type || "Legacy Invoice",
				description: tx.description,
				debit: Number(tx.debit || 0),
				credit: Number(tx.credit || 0),
				runningBalance: Number(tx.runningBalance || 0),
				collectorName: tx.collectorName,
			});
		} finally {
			setLoadingVoucherId(null);
		}
	};
	const dropdownRef = useRef<HTMLDivElement>(null);

	const openEditCustomer = (acc: CustomerLedgerAccount) => {
		const rawVal = (v?: string | null) => (!v || v === "--" ? "" : v);
		setCustomerToEdit({
			id: acc.id,
			name: acc.name,
			phone: rawVal(acc.phone),
			city: rawVal(acc.city),
			route: rawVal(acc.route),
			salesman: rawVal(acc.salesman),
			type: (acc.customerType as any) || "Wholesale Dealer",
			paymentMethod: (acc.paymentMethod as any) || "Credit / Khata",
			openingBalance: acc.openingBalance,
			currentBalance: acc.currentBalance,
			creditLimit: acc.creditLimit,
			defaultDiscountPercent: acc.defaultDiscountPercent ?? 0,
		});
		setIsAddCustomerOpen(true);
	};

	const handleCustomerCreated = (newCust: any) => {
		if (newCust.id) setSelectedCustomerId(newCust.id);
		setCustomerSearchTerm(newCust.name);
		setIsAddCustomerOpen(false);
		const wasEdit = Boolean(customerToEdit?.id);
		setCustomerToEdit(null);
		setNotice(
			wasEdit
				? `Customer ${newCust.name} updated successfully!`
				: `Customer ${newCust.name} successfully registered with Khata ledger!`
		);
		setTimeout(() => setNotice(null), 4000);
	};

	// Close suggestion dropdown when clicking outside
	useEffect(() => {
		function handleClickOutside(event: MouseEvent) {
			if (dropdownRef.current && !dropdownRef.current.contains(event.target as Node)) {
				setIsDropdownOpen(false);
			}
		}
		document.addEventListener("mousedown", handleClickOutside);
		return () => document.removeEventListener("mousedown", handleClickOutside);
	}, []);

	// TanStack Query for customer ledger accounts & transactions
	const { data: ledgerData, isLoading } = useQuery({
		queryKey: queryKeys.ledger.accounts(selectedCustomerId || "initial"),
		queryFn: () => fetchLedgerAccounts(selectedCustomerId),
		staleTime: 1000 * 60 * 3,
	});

	// Derive accounts directly from ledgerData (no useEffect / no setAccounts infinite loop)
	const accounts = useMemo<CustomerLedgerAccount[]>(() => {
		if (!ledgerData?.data?.accounts || ledgerData.data.accounts.length === 0) {
			return [];
		}
		return ledgerData.data.accounts.map((a: any) => ({
			id: a.id,
			name: a.name || a.customerName || "Customer",
			phone: a.phone || "--",
			city: a.city || "--",
			route: a.route || "--",
			salesman: a.salesman || "--",
			customerType: a.customerType || "Wholesale Dealer",
			paymentMethod: a.paymentMethod || "Credit / Khata",
			openingBalance: Number(a.openingBalance ?? 0),
			currentBalance: Number(a.currentBalance ?? 0),
			creditLimit: Number(a.creditLimit ?? 0),
			defaultDiscountPercent: Number(a.defaultDiscountPercent ?? 0),
			lastPaymentDate: a.lastPaymentDate || "--",
			transactions: (a.transactions || []).map((tx: any) => ({
				id: tx.id,
				date: tx.date,
				voucherNo: tx.voucherNo || tx.voucherNumber,
				type: tx.type || tx.transactionType,
				description: tx.description,
				debit: Number(tx.debit || tx.debitAmount || 0),
				credit: Number(tx.credit || tx.creditAmount || 0),
				balance: Number(tx.balance || tx.runningBalance || 0),
				collectorOrCashier: tx.collector || tx.collectorOrCashier || "Counter Cashier",
				proofUrl: tx.proofUrl || null,
				orderId: tx.orderId || null,
			})),
		}));
	}, [ledgerData]);

	// Dynamic list of unique Salesmen / Recovery Officers from registered accounts
	const salesmenList = useMemo(() => {
		const set = new Set<string>();
		accounts.forEach((a) => {
			const s = (a.salesman || "").trim();
			if (s && s !== "--") set.add(s);
		});
		return Array.from(set).sort((a, b) => a.localeCompare(b));
	}, [accounts]);

	// Accounts filtered by selected salesman
	const salesmanFilteredAccounts = useMemo(() => {
		if (selectedSalesman === "all") return accounts;
		return accounts.filter((a) => a.salesman === selectedSalesman);
	}, [accounts, selectedSalesman]);

	const salesmanTotalReceivable = useMemo(() => {
		return salesmanFilteredAccounts.reduce((sum, a) => sum + (a.currentBalance || 0), 0);
	}, [salesmanFilteredAccounts]);

	// Filter suggestions based on what user types (within salesman filter)
	const suggestedAccounts = useMemo(() => {
		if (!customerSearchTerm.trim()) return salesmanFilteredAccounts;
		const term = customerSearchTerm.toLowerCase().trim();
		return salesmanFilteredAccounts.filter(
			(acc) =>
				acc.name.toLowerCase().includes(term) ||
				acc.id.toLowerCase().includes(term) ||
				acc.phone.toLowerCase().includes(term) ||
				acc.route.toLowerCase().includes(term) ||
				acc.city.toLowerCase().includes(term)
		);
	}, [salesmanFilteredAccounts, customerSearchTerm]);

	// Active Account (matches selectedCustomerId within salesman filter, or falls back to first account)
	const currentAccount = useMemo(() => {
		if (salesmanFilteredAccounts.length === 0) return EMPTY_ACCOUNT;
		if (selectedCustomerId) {
			const found = salesmanFilteredAccounts.find((a) => a.id === selectedCustomerId);
			if (found) return found;
		}
		return salesmanFilteredAccounts[0] || EMPTY_ACCOUNT;
	}, [salesmanFilteredAccounts, selectedCustomerId]);

	const hasSelectedAccount = salesmanFilteredAccounts.length > 0 && currentAccount.id !== "none";

	// Mutation for recording payment recovery
	const recoveryMutation = useMutation({
		mutationFn: (payload: {
			customerId: string;
			amount: number;
			type: string;
			notes?: string;
			collector?: string;
			bankAccountId?: string;
			proofUrl?: string;
			transactionDate?: string;
		}) =>
			addLedgerTransaction(payload.customerId, {
				transactionType: payload.type,
				amount: payload.amount,
				description: payload.notes,
				collectorName: payload.collector,
				paymentMethod: payload.type,
				bankAccountId: payload.bankAccountId,
				proofUrl: payload.proofUrl,
				transactionDate: payload.transactionDate,
			}),
		onSuccess: () => {
			queryClient.invalidateQueries({ queryKey: queryKeys.ledger.all });
			queryClient.invalidateQueries({ queryKey: queryKeys.customers.all });
			queryClient.invalidateQueries({ queryKey: queryKeys.reports.all });
			queryClient.invalidateQueries({ queryKey: queryKeys.bankAccounts.all });
			queryClient.invalidateQueries({ queryKey: queryKeys.cashRegister.all });
			queryClient.invalidateQueries({ queryKey: queryKeys.dashboard.analytics(30) });
		},
	});

	// Mutation for updating opening balance
	const openingBalMutation = useMutation({
		mutationFn: (payload: { customerId: string; openingBalance: number }) =>
			updateCustomer(payload.customerId, { openingBalance: payload.openingBalance }),
		onSuccess: () => {
			queryClient.invalidateQueries({ queryKey: queryKeys.ledger.all });
			queryClient.invalidateQueries({ queryKey: queryKeys.customers.all });
			queryClient.invalidateQueries({ queryKey: queryKeys.reports.all });
		},
	});

	const [searchFilter, setSearchFilter] = useState("");

	// Recovery payment modal state
	const { data: session } = useSession();
	const [isRecoveryOpen, setIsRecoveryOpen] = useState(false);
	const [recoveryAmount, setRecoveryAmount] = useState(0);
	const [recoveryDate, setRecoveryDate] = useState<string>("");
	const [teamStaff, setTeamStaff] = useState<{ id: string; name: string; role: string }[]>([]);
	const [recoveryCollector, setRecoveryCollector] = useState("");
	const [isCustomCollector, setIsCustomCollector] = useState(false);
	const [recoveryMode, setRecoveryMode] = useState<"Cash Recovery" | "Bank Transfer">("Cash Recovery");
	const [recoveryNotes, setRecoveryNotes] = useState("");
	const [bankAccounts, setBankAccounts] = useState<BankAccountItem[]>([]);
	const [selectedBankId, setSelectedBankId] = useState<string>("");

	useEffect(() => {
		const todayPkt = new Date(Date.now() + 5 * 60 * 60 * 1000).toISOString().split("T")[0];
		setRecoveryDate(todayPkt);
		fetchBankAccounts(true)
			.then((res) => {
				if (res.success && Array.isArray(res.data)) {
					setBankAccounts(res.data);
				}
			})
			.catch(console.error);

		fetch("/api/team")
			.then((r) => r.json())
			.then((res) => {
				if (res.success && Array.isArray(res.data)) {
					const active = res.data.filter((m: any) => m.status === "active" || !m.status);
					setTeamStaff(active);
					setRecoveryCollector((prev) => prev || session?.user?.name || active[0]?.name || "Counter Cashier");
				}
			})
			.catch(console.error);
	}, [session?.user?.name]);

	// Opening Balance modal state
	const [isOpeningBalOpen, setIsOpeningBalOpen] = useState(false);
	const [newOpeningBal, setNewOpeningBal] = useState<number>(0);

	// Success toast/flash
	const [notice, setNotice] = useState<string | null>(null);
	const [lastRecovery, setLastRecovery] = useState<{
		customerName: string;
		phone: string;
		amount: number;
		date: string;
		mode: string;
		remainingBalance: number;
	} | null>(null);
	const showNotice = (msg: string) => {
		setNotice(msg);
		setTimeout(() => setNotice(null), 5000);
	};

	const sendWhatsAppReceipt = (r: {
		customerName: string;
		phone?: string;
		amount: number;
		date: string;
		mode: string;
		remainingBalance: number;
	}) => {
		const rawPhone = (r.phone || "").replace(/[^0-9]/g, "");
		const waPhone = rawPhone.startsWith("0") ? `92${rawPhone.slice(1)}` : rawPhone;
		const msg =
			`Assalam-o-Alaikum ${r.customerName},\n` +
			`Payment Received Confirmation — ${BRAND_NAME_WITH_BRANCH}:\n` +
			`• Amount Received: Rs. ${r.amount.toLocaleString()}\n` +
			`• Date: ${r.date}\n` +
			`• Mode: ${r.mode}\n` +
			`• Remaining Balance: Rs. ${r.remainingBalance.toLocaleString()}\n\n` +
			`JazakAllah!`;
		window.open(`https://wa.me/${waPhone}?text=${encodeURIComponent(msg)}`, "_blank", "noopener,noreferrer");
	};

	// Filtered transactions
	const filteredTransactions = useMemo(() => {
		return currentAccount.transactions.filter((tx) => {
			const matchesSearch =
				!searchFilter.trim() ||
				tx.description.toLowerCase().includes(searchFilter.toLowerCase()) ||
				tx.voucherNo.toLowerCase().includes(searchFilter.toLowerCase()) ||
				tx.type.toLowerCase().includes(searchFilter.toLowerCase());
			const txDate = (tx.date || "").slice(0, 10);
			const matchesFrom = !fromDate || (txDate && txDate >= fromDate);
			const matchesTo = !toDate || (txDate && txDate <= toDate);
			return matchesSearch && matchesFrom && matchesTo;
		});
	}, [currentAccount, searchFilter, fromDate, toDate]);

	// Financial Summary for Selected Customer
	const totalDebits = useMemo(() => {
		return currentAccount.transactions
			.filter((tx) => tx.type !== "Opening Balance")
			.reduce((sum, tx) => sum + tx.debit, 0);
	}, [currentAccount]);

	const totalCredits = useMemo(() => {
		return currentAccount.transactions.filter(tx => tx.type !== "Opening Balance").reduce((sum, tx) => sum + tx.credit, 0);
	}, [currentAccount]);

	// Credit limit utilization %
	const creditPercent = useMemo(() => {
		if (!currentAccount.creditLimit) return 0;
		return Math.max(0, Math.min(100, Math.round((currentAccount.currentBalance / currentAccount.creditLimit) * 100)));
	}, [currentAccount]);

	const [proof, setProof] = useState("");
	const [uploading, setUploading] = useState(false);
	const proofVersion = useRef(0);
	useEffect(() => {
		proofVersion.current++;
		setProof("");
		setUploading(false);
		setSelectedBankId("");
	}, [isRecoveryOpen, recoveryMode, currentAccount.id]);

	const uploadProof = async (file: File) => {
		const version = ++proofVersion.current;
		setProof("");
		setUploading(true);
		try {
			const data = new FormData();
			data.append("file", file);
			data.append("folder", "payment-slips");
			const response = await fetch("/api/upload", { method: "POST", body: data });
			const result = await response.json();
			if (!response.ok || !result.url) throw new Error(result.error || "Upload failed.");
			if (version === proofVersion.current) setProof(result.url);
		} catch (error) {
			if (version === proofVersion.current) alert(error instanceof Error ? error.message : "Upload failed.");
		} finally {
			if (version === proofVersion.current) setUploading(false);
		}
	};
	const recoveryIssue = !hasSelectedAccount ? "Choose a customer." : uploading ? "Uploading slip…"
		: !recoveryDate ? "Choose a payment date."
		: recoveryMode === "Bank Transfer" ? receiptIssue(recoveryAmount, bankAccounts.find(b => b.id === selectedBankId)?.id, true, proof)
		: amountIssue(recoveryAmount);

	const handleSaveRecovery = async () => {
		if (recoveryIssue || recoveryMutation.isPending) return;

		const selectedBank = bankAccounts.find((b) => b.id === selectedBankId);
		const bankTag =
			recoveryMode === "Bank Transfer" && selectedBank
				? ` [${selectedBank.bankName} - ${selectedBank.accountNumber}]`
				: "";
		const baseNotes = recoveryNotes.trim()
			? recoveryNotes.trim()
			: `Payment collected by ${recoveryCollector}`;

		try {
			const res = await recoveryMutation.mutateAsync({
				customerId: currentAccount.id,
				amount: recoveryAmount,
				type: recoveryMode,
				notes: `${baseNotes}${bankTag}`,
				collector: recoveryCollector,
				bankAccountId: recoveryMode === "Bank Transfer" ? selectedBankId || undefined : undefined,
				proofUrl: recoveryMode === "Bank Transfer" ? proof : undefined,
				transactionDate: recoveryDate || undefined,
			});

			const remainingAfter =
				typeof (res as { data?: { newBalance?: number } })?.data?.newBalance === "number"
					? Number((res as { data?: { newBalance?: number } }).data!.newBalance)
					: currentAccount.currentBalance - recoveryAmount;
			setLastRecovery({
				customerName: currentAccount.name,
				phone: currentAccount.phone,
				amount: recoveryAmount,
				date: recoveryDate || new Date().toISOString().split("T")[0],
				mode: recoveryMode,
				remainingBalance: remainingAfter,
			});
			setIsRecoveryOpen(false);
			setRecoveryNotes("");
			setRecoveryAmount(0);
			showNotice(`Recorded Rs. ${recoveryAmount.toLocaleString()} payment from ${currentAccount.name}`);
		} catch (err: any) {
			alert(err?.message || "Failed to record payment. Please try again.");
		}
	};

	// Save Opening Balance Handler
	const handleSaveOpeningBalance = async () => {
		if (newOpeningBal < 0) {
			alert("Opening balance cannot be negative.");
			return;
		}

		try {
			await openingBalMutation.mutateAsync({
				customerId: currentAccount.id,
				openingBalance: newOpeningBal,
			});
			setIsOpeningBalOpen(false);
			showNotice(`Updated opening balance to Rs. ${newOpeningBal.toLocaleString()}`);
		} catch (err: any) {
			alert(err.message || "Failed to update opening balance.");
		}
	};

	// Download Full Customer Ledger as PDF (for WhatsApp / Email sharing)
	const handleDownloadPdf = async () => {
		if (!currentAccount || currentAccount.id === "none") return;

		const { default: jsPDF } = await import("jspdf");
		const { default: autoTable } = await import("jspdf-autotable");

		const doc = new jsPDF({ orientation: "portrait", unit: "mm", format: "a4" });

		// Header
		doc.setFontSize(16);
		doc.setFont("helvetica", "bold");
		doc.text(BRAND_NAME_UPPER, 14, 15);

		const todayLabel = new Date().toLocaleDateString("en-GB");
		const periodLabel =
			fromDate || toDate
				? `${fromDate || "Start"} to ${toDate || todayLabel}`
				: `All Dates (up to ${todayLabel})`;

		doc.setFontSize(10);
		doc.setFont("helvetica", "normal");
		doc.text(
			BRANCH_LABEL ? `Customer Account Khata Statement (${BRANCH_LABEL})` : "Customer Account Khata Statement",
			14,
			21
		);
		doc.text(`Today's Date: ${todayLabel}`, 196, 15, { align: "right" });
		doc.text(`Period: ${periodLabel}`, 196, 21, { align: "right" });

		// Customer Info Box
		doc.setDrawColor(210);
		doc.line(14, 24, 196, 24);
		doc.setFontSize(9.5);
		doc.setFont("helvetica", "bold");
		doc.text(`Customer: ${currentAccount.name}`, 14, 30);
		doc.setFont("helvetica", "normal");
		doc.text(`Market / Route: ${currentAccount.route} (${currentAccount.city})`, 14, 35);
		doc.text(`Phone: ${currentAccount.phone}  |  Recovery Officer: ${currentAccount.salesman}`, 14, 40);

		// KPI Summary Line
		doc.setFont("helvetica", "bold");
		const entries = filteredTransactions.filter(tx => tx.type !== "Opening Balance");
		const opening = currentAccount.transactions.reduce((sum, tx) =>
			fromDate && tx.date.slice(0, 10) < fromDate && tx.type !== "Opening Balance"
				? sum + tx.debit - tx.credit : sum, currentAccount.openingBalance);
		const debit = entries.reduce((sum, tx) => sum + tx.debit, 0);
		const credit = entries.reduce((sum, tx) => sum + tx.credit, 0);
		doc.setFontSize(8);
		doc.text("Debits Rs. " + debit.toLocaleString(), 70, 48);
		doc.text("Credits Rs. " + credit.toLocaleString(), 120, 48);
		if (searchFilter.trim()) {
			doc.text("Search results", 14, 48);
		} else {
			doc.text("Opening Rs. " + opening.toLocaleString(), 14, 48);
			doc.text("Closing Rs. " + (opening + debit - credit).toLocaleString(), 196, 48, { align: "right" });
		}

		const agingEntries = currentAccount.transactions
			.map((tx) => {
				const clean = (tx.date || "").trim();
				const parsed = new Date(/^\d{4}-\d{2}-\d{2}$/.test(clean) ? `${clean}T00:00:00+05:00` : clean);
				return {
					debit: Number(tx.debit || 0),
					credit: Number(tx.credit || 0),
					date: Number.isNaN(parsed.getTime()) ? new Date() : parsed,
				};
			});
		const aging = computeFifoAgingBuckets(
			Number(currentAccount.currentBalance || 0),
			agingEntries,
			new Date()
		);
		doc.setFontSize(8);
		doc.setFont("helvetica", "bold");
		doc.setTextColor(71, 85, 105);
		doc.text(
			`Current account aging: 0-7d: Rs. ${aging.bucket0To7.toLocaleString()} | 8-15d: Rs. ${aging.bucket8To15.toLocaleString()} | 16-22d: Rs. ${aging.bucket16To22.toLocaleString()} | 23-28d: Rs. ${aging.bucket23To28.toLocaleString()} | 28+d: Rs. ${aging.bucketAbove28.toLocaleString()}`,
			14,
			53.5
		);
		doc.setTextColor(0, 0, 0);

		const rows = [...filteredTransactions].reverse().map((tx) => {
			const daysInfo = getDaysAgoInfo(tx.date);
			return [
				tx.date,
				daysInfo ? daysInfo.label : "-",
				tx.voucherNo,
				tx.type,
				tx.description,
				tx.collectorOrCashier || "-",
				tx.debit > 0 ? `Rs. ${tx.debit.toLocaleString()}` : "-",
				tx.credit > 0 ? `Rs. ${tx.credit.toLocaleString()}` : "-",
				`Rs. ${tx.balance.toLocaleString()}`,
			];
		});

		autoTable(doc, {
			startY: 57,
			head: [["Date", "Days", "Voucher #", "Type", "Particulars", "Collector / Cashier", "Debit (Dr)", "Credit (Cr)", "Balance"]],
			body: rows,
			styles: { fontSize: 7.2, cellPadding: 1.9 },
			headStyles: { fillColor: [24, 24, 27], textColor: 255, fontStyle: "bold" },
			columnStyles: {
				1: { halign: "center", fontStyle: "bold" },
				6: { halign: "right" },
				7: { halign: "right" },
				8: { halign: "right", fontStyle: "bold" },
			},
		});

		const safeName = (currentAccount.name || "Customer").replace(/[^a-zA-Z0-9_-]+/g, "_");
		doc.save(`Sarfraz_Autos_${safeName}_Ledger.pdf`);
		showNotice(`Downloaded PDF Ledger for ${currentAccount.name}`);
	};

	// WhatsApp Statement Share
	const handleWhatsAppStatement = () => {
		let rawPhone = (currentAccount.phone || "").replace(/[^0-9]/g, "");
		if (rawPhone.startsWith("0")) rawPhone = "92" + rawPhone.slice(1);

		const msg =
			`*${BRAND_HEADER_WITH_BRANCH} — CUSTOMER KHATA STATEMENT*\n` +
			`━━━━━━━━━━━━━━━━━━━━━━━━━\n` +
			`*Customer:* ${currentAccount.name}\n` +
			`*Market/Route:* ${currentAccount.route} (${currentAccount.city})\n` +
			`*Recovery Officer:* ${currentAccount.salesman}\n` +
			`*Statement Date:* ${new Date().toLocaleDateString("en-GB")}\n\n` +
			`*Opening Balance:* Rs. ${currentAccount.openingBalance.toLocaleString()}\n` +
			`*Total debits (including payouts):* Rs. ${totalDebits.toLocaleString()}\n` +
			`*Total credits (including returns):* Rs. ${totalCredits.toLocaleString()}\n` +
			`━━━━━━━━━━━━━━━━━━━━━━━━━\n` +
			`*NET OUTSTANDING DUES:* Rs. ${currentAccount.currentBalance.toLocaleString()}\n` +
			`━━━━━━━━━━━━━━━━━━━━━━━━━\n` +
			`Kindly clear outstanding dues at your earliest convenience.\n` +
			`_${BRAND_NAME_WITH_BRANCH}, Saddar Auto Market, Karachi — 0333-1285556_`;

		window.open(`https://wa.me/${rawPhone}?text=${encodeURIComponent(msg)}`, "_blank", "noopener,noreferrer");
	};

	// WhatsApp Combined Recovery Sheet for Selected Salesman
	const handleWhatsAppSalesmanSheet = () => {
		if (selectedSalesman === "all" || salesmanFilteredAccounts.length === 0) return;

		const lines = salesmanFilteredAccounts
			.map(
				(acc, idx) =>
					`${idx + 1}. *${acc.name}* (${acc.route})\n   📞 ${acc.phone} | *Dues:* Rs. ${acc.currentBalance.toLocaleString()}`
			)
			.join("\n");

		const msg =
			`*${BRAND_HEADER_WITH_BRANCH} — SALESMAN RECOVERY SHEET*\n` +
			`━━━━━━━━━━━━━━━━━━━━━━━━━\n` +
			`*Salesman / Officer:* ${selectedSalesman}\n` +
			`*Date:* ${new Date().toLocaleDateString("en-GB")}\n` +
			`*Total Accounts:* ${salesmanFilteredAccounts.length}\n\n` +
			`${lines}\n\n` +
			`━━━━━━━━━━━━━━━━━━━━━━━━━\n` +
			`*TOTAL RECEIVABLE:* Rs. ${salesmanTotalReceivable.toLocaleString()}\n` +
			`━━━━━━━━━━━━━━━━━━━━━━━━━`;

		window.open(`https://wa.me/?text=${encodeURIComponent(msg)}`, "_blank", "noopener,noreferrer");
	};

	// Print Combined Recovery Sheet for Selected Salesman
	const handlePrintSalesmanSheet = () => {
		if (selectedSalesman === "all" || salesmanFilteredAccounts.length === 0) return;

		const rowsHtml = salesmanFilteredAccounts
			.map(
				(acc, idx) => `
        <tr>
          <td style="text-align:center;">${idx + 1}</td>
          <td><strong>${escapeHtml(acc.name)}</strong><br/><span style="font-size:10px;color:#555;">${escapeHtml(acc.id)} • ${escapeHtml(acc.phone)}</span></td>
          <td>${escapeHtml(acc.route)} (${escapeHtml(acc.city)})</td>
          <td style="text-align:right;font-family:monospace;">Rs. ${acc.openingBalance.toLocaleString()}</td>
          <td style="text-align:right;font-family:monospace;font-weight:bold;">Rs. ${acc.currentBalance.toLocaleString()}</td>
          <td style="width:90px;"></td>
        </tr>
      `
			)
			.join("");

		const printHtml = `
<!DOCTYPE html>
<html>
<head>
  <meta charset="utf-8" />
  <title>Salesman Recovery Sheet - ${escapeHtml(selectedSalesman)}</title>
  <style>
    body { font-family: Arial, sans-serif; padding: 16px; color: #000; font-size: 12px; }
    h1 { font-size: 18px; margin: 0 0 4px 0; text-transform: uppercase; }
    .meta { font-size: 12px; margin-bottom: 12px; display: flex; justify-content: space-between; border-bottom: 2px solid #000; padding-bottom: 8px; }
    table { width: 100%; border-collapse: collapse; margin-top: 8px; }
    th, td { border: 1px solid #000; padding: 6px 8px; text-align: left; }
    th { background: #f2f2f2; font-size: 11px; text-transform: uppercase; }
    .total-row { background: #eaeaea; font-weight: bold; font-size: 13px; }
  </style>
</head>
<body>
  <h1>${escapeHtml(BRAND_HEADER_WITH_BRANCH)} — SALESMAN RECOVERY LEDGER</h1>
  <div class="meta">
    <div><strong>Salesman / Recovery Officer:</strong> ${escapeHtml(selectedSalesman)}</div>
    <div><strong>Date:</strong> ${new Date().toLocaleDateString("en-GB")} • <strong>Customers:</strong> ${salesmanFilteredAccounts.length}</div>
  </div>
  <table>
    <thead>
      <tr>
        <th style="width:32px;text-align:center;">#</th>
        <th>Customer / Party</th>
        <th>Route / City</th>
        <th style="text-align:right;">Opening Bal</th>
        <th style="text-align:right;">Current Receivable</th>
        <th style="text-align:center;">Cash Collected</th>
      </tr>
    </thead>
    <tbody>
      ${rowsHtml}
      <tr class="total-row">
        <td colspan="4" style="text-align:right;">TOTAL OUTSTANDING RECEIVABLE:</td>
        <td style="text-align:right;font-family:monospace;">Rs. ${salesmanTotalReceivable.toLocaleString()}</td>
        <td></td>
      </tr>
    </tbody>
  </table>
</body>
</html>`;

		let iframe = document.getElementById("salesman-sheet-print-iframe") as HTMLIFrameElement;
		if (!iframe) {
			iframe = document.createElement("iframe");
			iframe.id = "salesman-sheet-print-iframe";
			iframe.style.position = "fixed";
			iframe.style.right = "0";
			iframe.style.bottom = "0";
			iframe.style.width = "0";
			iframe.style.height = "0";
			iframe.style.border = "none";
			document.body.appendChild(iframe);
		}
		const doc = iframe.contentWindow?.document || iframe.contentDocument;
		if (doc) {
			doc.open();
			doc.write(printHtml);
			doc.close();
			setTimeout(() => {
				iframe.contentWindow?.focus();
				iframe.contentWindow?.print();
			}, 200);
		}
	};

	if (isLoading && !ledgerData) {
		return <CustomerLedgerSkeleton />;
	}

	return (
		<div className="flex flex-col gap-6 w-full max-w-[1600px] mx-auto pb-16">
			{/* NOTICE FLASH */}
			{notice && (
				<div className="rounded-xl border border-emerald-500/40 bg-emerald-500/10 text-emerald-800 dark:text-emerald-300 px-4 py-2.5 text-xs font-semibold flex flex-col sm:flex-row sm:items-center justify-between gap-2 shadow-xs animate-in fade-in">
					<div className="flex items-center gap-2">
						<CheckCircle2 className="size-4 text-emerald-600 shrink-0" />
						<span>{notice}</span>
					</div>
					{lastRecovery && (
						<Button
							type="button"
							size="xs"
							onClick={() => sendWhatsAppReceipt(lastRecovery)}
							className="h-7 text-[11px] font-bold gap-1.5 bg-emerald-600 hover:bg-emerald-700 text-white cursor-pointer shrink-0"
						>
							<MessageCircle className="size-3.5" />
							Send WhatsApp Receipt
						</Button>
					)}
				</div>
			)}

			{/* LEDGER MODE SWITCHER (CUSTOMER VS VENDOR) */}
			<div className="flex items-center justify-between gap-3 flex-wrap">
				<div className="inline-flex items-center p-1 bg-muted rounded-xl border">
					<button
						type="button"
						onClick={() => setLedgerMode("customer")}
						className={`px-3.5 py-1.5 rounded-lg text-xs font-bold transition-all flex items-center gap-1.5 cursor-pointer ${
							ledgerMode === "customer"
								? "bg-background text-foreground shadow-2xs"
								: "text-muted-foreground hover:text-foreground"
						}`}
					>
						<Users className="size-3.5 text-primary" />
						Customer Ledger
					</button>
					<button
						type="button"
						onClick={() => setLedgerMode("vendor")}
						className={`px-3.5 py-1.5 rounded-lg text-xs font-bold transition-all flex items-center gap-1.5 cursor-pointer ${
							ledgerMode === "vendor"
								? "bg-background text-foreground shadow-2xs"
								: "text-muted-foreground hover:text-foreground"
						}`}
					>
						<Building2 className="size-3.5 text-emerald-600" />
						Vendor Ledger
					</button>
				</div>
			</div>

			{ledgerMode === "vendor" ? (
				<VendorLedgerView />
			) : (
				<>

			{/* HEADER & SELECTOR BAR */}
			<div className="rounded-2xl border bg-card p-4 sm:p-5 shadow-xs flex flex-col lg:flex-row lg:items-center lg:justify-between gap-4">
				<div className="flex items-center gap-3">
					<div className="size-11 rounded-xl bg-primary/10 text-primary flex items-center justify-center shrink-0">
						<BookOpen className="size-6" />
					</div>
					<div>
						<div className="flex items-center gap-2">
							<h1 className="font-heading text-2xl font-bold tracking-tight text-foreground">
								Customer Khata & Ledgers
							</h1>
							<Badge variant="outline" className="text-[10px] py-0 px-2 font-mono">
								Live Ledger
							</Badge>
						</div>
						<p className="text-xs text-muted-foreground mt-0.5">
							Running customer accounts, debit/credit vouchers, opening balances, and statements.
						</p>
					</div>
				</div>

				{/* Salesman Filter + Searchable Autocomplete Customer Selector */}
				<div className="flex flex-col sm:flex-row sm:items-center gap-3 flex-wrap">
					{/* Dynamic Salesman / Recovery Officer Filter */}
					<div className="flex items-center gap-1.5">
						<UserCheck className="size-4 text-emerald-600 shrink-0" />
						<select
							value={selectedSalesman}
							onChange={(e) => {
								setSelectedSalesman(e.target.value);
								setSelectedCustomerId("");
							}}
							className="h-9 px-2.5 text-xs font-semibold rounded-lg border bg-background text-foreground focus:outline-none focus:ring-1 focus:ring-primary cursor-pointer"
							title="Filter customers by Salesman / Recovery Officer"
						>
							<option value="all">All Salesmen ({accounts.length})</option>
							{salesmenList.map((s) => (
								<option key={s} value={s}>
									{s} ({accounts.filter((a) => a.salesman === s).length})
								</option>
							))}
						</select>
					</div>

					<div className="relative w-full sm:w-72" ref={dropdownRef}>
						<div className="relative flex items-center">
							<Search className="size-4 text-muted-foreground absolute left-3 pointer-events-none" />
							<Input
								value={customerSearchTerm}
								onChange={(e) => {
									setCustomerSearchTerm(e.target.value);
									setIsDropdownOpen(true);
								}}
								onFocus={() => setIsDropdownOpen(true)}
								placeholder={currentAccount.id !== "none" ? `Selected: ${currentAccount.name}` : "Type customer name, route, or ID..."}
								className="h-9 pl-9 pr-14 text-xs font-semibold bg-background"
							/>
							<div className="absolute right-2 flex items-center gap-1">
								{isLoading && (
									<Loader2 className="size-3.5 animate-spin text-muted-foreground" />
								)}
								{(customerSearchTerm || selectedCustomerId) && (
									<button
										type="button"
										onClick={() => {
											setCustomerSearchTerm("");
											setSelectedCustomerId("");
											setIsDropdownOpen(true);
										}}
										className="p-1 text-muted-foreground hover:text-foreground cursor-pointer rounded-sm"
										title="Clear selection"
									>
										<X className="size-3.5" />
									</button>
								)}
								<button
									type="button"
									onClick={() => setIsDropdownOpen((prev) => !prev)}
									className="p-1 text-muted-foreground hover:text-foreground cursor-pointer rounded-sm"
									title="Toggle suggestions"
								>
									<ChevronsUpDown className="size-3.5" />
								</button>
							</div>
						</div>

						{/* Suggestions Popover / Dropdown Below Input */}
						{isDropdownOpen && (
							<div className="absolute top-full left-0 right-0 z-50 mt-1.5 rounded-xl border bg-popover text-popover-foreground shadow-lg overflow-hidden animate-in fade-in-50 zoom-in-95">
								{accounts.length === 0 ? (
									<div className="p-4 text-center space-y-2">
										<Users className="size-5 text-muted-foreground mx-auto mb-1" />
										<p className="text-xs font-bold text-foreground">No Customer Khata Accounts</p>
										<p className="text-[11px] text-muted-foreground leading-normal">
											The database is starting fresh from zero. Accounts will appear here automatically when customer invoices or accounts are created.
										</p>
										<Button
											type="button"
											size="sm"
											onClick={() => {
												setIsDropdownOpen(false);
												setIsAddCustomerOpen(true);
											}}
											className="h-7 px-3 text-xs gap-1.5 bg-primary text-primary-foreground font-semibold"
										>
											<UserPlus className="size-3" />
											+ Register Customer
										</Button>
									</div>
								) : suggestedAccounts.length === 0 ? (
									<div className="p-3 text-center text-xs text-muted-foreground">
										No customer found matching &ldquo;{customerSearchTerm}&rdquo;
									</div>
								) : (
									<div className="max-h-60 overflow-y-auto divide-y divide-border/40 p-1">
										<div className="px-2 py-1 text-[10px] font-semibold text-muted-foreground uppercase tracking-wider">
											Suggestions ({suggestedAccounts.length})
										</div>
										{suggestedAccounts.map((acc) => {
											const isSelected = acc.id === selectedCustomerId;
											return (
												<button
													key={acc.id}
													type="button"
													onClick={() => {
														setSelectedCustomerId(acc.id);
														setCustomerSearchTerm("");
														setIsDropdownOpen(false);
													}}
													className={cn(
														"w-full text-left p-2.5 rounded-lg transition-colors flex items-center justify-between gap-3 cursor-pointer",
														isSelected
															? "bg-primary/10 text-primary font-semibold"
															: "hover:bg-muted text-foreground"
													)}
												>
													<div className="min-w-0 flex-1">
														<div className="flex items-center gap-2">
															<span className="font-bold text-xs truncate">{acc.name}</span>
															<Badge variant="outline" className="text-[10px] font-mono px-1.5 py-0">
																{acc.id}
															</Badge>
														</div>
														<p className="text-[11px] text-muted-foreground truncate mt-0.5">
															{acc.route} ({acc.city}) • {acc.phone}
														</p>
													</div>
													<div className="text-right shrink-0">
														<span className="text-xs font-mono font-bold block">
															Rs. {acc.currentBalance.toLocaleString()}
														</span>
														<span className="text-[10px] text-muted-foreground">Balance</span>
													</div>
												</button>
											);
										})}
									</div>
								)}
							</div>
						)}
					</div>

					<Button
						type="button"
						size="sm"
						onClick={() => setIsAddCustomerOpen(true)}
						className="h-9 px-3.5 gap-1.5 bg-primary text-primary-foreground font-bold text-xs cursor-pointer shadow-xs shrink-0"
					>
						<UserPlus className="size-3.5" />
						+ New Customer
					</Button>

					<div className="flex items-center gap-2">
						<Button
							size="sm"
							disabled={!hasSelectedAccount}
							onClick={() => setIsRecoveryOpen(true)}
							className="h-9 px-3 gap-1.5 bg-emerald-600 hover:bg-emerald-700 text-white font-bold text-xs cursor-pointer shadow-xs disabled:opacity-50"
						>
							<Plus className="size-3.5" />
							Record Recovery
						</Button>

						<Button
							size="sm"
							variant="outline"
							disabled={!hasSelectedAccount}
							onClick={() => {
								setNewOpeningBal(currentAccount.openingBalance);
								setIsOpeningBalOpen(true);
							}}
							className="h-9 px-3 gap-1.5 text-xs font-semibold cursor-pointer disabled:opacity-50"
						>
							<PlusCircle className="size-3.5 text-muted-foreground" />
							Opening Bal
						</Button>
					</div>
				</div>
			</div>

			{/* SALESMAN COMBINED RECOVERY SHEET (Shown when a specific Salesman is filtered) */}
			{selectedSalesman !== "all" && salesmanFilteredAccounts.length > 0 && (
				<div className="rounded-2xl border border-emerald-500/30 bg-emerald-500/5 p-4 sm:p-5 shadow-xs space-y-3">
					<div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3">
						<div>
							<div className="flex items-center gap-2">
								<UserCheck className="size-4 text-emerald-600" />
								<h3 className="text-sm font-bold text-foreground">
									Salesman Recovery Sheet: {selectedSalesman}
								</h3>
								<Badge variant="secondary" className="text-[10px] font-mono">
									{salesmanFilteredAccounts.length} Customers
								</Badge>
							</div>
							<p className="text-xs text-muted-foreground mt-0.5">
								Total Receivable across all assigned parties:{" "}
								<strong className="text-emerald-700 dark:text-emerald-400 font-mono">
									Rs. {salesmanTotalReceivable.toLocaleString()}
								</strong>
							</p>
						</div>

						<div className="flex items-center gap-2 shrink-0">
							<Button
								type="button"
								size="sm"
								variant="outline"
								onClick={handleWhatsAppSalesmanSheet}
								className="h-8 px-3 gap-1.5 border-emerald-600/30 text-emerald-700 dark:text-emerald-400 bg-emerald-50 dark:bg-emerald-950/30 hover:bg-emerald-100 text-xs font-semibold cursor-pointer"
							>
								<MessageCircle className="size-3.5 text-emerald-600" />
								WhatsApp Salesman Sheet
							</Button>
							<Button
								type="button"
								size="sm"
								variant="outline"
								onClick={handlePrintSalesmanSheet}
								className="h-8 px-3 gap-1.5 text-xs font-semibold cursor-pointer"
							>
								<Printer className="size-3.5" />
								Print Salesman Sheet
							</Button>
						</div>
					</div>

					<div className="overflow-x-auto rounded-xl border bg-background">
						<table className="w-full text-xs text-left">
							<thead className="bg-muted/50 text-muted-foreground font-semibold border-b">
								<tr>
									<th className="py-2 px-3">Customer / Party</th>
									<th className="py-2 px-3">Route / City</th>
									<th className="py-2 px-3">Phone</th>
									<th className="py-2 px-3 text-right">Opening Bal</th>
									<th className="py-2 px-3 text-right">Current Receivable</th>
									<th className="py-2 px-3 text-right">Last Payment</th>
								</tr>
							</thead>
							<tbody className="divide-y divide-border/50">
								{salesmanFilteredAccounts.map((acc) => (
									<tr
										key={acc.id}
										onClick={() => setSelectedCustomerId(acc.id)}
										className={cn(
											"cursor-pointer transition-colors hover:bg-muted/40",
											acc.id === currentAccount.id && "bg-primary/5 font-semibold"
										)}
									>
										<td className="py-2 px-3">
											<span className="font-bold text-foreground">{acc.name}</span>
											<span className="ml-1.5 text-[10px] font-mono text-muted-foreground">({acc.id})</span>
											{(acc.defaultDiscountPercent || 0) > 0 && (
												<Badge className="ml-1.5 text-[9px] py-0 px-1.5 bg-emerald-500/15 text-emerald-700 dark:text-emerald-400 border border-emerald-500/30 font-mono">
													{acc.defaultDiscountPercent}% Disc
												</Badge>
											)}
										</td>
										<td className="py-2 px-3 text-muted-foreground">
											{acc.route} ({acc.city})
										</td>
										<td className="py-2 px-3 font-mono text-muted-foreground">{acc.phone}</td>
										<td className="py-2 px-3 text-right font-mono">
											Rs. {acc.openingBalance.toLocaleString()}
										</td>
										<td className="py-2 px-3 text-right font-mono font-bold text-rose-600 dark:text-rose-400">
											Rs. {acc.currentBalance.toLocaleString()}
										</td>
										<td className="py-2 px-3 text-right text-muted-foreground">
											<div className="flex items-center justify-end gap-2">
												<span>{acc.lastPaymentDate}</span>
												<button
													type="button"
													onClick={(e) => {
														e.stopPropagation();
														openEditCustomer(acc);
													}}
													className="p-1 rounded hover:bg-muted text-muted-foreground hover:text-foreground cursor-pointer"
													title="Edit Customer"
												>
													<Edit2 className="size-3.5" />
												</button>
											</div>
										</td>
									</tr>
								))}
							</tbody>
						</table>
					</div>
				</div>
			)}

			{/* CUSTOMER PROFILE & TRANSACTIONS TABLE */}
			{!hasSelectedAccount ? (
				<div className="rounded-2xl border bg-card p-12 text-center space-y-4 shadow-xs">
					<div className="size-14 rounded-2xl bg-primary/10 text-primary flex items-center justify-center mx-auto">
						<BookOpen className="size-7" />
					</div>
					<div className="space-y-1">
						<h3 className="text-base font-bold text-foreground">Customer Khata Ledger Starting From Zero</h3>
						<p className="text-xs text-muted-foreground max-w-md mx-auto leading-relaxed">
							All static mock names, customer accounts, and dummy vouchers have been completely cleared. When you register a new customer or bill credit orders in the Counter POS, their running ledger, vouchers, and statements will appear here automatically.
						</p>
					</div>
					<Button
						type="button"
						onClick={() => setIsAddCustomerOpen(true)}
						className="h-9 px-4 text-xs font-semibold gap-1.5 bg-primary text-primary-foreground shadow-xs cursor-pointer mx-auto"
					>
						<UserPlus className="size-3.5" />
						+ Register New Customer Account
					</Button>
				</div>
			) : (
				<>
					{/* CUSTOMER PROFILE HEADER CARD */}
					<div className="rounded-2xl border bg-gradient-to-r from-card to-muted/20 p-5 shadow-xs flex flex-col md:flex-row md:items-center justify-between gap-4">
						<div className="space-y-1.5">
							<div className="flex items-center gap-2.5 flex-wrap">
								<h2 className="text-xl font-heading font-black text-foreground">
									{currentAccount.name}
								</h2>
								<Badge variant="secondary" className="text-xs font-bold font-mono">
									{currentAccount.id}
								</Badge>
								{(currentAccount.defaultDiscountPercent || 0) > 0 && (
									<Badge className="text-xs font-bold font-mono bg-emerald-500/15 text-emerald-700 dark:text-emerald-400 border border-emerald-500/30">
										Default Discount: {currentAccount.defaultDiscountPercent}%
									</Badge>
								)}
							</div>
							<div className="flex flex-wrap items-center gap-4 text-xs text-muted-foreground">
								<span className="flex items-center gap-1.5 font-medium">
									<MapPin className="size-3.5 text-primary" />
									Route: <strong className="text-foreground">{currentAccount.route}</strong> ({currentAccount.city})
								</span>
								<span className="flex items-center gap-1.5 font-medium">
									<UserCheck className="size-3.5 text-emerald-600" />
									Recovery Officer: <strong className="text-foreground">{currentAccount.salesman}</strong>
								</span>
								<span className="flex items-center gap-1.5 font-medium">
									<Phone className="size-3.5 text-muted-foreground" />
									{currentAccount.phone}
								</span>
							</div>
						</div>

						<div className="flex items-center gap-2 shrink-0 flex-wrap">
							<Button
								variant="outline"
								size="sm"
								onClick={() => openEditCustomer(currentAccount)}
								className="h-8 px-3 gap-1.5 text-xs font-semibold cursor-pointer"
							>
								<Edit2 className="size-3.5 text-primary" />
								Edit Customer
							</Button>
							<Button
								variant="outline"
								size="sm"
								onClick={handleDownloadPdf}
								className="h-8 px-3 gap-1.5 border-rose-600/30 text-rose-700 dark:text-rose-400 bg-rose-50 dark:bg-rose-950/30 hover:bg-rose-100 text-xs font-semibold cursor-pointer"
							>
								<Download className="size-3.5 text-rose-600" />
								Download PDF
							</Button>
							<Button
								variant="outline"
								size="sm"
								onClick={handleWhatsAppStatement}
								className="h-8 px-3 gap-1.5 border-emerald-600/30 text-emerald-700 dark:text-emerald-400 bg-emerald-50 dark:bg-emerald-950/30 hover:bg-emerald-100 text-xs font-semibold cursor-pointer"
							>
								<MessageCircle className="size-3.5 text-emerald-600" />
								WhatsApp Statement
							</Button>
							<Button
								variant="outline"
								size="sm"
								onClick={() => window.print()}
								className="h-8 px-3 gap-1.5 text-xs font-semibold cursor-pointer"
							>
								<Printer className="size-3.5" />
								Print Ledger
							</Button>
						</div>
					</div>

					{/* 4 KPI SUMMARY CARDS */}
					<div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
						{/* Opening Balance */}
						<div className="rounded-2xl border bg-card p-4 shadow-xs space-y-1">
							<span className="text-[11px] font-bold uppercase tracking-wider text-muted-foreground block">
								Opening Balance (Old Dues)
							</span>
							<div className="flex items-baseline justify-between">
								<span className="text-2xl font-mono font-black text-foreground">
									Rs. {currentAccount.openingBalance.toLocaleString()}
								</span>
								<Badge variant="outline" className="text-[10px] font-mono">
									Brought Forward
								</Badge>
							</div>
							<p className="text-[11px] text-muted-foreground">Historical debt from old ledger book</p>
						</div>

						{/* Total Invoiced (Debits) */}
						<div className="rounded-2xl border bg-card p-4 shadow-xs space-y-1">
							<span className="text-[11px] font-bold uppercase tracking-wider text-muted-foreground block">
								Account debits (+)
							</span>
							<div className="flex items-baseline justify-between">
								<span className="text-2xl font-mono font-black text-rose-600 dark:text-rose-400">
									Rs. {totalDebits.toLocaleString()}
								</span>
								<ArrowUpRight className="size-4 text-rose-600" />
							</div>
							<p className="text-[11px] text-muted-foreground">Invoices and payouts</p>
						</div>

						{/* Total Recovered (Credits) */}
						<div className="rounded-2xl border bg-card p-4 shadow-xs space-y-1">
							<span className="text-[11px] font-bold uppercase tracking-wider text-muted-foreground block">
								Account credits (-)
							</span>
							<div className="flex items-baseline justify-between">
								<span className="text-2xl font-mono font-black text-emerald-600 dark:text-emerald-400">
									Rs. {totalCredits.toLocaleString()}
								</span>
								<ArrowDownLeft className="size-4 text-emerald-600" />
							</div>
							<p className="text-[11px] text-muted-foreground">Includes returns and adjustments</p>
						</div>

						{/* Net Outstanding Balance */}
						<div className="rounded-2xl border-2 border-primary/30 bg-primary/5 p-4 shadow-xs space-y-1">
							<div className="flex items-center justify-between">
								<span className="text-[11px] font-bold uppercase tracking-wider text-primary block">
									Net Outstanding Balance
								</span>
								<Badge variant="destructive" className="text-[10px] font-mono">
									{creditPercent}% Limit
								</Badge>
							</div>
							<div className="flex items-baseline justify-between">
								<span className="text-2xl sm:text-3xl font-mono font-black text-foreground">
									Rs. {currentAccount.currentBalance.toLocaleString()}
								</span>
							</div>
							<div className="w-full bg-muted rounded-full h-1.5 mt-2 overflow-hidden">
								<div
									className={`h-full rounded-full ${
										creditPercent > 80 ? "bg-rose-500" : "bg-primary"
									}`}
									style={{ width: `${creditPercent}%` }}
								/>
							</div>
						</div>
					</div>

					{/* LEDGER TRANSACTIONS STATEMENT */}
					<div className="rounded-2xl border bg-card shadow-xs overflow-hidden flex flex-col">
						{/* Filter toolbar */}
						<div className="p-4 border-b bg-muted/20 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
							<div className="flex items-center gap-2 flex-wrap">
								<FileText className="size-4 text-primary" />
								<h3 className="font-heading font-bold text-sm text-foreground">
									Account Transaction Ledger
								</h3>
								<span className="text-xs text-muted-foreground">
									({filteredTransactions.length} vouchers recorded)
								</span>
								{todayLabel && (
									<Badge variant="outline" className="text-[11px] font-mono">
										Today: {todayLabel}
									</Badge>
								)}
							</div>

							<div className="flex items-center gap-2 flex-wrap">
								<div className="flex items-center gap-1.5">
									<span className="text-[11px] font-semibold text-muted-foreground">From</span>
									<Input
										type="date"
										value={fromDate}
										onChange={(e) => setFromDate(e.target.value)}
										className="h-8 text-xs font-mono bg-background w-34"
									/>
								</div>
								<div className="flex items-center gap-1.5">
									<span className="text-[11px] font-semibold text-muted-foreground">To</span>
									<Input
										type="date"
										value={toDate}
										onChange={(e) => setToDate(e.target.value)}
										className="h-8 text-xs font-mono bg-background w-34"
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
										className="h-8 px-2 text-xs text-muted-foreground cursor-pointer"
									>
										Clear
									</Button>
								)}
								<div className="relative w-56">
									<Search className="size-3.5 absolute left-2.5 top-1/2 -translate-y-1/2 text-muted-foreground pointer-events-none" />
									<Input
										value={searchFilter}
										onChange={(e) => setSearchFilter(e.target.value)}
										placeholder="Search voucher # or note..."
										className="h-8 text-xs pl-8 bg-background"
									/>
								</div>
							</div>
						</div>

						{/* Table Grid */}
						{invoiceLookupError && (
							<div className="mx-5 mt-3 p-2.5 rounded-xl border border-amber-500/40 bg-amber-500/10 text-amber-800 dark:text-amber-200 text-xs flex items-center justify-between gap-2 print:hidden">
								<div className="flex items-center gap-2">
									<AlertTriangle className="size-4 shrink-0 text-amber-600" />
									<span>{invoiceLookupError}</span>
								</div>
								<button
									type="button"
									onClick={() => setInvoiceLookupError(null)}
									className="p-0.5 rounded hover:bg-amber-500/20 cursor-pointer"
								>
									<X className="size-3.5" />
								</button>
							</div>
						)}

						<div className="overflow-x-auto">
							<table className="w-full text-left text-xs">
								<thead className="bg-muted/40 text-muted-foreground font-semibold border-b">
									<tr>
										<th className="py-2.5 px-3.5">Date</th>
										<th className="py-2.5 px-2.5 text-center">Days</th>
										<th className="py-2.5 px-3.5">Voucher / Bill #</th>
										<th className="py-2.5 px-3.5">Transaction Type</th>
										<th className="py-2.5 px-3.5 min-w-[220px]">Particulars / Details</th>
										<th className="py-2.5 px-3.5">Salesman / Cashier</th>
										<th className="py-2.5 px-3.5 text-right text-rose-600">Debit (Dr)</th>
										<th className="py-2.5 px-3.5 text-right text-emerald-600">Credit (Cr)</th>
										<th className="py-2.5 px-3.5 text-right font-mono font-bold">Balance (Rs.)</th>
										<th className="py-2.5 px-2 text-center w-10"></th>
									</tr>
								</thead>
								<tbody className="divide-y divide-border">
									{filteredTransactions.length === 0 ? (
										<tr>
											<td colSpan={10} className="py-12 text-center text-muted-foreground text-xs">
												No transaction vouchers recorded for this customer account.
											</td>
										</tr>
									) : (
										filteredTransactions.map((tx) => {
											const daysInfo = getDaysAgoInfo(tx.date);
											return (
											<tr key={tx.id} className="hover:bg-muted/30 transition-colors font-mono">
												<td className="py-3 px-3.5 font-sans font-medium text-foreground whitespace-nowrap">
													{tx.date}
												</td>
												<td className="py-3 px-2.5 text-center whitespace-nowrap">
													{daysInfo ? (
														<span
															className={cn(
																"inline-flex items-center rounded-md px-1.5 py-0.5 text-[10px] font-semibold font-sans",
																daysInfo.days >= 30
																	? "bg-amber-500/15 text-amber-700 dark:text-amber-400"
																	: "bg-muted text-muted-foreground"
															)}
														>
															{daysInfo.label}
														</span>
													) : (
														<span className="text-muted-foreground">—</span>
													)}
												</td>
												<td className="py-3 px-3.5 font-bold text-foreground whitespace-nowrap">
													<div className="flex items-center gap-1.5">
														<span>{tx.voucherNo}</span>
														{tx.type === "Sale Invoice" && (
															<button
																type="button"
																disabled={loadingVoucherId === tx.id}
																onClick={() => handleViewLedgerInvoice(tx)}
																className="inline-flex items-center gap-1 px-1.5 py-0.5 text-[10px] font-semibold rounded-md bg-primary/10 text-primary border border-primary/30 hover:bg-primary/20 cursor-pointer shadow-2xs disabled:opacity-50"
																title={`View Invoice ${tx.voucherNo}`}
															>
																{loadingVoucherId === tx.id ? (
																	<Loader2 className="size-2.5 animate-spin" />
																) : (
																	<Receipt className="size-2.5" />
																)}
																<span>Bill</span>
															</button>
														)}
														{tx.credit > 0 && tx.type !== "Opening Balance" && (
															<button
																type="button"
																onClick={() =>
																	sendWhatsAppReceipt({
																		customerName: currentAccount.name,
																		phone: currentAccount.phone,
																		amount: tx.credit,
																		date: tx.date,
																		mode: tx.type,
																		remainingBalance: tx.balance,
																	})
																}
																className="inline-flex items-center gap-1 px-1.5 py-0.5 text-[10px] font-semibold rounded-md bg-emerald-500/10 text-emerald-700 border border-emerald-500/30 hover:bg-emerald-500/20 cursor-pointer shadow-2xs"
																title="Send WhatsApp receiving confirmation"
															>
																<MessageCircle className="size-2.5" />
																<span>WA</span>
															</button>
														)}
														{tx.proofUrl && (
															<button
																type="button"
																onClick={() => setSelectedSlipUrl(tx.proofUrl || null)}
																className="inline-flex items-center gap-1 px-1.5 py-0.5 text-[10px] font-medium rounded-md bg-sky-50 text-sky-700 border border-sky-300 dark:bg-sky-950/40 dark:text-sky-300 dark:border-sky-800 hover:bg-sky-100 cursor-pointer shadow-2xs"
																title="View payment proof slip"
															>
																<Paperclip className="size-2.5 text-sky-600" />
																<span>Slip</span>
															</button>
														)}
													</div>
												</td>
												<td className="py-3 px-3.5 font-sans whitespace-nowrap">
													<Badge
														variant="outline"
														className={`text-[10px] font-semibold ${
															tx.type === "Opening Balance"
																? "bg-slate-100 text-slate-800 dark:bg-slate-800 dark:text-slate-200"
																: tx.type === "Sale Invoice"
																? "bg-rose-50 text-rose-700 border-rose-300 dark:bg-rose-950/40 dark:text-rose-300"
																: "bg-emerald-50 text-emerald-700 border-emerald-300 dark:bg-emerald-950/40 dark:text-emerald-300"
														}`}
													>
														{tx.type}
													</Badge>
												</td>
												<td className="py-3 px-3.5 font-sans text-muted-foreground">
													{tx.description}
												</td>
												<td className="py-3 px-3.5 font-sans text-muted-foreground whitespace-nowrap">
													{tx.collectorOrCashier || "—"}
												</td>
												<td className="py-3 px-3.5 text-right font-bold text-rose-600 dark:text-rose-400">
													{tx.debit > 0 ? `Rs. ${tx.debit.toLocaleString()}` : "—"}
												</td>
												<td className="py-3 px-3.5 text-right font-bold text-emerald-600 dark:text-emerald-400">
													{tx.credit > 0 ? `Rs. ${tx.credit.toLocaleString()}` : "—"}
												</td>
												<td className="py-3 px-3.5 text-right font-black text-foreground text-sm">
													Rs. {tx.balance.toLocaleString()}
												</td>
												<td className="py-3 px-2 text-center">
													{!tx.id.startsWith("HIST-ORD-") &&
														!tx.id.startsWith("ORD-LEDGER-") &&
														tx.type !== "Opening Balance" && (
														<button
															type="button"
															onClick={() => setDeleteTargetTx({ id: tx.id, voucherNo: tx.voucherNo })}
															className="p-1 rounded text-muted-foreground hover:text-rose-600 hover:bg-rose-500/10 cursor-pointer transition-colors"
															title={`Delete ${tx.voucherNo}`}
														>
															<Trash2 className="size-3.5" />
														</button>
													)}
												</td>
											</tr>
											);
										})
									)}
								</tbody>
							</table>
						</div>

						{/* Table Footer */}
						<div className="p-4 border-t bg-muted/15 flex flex-col sm:flex-row sm:items-center justify-between text-xs font-semibold gap-2">
							<span className="text-muted-foreground">
								Showing running ledger for <strong>{currentAccount.name}</strong>
							</span>
							<div className="flex items-center gap-6 font-mono">
								<span>Account debits: <strong className="text-rose-600 font-bold">Rs. {totalDebits.toLocaleString()}</strong></span>
								<span>Account credits: <strong className="text-emerald-600 font-bold">Rs. {totalCredits.toLocaleString()}</strong></span>
								<span>Current Dues: <strong className="text-foreground font-black text-sm">Rs. {currentAccount.currentBalance.toLocaleString()}</strong></span>
							</div>
						</div>
					</div>
				</>
			)}

			{/* RECORD RECOVERY MODAL */}
			<Dialog open={isRecoveryOpen} onOpenChange={setIsRecoveryOpen}>
				<DialogContent className="sm:max-w-md">
					<DialogHeader>
						<DialogTitle className="flex items-center gap-2">
							<CreditCard className="size-5 text-emerald-600" />
							Record Payment / Cash Recovery
						</DialogTitle>
						<DialogDescription>
							Receive cash or online payment from <strong>{currentAccount.name}</strong> to reduce their khata debt.
						</DialogDescription>
					</DialogHeader>

					<div className="space-y-3.5 py-2">
						<div className="space-y-1">
							<label className="text-xs font-semibold text-muted-foreground">
								Payment Mode:
							</label>
							<Select
								value={recoveryMode}
								onValueChange={(val) => {
									if (val) setRecoveryMode(val as any);
								}}
							>
								<SelectTrigger className="h-9 text-xs w-full">
									<SelectValue />
								</SelectTrigger>
								<SelectContent>
									<SelectItem value="Cash Recovery">Cash Recovery (Collected at Shop)</SelectItem>
									<SelectItem value="Bank Transfer">Bank Transfer (Online / IBFT / Wallet)</SelectItem>
								</SelectContent>
							</Select>
						</div>

						{recoveryMode === "Bank Transfer" && (
							<div className="space-y-1 p-2.5 rounded-xl border border-sky-500/30 bg-sky-500/5">
								<div className="flex items-center justify-between">
									<label className="text-xs font-semibold text-sky-800 dark:text-sky-300 flex items-center gap-1">
										<Landmark className="size-3.5 text-sky-600" />
										Receiving Bank Account:
									</label>
									<a
										href="/dashboard/bank-accounts"
										target="_blank"
										rel="noreferrer"
										className="text-[10px] text-sky-600 hover:underline font-medium"
									>
										Manage Banks ↗
									</a>
								</div>
								{bankAccounts.length === 0 ? (
									<p className="text-[11px] text-muted-foreground">
										No active banks found. Add one in Bank Accounts page.
									</p>
								) : (
									<select
										value={selectedBankId}
										onChange={(e) => setSelectedBankId(e.target.value)}
										className="w-full h-9 px-2.5 text-xs font-semibold rounded-lg border border-sky-400/50 bg-background text-foreground focus:outline-none focus:ring-1 focus:ring-sky-500 cursor-pointer"
									>
										<option value="">Select receiving bank...</option>
										{bankAccounts.map((b) => (
											<option key={b.id} value={b.id}>
												{b.bankName} — {b.accountNumber} ({b.accountTitle})
											</option>
										))}
									</select>
								)}
								<label className="block text-xs">
									Payment slip (public by link) {proof && "— uploaded"}
									<input type="file" className="block w-full mt-1" accept="image/jpeg,image/png,image/webp,application/pdf"
										disabled={uploading || recoveryMutation.isPending}
										onChange={e => {
											const file = e.target.files?.[0];
											e.target.value = "";
											if (file) void uploadProof(file);
										}} />
								</label>
							</div>
						)}

						<div className="space-y-1.5">
							<div className="flex items-center justify-between">
								<label className="text-xs font-semibold text-muted-foreground">
									Recovery Collector / Officer:
								</label>
								<button
									type="button"
									onClick={() => setIsCustomCollector((prev) => !prev)}
									className="text-[11px] font-semibold text-primary hover:underline cursor-pointer"
								>
									{isCustomCollector ? "Choose from Team" : "+ Type Custom Name"}
								</button>
							</div>
							{isCustomCollector || teamStaff.length === 0 ? (
								<Input
									value={recoveryCollector}
									onChange={(e) => setRecoveryCollector(e.target.value)}
									placeholder="e.g. Shahmeer, Counter Cashier..."
									className="text-xs h-9"
								/>
							) : (
								<Select
									value={recoveryCollector}
									onValueChange={(val) => {
										if (val) setRecoveryCollector(val);
									}}
								>
									<SelectTrigger className="h-9 text-xs w-full">
										<SelectValue placeholder="Select staff member" />
									</SelectTrigger>
									<SelectContent>
										{teamStaff.map((member) => (
											<SelectItem key={member.id} value={member.name}>
												{member.name} ({member.role})
											</SelectItem>
										))}
									</SelectContent>
								</Select>
							)}
						</div>

						<div className="grid grid-cols-2 gap-3">
							<div className="space-y-1">
								<label className="text-xs font-semibold text-muted-foreground">
									Amount Received (PKR):
								</label>
								<Input
									type="number"
									min={0.01} step="0.01"
									value={recoveryAmount || ""}
									onChange={(e) => setRecoveryAmount(Number(e.target.value))}
									className="font-mono font-bold text-sm h-9"
								/>
							</div>
							<div className="space-y-1">
								<label htmlFor="ledger-recovery-date" className="text-xs font-semibold text-muted-foreground">
									Receiving Date:
								</label>
								<Input
									id="ledger-recovery-date"
									type="date"
									value={recoveryDate}
									onChange={(e) => setRecoveryDate(e.target.value)}
									className="font-mono text-xs font-semibold h-9"
								/>
							</div>
						</div>

						<div className="space-y-1">
							<label className="text-xs font-semibold text-muted-foreground">
								Description / Remarks:
							</label>
							<Input
								value={recoveryNotes}
								onChange={(e) => setRecoveryNotes(e.target.value)}
								placeholder="e.g. Cleared invoice balance by shop visit"
								className="text-xs h-9"
							/>
						</div>
					</div>

					<DialogFooter className="gap-2">
						<Button
							variant="outline"
							size="sm"
							onClick={() => setIsRecoveryOpen(false)}
							className="cursor-pointer text-xs"
						>
							Cancel
						</Button>
						{recoveryIssue && <p role="status" className="text-xs text-amber-700">{recoveryIssue}</p>}
						<Button
							size="sm"
							disabled={recoveryMutation.isPending || !!recoveryIssue}
							onClick={handleSaveRecovery}
							className="bg-emerald-600 hover:bg-emerald-700 text-white font-bold text-xs cursor-pointer"
						>
							{recoveryMutation.isPending ? "Posting..." : "Save & Post to Ledger"}
						</Button>
					</DialogFooter>
				</DialogContent>
			</Dialog>

			{/* OPENING BALANCE MODAL */}
			<Dialog open={isOpeningBalOpen} onOpenChange={setIsOpeningBalOpen}>
				<DialogContent className="sm:max-w-md">
					<DialogHeader>
						<DialogTitle className="flex items-center gap-2">
							<PlusCircle className="size-5 text-primary" />
							Adjust Opening Balance
						</DialogTitle>
						<DialogDescription>
							Set or modify brought-forward opening dues for <strong>{currentAccount.name}</strong>.
						</DialogDescription>
					</DialogHeader>

					<div className="space-y-3 py-2">
						<div className="space-y-1">
							<label className="text-xs font-semibold text-muted-foreground">
								Opening Balance Amount (PKR):
							</label>
							<Input
								type="number"
								value={newOpeningBal}
								onChange={(e) => setNewOpeningBal(parseInt(e.target.value) || 0)}
								className="font-mono font-bold text-sm h-9"
							/>
							<p className="text-[11px] text-muted-foreground">
								This adjusts the initial debt brought forward from legacy ledger books.
							</p>
						</div>
					</div>

					<DialogFooter className="gap-2">
						<Button
							variant="outline"
							size="sm"
							disabled={openingBalMutation.isPending}
							onClick={() => setIsOpeningBalOpen(false)}
							className="cursor-pointer text-xs"
						>
							Cancel
						</Button>
						<Button
							size="sm"
							onClick={handleSaveOpeningBalance}
							disabled={openingBalMutation.isPending}
							className="font-bold text-xs cursor-pointer gap-1.5"
						>
							{openingBalMutation.isPending ? (
								<>
									<Loader2 className="size-3.5 animate-spin" />
									Updating...
								</>
							) : (
								"Update Balance"
							)}
						</Button>
					</DialogFooter>
				</DialogContent>
			</Dialog>

			<CustomerFormDialog
				open={isAddCustomerOpen}
				onOpenChange={(val) => {
					setIsAddCustomerOpen(val);
					if (!val) setCustomerToEdit(null);
				}}
				customerToEdit={customerToEdit}
				onSuccess={handleCustomerCreated}
			/>

			{/* FULL ENLARGED SLIP MODAL */}
			{selectedSlipUrl && (
				<div
					className="fixed inset-0 z-50 bg-black/70 backdrop-blur-xs flex items-center justify-center p-4 animate-in fade-in"
					onClick={() => setSelectedSlipUrl(null)}
				>
					<div
						className="bg-background rounded-2xl max-w-lg w-full max-h-[90vh] overflow-hidden shadow-2xl border flex flex-col"
						onClick={(e) => e.stopPropagation()}
					>
						<div className="px-4 py-3 border-b flex items-center justify-between bg-muted/30">
							<div className="flex items-center gap-2">
								<Paperclip className="size-4 text-sky-600" />
								<div>
									<h3 className="font-heading font-bold text-xs text-foreground">
										Payment Proof Voucher Slip
									</h3>
									<span className="text-[10px] text-muted-foreground">
										Account: {currentAccount.name} ({currentAccount.city})
									</span>
								</div>
							</div>
							<button
								type="button"
								onClick={() => setSelectedSlipUrl(null)}
								className="text-muted-foreground hover:text-foreground cursor-pointer p-1 rounded-md"
							>
								<X className="size-4" />
							</button>
						</div>
						<div className="p-3 overflow-auto flex items-center justify-center bg-black/5 dark:bg-black/40">
							<img
								src={selectedSlipUrl}
								alt="Payment Proof Slip"
								className="max-h-[65vh] w-auto rounded-lg object-contain shadow-sm border"
							/>
						</div>
						<div className="px-4 py-2.5 border-t bg-muted/20 flex items-center justify-between text-xs">
							<span className="text-[11px] text-muted-foreground">
								Saved via Vercel Blob Storage
							</span>
							<a
								href={selectedSlipUrl}
								target="_blank"
								rel="noopener noreferrer"
								className="inline-flex items-center gap-1 text-primary hover:underline font-semibold text-xs"
							>
								<span>Open Original Image</span>
								<ExternalLink className="size-3" />
							</a>
						</div>
					</div>
				</div>
			)}

			<InvoiceSheet
				order={invoiceOrder}
				isOpen={isInvoiceOpen}
				onClose={() => {
					setIsInvoiceOpen(false);
					setInvoiceOrder(null);
				}}
			/>

			{fallbackVoucherTx && (
				<div className="fixed inset-0 z-50 flex items-center justify-center bg-black/50 p-4">
					<div className="w-full max-w-md rounded-2xl border bg-card p-5 shadow-xl space-y-4">
						<div className="flex items-start justify-between gap-3 border-b pb-3">
							<div>
								<h3 className="font-heading font-bold text-base text-foreground">
									Ledger Voucher Summary
								</h3>
								<p className="text-xs font-mono text-primary font-semibold">
									{fallbackVoucherTx.voucherNo}
								</p>
							</div>
							<button
								type="button"
								onClick={() => setFallbackVoucherTx(null)}
								className="text-xs font-semibold text-muted-foreground hover:text-foreground cursor-pointer"
							>
								Close
							</button>
						</div>

						<div className="rounded-xl border border-amber-500/30 bg-amber-500/10 p-3 text-xs text-amber-800 dark:text-amber-300">
							Itemized order lines are unavailable because this is a legacy or deleted invoice, so the recorded ledger summary is shown below.
						</div>

						<div className="space-y-2 text-xs">
							<div className="flex justify-between py-1 border-b border-border/50">
								<span className="text-muted-foreground">Date</span>
								<span className="font-mono font-semibold">{fallbackVoucherTx.date}</span>
							</div>
							<div className="flex justify-between py-1 border-b border-border/50">
								<span className="text-muted-foreground">Type</span>
								<span className="font-semibold">{fallbackVoucherTx.type}</span>
							</div>
							<div className="flex justify-between py-1 border-b border-border/50">
								<span className="text-muted-foreground">Debit Amount</span>
								<span className="font-mono font-bold text-rose-600">
									Rs. {fallbackVoucherTx.debit.toLocaleString()}
								</span>
							</div>
							<div className="flex justify-between py-1 border-b border-border/50">
								<span className="text-muted-foreground">Credit Amount</span>
								<span className="font-mono font-bold text-emerald-600">
									Rs. {fallbackVoucherTx.credit.toLocaleString()}
								</span>
							</div>
							<div className="flex justify-between py-1 border-b border-border/50">
								<span className="text-muted-foreground">Running Balance</span>
								<span className="font-mono font-black">
									Rs. {fallbackVoucherTx.runningBalance.toLocaleString()}
								</span>
							</div>
							{fallbackVoucherTx.collectorName && (
								<div className="flex justify-between py-1 border-b border-border/50">
									<span className="text-muted-foreground">Recorded By</span>
									<span className="font-semibold">{fallbackVoucherTx.collectorName}</span>
								</div>
							)}
							{fallbackVoucherTx.description && (
								<div className="pt-1">
									<span className="text-muted-foreground block mb-1">Description</span>
									<p className="rounded-lg bg-muted/40 p-2 text-foreground">
										{fallbackVoucherTx.description}
									</p>
								</div>
							)}
						</div>

						<div className="flex justify-end pt-2">
							<Button
								type="button"
								size="sm"
								onClick={() => setFallbackVoucherTx(null)}
								className="h-8 text-xs cursor-pointer"
							>
								Done
							</Button>
						</div>
					</div>
				</div>
			)}
				</>
			)}

			<AlertDialog open={Boolean(deleteTargetTx)} onOpenChange={(open) => !open && setDeleteTargetTx(null)}>
				<AlertDialogContent>
					<AlertDialogHeader>
						<AlertDialogTitle>Delete {deleteTargetTx?.voucherNo}?</AlertDialogTitle>
						<AlertDialogDescription>Are you sure you want to delete this?</AlertDialogDescription>
					</AlertDialogHeader>
					<AlertDialogFooter>
						<AlertDialogCancel disabled={isDeletingTx}>Cancel</AlertDialogCancel>
						<AlertDialogAction
							disabled={isDeletingTx}
							onClick={async (e) => {
								e.preventDefault();
								if (!deleteTargetTx) return;
								setIsDeletingTx(true);
								try {
									const res = await correctionFetch(
										`/api/customers/${encodeURIComponent(currentAccount.id)}/ledger?txId=${encodeURIComponent(deleteTargetTx.id)}`,
										{ method: "DELETE" }
									);
									const json = await res.json();
									if (!res.ok || !json.success) {
										throw new Error(json.error || "Failed to delete entry");
									}
									showNotice(json.message || "Deleted!");
									setDeleteTargetTx(null);
									queryClient.invalidateQueries({ queryKey: queryKeys.ledger.all });
									queryClient.invalidateQueries({ queryKey: queryKeys.customers.all });
								} catch (err: unknown) {
									alert(err instanceof Error ? err.message : "Failed to delete entry");
								} finally {
									setIsDeletingTx(false);
								}
							}}
							className="bg-rose-600 hover:bg-rose-700 text-white"
						>
							{isDeletingTx ? "Deleting..." : "Delete"}
						</AlertDialogAction>
					</AlertDialogFooter>
				</AlertDialogContent>
			</AlertDialog>
		</div>
	);
}
