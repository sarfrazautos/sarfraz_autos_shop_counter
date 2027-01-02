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
import { Card } from "@/components/ui/card";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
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
	const previewBank = bankAccounts.find(b => b.id === selectedBankId);
	const amtPreview = parseFloat(amount) || 0;
	const remainingPreview =
		direction === "OUT" && payoutPartyType === "Customer"
			? currentBal + amtPreview
			: currentBal - amtPreview;

	return (
		<div className="@container w-full min-w-0 space-y-5 pb-8">
			<header className="flex flex-wrap items-center justify-between gap-3">
				<div className="flex items-center gap-3">
					<div className="grid size-11 place-items-center rounded-xl bg-primary/10 text-primary"><Receipt className="size-6" /></div>
					<h1 className="text-2xl font-semibold tracking-tight">Cash receive &amp; pay</h1>
				</div>
				<Button variant="outline" disabled={isLoadingReceipts} onClick={() => void loadReceipts()}>
					<RefreshCw className={isLoadingReceipts ? "animate-spin" : ""} />Refresh
				</Button>
			</header>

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

			<Tabs defaultValue="new-receipt" className="w-full min-w-0 gap-4">
				<TabsList aria-label="Payments">
					<TabsTrigger value="new-receipt">New payment</TabsTrigger>
					<TabsTrigger value="recent-receipts">History {info && <Badge variant="secondary">{info.totalCount}</Badge>}</TabsTrigger>
				</TabsList>
				<TabsContent value="new-receipt">
					<form onSubmit={handleSubmit} className="grid items-start gap-5 @4xl:grid-cols-[1.2fr_1fr]">
					<Card className="min-w-0 gap-4 overflow-visible p-5">
						<div className="flex flex-wrap items-center justify-between gap-3 border-b pb-4">
							<h2 className="text-base font-semibold">Payment details</h2>
							<div className="flex rounded-xl bg-muted p-1" role="group" aria-label="Payment direction">
								<Button type="button" variant="ghost" aria-pressed={direction === "IN"} onClick={() => setDirection("IN")}
									className="aria-pressed:bg-background aria-pressed:shadow-xs"><ArrowDownLeft />Receive</Button>
								<Button type="button" variant="ghost" aria-pressed={direction === "OUT"} onClick={() => setDirection("OUT")}
									className="aria-pressed:bg-background aria-pressed:shadow-xs"><ArrowUpRight />Pay</Button>
							</div>
						</div>
						{direction === "OUT" && (
							<div className="grid grid-cols-2 gap-2" role="group" aria-label="Pay to">
								{(["Vendor", "Customer"] as const).map(party => (
									<Button key={party} type="button" variant="outline" aria-pressed={payoutPartyType === party}
										onClick={() => setPayoutPartyType(party)} className="h-9 aria-pressed:border-primary aria-pressed:bg-primary/5 aria-pressed:text-primary">
										{party === "Vendor" ? "Vendor" : "Customer refund"}
									</Button>
								))}
							</div>
						)}
						{direction === "OUT" && payoutPartyType === "Vendor" ? (
							<div className="space-y-2">
								<label htmlFor="vendor-search" className="font-medium">Vendor</label>
								<Input id="vendor-search" type="search" placeholder="Search vendors" value={vendorSearch} onChange={e => {
									setVendorSearch(e.target.value); setVendorPage(1); setSelectedVendorId("");
								}} />
								<ReportPager label="Vendors" info={vendorQuery.data?.pagination} onChange={p => { setVendorPage(p); setSelectedVendorId("") }} />
								<Select value={selectedVendorId || null} onValueChange={id => setSelectedVendorId(id ?? "")}>
									<SelectTrigger aria-label="Vendor" className="h-10! w-full">
										<SelectValue className="truncate" placeholder={vendorQuery.isLoading ? "Loading vendors..." : vendorsList.length ? "Select vendor" : "No vendors found"}>{selectedVendor?.name}</SelectValue>
									</SelectTrigger>
									<SelectContent>
										{vendorsList.map(v => (
											<SelectItem key={v.id} value={v.id}>
												{v.name} {v.city && `(${v.city})`} &middot; Rs. {v.currentBalance.toLocaleString()}
											</SelectItem>
										))}
									</SelectContent>
								</Select>
							</div>
						) : (
							<div className="space-y-2">
								<p className="font-medium">Customer</p>
								<CustomerSearchSelect selectedCustomerId={selectedCustomer?.id} onSelectCustomer={cust => setSelectedCustomer(cust)} />
							</div>
						)}
						<div className="space-y-2">
							<p className="font-medium">Payment method</p>
							<div className="grid grid-cols-3 gap-2" role="group" aria-label="Payment method">
								{(["Cash", "Online / Bank", "Cheque"] as const).map(mode => (
									<Button key={mode} type="button" variant="outline" aria-pressed={paymentMode === mode}
										className="h-10 min-w-0 gap-1 px-1 text-xs aria-pressed:border-primary aria-pressed:bg-primary/5 aria-pressed:text-primary sm:text-sm"
										onClick={() => setPaymentMode(mode)}>
										{mode === "Cash" ? <Banknote /> : mode === "Cheque" ? <FileCheck2 /> : <Landmark />}
										{mode === "Online / Bank" ? "Online" : mode}
									</Button>
								))}
							</div>
						</div>
						{paymentMode !== "Cash" && (
							<div className="space-y-2">
								<label htmlFor="payment-bank" className="font-medium">{direction === "IN" ? "Receive into" : "Pay from"}</label>
								<Select value={selectedBankId || null} onValueChange={id => setSelectedBankId(id ?? "")}>
									<SelectTrigger id="payment-bank" className="h-10! w-full">
										<SelectValue className="truncate" placeholder="Select bank account">
											{previewBank && `${previewBank.bankName} / ${previewBank.accountNumber}`}
										</SelectValue>
									</SelectTrigger>
									<SelectContent>
										{bankAccounts.map(b => <SelectItem key={b.id} value={b.id}>{b.bankName} &middot; {b.accountTitle} ({b.accountNumber})</SelectItem>)}
									</SelectContent>
								</Select>
							</div>
						)}
					{/* Cheque Details */}
					{paymentMode === "Cheque" && (
						<div className="rounded-xl border bg-muted/30 p-3 grid grid-cols-1 @5xl:grid-cols-3 gap-2.5">
							<div className="space-y-1">
								<label htmlFor="chequeNumber" className="block text-xs font-medium">Cheque # *</label>
								<Input
									placeholder="e.g. 482910"
									id="chequeNumber" value={chequeNumber}
									onChange={(e) => setChequeNumber(e.target.value)}
									className="h-9"
									required
								/>
							</div>
							<div className="space-y-1">
								<label htmlFor="chequeBank" className="block text-xs font-medium">Cheque Bank</label>
								<Input
									placeholder="e.g. Meezan / HBL"
									id="chequeBank" value={chequeBank}
									onChange={(e) => setChequeBank(e.target.value)}
									className="h-9"
								/>
							</div>
							<div className="space-y-1">
								<label htmlFor="chequeDueDate" className="block text-xs font-medium">Due / Clearing Date</label>
								<Input
									type="date"
									id="chequeDueDate" value={chequeDueDate}
									onChange={(e) => setChequeDueDate(e.target.value)}
									className="h-9"
								/>
							</div>
						</div>
					)}

					<div className="grid gap-3 @2xl:grid-cols-2">
						<div className="min-w-0 space-y-1.5">
							<label htmlFor="payment-amount" className="block font-medium">{direction === "IN" ? "Amount received" : "Amount paid"} (Rs.)</label>
							<Input
									type="text"
									id="payment-amount" inputMode="decimal"
									placeholder="0.00"
									value={amount}
									onChange={(e) => {
										const cleaned = e.target.value.replace(/[^0-9.]/g, "");
										const parts = cleaned.split(".");
										const normalized =
											parts.length > 2 ? `${parts[0]}.${parts.slice(1).join("")}` : cleaned;
										setAmount(normalized);
									}}
									className="h-10 text-base font-semibold tabular-nums"
									required
								/>
							</div>

							<div className="space-y-1.5">
								<label htmlFor="cash-receiving-date" className="block text-sm font-medium">
									Payment date
								</label>
								<Input
									id="cash-receiving-date"
									type="date"
									value={receivingDate}
									onChange={(e) => setReceivingDate(e.target.value)}
									className="h-10 min-w-0"
								/>
							</div>
						</div>
					<div className="space-y-1.5">
						<label htmlFor="payment-note" className="block text-sm font-medium">Note or reference</label>
						<Input
							id="payment-note" value={notes}
							onChange={(e) => setNotes(e.target.value)}
							placeholder="Optional"
							className="h-9"
						/>
					</div>
					</Card>
					<Card className="min-w-0 gap-4 p-5">
						<div className="flex min-h-14 items-center justify-between gap-2 border-b pb-4">
							<h2 className="text-base font-semibold">{direction === "IN" ? "Receipt summary" : "Payout summary"}</h2>
							<Badge variant="secondary">{paymentMode}</Badge>
						</div>
						<div className="space-y-3 rounded-xl bg-muted/50 p-4 tabular-nums">
							<div className="flex flex-wrap items-center justify-between gap-2">
								<span className="text-muted-foreground">{direction === "OUT" && payoutPartyType === "Vendor" ? "Vendor payable" : "Customer balance"}</span>
								<span className="font-medium">{partyReady ? `Rs. ${currentBal.toLocaleString()}` : <>&mdash;</>}</span>
							</div>
							<div className="flex flex-wrap items-center justify-between gap-2">
								<span className="text-muted-foreground">{direction === "IN" ? "Receiving" : "Paying"}</span>
								<strong className="text-lg font-semibold">Rs. {amtPreview.toLocaleString()}</strong>
							</div>
							<div className="flex flex-wrap items-center justify-between gap-2 border-t pt-3">
								<span className="font-medium">Estimated balance</span>
								<span className="font-semibold">{partyReady && amtPreview > 0 ? `Rs. ${remainingPreview.toLocaleString()}` : <>&mdash;</>}</span>
							</div>
						</div>
						<div className="space-y-2">
							<div className="flex flex-wrap items-center justify-between gap-2">
								<label htmlFor="payment-staff" className="font-medium">{direction === "IN" ? "Collected by" : "Paid by"}</label>
								{teamStaff.length > 0 && <Button type="button" size="xs" variant="link" onClick={() => setIsCustomCollector(p => !p)}>
									{isCustomCollector ? "Choose from team" : "Enter name"}
								</Button>}
							</div>
							{isCustomCollector || teamStaff.length === 0 ? (
							<Input
								id="payment-staff" value={collectorName}
								onChange={(e) => updateCollectorName(e.target.value)}
								placeholder="e.g. Shahmeer"
								className="h-9"
							/>
						) : (
							<Select value={collectorName || null} onValueChange={value => { if (value) updateCollectorName(value); }}>
								<SelectTrigger id="payment-staff" className="h-9! w-full"><SelectValue placeholder="Choose staff">{collectorName || undefined}</SelectValue></SelectTrigger>
								<SelectContent>
									{teamStaff.map(m => <SelectItem key={m.id} value={m.name}>{m.name} ({m.role})</SelectItem>)}
								</SelectContent>
							</Select>
						)}
					</div>

					<div className="flex items-center justify-between gap-2 pt-1">
						<label className="flex flex-1 items-center justify-center gap-2 rounded-lg border border-dashed p-3 text-sm font-medium cursor-pointer hover:bg-muted focus-within:ring-2">
							<Paperclip className="size-3.5" />
							<span>{isUploadingSlip ? "Uploading..." : slipUrl ? "Slip Attached" : direction === "IN" && paymentMode === "Online / Bank" ? "Attach payment slip (required)" : "Attach payment slip"}</span>
							<input
								type="file"
								accept="image/*"
								className="sr-only"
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
					{paymentIssue && (amount || isUploadingSlip) && <p role="status" className="text-sm text-destructive">{paymentIssue}</p>}
					<Button
						type="submit"
						disabled={isSubmitting || !!paymentIssue}
						className="h-10 w-full"
					>
						{isSubmitting ? (
							<>
								<Loader2 className="size-3.5 animate-spin" />
								Saving Receipt...
							</>
						) : (
							<>
								<Printer className="size-3.5" />
								{direction === "IN" ? "Save and print receipt" : "Save and print payout"}
							</>
						)}
					</Button>
					</Card>
					</form>
				</TabsContent>

				<TabsContent value="recent-receipts">
					<Card className="gap-0 py-0">
					<div className="flex flex-wrap items-center justify-between gap-3 border-b p-4">
						<div className="flex flex-wrap items-center gap-3">
							<div className="flex flex-wrap items-center gap-2">
								<div className="flex items-center gap-1.5">
									<span className="text-sm text-muted-foreground">From</span>
									<Input
										type="date"
										aria-label="From date" value={fromDate}
										onChange={(e) => {
											const val = e.target.value;
											setFromDate(val);
											void loadReceipts({ search: activeSearch, startDate: val, endDate: toDate });
										}}
										className="h-9 bg-background w-40"
									/>
								</div>
								<div className="flex items-center gap-1.5">
									<span className="text-sm text-muted-foreground">To</span>
									<Input
										type="date"
										aria-label="To date" value={toDate}
										onChange={(e) => {
											const val = e.target.value;
											setToDate(val);
											void loadReceipts({ search: activeSearch, startDate: fromDate, endDate: val });
										}}
										className="h-9 bg-background w-40"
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

						<form onSubmit={handleSearchSubmit} className="flex min-w-0 flex-[1_1_20rem] items-center gap-2">
							<div className="relative min-w-0 flex-1">
								<Search className="size-3.5 absolute left-2.5 top-1/2 -translate-y-1/2 text-muted-foreground pointer-events-none" />
								<Input
									aria-label="Search history" value={searchInput}
									onChange={(e) => setSearchInput(e.target.value)}
									placeholder="Search customer, voucher #, or collector..."
									className="h-9 pl-8 bg-background"
								/>
							</div>
							<Button type="submit" size="sm" variant="secondary" className="h-9 px-3">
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
							No matching payments.
						</div>
					) : (
						<div className="overflow-x-auto">
							<table className="w-full text-sm text-left tabular-nums">
								<thead className="bg-muted/50 text-xs text-muted-foreground whitespace-nowrap border-b [&_th]:font-medium">
									<tr>
										<th className="py-3 px-3.5">Date</th>
										<th className="py-3 px-3.5">Voucher</th>
										<th className="py-3 px-3.5">Customer or vendor</th>
										<th className="py-3 px-3.5">Type</th>
										<th className="py-3 px-3.5 text-right">Amount (Rs.)</th>
										<th className="py-3 px-3.5 text-right">Actions</th>
									</tr>
								</thead>
								<tbody className="divide-y">
									{receipts.map((r) => (
										<tr key={r.id} className="hover:bg-muted/20">
											<td className="py-3 px-3.5 text-muted-foreground whitespace-nowrap">
												{new Date(r.transactionDate).toLocaleDateString("en-GB", {
													day: "2-digit",
													month: "short", year: "numeric",
												})}
											</td>
											<td className="py-3 px-3.5 font-medium whitespace-nowrap">
												{r.voucherNumber}
											</td>
											<td className="py-3 px-3.5">
												<div className="font-semibold text-foreground flex items-center gap-1.5">
													<span>{r.customerName}</span>
													{r.partyType === "Vendor" && (
														<Badge variant="outline" className="text-[9px] px-1 py-0">
															Vendor
														</Badge>
													)}
												</div>
												<div className="text-xs text-muted-foreground">By {r.collectorName}</div>
											</td>
											<td className="py-3 px-3.5">
												<Badge variant="secondary">
													{r.direction === "OUT" ? "Paid / " : ""}{r.transactionType}
												</Badge>
											</td>
											<td
												className={`py-3 px-3.5 text-right whitespace-nowrap font-semibold ${
													r.direction === "OUT"
														? "text-rose-700 dark:text-rose-400"
														: "text-emerald-700 dark:text-emerald-400"
												}`}
											>
												{r.direction === "OUT" ? "-" : "+"} {r.amount.toLocaleString()}
											</td>
											<td className="py-3 px-3.5 text-right">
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
																aria-label={`Delete ${r.voucherNumber}`} className="h-7 px-2 text-rose-600 hover:text-rose-700 hover:bg-rose-500/10 cursor-pointer"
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
					</Card>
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
