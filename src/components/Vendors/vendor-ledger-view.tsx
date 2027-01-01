"use client";
import { supplierPaymentIssue } from "@/lib/payment-checks";
import { submitOnce } from "@/lib/api/submit-once";

import React, { useState, useEffect, useMemo } from "react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Badge } from "@/components/ui/badge";
import { BRAND_HEADER_WITH_BRANCH, BRAND_NAME_WITH_BRANCH } from "@/lib/branch-config";
import { computeFifoAgingBuckets, getDaysAgoInfo } from "@/lib/aging-utils";
import {
	Building2,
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
import type { VendorProfile, VendorTransaction } from "./types";
import type { PurchaseRecord } from "@/components/Purchases/types";
import { PurchaseBillSheet } from "@/components/Purchases/purchase-bill-sheet";
import { fetchBankAccounts, type BankAccountItem } from "@/lib/api/bank-accounts/bank-accounts-api";

function formatWaPhone(phone?: string | null): string {
	const raw = (phone || "").replace(/[^0-9]/g, "");
	if (!raw) return "";
	return raw.startsWith("0") ? `92${raw.slice(1)}` : raw;
}

export function VendorLedgerView() {
	const [vendors, setVendors] = useState<VendorProfile[]>([]);
	const [selectedVendorId, setSelectedVendorId] = useState<string>("");
	const [vendorSearch, setVendorSearch] = useState<string>("");
	const [transactions, setTransactions] = useState<VendorTransaction[]>([]);
	const [isLoadingVendors, setIsLoadingVendors] = useState(true);
	const [isLoadingLedger, setIsLoadingLedger] = useState(false);

	// Payment form
	const [showPayForm, setShowPayForm] = useState(false);
	const [payAmount, setPayAmount] = useState<number>(0);
	const [paymentDate, setPaymentDate] = useState<string>("");
	const [fromDate, setFromDate] = useState<string>("");
	const [toDate, setToDate] = useState<string>("");
	const [todayLabel, setTodayLabel] = useState<string>("");

	useEffect(() => {
		setTodayLabel(new Date().toLocaleDateString("en-GB"));
	}, []);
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

		fetch("/api/vendors?limit=200")
			.then((r) => r.json())
			.then((data) => {
				if (Array.isArray(data.vendors)) {
					setVendors(data.vendors);
					if (data.vendors.length > 0) {
						setSelectedVendorId(data.vendors[0].id);
					}
				}
			})
			.catch((err) => console.error("Failed to load vendors:", err))
			.finally(() => setIsLoadingVendors(false));

		fetchBankAccounts(true)
			.then((res) => {
				if (res.success && Array.isArray(res.data)) {
					setBankAccounts(res.data);
				}
			})
			.catch(() => {});
	}, []);

	const selectedVendor = useMemo(
		() => vendors.find((v) => v.id === selectedVendorId) || null,
		[vendors, selectedVendorId]
	);

	const filteredVendors = useMemo(() => {
		const term = vendorSearch.trim().toLowerCase();
		if (!term) return vendors;
		return vendors.filter(
			(v) =>
				v.name.toLowerCase().includes(term) ||
				(v.city || "").toLowerCase().includes(term) ||
				(v.phone || "").toLowerCase().includes(term)
		);
	}, [vendors, vendorSearch]);

	const fetchVendorLedger = async (vendorId: string) => {
		if (!vendorId) return;
		setIsLoadingLedger(true);
		try {
			const res = await fetch(`/api/vendors/${vendorId}/ledger`);
			const data = await res.json();
			if (Array.isArray(data.transactions)) {
				setTransactions(data.transactions);
			}
			if (data.vendor) {
				setVendors((prev) =>
					prev.map((v) =>
						v.id === vendorId
							? {
									...v,
									openingBalance: data.vendor.openingBalance,
									currentBalance: data.vendor.currentBalance,
								}
							: v
					)
				);
			}
		} catch (err) {
			console.error("Failed to fetch vendor ledger:", err);
			toast.error("Failed to load vendor ledger.");
		} finally {
			setIsLoadingLedger(false);
		}
	};

	useEffect(() => {
		setBankAccountId("");
		setPayAmount(0);
		setRefNumber("");
		setDescription("");
		if (selectedVendorId) {
			setLastPayment(null);
			fetchVendorLedger(selectedVendorId);
		}
	}, [selectedVendorId]);

	const totalBilled = useMemo(
		() => transactions.filter((t) => t.transactionType === "BILL").reduce((s, t) => s + t.amount, 0),
		[transactions]
	);
	const totalPaid = useMemo(
		() =>
			transactions.filter((t) => t.transactionType === "PAYMENT").reduce((s, t) => s + t.amount, 0),
		[transactions]
	);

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
			fetchVendorLedger(selectedVendor.id);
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

	const filteredVendorTransactions = useMemo(() => {
		return transactions.filter((tx) => {
			const txDate = new Date(new Date(tx.transactionDate).getTime() + 5 * 60 * 60 * 1000)
				.toISOString()
				.slice(0, 10);
			const matchesFrom = !fromDate || txDate >= fromDate;
			const matchesTo = !toDate || txDate <= toDate;
			return matchesFrom && matchesTo;
		});
	}, [transactions, fromDate, toDate]);

	const handleDownloadPdf = async () => {
		if (!selectedVendor) return;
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
			{/* Vendor Selector & Search */}
			<div className="rounded-2xl border bg-card p-4 shadow-xs flex flex-col md:flex-row md:items-center justify-between gap-3">
				<div className="flex flex-col sm:flex-row sm:items-center gap-3 flex-1">
					<div className="relative flex-1 max-w-xs">
						<Search className="size-3.5 absolute left-3 top-2.5 text-muted-foreground" />
						<Input
							placeholder="Search vendor by name, city, phone..."
							value={vendorSearch}
							onChange={(e) => setVendorSearch(e.target.value)}
							className="pl-8 h-9 text-xs"
						/>
					</div>

					<select
						value={selectedVendorId}
						onChange={(e) => setSelectedVendorId(e.target.value)}
						disabled={isLoadingVendors}
						className="h-9 px-3 rounded-lg border text-xs font-semibold bg-background min-w-[240px]"
					>
						{filteredVendors.map((v) => (
							<option key={v.id} value={v.id}>
								{v.name} ({v.city}) — Bal: Rs. {(v.currentBalance || 0).toLocaleString()}
							</option>
						))}
					</select>
				</div>

				{selectedVendor && (
					<div className="flex items-center gap-2 flex-wrap">
						<Button
							type="button"
							size="sm"
							onClick={() => { setBankAccountId(""); setShowPayForm(prev => !prev); }}
							className="h-8 text-xs font-bold gap-1.5 cursor-pointer"
						>
							<CreditCard className="size-3.5" />
							{showPayForm ? "Cancel Payment" : "+ Pay Vendor"}
						</Button>
						<Button
							type="button"
							size="sm"
							variant="outline"
							onClick={handleDownloadPdf}
							className="h-8 text-xs font-semibold gap-1.5 cursor-pointer"
						>
							<Download className="size-3.5" />
							Download PDF
						</Button>
						<Button
							type="button"
							size="sm"
							variant="outline"
							onClick={sendWhatsAppStatement}
							className="h-8 text-xs font-semibold gap-1.5 text-emerald-700 border-emerald-500/30 hover:bg-emerald-500/10 cursor-pointer"
						>
							<MessageCircle className="size-3.5" />
							WhatsApp Summary
						</Button>
					</div>
				)}
			</div>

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
						Send WhatsApp Payment Advice
					</Button>
				</div>
			)}

			{/* Inline Payment Form */}
			{showPayForm && selectedVendor && (
				<form
					onSubmit={handleRecordPayment}
					className="rounded-2xl border bg-card p-4 shadow-xs space-y-3 animate-in slide-in-from-top-2"
				>
					<h4 className="text-xs font-bold text-foreground flex items-center gap-1.5">
						<CreditCard className="size-3.5 text-primary" />
						Record Payment Made to {selectedVendor.name}
					</h4>
					<div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3">
						<div>
							<label className="text-[11px] font-semibold text-muted-foreground block mb-1">
								Payment Amount (Rs.) *
							</label>
							<Input
								type="number"
								min="0.01"
								step="0.01"
								placeholder="0"
								value={payAmount || ""}
								onChange={e => setPayAmount(Number(e.target.value))}
								className="h-8 text-xs font-mono font-bold"
								required
							/>
						</div>
						<div>
							<label className="text-[11px] font-semibold text-muted-foreground block mb-1">
								Payment Date
							</label>
							<Input
								type="date"
								value={paymentDate}
								onChange={(e) => setPaymentDate(e.target.value)}
								className="h-8 text-xs font-mono font-semibold"
							/>
						</div>
						<div>
							<label className="text-[11px] font-semibold text-muted-foreground block mb-1">
								Payment Method
							</label>
							<select
								value={paymentMode}
								onChange={(e) => {
									setPaymentMode(e.target.value);
									setBankAccountId("");
									setRefNumber("");
								}}
								className="w-full h-8 px-2 rounded-md border text-xs bg-background focus:outline-none"
							>
								<option value="Cash">Cash on Hand</option>
								<option value="Bank Transfer">Bank Online Transfer</option>
								<option value="Cheque">Cheque</option>
							</select>
						</div>
						{(paymentMode === "Bank Transfer" || paymentMode === "Cheque") && (
							<div>
								<label className="text-[11px] font-semibold text-muted-foreground block mb-1">
									Bank Account *
								</label>
								<select
									value={bankAccountId}
									onChange={(e) => setBankAccountId(e.target.value)}
									className="w-full h-8 px-2 rounded-md border text-xs bg-background focus:outline-none"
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
						<div>
							<label className="text-[11px] font-semibold text-muted-foreground block mb-1">
								{paymentMode === "Cheque" ? "Cheque number *" : "Reference"}
							</label>
							<Input
								placeholder="e.g. TR-9821 / CHQ-104"
								value={refNumber}
								onChange={(e) => setRefNumber(e.target.value)}
								className="h-8 text-xs"
							/>
						</div>
					</div>
					{paymentIssue && <p role="status" className="text-xs text-amber-700">{paymentIssue}</p>}
					<div className="flex items-center justify-between gap-2 pt-1">
						<Input
							placeholder="Payment remarks or note (optional)..."
							value={description}
							onChange={(e) => setDescription(e.target.value)}
							className="h-8 text-xs flex-1"
						/>
						<Button
							type="submit"
							size="sm"
							disabled={isSubmittingPay || !!paymentIssue}
							className="h-8 text-xs font-bold gap-1 cursor-pointer bg-emerald-600 hover:bg-emerald-700 text-white shrink-0"
						>
							{isSubmittingPay && <Loader2 className="size-3 animate-spin" />}
							Save Payment
						</Button>
					</div>
				</form>
			)}

			{/* Vendor Summary Cards */}
			{selectedVendor && (
				<div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3">
					<div className="rounded-xl border bg-card p-4 shadow-2xs">
						<span className="text-[11px] text-muted-foreground block">Selected Vendor</span>
						<strong className="font-heading font-bold text-sm text-foreground flex items-center gap-1.5 mt-0.5">
							<Building2 className="size-3.5 text-primary" />
							{selectedVendor.name}
						</strong>
						<div className="flex items-center gap-3 text-[11px] text-muted-foreground mt-1">
							<span className="flex items-center gap-1">
								<Phone className="size-3" /> {selectedVendor.phone}
							</span>
							<span className="flex items-center gap-1">
								<MapPin className="size-3" /> {selectedVendor.city}
							</span>
						</div>
					</div>
					<div className="rounded-xl border bg-card p-4 shadow-2xs">
						<span className="text-[11px] text-muted-foreground block">Total Purchase Bills</span>
						<strong className="font-mono font-black text-lg text-rose-600 dark:text-rose-400">
							Rs. {totalBilled.toLocaleString()}
						</strong>
					</div>
					<div className="rounded-xl border bg-card p-4 shadow-2xs">
						<span className="text-[11px] text-muted-foreground block">Total Paid to Vendor</span>
						<strong className="font-mono font-black text-lg text-emerald-600 dark:text-emerald-400">
							Rs. {totalPaid.toLocaleString()}
						</strong>
					</div>
					<div className="rounded-xl border bg-card p-4 shadow-2xs">
						<span className="text-[11px] text-muted-foreground block">Current Payable Balance</span>
						<strong className="font-mono font-black text-lg text-foreground">
							Rs. {(selectedVendor.currentBalance || 0).toLocaleString()}
						</strong>
					</div>
				</div>
			)}

			{/* Transactions Table */}
			<div className="rounded-2xl border bg-card shadow-xs overflow-hidden">
				<div className="p-3.5 border-b bg-muted/20 flex flex-wrap items-center justify-between gap-2">
					<div className="flex items-center gap-2">
						<span className="font-heading font-bold text-xs text-foreground">
							Vendor Statement ({filteredVendorTransactions.length} entries)
						</span>
						{todayLabel && (
							<span className="text-[11px] font-mono px-2 py-0.5 rounded border bg-background text-muted-foreground">
								Today: {todayLabel}
							</span>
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
					</div>
				</div>
				<div className="overflow-x-auto">
					<table className="w-full text-xs text-left">
						<thead className="bg-muted/40 text-muted-foreground font-semibold border-b">
							<tr>
								<th className="py-2.5 px-3.5">Date</th>
								<th className="py-2.5 px-2.5 text-center">Days</th>
								<th className="py-2.5 px-3.5">Type</th>
								<th className="py-2.5 px-3.5">Description & Reference</th>
								<th className="py-2.5 px-3.5 text-right text-rose-600">Bill (+)</th>
								<th className="py-2.5 px-3.5 text-right text-emerald-600">Paid (-)</th>
								<th className="py-2.5 px-3.5 text-right">Balance</th>
								<th className="py-2.5 px-3.5 text-right">Actions</th>
							</tr>
						</thead>
						<tbody className="divide-y divide-border">
							{isLoadingLedger ? (
								<tr>
									<td colSpan={8} className="py-12 text-center text-muted-foreground">
										<Loader2 className="size-5 animate-spin mx-auto mb-2 text-primary" />
										Loading vendor ledger...
									</td>
								</tr>
							) : filteredVendorTransactions.length === 0 ? (
								<tr>
									<td colSpan={8} className="py-12 text-center text-muted-foreground">
										No transactions recorded for this vendor yet.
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
											<td className="py-2.5 px-3.5 font-mono text-muted-foreground whitespace-nowrap">
												{dateStr}
											</td>
											<td className="py-2.5 px-2.5 text-center whitespace-nowrap">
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
											<td className="py-2.5 px-3.5 whitespace-nowrap">
												<Badge
													variant="outline"
													className={`text-[10px] font-bold gap-1 ${
														isOpening
															? "bg-slate-500/10 border-slate-500/30 text-slate-700 dark:text-slate-300"
															: isDebit
															? "bg-rose-500/10 border-rose-500/30 text-rose-700 dark:text-rose-300"
															: "bg-emerald-500/10 border-emerald-500/30 text-emerald-700 dark:text-emerald-300"
													}`}
												>
													{isOpening ? null : isDebit ? (
														<ArrowUpRight className="size-2.5" />
													) : (
														<ArrowDownLeft className="size-2.5" />
													)}
													{isOpening ? "Opening Balance" : isBill ? "Purchase Bill" : "Payment"}
												</Badge>
											</td>
											<td className="py-2.5 px-3.5">
												<div className="font-medium text-foreground">{tx.description}</div>
												{tx.referenceNumber && (
													<span className="text-[10px] text-muted-foreground">
														Ref: {tx.referenceNumber} • {tx.paymentMode}
													</span>
												)}
											</td>
											<td className="py-2.5 px-3.5 text-right font-mono font-bold text-rose-600 dark:text-rose-400">
												{isDebit ? `Rs. ${tx.amount.toLocaleString()}` : "—"}
											</td>
											<td className="py-2.5 px-3.5 text-right font-mono font-bold text-emerald-600 dark:text-emerald-400">
												{!isDebit ? `Rs. ${tx.amount.toLocaleString()}` : "—"}
											</td>
											<td className="py-2.5 px-3.5 text-right font-mono font-black text-foreground">
												Rs. {tx.balanceAfter.toLocaleString()}
											</td>
											<td className="py-2.5 px-3.5 text-right whitespace-nowrap">
												{isBill && tx.purchaseId ? (
													<Button
														type="button"
														size="xs"
														variant="outline"
														disabled={loadingBillTxId === tx.id}
														onClick={() => handleViewBill(tx)}
														className="h-6 text-[10px] font-semibold gap-1 cursor-pointer"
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
														className="h-6 text-[10px] font-semibold gap-1 text-emerald-700 border-emerald-500/30 hover:bg-emerald-500/10 cursor-pointer"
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
			</div>

			<PurchaseBillSheet purchase={activeBill} onClose={() => setActiveBill(null)} />
		</div>
	);
}
