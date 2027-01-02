"use client";
import { supplierPaymentIssue } from "@/lib/payment-checks";
import { submitOnce } from "@/lib/api/submit-once";

import React, { useState, useEffect } from "react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Card } from "@/components/ui/card";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Badge } from "@/components/ui/badge";
import { BRAND_HEADER_WITH_BRANCH, BRAND_NAME_WITH_BRANCH } from "@/lib/branch-config";
import { computeFifoAgingBuckets, getDaysAgoInfo } from "@/lib/aging-utils";
import {
	Building2,
	FileText,
	BookOpen,
	Search,
	CreditCard,
	Download,
	MessageCircle,
	ArrowUpRight,
	ArrowDownLeft,
	Receipt,
	Loader2,
	Phone,
	MapPin,
	CheckCircle2,
} from "lucide-react";
import { toast } from "sonner";
import { ReportPager } from "@/components/report-pager"
import { useVendorList, useVendorStatement, vendorExport } from "./use-vendor-statement"
import type { VendorTransaction } from "./types";
import type { PurchaseRecord } from "@/components/Purchases/types";
import { PurchaseBillSheet } from "@/components/Purchases/purchase-bill-sheet";
import { fetchBankAccounts, type BankAccountItem } from "@/lib/api/bank-accounts/bank-accounts-api";

function formatWaPhone(phone?: string | null): string {
	const raw = (phone || "").replace(/[^0-9]/g, "");
	if (!raw) return "";
	return raw.startsWith("0") ? `92${raw.slice(1)}` : raw;
}

export function VendorLedgerView() {
	const [listPage, setListPage] = useState(1);
	const [choice, setSelectedVendorId] = useState("");
	const [vendorSearch, setVendorSearch] = useState<string>("");
	const [showPayForm, setShowPayForm] = useState(false);
	const [payAmount, setPayAmount] = useState<number>(0);
	const [paymentDate, setPaymentDate] = useState<string>("");
	const [fromDate, setFromDate] = useState<string>("");
	const [toDate, setToDate] = useState<string>("");
	const [paymentMode, setPaymentMode] = useState<string>("Cash");
	const [bankAccounts, setBankAccounts] = useState<BankAccountItem[]>([]);
	const [bankAccountId, setBankAccountId] = useState<string>("");
	const [refNumber, setRefNumber] = useState<string>("");
	const [description, setDescription] = useState<string>("");
	const [isSubmittingPay, setIsSubmittingPay] = useState(false);

	// Post-payment optional WhatsApp prompt
	const [lastPayment, setLastPayment] = useState<{
		vendorName: string;
		vendorPhone?: string;
		amount: number;
		date: string;
		mode: string;
		refNumber?: string;
		balanceAfter: number;
	} | null>(null);

	// View Bill Sheet
	const [activeBill, setActiveBill] = useState<PurchaseRecord | null>(null);
	const [loadingBillTxId, setLoadingBillTxId] = useState<string | null>(null);

	useEffect(() => {
		const todayPkt = new Date(Date.now() + 5 * 60 * 60 * 1000).toISOString().split("T")[0];
		setPaymentDate(todayPkt);

		fetchBankAccounts(true)
			.then((res) => {
				if (res.success && Array.isArray(res.data)) {
					setBankAccounts(res.data);
				}
			})
			.catch(() => {});
	}, []);

	const list = useVendorList(vendorSearch, listPage)
	const filteredVendors = list.data?.vendors ?? []
	const selectedVendorId = choice || filteredVendors[0]?.id || ""
	const statement = useVendorStatement(selectedVendorId, fromDate, toDate)
	const isLoadingVendors = list.isLoading
	const isLoadingLedger = statement.isLoading
	const selectedVendor = statement.data?.vendor
	const filteredVendorTransactions = statement.data?.transactions ?? []
	const { totalBilled = 0, totalPaid = 0 } = statement.data ?? {}

	useEffect(() => {
		setBankAccountId("");
		setPayAmount(0);
		setRefNumber("");
		setDescription("");
		if (selectedVendorId) {
			setLastPayment(null);
			setShowPayForm(false);
		}
	}, [selectedVendorId]);

	const needsBank = paymentMode === "Bank Transfer" || paymentMode === "Cheque";
	const paymentIssue = supplierPaymentIssue(payAmount, paymentMode,
		bankAccounts.find(b => b.id === bankAccountId && b.isActive)?.id, refNumber);

	const handleRecordPayment = async (e: React.FormEvent) => {
		e.preventDefault();
		if (!selectedVendor) return;
		if (isSubmittingPay) return;
		if (paymentIssue) return toast.error(paymentIssue);

		setIsSubmittingPay(true);
		try {
			const res = await submitOnce(`/api/vendors/${selectedVendor.id}/ledger`, {
				method: "POST",
				headers: {
					"Content-Type": "application/json",
				},
				body: JSON.stringify({
					amount: payAmount,
					transactionType: "PAYMENT",
					paymentMode,
					bankAccountId: needsBank ? bankAccountId || null : null,
					referenceNumber: refNumber,
					chequeNumber: paymentMode === "Cheque" ? refNumber.trim() : undefined,
					description: description || `Payment to ${selectedVendor.name} via ${paymentMode}`,
					transactionDate: paymentDate || undefined,
				}),
			});
			const data = await res.json();
			if (!res.ok) throw new Error(data.error || "Failed to record payment");

			toast.success(`Recorded payment of Rs. ${payAmount.toLocaleString()} to ${selectedVendor.name}`);
			setLastPayment({
				vendorName: selectedVendor.name,
				vendorPhone: selectedVendor.phone,
				amount: payAmount,
				date: paymentDate || new Date().toISOString().split("T")[0],
				mode: paymentMode,
				refNumber: refNumber || undefined,
				balanceAfter: Number(data.updatedBalance ?? selectedVendor.currentBalance - payAmount),
			});
			setBankAccountId("");
			setPayAmount(0);
			setRefNumber("");
			setDescription("");
			setShowPayForm(false);
			statement.reload();
		} catch (err: any) {
			toast.error(err?.message || "Failed to record payment");
		} finally {
			setIsSubmittingPay(false);
		}
	};

	const handleViewBill = async (tx: VendorTransaction) => {
		if (!tx.purchaseId) {
			toast.error("No linked purchase bill found for this entry.");
			return;
		}
		setLoadingBillTxId(tx.id);
		try {
			const res = await fetch(`/api/purchases/${encodeURIComponent(tx.purchaseId)}`);
			const json = await res.json();
			if (!res.ok || !json.success || !json.data) {
				toast.error(json.error || "Purchase bill not found.");
				return;
			}
			setActiveBill(json.data);
		} catch {
			toast.error("Failed to load purchase bill details.");
		} finally {
			setLoadingBillTxId(null);
		}
	};

	const handleDownloadPdf = async () => {
		if (!selectedVendor) return;
		const transactions = await vendorExport(selectedVendor.id).catch(() => null)
		if (!transactions) return toast.error("Unable to download complete statement")
		const filteredVendorTransactions = transactions.filter(tx => {
			const day = new Date(new Date(tx.transactionDate).getTime() + 18000000).toISOString().slice(0, 10)
			return (!fromDate || day >= fromDate) && (!toDate || day <= toDate)
		})
		const { jsPDF } = await import("jspdf");
		const autoTable = (await import("jspdf-autotable")).default;

		const todayLabel = new Date().toLocaleDateString("en-GB");
		const periodLabel =
			fromDate || toDate
				? `${fromDate || "Start"} to ${toDate || todayLabel}`
				: `All Dates (up to ${todayLabel})`;

		const doc = new jsPDF({ orientation: "portrait", unit: "mm", format: "a4" });
		doc.setFontSize(15);
		doc.setFont("helvetica", "bold");
		doc.text(`${BRAND_HEADER_WITH_BRANCH} - VENDOR KHATA STATEMENT`, 14, 16);

		doc.setFontSize(9.5);
		doc.setFont("helvetica", "normal");
		doc.text(`Today's Date: ${todayLabel}`, 196, 16, { align: "right" });
		doc.text(`Period: ${periodLabel}`, 196, 22, { align: "right" });
		doc.text(`Vendor: ${selectedVendor.name}`, 14, 24);
		doc.text(`Phone: ${selectedVendor.phone || "--"}   |   City: ${selectedVendor.city || "--"}`, 14, 29);
		doc.text(
			`Opening Balance: Rs. ${(selectedVendor.openingBalance || 0).toLocaleString()}   |   Current Payable: Rs. ${(selectedVendor.currentBalance || 0).toLocaleString()}`,
			14,
			34
		);

		const agingEntries = transactions.map((tx) => {
			const isDebit =
				tx.transactionType === "OPENING" ||
				tx.transactionType === "BILL" ||
				tx.transactionType === "DEBIT_NOTE";
			const amt = Math.abs(Number(tx.amount) || 0);
			return {
				debit: isDebit ? amt : 0,
				credit: !isDebit ? amt : 0,
				date: new Date(tx.transactionDate),
			};
		});
		const aging = computeFifoAgingBuckets(
			Number(selectedVendor.currentBalance || 0),
			agingEntries,
			new Date()
		);
		doc.setFontSize(8.2);
		doc.setFont("helvetica", "bold");
		doc.setTextColor(71, 85, 105);
		doc.text(
			`Aging: 0-7d: Rs. ${aging.bucket0To7.toLocaleString()} | 8-15d: Rs. ${aging.bucket8To15.toLocaleString()} | 16-22d: Rs. ${aging.bucket16To22.toLocaleString()} | 23-28d: Rs. ${aging.bucket23To28.toLocaleString()} | 28+d: Rs. ${aging.bucketAbove28.toLocaleString()}`,
			14,
			39
		);
		doc.setTextColor(0, 0, 0);

		autoTable(doc, {
			startY: 43,
			head: [["Date", "Days", "Type", "Description / Ref", "Bill (+)", "Paid (-)", "Balance"]],
			body: [...filteredVendorTransactions].reverse().map((tx) => {
				const isOpening = tx.transactionType === "OPENING";
				const isBill = tx.transactionType === "BILL";
				const isDebit = isOpening || isBill || tx.transactionType === "DEBIT_NOTE";
				const dateStr = new Date(tx.transactionDate).toLocaleDateString("en-GB", {
					day: "2-digit",
					month: "short",
					year: "numeric",
				});
				const daysInfo = getDaysAgoInfo(tx.transactionDate);
				return [
					dateStr,
					daysInfo ? daysInfo.label : "-",
					isOpening
						? "OPENING BAL"
						: isBill
						? "PURCHASE BILL"
						: tx.transactionType === "DEBIT_NOTE"
						? "DEBIT NOTE"
						: tx.transactionType === "CREDIT_NOTE"
						? "CREDIT NOTE"
						: tx.transactionType === "PAYMENT"
						? "PAYMENT"
						: tx.transactionType,
					tx.referenceNumber ? `${tx.description} (Ref: ${tx.referenceNumber})` : tx.description,
					isDebit ? `Rs. ${tx.amount.toLocaleString()}` : "-",
					!isDebit ? `Rs. ${tx.amount.toLocaleString()}` : "-",
					`Rs. ${tx.balanceAfter.toLocaleString()}`,
				];
			}),
			styles: { fontSize: 7.4, cellPadding: 2 },
			headStyles: { fillColor: [30, 41, 59] },
			columnStyles: {
				1: { halign: "center", fontStyle: "bold" },
				4: { halign: "right" },
				5: { halign: "right" },
				6: { halign: "right", fontStyle: "bold" },
			},
		});

		const safeName = selectedVendor.name.replace(/[^a-zA-Z0-9_-]/g, "_");
		doc.save(`Vendor_Ledger_${safeName}.pdf`);
	};

	const sendWhatsAppStatement = () => {
		if (!selectedVendor) return;
		const waPhone = formatWaPhone(selectedVendor.phone);
		const msg =
			`Assalam-o-Alaikum ${selectedVendor.name},\n` +
			`Here is your Vendor Khata Summary with ${BRAND_NAME_WITH_BRANCH}:\n` +
			`• Total Purchases: Rs. ${totalBilled.toLocaleString()}\n` +
			`• Total Paid: Rs. ${totalPaid.toLocaleString()}\n` +
			`• Current Payable Balance: Rs. ${(selectedVendor.currentBalance || 0).toLocaleString()}\n\n` +
			`JazakAllah — ${BRAND_NAME_WITH_BRANCH}`;
		window.open(`https://wa.me/${waPhone}?text=${encodeURIComponent(msg)}`, "_blank", "noopener,noreferrer");
	};

	const sendWhatsAppPayment = (p: {
		vendorName: string;
		vendorPhone?: string;
		amount: number;
		date: string;
		mode: string;
		refNumber?: string;
		balanceAfter: number;
	}) => {
		const waPhone = formatWaPhone(p.vendorPhone);
		const msg =
			`Assalam-o-Alaikum ${p.vendorName},\n` +
			`Payment Sent Confirmation from ${BRAND_NAME_WITH_BRANCH}:\n` +
			`• Amount Paid: Rs. ${p.amount.toLocaleString()}\n` +
			`• Date: ${p.date}\n` +
			`• Mode: ${p.mode}${p.refNumber ? ` (Ref: ${p.refNumber})` : ""}\n` +
			`• Remaining Payable Balance: Rs. ${p.balanceAfter.toLocaleString()}\n\n` +
			`Please confirm receipt. JazakAllah!`;
		window.open(`https://wa.me/${waPhone}?text=${encodeURIComponent(msg)}`, "_blank", "noopener,noreferrer");
	};

	return (
		<div className="space-y-5">
			<Card className="gap-0 py-0">
				<div className="flex flex-wrap items-center gap-3 p-4">
					<div className="relative min-w-0 flex-[1_1_16rem]">
						<Search className="pointer-events-none absolute top-2.5 left-3 size-4 text-muted-foreground" />
						<Input type="search" aria-label="Find vendor" placeholder="Search name, city or phone"
							value={vendorSearch}
							onChange={(e) => { setVendorSearch(e.target.value); setListPage(1); setSelectedVendorId("") }}
							className="h-9 pl-9" />
					</div>
					<Select value={selectedVendorId || null} onValueChange={id => { if (id) setSelectedVendorId(id) }}
						disabled={isLoadingVendors || !filteredVendors.length}>
						<SelectTrigger aria-label="Vendor" className="h-9! min-w-0 w-full flex-[1_1_18rem]">
							<Building2 className="size-4 shrink-0 text-muted-foreground" />
							<SelectValue className="truncate" placeholder={isLoadingVendors ? "Loading vendors..." : "Select vendor"}>
								{filteredVendors.find(v => v.id === selectedVendorId)?.name}
							</SelectValue>
						</SelectTrigger>
						<SelectContent className="max-w-[90vw]">
							{filteredVendors.map(v => (
								<SelectItem key={v.id} value={v.id}>
									<span className="grid gap-0.5">
										<span className="font-medium wrap-anywhere">{v.name}</span>
										<span className="text-xs text-muted-foreground">{v.city} &middot; Rs. {(v.currentBalance || 0).toLocaleString()}</span>
									</span>
								</SelectItem>
							))}
						</SelectContent>
					</Select>
					<Button className="h-9" variant={showPayForm ? "outline" : "default"} disabled={!selectedVendor}
						aria-expanded={showPayForm} onClick={() => { setBankAccountId(""); setShowPayForm(prev => !prev); }}>
						<CreditCard />{showPayForm ? "Cancel payment" : "Pay vendor"}
					</Button>
				</div>
				<ReportPager label="Vendors" info={list.data?.pagination} onChange={p => { setListPage(p); setSelectedVendorId("") }} />
			</Card>
			{list.isError ? (
				<p role="alert" className="py-10 text-center">Unable to load vendors</p>
			) : isLoadingVendors ? (
				<p role="status" className="py-10 text-center text-sm text-muted-foreground">Loading vendors...</p>
			) : !selectedVendorId && (
				<Card className="items-center py-10">
					<Building2 className="size-6 text-muted-foreground" />
					<p>{vendorSearch ? "No matching vendors" : "No vendors available"}</p>
					{vendorSearch && <Button variant="outline" onClick={() => { setVendorSearch(""); setListPage(1); setSelectedVendorId("") }}>Clear search</Button>}
				</Card>
			)}

			{/* Post-Payment Optional WhatsApp Banner */}
			{lastPayment && (
				<div className="p-3.5 rounded-xl border border-emerald-500/30 bg-emerald-500/10 text-emerald-700 dark:text-emerald-300 text-xs flex flex-col sm:flex-row sm:items-center justify-between gap-3">
					<div className="flex items-center gap-2">
						<CheckCircle2 className="size-4 shrink-0 text-emerald-600" />
						<span>
							Paid <strong>Rs. {lastPayment.amount.toLocaleString()}</strong> to{" "}
							<strong>{lastPayment.vendorName}</strong>. Updated Payable:{" "}
							<strong>Rs. {lastPayment.balanceAfter.toLocaleString()}</strong>
						</span>
					</div>
					<Button
						type="button"
						size="xs"
						onClick={() => sendWhatsAppPayment(lastPayment)}
						className="h-7 text-[11px] font-bold gap-1.5 bg-emerald-600 hover:bg-emerald-700 text-white cursor-pointer shrink-0"
					>
						<MessageCircle className="size-3.5" />
						Send receipt
					</Button>
				</div>
			)}

			{/* Inline Payment Form */}
			{showPayForm && selectedVendor && (
				<form
					onSubmit={handleRecordPayment}
					className="rounded-2xl border bg-card p-4 shadow-xs space-y-3 animate-in slide-in-from-top-2"
				>
					<h4 className="text-base font-semibold flex items-center gap-2">
						<CreditCard className="size-3.5 text-primary" />
						Pay {selectedVendor.name}
					</h4>
					<div className={`grid grid-cols-1 gap-4 @md:grid-cols-2 [&>div]:min-w-0 ${needsBank ? "@5xl:grid-cols-5" : "@4xl:grid-cols-4"}`}>
						<div>
							<label htmlFor="vendor-amount" className="mb-1.5 block text-sm font-medium">
								Payment Amount (Rs.) *
							</label>
							<Input
								id="vendor-amount" type="number"
								min="0.01"
								step="0.01"
								placeholder="0"
								value={payAmount || ""}
								onChange={e => setPayAmount(Number(e.target.value))}
								className="h-9 tabular-nums"
								required
							/>
						</div>
						<div>
							<label htmlFor="vendor-date" className="mb-1.5 block text-sm font-medium">
								Payment Date
							</label>
							<Input
								type="date"
								id="vendor-date" value={paymentDate}
								onChange={(e) => setPaymentDate(e.target.value)}
								className="h-9"
							/>
						</div>
						<div>
							<label htmlFor="vendor-method" className="mb-1.5 block text-sm font-medium">
								Payment Method
							</label>
							<Select value={paymentMode} onValueChange={value => {
								if (!value || value === paymentMode) return;
								setPaymentMode(value);
								setBankAccountId("");
								setRefNumber("");
							}}>
								<SelectTrigger id="vendor-method" className="h-9! w-full"><SelectValue /></SelectTrigger>
								<SelectContent>
									<SelectItem value="Cash">Cash</SelectItem>
									<SelectItem value="Bank Transfer">Bank Transfer</SelectItem>
									<SelectItem value="Cheque">Cheque</SelectItem>
								</SelectContent>
							</Select>
						</div>
						{(paymentMode === "Bank Transfer" || paymentMode === "Cheque") && (
							<div>
								<label htmlFor="vendor-bank" className="mb-1.5 block text-sm font-medium">
									Bank Account *
								</label>
								<Select value={bankAccountId || null} onValueChange={id => setBankAccountId(id ?? "")}>
									<SelectTrigger id="vendor-bank" className="h-9! w-full min-w-0">
										<SelectValue className="truncate" placeholder="Select bank account">
											{bankAccounts.filter(b => b.id === bankAccountId).map(b => b.bankName + " / " + b.accountNumber).join("") || undefined}
										</SelectValue>
									</SelectTrigger>
									<SelectContent>
										{bankAccounts.map(b => (
											<SelectItem key={b.id} value={b.id}>{b.bankName} / {b.accountNumber}</SelectItem>
										))}
									</SelectContent>
								</Select>
							</div>
						)}
						<div>
							<label htmlFor="vendor-reference" className="mb-1.5 block text-sm font-medium">
								{paymentMode === "Cheque" ? "Cheque number *" : "Reference"}
							</label>
							<Input
								placeholder="e.g. TR-9821 / CHQ-104"
								id="vendor-reference" value={refNumber}
								onChange={(e) => setRefNumber(e.target.value)}
								className="h-9"
							/>
						</div>
					</div>
					{paymentIssue && <p role="status" className="text-xs text-amber-700">{paymentIssue}</p>}
					<div className="flex flex-col gap-3 pt-1 sm:flex-row">
						<Input
							aria-label="Payment note" placeholder="Note (optional)"
							value={description}
							onChange={(e) => setDescription(e.target.value)}
							className="h-9 sm:flex-1"
						/>
						<Button
							type="submit"
							size="sm"
							disabled={isSubmittingPay || !!paymentIssue}
							className="h-9 shrink-0"
						>
							{isSubmittingPay && <Loader2 className="size-3 animate-spin" />}
							Save Payment
						</Button>
					</div>
				</form>
			)}

			{selectedVendor && (
				<Card className="gap-0 py-0">
					<div className="flex flex-wrap items-center justify-between gap-4 border-b p-5">
						<div className="min-w-0 space-y-1.5">
							<h2 className="text-xl font-semibold tracking-tight wrap-anywhere">{selectedVendor.name}</h2>
							<div className="flex flex-wrap gap-x-4 gap-y-1 text-xs text-muted-foreground">
								{selectedVendor.city && <span className="flex items-center gap-1"><MapPin className="size-3.5 text-primary" />{selectedVendor.city}</span>}
								{selectedVendor.phone && <span className="flex items-center gap-1"><Phone className="size-3.5" />{selectedVendor.phone}</span>}
							</div>
						</div>
						<div className="flex flex-wrap gap-2">
							<Button variant="outline" size="sm" onClick={handleDownloadPdf}><Download />PDF</Button>
							<Button variant="outline" size="sm" onClick={sendWhatsAppStatement}><MessageCircle />WhatsApp</Button>
						</div>
					</div>
					<div className="grid grid-cols-1 gap-px bg-border @sm:grid-cols-2 @4xl:grid-cols-4">
						{[
							{ label: "Opening balance", amount: selectedVendor.openingBalance, icon: BookOpen },
							{ label: "Total billed", amount: totalBilled, icon: ArrowUpRight },
							{ label: "Total paid", amount: totalPaid, icon: ArrowDownLeft },
							{ label: "Current payable", amount: selectedVendor.currentBalance, icon: CreditCard },
						].map(({ label, amount, icon: Icon }) => (
							<div key={label} className="min-w-0 bg-card px-5 py-4">
								<div className="flex items-center gap-2 text-sm text-muted-foreground">
									<Icon className={Icon === CreditCard ? "size-4 text-primary" : "size-4"} />{label}
								</div>
								<p className="mt-1.5 text-xl font-semibold tracking-tight tabular-nums wrap-anywhere">
									<span className="text-sm font-medium text-muted-foreground">Rs.</span> {amount?.toLocaleString() ?? "-"}
								</p>
							</div>
						))}
					</div>
				</Card>
			)}

			{selectedVendorId && (
			<Card className="gap-0 py-0">
				<div className="flex flex-wrap items-center justify-between gap-3 border-b p-4">
					<div className="flex items-center gap-2">
						<FileText className="size-4 text-primary" />
						<h2 className="text-base font-semibold">Transactions</h2>
						{statement.data && <Badge variant="secondary">{statement.data.pagination.totalCount}</Badge>}
					</div>
					<div className="flex items-center gap-2 flex-wrap">
						<div className="flex items-center gap-1.5">
							<span className="text-[11px] font-semibold text-muted-foreground">From</span>
							<Input
								type="date"
								aria-label="From date" value={fromDate}
								onChange={(e) => setFromDate(e.target.value)}
								className="h-9 w-40 bg-background"
							/>
						</div>
						<div className="flex items-center gap-1.5">
							<span className="text-[11px] font-semibold text-muted-foreground">To</span>
							<Input
								type="date"
								aria-label="To date" value={toDate}
								onChange={(e) => setToDate(e.target.value)}
								className="h-9 w-40 bg-background"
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
					</div>
				</div>
				<div className="overflow-x-auto">
					<table className="w-full text-left text-sm tabular-nums">
						<thead className="border-b bg-muted/50 text-xs text-muted-foreground [&_th]:whitespace-nowrap [&_th]:px-3.5 [&_th]:py-3 [&_th]:font-medium">
							<tr>
								<th>Date</th>
								<th>Type</th>
								<th className="min-w-48">Details</th>
								<th className="text-right">Bill (Rs.)</th>
								<th className="text-right">Paid (Rs.)</th>
								<th className="text-right">Balance (Rs.)</th>
								<th className="text-right">Actions</th>
							</tr>
						</thead>
						<tbody className="divide-y divide-border">
							{isLoadingLedger ? (
								<tr>
									<td colSpan={7} className="py-12 text-center text-muted-foreground">
										<Loader2 className="size-5 animate-spin mx-auto mb-2 text-primary" />
										Loading vendor ledger...
									</td>
								</tr>
							) : filteredVendorTransactions.length === 0 ? (
								<tr>
									<td colSpan={7} className="py-12 text-center text-muted-foreground">
										{statement.isError ? "Unable to load statement" : "No matching transactions."}
									</td>
								</tr>
							) : (
								filteredVendorTransactions.map((tx) => {
									const isOpening = tx.transactionType === "OPENING";
									const isBill = tx.transactionType === "BILL";
									const isDebit = isOpening || isBill || tx.transactionType === "DEBIT_NOTE";
									const dateStr = new Date(tx.transactionDate).toLocaleDateString("en-GB", {
										day: "2-digit",
										month: "short",
										year: "numeric",
									});
									const daysInfo = getDaysAgoInfo(tx.transactionDate);
									return (
										<tr key={tx.id} className="hover:bg-muted/20">
											<td className="py-3 px-3.5 font-medium whitespace-nowrap">
												<div>{dateStr}</div>
												{daysInfo ? (
													<span
														className={`inline-flex items-center rounded-md px-1.5 py-0.5 text-[10px] font-semibold ${
															daysInfo.days >= 30
																? "bg-amber-500/15 text-amber-700 dark:text-amber-400"
																: "bg-muted text-muted-foreground"
														}`}
													>
														{daysInfo.label}
													</span>
												) : (
													<span className="text-muted-foreground">—</span>
												)}
											</td>
											<td className="py-3 px-3.5 whitespace-nowrap">
												<Badge variant="secondary" className="font-medium first-letter:uppercase">
													{isOpening ? "Opening balance" : isBill ? "Purchase bill" : tx.transactionType === "PAYMENT" ? "Payment" : tx.transactionType.toLowerCase().replaceAll("_", " ")}
												</Badge>
											</td>
											<td className="py-3 px-3.5">
												<div className="wrap-anywhere text-muted-foreground">{tx.description}</div>
												{tx.referenceNumber && (
													<span className="text-[10px] text-muted-foreground">
														Ref: {tx.referenceNumber} • {tx.paymentMode}
													</span>
												)}
											</td>
											<td className="py-3 px-3.5 text-right font-medium">
												{isDebit ? tx.amount.toLocaleString() : "—"}
											</td>
											<td className="py-3 px-3.5 text-right font-medium text-emerald-700 dark:text-emerald-400">
												{!isDebit ? tx.amount.toLocaleString() : "—"}
											</td>
											<td className="py-3 px-3.5 text-right font-semibold">
												{tx.balanceAfter.toLocaleString()}
											</td>
											<td className="py-3 px-3.5 text-right whitespace-nowrap">
												{isBill && tx.purchaseId ? (
													<Button
														type="button"
														size="xs"
														variant="outline"
														disabled={loadingBillTxId === tx.id}
														onClick={() => handleViewBill(tx)}
														className="h-7 text-xs"
													>
														{loadingBillTxId === tx.id ? (
															<Loader2 className="size-2.5 animate-spin" />
														) : (
															<Receipt className="size-2.5" />
														)}
														View Bill
													</Button>
												) : !isBill && !isOpening && selectedVendor ? (
													<Button
														type="button"
														size="xs"
														variant="outline"
														onClick={() =>
															sendWhatsAppPayment({
																vendorName: selectedVendor.name,
																vendorPhone: selectedVendor.phone,
																amount: tx.amount,
																date: dateStr,
																mode: tx.paymentMode,
																refNumber: tx.referenceNumber || undefined,
																balanceAfter: tx.balanceAfter,
															})
														}
														className="h-7 text-xs"
													>
														<MessageCircle className="size-2.5" />
														WhatsApp
													</Button>
												) : (
													<span className="text-[10px] text-muted-foreground">—</span>
												)}
											</td>
										</tr>
									);
								})
							)}
						</tbody>
					</table>
				</div>
				<ReportPager label="Vendor statement" info={statement.data?.pagination} onChange={statement.change} />
			</Card>
			)}

			<PurchaseBillSheet purchase={activeBill} onClose={() => setActiveBill(null)} />
		</div>
	);
}
