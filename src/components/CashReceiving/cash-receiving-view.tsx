"use client";
import { ReportPager } from "@/components/report-pager"
import { useVendorList } from "@/components/Vendors/use-vendor-statement"
import { amountIssue, receiptIssue } from "@/lib/payment-checks";
import { correctionFetch } from "@/lib/api/correction";
import { submitOnce } from "@/lib/api/submit-once";

import React, { useState, useEffect } from "react";
import { useQueryClient } from "@tanstack/react-query";
import { queryKeys } from "@/lib/query-keys";
import { addLedgerTransaction } from "@/lib/api/ledger/ledger-api";
import { fetchBankAccounts, type BankAccountItem } from "@/lib/api/bank-accounts/bank-accounts-api";
import { CustomerSearchSelect } from "@/components/Counter/customer-search-select";
import { EditReceiptDialog } from "@/components/CashReceiving/edit-receipt-dialog";
import type { CustomerProfile } from "@/components/Counter/types";
import { BRANCH_LABEL, BRAND_NAME_UPPER, BRAND_NAME_WITH_BRANCH } from "@/lib/branch-config";
import { useSession } from "@/lib/auth-client";
import { escapeHtml } from "@/lib/security/html-escape";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Badge } from "@/components/ui/badge";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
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
	Receipt,
	Banknote,
	Landmark,
	Printer,
	Pencil,
	CheckCircle2,
	AlertTriangle,
	Loader2,
	RefreshCw,
	Paperclip,
	ExternalLink,
	ArrowDownLeft,
	ArrowUpRight,
	FileCheck2,
	Search,
	Trash2,
} from "lucide-react";

interface ReceiptRow {
	id: string;
	direction?: "IN" | "OUT";
	partyType?: "Customer" | "Vendor";
	customerId: string;
	customerName: string;
	customerPhone: string;
	customerCity: string;
	voucherNumber: string;
	transactionType: string;
	rawTransactionType?: string;
	description: string;
	note?: string;
	paymentMode?: "Cash" | "Online / Bank" | "Cheque";
	bankAccountId?: string | null;
	chequeNumber?: string;
	chequeBank?: string;
	chequeDueDate?: string;
	amount: number;
	runningBalance: number;
	collectorName: string;
	proofUrl: string | null;
	transactionDate: string;
	editable?: boolean;
}

export function CashReceivingView() {
	const queryClient = useQueryClient();
	const { data: session } = useSession();

	const [direction, setDirection] = useState<"IN" | "OUT">("IN");
	const [payoutPartyType, setPayoutPartyType] = useState<"Vendor" | "Customer">("Vendor");
	const [vendorSearch,setVendorSearch] = useState("")
	const [vendorPage,setVendorPage] = useState(1)
	const vendorQuery = useVendorList(vendorSearch,vendorPage)
	const vendorsList = vendorQuery.data?.vendors ?? []
	const [selectedVendorId, setSelectedVendorId] = useState<string>("");
	const [selectedCustomer, setSelectedCustomer] = useState<CustomerProfile | null>(null);
	const [paymentMode, setPaymentMode] = useState<"Cash" | "Online / Bank" | "Cheque">("Cash");
	const [amount, setAmount] = useState<string>("");
	const [receivingDate, setReceivingDate] = useState<string>("");
	const [notes, setNotes] = useState<string>("");
	const [chequeNumber, setChequeNumber] = useState<string>("");
	const [chequeBank, setChequeBank] = useState<string>("");
	const [chequeDueDate, setChequeDueDate] = useState<string>("");
	const [bankAccounts, setBankAccounts] = useState<BankAccountItem[]>([]);
	const [selectedBankId, setSelectedBankId] = useState<string>("");
	const [teamStaff, setTeamStaff] = useState<{ id: string; name: string; role: string }[]>([]);
	const [collectorName, setCollectorName] = useState<string>("");
	const [isCustomCollector, setIsCustomCollector] = useState(false);

	const [slipUrl, setSlipUrl] = useState<string>("");
	const [isUploadingSlip, setIsUploadingSlip] = useState(false);
	const uploadVersion = React.useRef(0);
	useEffect(() => {
		uploadVersion.current++;
		setIsUploadingSlip(false);
		setSlipUrl("");
		setSelectedBankId("");
	}, [direction, payoutPartyType, selectedVendorId, selectedCustomer?.id, paymentMode]);

	const [receipts, setReceipts] = useState<ReceiptRow[]>([]);
	const [editingReceipt, setEditingReceipt] = useState<ReceiptRow | null>(null);
	const [deleteTargetReceipt, setDeleteTargetReceipt] = useState<ReceiptRow | null>(null);
	const [isDeletingReceipt, setIsDeletingReceipt] = useState(false);
	const [searchInput, setSearchInput] = useState("");
	const [activeSearch, setActiveSearch] = useState("");
	const [fromDate, setFromDate] = useState("");
	const [toDate, setToDate] = useState("");
	const [todayLabel, setTodayLabel] = useState("");
	const [isLoadingReceipts, setIsLoadingReceipts] = useState(true);
	const [isSubmitting, setIsSubmitting] = useState(false);
	const [notice, setNotice] = useState<{ type: "success" | "error"; text: string } | null>(null);

	const [info,setInfo] = useState<{page:number;totalPages:number;totalCount:number}>()
	const request = React.useRef(0)
	const loadReceipts = async (opts?: { page?:number; search?: string; startDate?: string; endDate?: string }) => {
		const version = ++request.current;
		setIsLoadingReceipts(true);
		try {
			const s = opts?.search !== undefined ? opts.search : activeSearch;
			const sd = opts?.startDate !== undefined ? opts.startDate : fromDate;
			const ed = opts?.endDate !== undefined ? opts.endDate : toDate;
			const params = new URLSearchParams();
			if (s.trim()) params.set("search", s.trim());
			if (sd) params.set("startDate", sd);
			if (ed) params.set("endDate", ed);
			params.set("page", String(opts?.page ?? 1));
			const qs = params.toString();
			const res = await fetch(qs ? `/api/cash-receiving?${qs}` : "/api/cash-receiving");
			const json = await res.json();
			if (json.success && Array.isArray(json.data)) {
				if (version !== request.current) return;
				setReceipts(json.data); setInfo(json.pagination);
			}
		} catch (err) {
			console.error("Failed to fetch receipts:", err);
		} finally {
			if(version===request.current) setIsLoadingReceipts(false);
		}
	};

	const handleSearchSubmit = (e: React.FormEvent) => {
		e.preventDefault();
		const trimmed = searchInput.trim();
		setActiveSearch(trimmed);
		void loadReceipts({ search: trimmed, startDate: fromDate, endDate: toDate });
	};

	const handleConfirmDeleteReceipt = async () => {
		if (!deleteTargetReceipt) return;
		setIsDeletingReceipt(true);
		try {
			const res = await correctionFetch(`/api/cash-receiving/${encodeURIComponent(deleteTargetReceipt.id)}`, {
				method: "DELETE",
			});
			const json = await res.json();
			if (!res.ok || !json.success) {
				throw new Error(json.error || "Failed to delete receipt");
			}
			const deleted = deleteTargetReceipt;
			setDeleteTargetReceipt(null);
			setNotice({
				type: "success",
				text: json.message || `Receipt ${deleted.voucherNumber} deleted.`,
			});
			queryClient.invalidateQueries({ queryKey: queryKeys.ledger.all });
			queryClient.invalidateQueries({ queryKey: queryKeys.customers.all });
			if (deleted.partyType !== "Vendor" && selectedCustomer?.id === deleted.customerId && json.data?.newBalance !== undefined) {
				setSelectedCustomer((prev) =>
					prev ? { ...prev, currentBalance: json.data.newBalance } : prev
				);
			}
			if (deleted.partyType === "Vendor" && json.data?.newBalance !== undefined) {
				void vendorQuery.refetch();
			}
			await loadReceipts();
		} catch (err: any) {
			setNotice({ type: "error", text: err?.message || "Failed to delete receipt" });
		} finally {
			setIsDeletingReceipt(false);
		}
	};

	useEffect(() => {
		setTodayLabel(new Date().toLocaleDateString("en-GB"));
		const todayPkt = new Date(Date.now() + 5 * 60 * 60 * 1000).toISOString().split("T")[0];
		setReceivingDate(todayPkt);
		void loadReceipts({ search: "", startDate: "", endDate: "" });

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
					let savedCollector = "";
					try {
						savedCollector = (localStorage.getItem(COLLECTOR_STORAGE_KEY) || "").trim();
					} catch {
						savedCollector = "";
					}
					if (savedCollector) {
						const inTeam = active.some((m: any) => m.name === savedCollector);
						if (!inTeam) setIsCustomCollector(true);
						setCollectorName(savedCollector);
					} else {
						setCollectorName((prev) => prev || session?.user?.name || active[0]?.name || "Counter Cashier");
					}
				}
			})
			.catch(console.error);
	}, [session?.user?.name]);

const COLLECTOR_STORAGE_KEY = "sarfraz_cash_collected_by";

	const updateCollectorName = (value: string) => {
		setCollectorName(value);
		try {
			if (value.trim()) {
				localStorage.setItem(COLLECTOR_STORAGE_KEY, value.trim());
			} else {
				localStorage.removeItem(COLLECTOR_STORAGE_KEY);
			}
		} catch {
			// ignore storage access restrictions
		}
	};

	const handleUploadSlip = async (file: File) => {
		const version = ++uploadVersion.current;
		setSlipUrl("");
		setIsUploadingSlip(true);
		try {
			const fd = new FormData();
			fd.append("file", file);
			fd.append("folder", "payment-slips");
			const res = await fetch("/api/upload", { method: "POST", body: fd });
			const json = await res.json();
			if (!res.ok || !json.success) {
				throw new Error(json.error || "Upload failed");
			}
			if (version === uploadVersion.current) setSlipUrl(json.url);
		} catch (err: any) {
			if (version === uploadVersion.current) setNotice({ type: "error", text: err.message || "Failed to upload slip" });
		} finally {
			if (version === uploadVersion.current) setIsUploadingSlip(false);
		}
	};

	const printReceiptSlip = (rec: {
		voucherNumber: string;
		customerName: string;
		customerPhone?: string;
		transactionType: string;
		amount: number;
		runningBalance: number;
		collectorName: string;
		description: string;
		dateStr: string;
	}) => {
		const win = window.open("", "_blank", "width=400,height=600");
		if (!win) return;

		win.document.write(`<!DOCTYPE html>
<html>
<head>
  <title>Receipt ${escapeHtml(rec.voucherNumber)} - ${escapeHtml(BRAND_NAME_WITH_BRANCH)}</title>
  <style>
    @page { size: 80mm auto; margin: 0mm; }
    * { box-sizing: border-box; }
    body { font-family: Arial, sans-serif; width: 68mm; max-width: 68mm; margin: 0; padding: 2mm 3mm 2mm 1.5mm; font-size: 11.5px; color: #111; }
    .box { border: 1.5px solid #222; padding: 6px; margin-top: 6px; }
    .row { display: flex; justify-content: space-between; padding: 2px 0; }
  </style>
</head>
<body>
  <div style="text-align:center;border-bottom:1.5px solid #222;padding-bottom:4px;">
    <div style="font-size:16px;font-weight:700;">${escapeHtml(BRAND_NAME_UPPER)}</div>
    <div style="font-size:11px;font-weight:600;">PAYMENT RECEIPT SLIP</div>
    ${BRANCH_LABEL ? `<div style="font-size:10px;color:#444;margin-top:1px;">${escapeHtml(BRANCH_LABEL)}</div>` : ""}
  </div>
  <div style="margin-top:6px;line-height:1.45;">
    <div class="row"><span><strong>Receipt #:</strong> ${escapeHtml(rec.voucherNumber)}</span><span>${escapeHtml(rec.dateStr)}</span></div>
    <div><strong>Party:</strong> ${escapeHtml(rec.customerName)}</div>
    ${rec.customerPhone ? `<div><strong>Phone:</strong> ${escapeHtml(rec.customerPhone)}</div>` : ""}
    <div><strong>Mode:</strong> ${escapeHtml(rec.transactionType)}</div>
    <div><strong>Received By:</strong> ${escapeHtml(rec.collectorName)}</div>
  </div>
  <div class="box">
    <div class="row" style="font-size:14px;font-weight:700;">
      <span>Amount Received:</span>
      <span>Rs. ${rec.amount.toLocaleString()}</span>
    </div>
    <div class="row" style="border-top:1px dashed #666;margin-top:4px;padding-top:4px;font-weight:700;">
      <span>Remaining Balance:</span>
      <span>Rs. ${rec.runningBalance.toLocaleString()}</span>
    </div>
  </div>
  ${rec.description ? `<div style="margin-top:5px;font-size:10.5px;"><strong>Note:</strong> ${escapeHtml(rec.description)}</div>` : ""}
  <div style="text-align:center;margin-top:8px;font-size:10px;border-top:1px solid #222;padding-top:4px;">
    Thank you for your payment!
  </div>
  <script>window.onload = () => { window.print(); };</script>
</body>
</html>`);
		win.document.close();
	};

	const partyReady = direction === "OUT" && payoutPartyType === "Vendor"
		? vendorsList.some(v => v.id === selectedVendorId) : selectedCustomer?.id && selectedCustomer.id !== "walkin";
	const paymentIssue = isUploadingSlip ? "Wait for the slip to finish uploading." : !partyReady ? "Choose a customer or vendor."
		: paymentMode === "Cash" ? amountIssue(Number(amount))
		: receiptIssue(Number(amount), bankAccounts.find(b => b.id === selectedBankId)?.id,
			direction === "IN" && paymentMode === "Online / Bank", slipUrl, paymentMode === "Cheque" ? chequeNumber : undefined);

	const handleSubmit = async (e: React.FormEvent) => {
		e.preventDefault();
		if (isSubmitting) return;
		if (paymentIssue) return setNotice({ type: "error", text: paymentIssue });
		setNotice(null);
		const amtNum = Number(amount);
		const usesBank = paymentMode !== "Cash";

		const selectedBank = bankAccounts.find((b) => b.id === selectedBankId);
		const bankTag =
			usesBank && selectedBank
				? ` [${selectedBank.bankName} - ${selectedBank.accountNumber}]`
				: "";
		const finalCollector = collectorName.trim() || "Counter Cashier";

		if (direction === "OUT" && payoutPartyType === "Vendor") {
			const selectedVendor = vendorsList.find((v) => v.id === selectedVendorId);
			if (!selectedVendor) {
				setNotice({ type: "error", text: "Please select a Vendor to pay." });
				return;
			}
			setIsSubmitting(true);
			try {
				const vRes = await submitOnce(`/api/vendors/${encodeURIComponent(selectedVendor.id)}/ledger`, {
					method: "POST",
					headers: { "Content-Type": "application/json" },
					body: JSON.stringify({
						transactionType: "PAYMENT",
						amount: amtNum,
						paymentMode,
						bankAccountId: usesBank ? selectedBankId || undefined : undefined,
						chequeNumber: paymentMode === "Cheque" ? chequeNumber.trim() : undefined,
						chequeBank: paymentMode === "Cheque" ? chequeBank.trim() || undefined : undefined,
						chequeDueDate: paymentMode === "Cheque" ? chequeDueDate || undefined : undefined,
						description: notes.trim() ? `${notes.trim()}${bankTag}` : `Vendor payment (${paymentMode})${bankTag}`,
						proofAttachmentUrl: slipUrl || undefined,
						transactionDate: receivingDate || undefined,
					}),
				});
				const vJson = await vRes.json();
				if (!vRes.ok) {
					throw new Error(vJson.error || "Failed to record vendor payment");
				}
				const newBal = Number(vJson.updatedBalance ?? Math.max(0, selectedVendor.currentBalance - amtNum));
				void vendorQuery.refetch();
				setAmount("");
				setNotes("");
				setSelectedBankId("");
				setSlipUrl("");
				setChequeNumber("");
				setChequeBank("");
				setChequeDueDate("");
				setNotice({
					type: "success",
					text: `Paid Rs. ${amtNum.toLocaleString()} (${paymentMode}) to ${selectedVendor.name}. Remaining Payable: Rs. ${newBal.toLocaleString()}`,
				});
				await loadReceipts();
			} catch (err: unknown) {
				setNotice({
					type: "error",
					text: err instanceof Error ? err.message : "Failed to record vendor payment",
				});
			} finally {
				setIsSubmitting(false);
			}
			return;
		}

		if (!selectedCustomer?.id || selectedCustomer.id === "walkin") {
			setNotice({ type: "error", text: "Please select a registered Khata customer." });
			return;
		}

		const mappedTxType =
			direction === "IN"
				? paymentMode === "Cash"
					? "Cash Recovery"
					: paymentMode === "Online / Bank"
					? "Bank Transfer"
					: "Cheque Receipt"
				: paymentMode === "Cash"
				? "Cash Payout"
				: paymentMode === "Online / Bank"
				? "Online Payout"
				: "Cheque Payout";

		const desc = notes.trim()
			? `${notes.trim()}${bankTag}`
			: `${direction === "IN" ? "Payment collected" : "Payout issued"} by ${finalCollector}${bankTag}`;

		setIsSubmitting(true);
		try {
			const res = await addLedgerTransaction(selectedCustomer.id, {
				amount: amtNum,
				transactionType: mappedTxType,
				paymentMethod: paymentMode,
				description: desc,
				collectorName: finalCollector,
				bankAccountId: usesBank ? selectedBankId || undefined : undefined,
				chequeNumber: paymentMode === "Cheque" ? chequeNumber.trim() : undefined,
				chequeBank: paymentMode === "Cheque" ? chequeBank.trim() || undefined : undefined,
				chequeDueDate: paymentMode === "Cheque" ? chequeDueDate || undefined : undefined,
				proofUrl: slipUrl || undefined,
				transactionDate: receivingDate || undefined,
			});

			const newBal = Number(
				(res as { data?: { newBalance?: number } })?.data?.newBalance ??
					(direction === "IN"
						? Math.max(0, (selectedCustomer.currentBalance || 0) - amtNum)
						: (selectedCustomer.currentBalance || 0) + amtNum)
			);
			const voucherNo =
				(res as { data?: { voucherNumber?: string } })?.data?.voucherNumber ||
				`VCH-${Date.now().toString().slice(-6)}`;

			queryClient.invalidateQueries({ queryKey: queryKeys.ledger.all });
			queryClient.invalidateQueries({ queryKey: queryKeys.customers.all });

			setSelectedCustomer((prev) => (prev ? { ...prev, currentBalance: newBal } : null));
			setAmount("");
			setNotes("");
			setSelectedBankId("");
			setSlipUrl("");
			setChequeNumber("");
			setChequeBank("");
			setChequeDueDate("");

			setNotice({
				type: "success",
				text: `${direction === "IN" ? "Received" : "Paid"} Rs. ${amtNum.toLocaleString()} (${paymentMode}) ${
					direction === "IN" ? "from" : "to"
				} ${selectedCustomer.name}. Remaining Bal: Rs. ${newBal.toLocaleString()}`,
			});

			await loadReceipts();

			const slipDateObj = receivingDate ? new Date(`${receivingDate}T12:00:00+05:00`) : new Date();
			printReceiptSlip({
				voucherNumber: voucherNo,
				customerName: selectedCustomer.name,
				customerPhone: selectedCustomer.phone,
				transactionType: mappedTxType,
				amount: amtNum,
				runningBalance: newBal,
				collectorName: finalCollector,
				description: desc,
				dateStr: slipDateObj.toLocaleDateString("en-GB", { day: "2-digit", month: "short", year: "numeric" }),
			});
		} catch (err: any) {
			setNotice({ type: "error", text: err.message || "Failed to record receiving" });
		} finally {
			setIsSubmitting(false);
		}
	};

	const selectedVendor = vendorsList.find((v) => v.id === selectedVendorId);
	const currentBal =
		direction === "OUT" && payoutPartyType === "Vendor"
			? Number(selectedVendor?.currentBalance || 0)
			: Number(selectedCustomer?.currentBalance || 0);
	const amtPreview = parseFloat(amount) || 0;
	const remainingPreview =
		direction === "OUT" && payoutPartyType === "Customer"
			? currentBal + amtPreview
			: currentBal - amtPreview;

	return (
		<div className="space-y-6 pb-16">
			{/* Page Heading — using font-bold text-foreground (no black font) */}
			<div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4 border-b pb-4">
				<div>
					<div className="flex items-center gap-2">
						<Receipt className="size-6 text-primary" />
						<h1 className="font-heading font-bold text-xl text-foreground">
							Cash, Online &amp; Cheque Management
						</h1>
					</div>
					<p className="text-xs text-muted-foreground mt-0.5">
						Receive customer payments or issue Cash, Online Bank, and Cheque payouts to Vendors &amp; Customers
					</p>
				</div>

				<Button
					type="button"
					variant="outline"
					size="sm"
					onClick={() => void loadReceipts()}
					className="h-8 text-xs gap-1.5 cursor-pointer self-start sm:self-auto"
				>
					<RefreshCw className="size-3.5" />
					Refresh Receipts
				</Button>
			</div>

			{notice && (
				<div
					className={`p-3 rounded-xl border text-xs flex items-center gap-2 ${
						notice.type === "success"
							? "border-emerald-500/40 bg-emerald-500/10 text-emerald-700 dark:text-emerald-300"
							: "border-rose-500/40 bg-rose-500/10 text-rose-700 dark:text-rose-300"
					}`}
				>
					{notice.type === "success" ? (
						<CheckCircle2 className="size-4 shrink-0" />
					) : (
						<AlertTriangle className="size-4 shrink-0" />
					)}
					<span>{notice.text}</span>
				</div>
			)}

			<Tabs defaultValue="new-receipt" className="w-full space-y-4">
				<TabsList>
					<TabsTrigger value="new-receipt" className="cursor-pointer">
						New Payment Receipt
					</TabsTrigger>
					<TabsTrigger value="recent-receipts" className="cursor-pointer">
						Recent Cash &amp; Online Receipts ({info?.totalCount ?? 0})
					</TabsTrigger>
				</TabsList>

				<TabsContent value="new-receipt">
					{/* New Cash / Online Receipt Form */}
					<form
						onSubmit={handleSubmit}
						className="w-full rounded-2xl border bg-card p-5 shadow-xs space-y-4"
					>
					<div className="flex items-center justify-between border-b pb-2.5">
						<h2 className="font-heading font-semibold text-sm text-foreground">
							{direction === "IN" ? "New Payment Receipt (Inflow)" : "New Payout Entry (Outflow)"}
						</h2>
						<div className="grid grid-cols-2 gap-1 p-0.5 bg-muted rounded-lg border">
							<button
								type="button"
								onClick={() => setDirection("IN")}
								className={`px-2.5 py-1 rounded-md text-[11px] font-bold flex items-center gap-1 cursor-pointer transition-all ${
									direction === "IN"
										? "bg-emerald-600 text-white shadow-2xs"
										: "text-muted-foreground hover:text-foreground"
								}`}
							>
								<ArrowDownLeft className="size-3" />
								Receive
							</button>
							<button
								type="button"
								onClick={() => setDirection("OUT")}
								className={`px-2.5 py-1 rounded-md text-[11px] font-bold flex items-center gap-1 cursor-pointer transition-all ${
									direction === "OUT"
										? "bg-rose-600 text-white shadow-2xs"
										: "text-muted-foreground hover:text-foreground"
								}`}
							>
								<ArrowUpRight className="size-3" />
								Pay / Out
							</button>
						</div>
					</div>

					{direction === "OUT" && (
						<div className="space-y-1.5">
							<label className="text-xs font-semibold text-foreground">Pay To *</label>
							<div className="grid grid-cols-2 gap-2">
								<button
									type="button"
									onClick={() => setPayoutPartyType("Vendor")}
									className={`py-1.5 px-3 rounded-lg text-xs font-semibold border cursor-pointer ${
										payoutPartyType === "Vendor"
											? "bg-primary/10 border-primary text-primary"
											: "bg-background text-muted-foreground"
									}`}
								>
									Supplier / Vendor
								</button>
								<button
									type="button"
									onClick={() => setPayoutPartyType("Customer")}
									className={`py-1.5 px-3 rounded-lg text-xs font-semibold border cursor-pointer ${
										payoutPartyType === "Customer"
											? "bg-primary/10 border-primary text-primary"
											: "bg-background text-muted-foreground"
									}`}
								>
									Customer Refund
								</button>
							</div>
						</div>
					)}

					{direction === "OUT" && payoutPartyType === "Vendor" ? (
						<div className="space-y-1.5">
							<label className="text-xs font-semibold text-foreground">Select Vendor *</label>
							<Input placeholder="Search vendors" value={vendorSearch} onChange={e=>{setVendorSearch(e.target.value);setVendorPage(1);setSelectedVendorId("")}}/>
							<ReportPager label="Vendors" info={vendorQuery.data?.pagination} onChange={p=>{setVendorPage(p);setSelectedVendorId("")}}/>
							<select
								value={selectedVendorId}
								onChange={(e) => setSelectedVendorId(e.target.value)}
								className="w-full h-9 px-2.5 rounded-lg border text-xs bg-background font-semibold"
							>
								<option value="">-- Choose Vendor --</option>
								{vendorsList.map((v) => (
									<option key={v.id} value={v.id}>
										{v.name} {v.city ? `(${v.city})` : ""} — Bal: Rs. {v.currentBalance.toLocaleString()}
									</option>
								))}
							</select>
							{selectedVendor && (
								<div className="flex items-center justify-between text-xs px-3 py-2 rounded-lg bg-muted/40 border mt-1.5">
									<span className="text-muted-foreground">Current Vendor Payable:</span>
									<span className="font-mono font-bold text-rose-600">
										Rs. {currentBal.toLocaleString()}
									</span>
								</div>
							)}
						</div>
					) : (
						<div className="space-y-1.5">
							<label className="text-xs font-semibold text-foreground">
								Select Customer / Party *
							</label>
							<CustomerSearchSelect
								selectedCustomerId={selectedCustomer?.id}
								onSelectCustomer={(cust) => setSelectedCustomer(cust)}
							/>
							{selectedCustomer && selectedCustomer.id !== "walkin" && (
								<div className="flex items-center justify-between text-xs px-3 py-2 rounded-lg bg-muted/40 border mt-1.5">
									<span className="text-muted-foreground">Current Khata Balance:</span>
									<span className="font-mono font-bold text-rose-600">
										Rs. {currentBal.toLocaleString()}
									</span>
								</div>
							)}
						</div>
					)}

					{/* Payment Mode */}
					<div className="space-y-1.5">
						<label className="text-xs font-semibold text-foreground">Payment Mode *</label>
						<div className="grid grid-cols-3 gap-2">
							<button
								type="button"
								onClick={() => setPaymentMode("Cash")}
								className={`py-2 px-2 rounded-lg text-xs font-semibold border flex items-center justify-center gap-1 cursor-pointer transition-colors ${
									paymentMode === "Cash"
										? "bg-emerald-500/15 border-emerald-500 text-emerald-700 dark:text-emerald-300"
										: "bg-background text-muted-foreground hover:text-foreground"
								}`}
							>
								<Banknote className="size-3.5" />
								Cash
							</button>
							<button
								type="button"
								onClick={() => setPaymentMode("Online / Bank")}
								className={`py-2 px-2 rounded-lg text-xs font-semibold border flex items-center justify-center gap-1 cursor-pointer transition-colors ${
									paymentMode === "Online / Bank"
										? "bg-blue-500/15 border-blue-500 text-blue-700 dark:text-blue-300"
										: "bg-background text-muted-foreground hover:text-foreground"
								}`}
							>
								<Landmark className="size-3.5" />
								Online
							</button>
							<button
								type="button"
								onClick={() => setPaymentMode("Cheque")}
								className={`py-2 px-2 rounded-lg text-xs font-semibold border flex items-center justify-center gap-1 cursor-pointer transition-colors ${
									paymentMode === "Cheque"
										? "bg-amber-500/15 border-amber-500 text-amber-700 dark:text-amber-300"
										: "bg-background text-muted-foreground hover:text-foreground"
								}`}
							>
								<FileCheck2 className="size-3.5" />
								Cheque
							</button>
						</div>
					</div>

					{/* Bank Account selector for Online / Bank and Cheque */}
					{(paymentMode === "Online / Bank" || paymentMode === "Cheque") && (
						<div className="space-y-1.5">
							<label className="text-xs font-semibold text-foreground">
								{direction === "IN" ? "Receiving Bank Account" : "Paying From Bank Account (Deducts Balance)"}
							</label>
							<select
								value={selectedBankId}
								onChange={(e) => setSelectedBankId(e.target.value)}
								className="w-full h-9 px-2.5 rounded-lg border text-xs bg-background font-semibold"
							>
								<option value="">Select bank account...</option>
								{bankAccounts.map((b) => (
									<option key={b.id} value={b.id}>
										{b.bankName} — {b.accountTitle} ({b.accountNumber})
									</option>
								))}
							</select>
						</div>
					)}

					{/* Cheque Details */}
					{paymentMode === "Cheque" && (
						<div className="rounded-xl border bg-amber-500/5 border-amber-500/30 p-3 grid grid-cols-1 sm:grid-cols-3 gap-2.5">
							<div className="space-y-1">
								<label className="text-[11px] font-semibold text-foreground">Cheque # *</label>
								<Input
									placeholder="e.g. 482910"
									value={chequeNumber}
									onChange={(e) => setChequeNumber(e.target.value)}
									className="h-8 text-xs font-mono"
									required
								/>
							</div>
							<div className="space-y-1">
								<label className="text-[11px] font-semibold text-foreground">Cheque Bank</label>
								<Input
									placeholder="e.g. Meezan / HBL"
									value={chequeBank}
									onChange={(e) => setChequeBank(e.target.value)}
									className="h-8 text-xs"
								/>
							</div>
							<div className="space-y-1">
								<label className="text-[11px] font-semibold text-foreground">Due / Clearing Date</label>
								<Input
									type="date"
									value={chequeDueDate}
									onChange={(e) => setChequeDueDate(e.target.value)}
									className="h-8 text-xs font-mono"
								/>
							</div>
						</div>
					)}

					{/* Amount */}
					<div className="space-y-1.5">
						<div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
							<div className="space-y-1.5">
								<div className="flex items-center justify-between">
									<label className="text-xs font-semibold text-foreground">Amount Received (Rs.) *</label>
									{selectedCustomer && amtPreview > 0 && (
										<span className="text-[11px] font-mono text-muted-foreground">
											New Bal: <strong>Rs. {remainingPreview.toLocaleString()}</strong>
										</span>
									)}
								</div>
								<Input
									type="text"
									inputMode="decimal"
									placeholder="e.g. 15000"
									value={amount}
									onChange={(e) => {
										const cleaned = e.target.value.replace(/[^0-9.]/g, "");
										const parts = cleaned.split(".");
										const normalized =
											parts.length > 2 ? `${parts[0]}.${parts.slice(1).join("")}` : cleaned;
										setAmount(normalized);
									}}
									className="h-9 font-mono font-bold text-sm"
									required
								/>
							</div>

							<div className="space-y-1.5">
								<label htmlFor="cash-receiving-date" className="text-xs font-semibold text-foreground block">
									Receiving Date (Back-Date Allowed)
								</label>
								<Input
									id="cash-receiving-date"
									type="date"
									value={receivingDate}
									onChange={(e) => setReceivingDate(e.target.value)}
									className="h-9 font-mono text-xs font-semibold"
								/>
							</div>
						</div>
					</div>

					{/* Collector / Officer */}
					<div className="space-y-1.5">
						<div className="flex items-center justify-between">
							<label className="text-xs font-semibold text-foreground">Collected By</label>
							<button
								type="button"
								onClick={() => setIsCustomCollector((p) => !p)}
								className="text-[11px] font-semibold text-primary hover:underline cursor-pointer"
							>
								{isCustomCollector ? "Choose from Team" : "+ Type Custom Name"}
							</button>
						</div>
						{isCustomCollector || teamStaff.length === 0 ? (
							<Input
								value={collectorName}
								onChange={(e) => updateCollectorName(e.target.value)}
								placeholder="e.g. Shahmeer"
								className="h-9 text-xs"
							/>
						) : (
							<select
								value={collectorName}
								onChange={(e) => updateCollectorName(e.target.value)}
								className="w-full h-9 px-2.5 rounded-lg border text-xs bg-background font-semibold"
							>
								{teamStaff.map((m) => (
									<option key={m.id} value={m.name}>
										{m.name} ({m.role})
									</option>
								))}
							</select>
						)}
					</div>

					{/* Remarks & Slip Upload */}
					<div className="space-y-1.5">
						<label className="text-xs font-semibold text-foreground">Remarks / Reference</label>
						<Input
							value={notes}
							onChange={(e) => setNotes(e.target.value)}
							placeholder="e.g. Cash received at counter / Raast transfer"
							className="h-9 text-xs"
						/>
					</div>

					<div className="flex items-center justify-between gap-2 pt-1">
						<label className="inline-flex items-center gap-1.5 text-xs text-primary font-semibold cursor-pointer hover:underline">
							<Paperclip className="size-3.5" />
							<span>{isUploadingSlip ? "Uploading..." : slipUrl ? "Slip Attached" : "Attach Payment Slip"}</span>
							<input
								type="file"
								accept="image/*"
								className="hidden"
								onChange={(e) => {
									const f = e.target.files?.[0];
									if (f) handleUploadSlip(f);
								}}
							/>
						</label>
						{slipUrl && (
							<a
								href={slipUrl}
								target="_blank"
								rel="noopener noreferrer"
								className="text-[11px] text-muted-foreground hover:text-foreground inline-flex items-center gap-1"
							>
								View <ExternalLink className="size-3" />
							</a>
						)}
					</div>
					{paymentIssue && <p role="status" className="text-xs text-amber-700">{paymentIssue}</p>}
					<Button
						type="submit"
						disabled={isSubmitting || !!paymentIssue}
						className="w-full h-9 text-xs font-semibold gap-2 cursor-pointer"
					>
						{isSubmitting ? (
							<>
								<Loader2 className="size-3.5 animate-spin" />
								Saving Receipt...
							</>
						) : (
							<>
								<Printer className="size-3.5" />
								Save &amp; Print Receipt Slip
							</>
						)}
					</Button>
					</form>
				</TabsContent>

				<TabsContent value="recent-receipts">
					{/* Recent Cash & Online Receipts */}
					<div className="rounded-2xl border bg-card shadow-xs overflow-hidden">
					<div className="px-5 py-3.5 border-b bg-muted/20 flex flex-col gap-3">
						<div className="flex flex-wrap items-center justify-between gap-2">
							<div className="flex items-center gap-2">
								<h2 className="font-heading font-semibold text-sm text-foreground">
									Recent Cash &amp; Online Receipts ({info?.totalCount ?? 0})
								</h2>
								{todayLabel && (
									<Badge variant="outline" className="text-[11px] font-mono">
										Today: {todayLabel}
									</Badge>
								)}
							</div>
							<div className="flex flex-wrap items-center gap-2">
								<div className="flex items-center gap-1.5">
									<span className="text-[11px] font-semibold text-muted-foreground">From</span>
									<Input
										type="date"
										value={fromDate}
										onChange={(e) => {
											const val = e.target.value;
											setFromDate(val);
											void loadReceipts({ search: activeSearch, startDate: val, endDate: toDate });
										}}
										className="h-8 text-xs font-mono bg-background w-34"
									/>
								</div>
								<div className="flex items-center gap-1.5">
									<span className="text-[11px] font-semibold text-muted-foreground">To</span>
									<Input
										type="date"
										value={toDate}
										onChange={(e) => {
											const val = e.target.value;
											setToDate(val);
											void loadReceipts({ search: activeSearch, startDate: fromDate, endDate: val });
										}}
										className="h-8 text-xs font-mono bg-background w-34"
									/>
								</div>
								{(fromDate || toDate || activeSearch) && (
									<Button
										type="button"
										variant="ghost"
										size="sm"
										onClick={() => {
											setSearchInput("");
											setActiveSearch("");
											setFromDate("");
											setToDate("");
											void loadReceipts({ search: "", startDate: "", endDate: "" });
										}}
										className="h-8 px-2 text-xs text-muted-foreground cursor-pointer"
									>
										Clear
									</Button>
								)}
							</div>
						</div>

						<form onSubmit={handleSearchSubmit} className="flex items-center gap-2">
							<div className="relative flex-1 max-w-md">
								<Search className="size-3.5 absolute left-2.5 top-1/2 -translate-y-1/2 text-muted-foreground pointer-events-none" />
								<Input
									value={searchInput}
									onChange={(e) => setSearchInput(e.target.value)}
									placeholder="Search customer, voucher #, or collector..."
									className="h-8 text-xs pl-8 bg-background"
								/>
							</div>
							<Button type="submit" size="sm" variant="secondary" className="h-8 px-3 text-xs font-semibold gap-1.5 cursor-pointer">
								<Search className="size-3.5" />
								Search
							</Button>
						</form>
					</div>

					<ReportPager label="Receipts" info={info} onChange={page=>void loadReceipts({page})}/>
					{isLoadingReceipts ? (
						<div className="py-16 text-center text-xs text-muted-foreground">
							<Loader2 className="size-5 animate-spin mx-auto mb-2 text-primary" />
							Loading recent receipts...
						</div>
					) : receipts.length === 0 ? (
						<div className="py-16 text-center text-xs text-muted-foreground">
							No cash or online receipts recorded yet.
						</div>
					) : (
						<div className="overflow-x-auto">
							<table className="w-full text-xs text-left">
								<thead className="bg-muted/40 text-muted-foreground font-semibold border-b">
									<tr>
										<th className="py-2.5 px-3">Date</th>
										<th className="py-2.5 px-3">Receipt #</th>
										<th className="py-2.5 px-3">Customer</th>
										<th className="py-2.5 px-3">Mode</th>
										<th className="py-2.5 px-3 text-right">Amount</th>
										<th className="py-2.5 px-3 text-right">Actions</th>
									</tr>
								</thead>
								<tbody className="divide-y">
									{receipts.map((r) => (
										<tr key={r.id} className="hover:bg-muted/20">
											<td className="py-2.5 px-3 text-muted-foreground whitespace-nowrap">
												{new Date(r.transactionDate).toLocaleDateString("en-GB", {
													day: "2-digit",
													month: "short",
												})}
											</td>
											<td className="py-2.5 px-3 font-mono font-semibold text-primary">
												{r.voucherNumber}
											</td>
											<td className="py-2.5 px-3">
												<div className="font-semibold text-foreground flex items-center gap-1.5">
													<span>{r.customerName}</span>
													{r.partyType === "Vendor" && (
														<Badge variant="outline" className="text-[9px] px-1 py-0">
															Vendor
														</Badge>
													)}
												</div>
												<div className="text-[10px] text-muted-foreground">By {r.collectorName}</div>
											</td>
											<td className="py-2.5 px-3">
												<Badge
													variant="outline"
													className={
														r.direction === "OUT"
															? "text-[10px] bg-rose-500/10 text-rose-700 border-rose-500/30"
															: r.transactionType === "Cash Recovery"
															? "text-[10px] bg-emerald-500/10 text-emerald-700 border-emerald-500/30"
															: r.transactionType === "Cheque Receipt"
															? "text-[10px] bg-amber-500/10 text-amber-700 border-amber-500/30"
															: "text-[10px] bg-blue-500/10 text-blue-700 border-blue-500/30"
													}
												>
													{r.direction === "OUT" ? "OUT • " : ""}
													{r.transactionType}
												</Badge>
											</td>
											<td
												className={`py-2.5 px-3 text-right font-mono font-bold ${
													r.direction === "OUT"
														? "text-rose-700 dark:text-rose-400"
														: "text-emerald-700 dark:text-emerald-400"
												}`}
											>
												{r.direction === "OUT" ? "- " : "+ "}Rs. {r.amount.toLocaleString()}
											</td>
											<td className="py-2.5 px-3 text-right">
												<div className="flex items-center justify-end gap-1.5">
													{r.editable !== false && (
														<>
															<Button
																type="button"
																variant="ghost"
																size="xs"
																onClick={() => setEditingReceipt(r)}
																className="h-7 px-2 gap-1 text-[11px] cursor-pointer"
															>
																<Pencil className="size-3" />
																Edit
															</Button>
															<Button
																type="button"
																variant="ghost"
																size="xs"
																onClick={() => setDeleteTargetReceipt(r)}
																className="h-7 px-2 text-rose-600 hover:text-rose-700 hover:bg-rose-500/10 cursor-pointer"
																title="Delete receipt"
															>
																<Trash2 className="size-3.5" />
															</Button>
														</>
													)}
													<Button
														type="button"
														variant="outline"
														size="xs"
														onClick={() =>
															printReceiptSlip({
																voucherNumber: r.voucherNumber,
																customerName: r.customerName,
																customerPhone: r.customerPhone,
																transactionType: r.transactionType,
																amount: r.amount,
																runningBalance: r.runningBalance,
																collectorName: r.collectorName,
																description: r.description,
																dateStr: new Date(r.transactionDate).toLocaleDateString("en-GB", {
																	day: "2-digit",
																	month: "short",
																	year: "numeric",
																}),
															})
														}
														className="h-7 px-2 gap-1 text-[11px] cursor-pointer"
													>
														<Printer className="size-3" />
														Print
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
				</TabsContent>
			</Tabs>

			{editingReceipt && (
				<EditReceiptDialog
					receipt={editingReceipt}
					bankAccounts={bankAccounts}
					teamStaff={teamStaff}
					onClose={() => setEditingReceipt(null)}
					onSaved={(result) => {
						const edited = editingReceipt;
						setEditingReceipt(null);
						setNotice({
							type: "success",
							text: `Receipt for ${result.partyName} corrected from Rs. ${result.previousAmount.toLocaleString()} to Rs. ${result.newAmount.toLocaleString()}. Remaining Bal: Rs. ${result.newBalance.toLocaleString()}`,
						});
						queryClient.invalidateQueries({ queryKey: queryKeys.ledger.all });
						queryClient.invalidateQueries({ queryKey: queryKeys.customers.all });
						if (edited.partyType !== "Vendor" && selectedCustomer?.id === edited.customerId) {
							setSelectedCustomer((prev) =>
								prev ? { ...prev, currentBalance: result.newBalance } : prev
							);
						}
						if (edited.partyType === "Vendor") {
							void vendorQuery.refetch();
						}
						void loadReceipts();
					}}
				/>
			)}

			{/* Delete Receipt Confirmation Dialog */}
			<AlertDialog
				open={!!deleteTargetReceipt}
				onOpenChange={(open) => !open && !isDeletingReceipt && setDeleteTargetReceipt(null)}
			>
				<AlertDialogContent>
					<AlertDialogHeader>
						<div className="flex size-10 items-center justify-center rounded-full bg-destructive/10 text-destructive mb-2">
							<AlertTriangle className="size-5" />
						</div>
						<AlertDialogTitle>Are you sure you want to delete this receipt?</AlertDialogTitle>
						<AlertDialogDescription>
							This will permanently delete receipt{" "}
							<span className="font-semibold text-foreground">{deleteTargetReceipt?.voucherNumber}</span>{" "}
							for <span className="font-semibold text-foreground">{deleteTargetReceipt?.customerName}</span>{" "}
							(Rs. {deleteTargetReceipt?.amount?.toLocaleString()}) and reverse the customer/vendor and bank ledger balances.
						</AlertDialogDescription>
					</AlertDialogHeader>
					<AlertDialogFooter>
						<AlertDialogCancel
							onClick={() => setDeleteTargetReceipt(null)}
							disabled={isDeletingReceipt}
							className="cursor-pointer"
						>
							Cancel
						</AlertDialogCancel>
						<AlertDialogAction
							onClick={(e) => {
								e.preventDefault();
								void handleConfirmDeleteReceipt();
							}}
							disabled={isDeletingReceipt}
							className="bg-red-600 hover:bg-red-700 text-white font-medium cursor-pointer"
						>
							{isDeletingReceipt ? (
								<>
									<Loader2 className="size-3.5 animate-spin mr-1.5" />
									Deleting...
								</>
							) : (
								"Yes, Delete Receipt"
							)}
						</AlertDialogAction>
					</AlertDialogFooter>
				</AlertDialogContent>
			</AlertDialog>
		</div>
	);
}
