"use client";
import { GroupLedger } from "./group-ledger";
import { amountIssue, receiptIssue } from "@/lib/payment-checks";
import { correctionFetch } from "@/lib/api/correction";

import { useState, useMemo, useEffect, useRef } from "react";
import { useQuery, useMutation, useQueryClient } from "@tanstack/react-query";
import { queryKeys } from "@/lib/query-keys";
import { ReportPager } from "@/components/report-pager"
import { fetchStatement, exportCustomers, exportTransactions, fetchLedgerAccounts, addLedgerTransaction } from "@/lib/api/ledger/ledger-api";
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
import { Card } from "@/components/ui/card";
import { Tabs, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { CustomerLedgerSkeleton } from "@/components/Skeletons";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { Input } from "@/components/ui/input";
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
import type { CustomerLedgerAccount } from "./types";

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
	const [selectedCustomerId, selectCustomer] = useState<string>("");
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

	useEffect(() => {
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
		if (newCust.id) { setSelectedSalesman("all"); setAccountPage(1); setSelectedCustomerId(newCust.id) }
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

	const [searchFilter, setSearchFilter] = useState("")
	const [accountPage, setAccountPage] = useState(1)
	const [searchPage, setSearchPage] = useState(1)
	const [page, setPage] = useState(1)
	function setSelectedCustomerId(id: string) { selectCustomer(id); setPage(1); setSearchPage(1) }
	const directory = { customerId: selectedCustomerId, salesman: selectedSalesman, accountPage: String(accountPage) }
	const { data: ledgerData, isLoading, isError } = useQuery({
		queryKey: [...queryKeys.ledger.all, "directory", directory],
		queryFn: ({ signal }) => fetchLedgerAccounts(directory, signal),
		enabled: ledgerMode === "customer",
	})
	const lookup = { salesman: selectedSalesman, search: customerSearchTerm.trim(), accountPage: String(searchPage) }
	const suggestions = useQuery({
		queryKey: [...queryKeys.ledger.all, "lookup", lookup],
		queryFn: ({ signal }) => fetchLedgerAccounts(lookup, signal),
		enabled: isDropdownOpen,
	})
	const accounts = ledgerData?.accounts ?? []
	const salesmanFilteredAccounts = accounts
	const salesmanTotalReceivable = ledgerData?.teamBalance ?? 0
	const suggestedAccounts = suggestions.data?.accounts ?? []
	const currentAccount = ledgerData?.selected ?? EMPTY_ACCOUNT
	const hasSelectedAccount = currentAccount.id !== "none"
	const filters = { customerId: currentAccount.id, page: String(page), from: fromDate, to: toDate, filter: searchFilter }
	const statement = useQuery({
		queryKey: [...queryKeys.ledger.all, "statement", filters],
		queryFn: ({ signal }) => fetchStatement(filters, signal),
		enabled: hasSelectedAccount && ledgerMode === "customer",
	})
	const { transactions: filteredTransactions = [], totalDebits = 0, totalCredits = 0 } = statement.data ?? {}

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

		const all = await exportTransactions(currentAccount.id).catch(() => null)
		if (!all) return alert("Unable to download complete statement")
		const term = searchFilter.trim().toLowerCase()
		const filteredTransactions = all.filter(tx =>
			(!fromDate || tx.date >= fromDate) && (!toDate || tx.date <= toDate) &&
			[tx.description, tx.voucherNo, tx.type].some(value => value.toLowerCase().includes(term)))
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
		const opening = all.reduce((sum, tx) =>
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

		const agingEntries = all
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
	const handleWhatsAppSalesmanSheet = async () => {
		const salesmanFilteredAccounts = await exportCustomers(selectedSalesman).catch(() => null)
		if (!salesmanFilteredAccounts) return alert("Unable to load the complete recovery sheet")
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
	const handlePrintSalesmanSheet = async () => {
		const salesmanFilteredAccounts = await exportCustomers(selectedSalesman).catch(() => null)
		if (!salesmanFilteredAccounts) return alert("Unable to load the complete recovery sheet")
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

	if (isError && ledgerMode === "customer") return <p role="alert">Unable to load customer accounts.</p>
	if (isLoading && !ledgerData) {
		return <CustomerLedgerSkeleton />;
	}

	return (
		<div className="@container flex min-w-0 w-full flex-col gap-5 pb-8">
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

			<header className="flex flex-wrap items-center justify-between gap-3">
				<div className="flex items-center gap-3">
					<div className="grid size-11 place-items-center rounded-xl bg-primary/10 text-primary"><BookOpen className="size-6" /></div>
					<h1 className="text-2xl font-semibold tracking-tight">{ledgerMode === "customer" ? "Customer ledger" : "Vendor ledger"}</h1>
				</div>
				<Tabs value={ledgerMode} onValueChange={value => setLedgerMode(value === "vendor" ? "vendor" : "customer")} className="print:hidden">
					<TabsList aria-label="Ledger type">
						<TabsTrigger value="customer"><Users />Customers</TabsTrigger>
						<TabsTrigger value="vendor"><Building2 />Vendors</TabsTrigger>
					</TabsList>
				</Tabs>
			</header>

			{ledgerMode === "vendor" ? (
				<VendorLedgerView />
			) : (
			<>
				<Card className="flex-row flex-wrap items-center gap-3 overflow-visible p-4 print:hidden">
					<Select value={selectedSalesman} onValueChange={value => {
						if (!value) return;
						setSelectedSalesman(value);
						setAccountPage(1);
						setCustomerSearchTerm("");
						setSelectedCustomerId("");
					}}>
						<SelectTrigger aria-label="Filter by salesman" className="h-9! w-full sm:w-52">
							<UserCheck className="size-4 text-muted-foreground" />
							<SelectValue className="truncate">{selectedSalesman === "all" ? `All salesmen (${ledgerData?.accountCount ?? 0})` : selectedSalesman}</SelectValue>
						</SelectTrigger>
						<SelectContent>
							<SelectItem value="all">All salesmen ({ledgerData?.accountCount ?? 0})</SelectItem>
							{ledgerData?.staff.map(({ salesman, n }) => <SelectItem key={salesman} value={salesman}>{salesman} ({n})</SelectItem>)}
						</SelectContent>
					</Select>
					<div className="relative min-w-0 flex-[1_1_19rem]" ref={dropdownRef}>
						<div className="relative flex items-center">
							<Search className="size-4 text-muted-foreground absolute left-3 pointer-events-none" />
							<Input
								aria-label="Find customer" value={customerSearchTerm}
								onChange={(e) => {
									setCustomerSearchTerm(e.target.value); setSearchPage(1);
									setIsDropdownOpen(true);
								}}
								onFocus={() => setIsDropdownOpen(true)}
								placeholder={currentAccount.id !== "none" ? `Selected: ${currentAccount.name}` : "Type customer name, route, or ID..."}
								className="h-9 pl-9 pr-16 bg-background"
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
										<p className="text-xs font-bold text-foreground">No customers found</p>
										<p className="text-[11px] text-muted-foreground leading-normal">
											Try another salesman or add a customer.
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
											Add customer
										</Button>
									</div>
								) : suggestions.isLoading || suggestions.isError ? (
									<div className="p-3 text-center text-xs">{suggestions.isLoading ? "Searching..." : "Unable to search customers"}</div>
								) : suggestedAccounts.length === 0 ? (
									<div className="p-3 text-center text-xs text-muted-foreground">
										No customer found matching &ldquo;{customerSearchTerm}&rdquo;
									</div>
								) : (
									<div className="max-h-60 overflow-y-auto divide-y divide-border/40 p-1">
										<div className="px-2 py-1 text-[10px] font-semibold text-muted-foreground uppercase tracking-wider">
											Suggestions ({suggestions.data?.accountPagination.totalCount ?? 0})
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
										<ReportPager label="Customer suggestions" info={suggestions.data?.accountPagination} onChange={setSearchPage} />
									</div>
								)}
							</div>
						)}
					</div>

					<div className="flex flex-wrap gap-2">
						<Button variant="outline" className="h-9" onClick={() => setIsAddCustomerOpen(true)}><UserPlus />New customer</Button>
						<Button variant="outline" className="h-9" disabled={!hasSelectedAccount} onClick={() => {
							setNewOpeningBal(currentAccount.openingBalance);
							setIsOpeningBalOpen(true);
						}}><PlusCircle />Opening balance</Button>
						{hasSelectedAccount && currentAccount.id !== "walkin" && <GroupLedger key={currentAccount.id} customer={currentAccount.id} name={currentAccount.name} />}
						<Button className="h-9" disabled={!hasSelectedAccount} onClick={() => setIsRecoveryOpen(true)}><Plus />Record recovery</Button>
					</div>
				</Card>

			{/* SALESMAN COMBINED RECOVERY SHEET (Shown when a specific Salesman is filtered) */}
			{selectedSalesman !== "all" && salesmanFilteredAccounts.length > 0 && (
				<div className="rounded-2xl border border-emerald-500/30 bg-emerald-500/5 p-4 sm:p-5 shadow-xs space-y-3">
					<div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3">
						<div>
							<div className="flex items-center gap-2">
								<UserCheck className="size-4 text-emerald-600" />
								<h3 className="text-sm font-bold text-foreground">
									Recovery sheet &middot; {selectedSalesman}
								</h3>
								<Badge variant="secondary" className="text-[10px] font-mono">
									{ledgerData?.accountPagination.totalCount} Customers
								</Badge>
							</div>
							<p className="text-xs text-muted-foreground mt-0.5">
								Total receivable{" "}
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
								className="h-8"
							>
								<MessageCircle className="size-3.5 text-emerald-600" />
								WhatsApp
							</Button>
							<Button
								type="button"
								size="sm"
								variant="outline"
								onClick={handlePrintSalesmanSheet}
								className="h-8"
							>
								<Printer className="size-3.5" />
								Print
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
					<ReportPager label="Recovery accounts" info={ledgerData?.accountPagination} onChange={p => { selectCustomer(currentAccount.id); setAccountPage(p) }} />
				</div>
			)}

			{/* CUSTOMER PROFILE & TRANSACTIONS TABLE */}
			{!hasSelectedAccount ? (
				<Card className="items-center gap-3 py-12 text-center">
					<BookOpen className="size-7 text-muted-foreground" />
					<h2 className="font-semibold">Select a customer to view their statement</h2>
					<Button variant="outline" onClick={() => setIsAddCustomerOpen(true)}><UserPlus />New customer</Button>
				</Card>
			) : (
				<>
					<Card className="gap-0 py-0">
					<div className="flex flex-wrap items-center justify-between gap-4 border-b p-5">
						<div className="space-y-1.5">
							<div className="flex items-center gap-2.5 flex-wrap">
								<h2 className="text-xl font-semibold tracking-tight wrap-anywhere">
									{currentAccount.name}
								</h2>
								<Badge variant="secondary" className="text-xs font-bold font-mono">
									{currentAccount.id}
								</Badge>
								{(currentAccount.defaultDiscountPercent || 0) > 0 && (
									<Badge className="text-xs font-bold font-mono bg-emerald-500/15 text-emerald-700 dark:text-emerald-400 border border-emerald-500/30">
										Discount {currentAccount.defaultDiscountPercent}%
									</Badge>
								)}
							</div>
							<div className="flex flex-wrap items-center gap-4 text-xs text-muted-foreground">
								<span className="flex items-center gap-1.5 font-medium">
									<MapPin className="size-3.5 text-primary" />
									<strong className="text-foreground">{currentAccount.route}</strong> ({currentAccount.city})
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

						<div className="flex items-center gap-2 flex-wrap print:hidden">
							<Button
								variant="outline"
								size="sm"
								onClick={() => openEditCustomer(currentAccount)}
								className="h-8"
							>
								<Edit2 className="size-3.5 text-primary" />
								Edit Customer
							</Button>
							<Button
								variant="outline"
								size="sm"
								onClick={handleDownloadPdf}
								className="h-8"
							>
								<Download className="size-3.5 text-rose-600" />
								PDF
							</Button>
							<Button
								variant="outline"
								size="sm"
								disabled={!statement.data} onClick={handleWhatsAppStatement}
								className="h-8"
							>
								<MessageCircle className="size-3.5 text-emerald-600" />
								WhatsApp
							</Button>
							<Button
								variant="outline"
								size="sm"
								onClick={() => window.print()}
								className="h-8"
							>
								<Printer className="size-3.5" />
								Print
							</Button>
						</div>
					</div>

					<div className="grid grid-cols-1 gap-px bg-border @sm:grid-cols-2 @4xl:grid-cols-4">
							{[
								{ label: "Opening balance", value: currentAccount.openingBalance, icon: BookOpen },
								{ label: "Total debits", value: statement.data && totalDebits, icon: ArrowUpRight },
								{ label: "Total credits", value: statement.data && totalCredits, icon: ArrowDownLeft },
								{ label: "Current balance", value: currentAccount.currentBalance, icon: CreditCard, current: true },
							].map(({ label, value, icon: Icon, current }) => (
								<div key={label} className="min-w-0 bg-card px-5 py-4">
									<div className="flex items-center gap-2 text-sm text-muted-foreground">
										<Icon className={cn("size-4", current && "text-primary")} />{label}
									</div>
									<p className="mt-1.5 text-xl font-semibold tracking-tight tabular-nums wrap-anywhere">
										{value == null ? <>&mdash;</> : <><span className="text-sm font-medium text-muted-foreground">Rs.</span> {value.toLocaleString()}</>}
									</p>
									{current && currentAccount.creditLimit > 0 && (
										<div className="mt-2 flex items-center gap-2 text-xs text-muted-foreground">
											<div className="h-1.5 flex-1 overflow-hidden rounded-full bg-muted">
												<div className="h-full rounded-full bg-primary" style={{ width: `${creditPercent}%` }} />
											</div>
											{creditPercent}% of limit
										</div>
									)}
								</div>
							))}
						</div>
					</Card>

					{/* LEDGER TRANSACTIONS STATEMENT */}
					<div className="rounded-2xl border bg-card shadow-xs overflow-hidden flex flex-col">
						<div className="flex flex-wrap items-center justify-between gap-3 border-b p-4">
							<div className="flex items-center gap-2">
								<FileText className="size-4 text-primary" />
								<h2 className="font-semibold">Transactions</h2>
								{statement.data && <Badge variant="secondary">{statement.data.pagination.totalCount}</Badge>}
							</div>
							<div className="flex flex-wrap items-center gap-3">
								<div className="flex items-center gap-1.5">
									<span className="text-[11px] font-semibold text-muted-foreground">From</span>
									<Input
										type="date"
										aria-label="From date" value={fromDate}
										onChange={(e) => { setFromDate(e.target.value); setPage(1) }}
										className="h-9 w-40 bg-background"
									/>
								</div>
								<div className="flex items-center gap-1.5">
									<span className="text-[11px] font-semibold text-muted-foreground">To</span>
									<Input
										type="date"
										aria-label="To date" value={toDate}
										onChange={(e) => { setToDate(e.target.value); setPage(1) }}
										className="h-9 w-40 bg-background"
									/>
								</div>
								{(fromDate || toDate) && (
									<Button
										type="button"
										variant="ghost"
										size="sm"
										onClick={() => {
											setFromDate(""); setPage(1);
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
										onChange={(e) => { setSearchFilter(e.target.value); setPage(1) }}
										aria-label="Search transactions" placeholder="Voucher or note"
										className="h-9 pl-8 bg-background"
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
							<table className="w-full text-left text-sm tabular-nums">
								<thead className="border-b bg-muted/50 text-xs text-muted-foreground [&_th]:whitespace-nowrap [&_th]:px-3.5 [&_th]:py-3 [&_th]:font-medium">
									<tr>
										<th>Date</th>
										<th>Voucher</th>
										<th className="min-w-48">Details</th>
										<th>Staff</th>
										<th className="text-right">Debit (Rs.)</th>
										<th className="text-right">Credit (Rs.)</th>
										<th className="text-right">Balance (Rs.)</th>
										<th className="w-10"><span className="sr-only">Actions</span></th>
									</tr>
								</thead>
								<tbody className="divide-y divide-border">
									{statement.isLoading || statement.isError ? (
										<tr><td colSpan={8} className="p-4 text-center">{statement.isError ? "Unable to load statement" : "Loading statement..."}</td></tr>
									) : filteredTransactions.length === 0 ? (
										<tr>
											<td colSpan={8} className="py-12 text-center text-muted-foreground text-xs">
												No transactions to show.
											</td>
										</tr>
									) : (
										filteredTransactions.map((tx) => {
											const daysInfo = getDaysAgoInfo(tx.date);
											return (
											<tr key={tx.id} className="hover:bg-muted/30 transition-colors">
												<td className="py-3 px-3.5 font-sans font-medium text-foreground whitespace-nowrap">
													<div>{tx.date}</div>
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
												<td className="py-3 px-3.5 font-medium text-foreground whitespace-nowrap">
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
												<div className="mt-1 text-xs font-normal text-muted-foreground">{tx.type}</div>
												</td>
												<td className="py-3 px-3.5 wrap-anywhere text-muted-foreground">
													{tx.description}
												</td>
												<td className="py-3 px-3.5 font-sans text-muted-foreground whitespace-nowrap">
													{tx.collectorOrCashier || "—"}
												</td>
												<td className="py-3 px-3.5 text-right font-medium">
													{tx.debit > 0 ? tx.debit.toLocaleString() : "—"}
												</td>
												<td className="py-3 px-3.5 text-right font-medium text-emerald-700 dark:text-emerald-400">
													{tx.credit > 0 ? tx.credit.toLocaleString() : "—"}
												</td>
												<td className="py-3 px-3.5 text-right font-semibold text-foreground">
													{tx.balance.toLocaleString()}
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

						<ReportPager label="Customer statement" info={statement.data?.pagination} onChange={setPage} />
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
