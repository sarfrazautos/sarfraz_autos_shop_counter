"use client";

import React, { useState, useEffect, useCallback } from "react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Badge } from "@/components/ui/badge";
import {
	ArrowLeftRight,
	Building2,
	CreditCard,
	Download,
	Loader2,
	MessageCircle,
	ArrowUpRight,
	ArrowDownLeft,
	Calendar as CalendarIcon,
	RefreshCw,
} from "lucide-react";
import { toast } from "sonner";
import type { BranchOption } from "./types";
import { fetchBankAccounts, type BankAccountItem } from "@/lib/api/bank-accounts/bank-accounts-api";

interface SettlementSummary {
	goodsSentValue: number;
	goodsReceivedValue: number;
	totalTransferVolume: number;
	netGoodsBalance: number;
	paymentsReceived: number;
	paymentsPaid: number;
	periodNetRemaining: number;
	overallNetBalance: number;
}

interface SettlementRow {
	id: string;
	transferId: string | null;
	fromBranchId: string;
	fromBranchName: string;
	toBranchId: string;
	toBranchName: string;
	transactionType: "TRANSFER" | "PAYMENT";
	directionLabel: string;
	amount: number;
	delta: number;
	runningBalance: number;
	paymentMode: string;
	referenceNumber: string | null;
	notes: string | null;
	transactionDate: string;
	createdByUserId: string;
}

export function BranchSettlementView() {
	const [branches, setBranches] = useState<BranchOption[]>([]);
	const [myBranchId, setMyBranchId] = useState<string>("");
	const [otherBranchId, setOtherBranchId] = useState<string>("");

	// Filter mode: month or date range
	const [filterMode, setFilterMode] = useState<"month" | "range" | "all">("month");
	const [selectedMonth, setSelectedMonth] = useState<string>("");
	const [fromDate, setFromDate] = useState<string>("");
	const [toDate, setToDate] = useState<string>("");

	const [summary, setSummary] = useState<SettlementSummary | null>(null);
	const [transactions, setTransactions] = useState<SettlementRow[]>([]);
	const [isLoading, setIsLoading] = useState(true);

	// Payment form
	const [showPayForm, setShowPayForm] = useState(false);
	const [payDirection, setPayDirection] = useState<"receive" | "pay">("receive");
	const [payAmount, setPayAmount] = useState<number>(0);
	const [payDate, setPayDate] = useState<string>("");
	const [paymentMode, setPaymentMode] = useState<"Cash" | "Bank Transfer" | "Cheque">("Cash");
	const [bankAccounts, setBankAccounts] = useState<BankAccountItem[]>([]);
	const [bankAccountId, setBankAccountId] = useState<string>("");
	const [refNumber, setRefNumber] = useState<string>("");
	const [notes, setNotes] = useState<string>("");
	const [isSubmittingPay, setIsSubmittingPay] = useState(false);

	useEffect(() => {
		const nowPkt = new Date(Date.now() + 5 * 60 * 60 * 1000).toISOString().split("T")[0];
		setSelectedMonth((prev) => prev || nowPkt.slice(0, 7));
		setPayDate((prev) => prev || nowPkt);
		fetchBankAccounts(true)
			.then((res) => {
				if (res.success && Array.isArray(res.data)) {
					setBankAccounts(res.data);
					if (res.data.length > 0) setBankAccountId(res.data[0].id);
				}
			})
			.catch(() => {});
	}, []);

	const fetchReportData = useCallback(async () => {
		const params = new URLSearchParams();
		if (myBranchId) params.set("branchId", myBranchId);
		if (otherBranchId) params.set("counterpartyId", otherBranchId);
		if (filterMode === "month" && selectedMonth) {
			params.set("month", selectedMonth);
		} else if (filterMode === "range") {
			if (fromDate) params.set("fromDate", fromDate);
			if (toDate) params.set("toDate", toDate);
		}

		const res = await fetch(`/api/branches/settlement?${params.toString()}`);
		return res.json();
	}, [myBranchId, otherBranchId, filterMode, selectedMonth, fromDate, toDate]);

	const loadReport = useCallback(async () => {
		setIsLoading(true);
		try {
			const json = await fetchReportData();
			if (json.success) {
				if (Array.isArray(json.branches) && json.branches.length > 0) {
					setBranches(json.branches);
					if (!myBranchId) setMyBranchId(json.branches[0].id);
					if (!otherBranchId && json.branches.length > 1) {
						setOtherBranchId(
							json.branches.find((b: BranchOption) => b.id !== (myBranchId || json.branches[0].id))
								?.id || json.branches[1].id
						);
					}
				}
				setSummary(json.summary || null);
				setTransactions(Array.isArray(json.transactions) ? json.transactions : []);
			}
		} catch (err) {
			console.error("Failed to fetch branch settlement:", err);
			toast.error("Failed to load branch settlement report.");
		} finally {
			setIsLoading(false);
		}
	}, [fetchReportData, myBranchId, otherBranchId]);

	useEffect(() => {
		let cancelled = false;
		fetchReportData()
			.then((json) => {
				if (cancelled || !json.success) return;
				if (Array.isArray(json.branches) && json.branches.length > 0) {
					setBranches(json.branches);
					if (!myBranchId) setMyBranchId(json.branches[0].id);
					if (!otherBranchId && json.branches.length > 1) {
						setOtherBranchId(
							json.branches.find((b: BranchOption) => b.id !== (myBranchId || json.branches[0].id))
								?.id || json.branches[1].id
						);
					}
				}
				setSummary(json.summary || null);
				setTransactions(Array.isArray(json.transactions) ? json.transactions : []);
			})
			.catch((err) => {
				if (!cancelled) {
					console.error("Failed to fetch branch settlement:", err);
					toast.error("Failed to load branch settlement report.");
				}
			})
			.finally(() => {
				if (!cancelled) setIsLoading(false);
			});
		return () => {
			cancelled = true;
		};
	}, [fetchReportData, myBranchId, otherBranchId]);

	const myBranch = branches.find((b) => b.id === myBranchId);
	const otherBranch = branches.find((b) => b.id === otherBranchId);

	const handleRecordSettlementPayment = async (e: React.FormEvent) => {
		e.preventDefault();
		if (!myBranchId || !otherBranchId || myBranchId === otherBranchId) {
			toast.error("Please select two different branches.");
			return;
		}
		if (!payAmount || payAmount <= 0) {
			toast.error("Please enter a valid payment amount.");
			return;
		}
		if (paymentMode === "Bank Transfer" && !bankAccountId) {
			toast.error("Please select a bank account for bank transfer.");
			return;
		}

		const payerBranchId = payDirection === "receive" ? otherBranchId : myBranchId;
		const receiverBranchId = payDirection === "receive" ? myBranchId : otherBranchId;

		setIsSubmittingPay(true);
		try {
			const res = await fetch("/api/branches/settlement", {
				method: "POST",
				headers: { "Content-Type": "application/json" },
				body: JSON.stringify({
					payerBranchId,
					receiverBranchId,
					amount: payAmount,
					paymentMode,
					bankAccountId: paymentMode === "Bank Transfer" ? bankAccountId || null : null,
					referenceNumber: refNumber || undefined,
					notes: notes || undefined,
					transactionDate: payDate || undefined,
				}),
			});
			const json = await res.json();
			if (!res.ok || !json.success) {
				throw new Error(json.error || "Failed to record settlement payment");
			}

			toast.success(json.message || "Settlement payment recorded!");
			setPayAmount(0);
			setRefNumber("");
			setNotes("");
			setShowPayForm(false);
			loadReport();
		} catch (err: unknown) {
			toast.error(err instanceof Error ? err.message : "Failed to record payment");
		} finally {
			setIsSubmittingPay(false);
		}
	};

	const handleDownloadPdf = async () => {
		if (!summary || !myBranch || !otherBranch) return;
		const { jsPDF } = await import("jspdf");
		const autoTable = (await import("jspdf-autotable")).default;

		const doc = new jsPDF({ orientation: "portrait", unit: "mm", format: "a4" });
		doc.setFontSize(15);
		doc.setFont("helvetica", "bold");
		doc.text("SARFRAZ AUTOS - BRANCH SETTLEMENT REPORT", 14, 16);

		doc.setFontSize(10);
		doc.setFont("helvetica", "normal");
		const periodLabel =
			filterMode === "month"
				? `Month: ${selectedMonth}`
				: filterMode === "range"
				? `Range: ${fromDate || "Start"} to ${toDate || "Today"}`
				: "All Time";
		doc.text(
			`My Branch: ${myBranch.name}   |   Partner Branch: ${otherBranch.name}`,
			14,
			23
		);
		doc.text(`${periodLabel}`, 14, 28);
		doc.text(
			`Goods Sent: Rs. ${summary.goodsSentValue.toLocaleString()}   |   Goods Received: Rs. ${summary.goodsReceivedValue.toLocaleString()}   |   Total Volume: Rs. ${summary.totalTransferVolume.toLocaleString()}`,
			14,
			34
		);
		doc.text(
			`Payments Received: Rs. ${summary.paymentsReceived.toLocaleString()}   |   Payments Paid: Rs. ${summary.paymentsPaid.toLocaleString()}   |   Overall Net Balance: Rs. ${Math.abs(summary.overallNetBalance).toLocaleString()} (${summary.overallNetBalance >= 0 ? "Receivable" : "Payable"})`,
			14,
			39
		);

		autoTable(doc, {
			startY: 45,
			head: [["Date", "Type", "Direction / Notes", "Ref #", "Amount", "Net Balance"]],
			body: transactions.map((tx) => [
				new Date(tx.transactionDate).toLocaleDateString("en-GB", {
					day: "2-digit",
					month: "short",
					year: "numeric",
				}),
				tx.transactionType,
				`${tx.directionLabel}${tx.notes ? ` — ${tx.notes}` : ""}`,
				tx.referenceNumber || "-",
				`Rs. ${tx.amount.toLocaleString()}`,
				`Rs. ${Math.abs(tx.runningBalance).toLocaleString()} ${tx.runningBalance >= 0 ? "(Dr)" : "(Cr)"}`,
			]),
			styles: { fontSize: 8, cellPadding: 2.5 },
			headStyles: { fillColor: [30, 41, 59] },
		});

		doc.save(`Branch_Settlement_${myBranch.shortName}_${otherBranch.shortName}.pdf`);
	};

	const handleWhatsAppShare = () => {
		if (!summary || !myBranch || !otherBranch) return;
		const statusWord =
			summary.overallNetBalance >= 0
				? `Net Receivable from ${otherBranch.shortName}`
				: `Net Payable to ${otherBranch.shortName}`;
		const msg =
			`*SARFRAZ AUTOS — BRANCH SETTLEMENT REPORT*\n` +
			`*Branches:* ${myBranch.shortName} ↔ ${otherBranch.shortName}\n` +
			`*Period:* ${filterMode === "month" ? selectedMonth : filterMode === "range" ? `${fromDate || "..."} to ${toDate || "..."}` : "All Time"}\n` +
			`• Goods Sent (${myBranch.shortName} -> ${otherBranch.shortName}): Rs. ${summary.goodsSentValue.toLocaleString()}\n` +
			`• Goods Received (${otherBranch.shortName} -> ${myBranch.shortName}): Rs. ${summary.goodsReceivedValue.toLocaleString()}\n` +
			`• Total Transfer Volume: Rs. ${summary.totalTransferVolume.toLocaleString()}\n` +
			`• Payments Received: Rs. ${summary.paymentsReceived.toLocaleString()}\n` +
			`• Payments Paid: Rs. ${summary.paymentsPaid.toLocaleString()}\n` +
			`• *${statusWord}:* Rs. ${Math.abs(summary.overallNetBalance).toLocaleString()}`;
		window.open(`https://wa.me/?text=${encodeURIComponent(msg)}`, "_blank", "noopener,noreferrer");
	};

	return (
		<div className="space-y-5">
			{/* Filters & Action Bar */}
			<div className="rounded-2xl border bg-card p-4 shadow-xs space-y-3">
				<div className="flex flex-col lg:flex-row lg:items-center justify-between gap-3">
					<div className="flex items-center gap-2 flex-wrap">
						<div className="flex items-center gap-1.5">
							<Building2 className="size-3.5 text-primary" />
							<span className="text-xs font-semibold">My Branch:</span>
							<select
								value={myBranchId}
								onChange={(e) => setMyBranchId(e.target.value)}
								className="h-8 px-2.5 rounded-lg border text-xs font-semibold bg-background"
							>
								{branches.map((b) => (
									<option key={b.id} value={b.id}>
										{b.name}
									</option>
								))}
							</select>
						</div>

						<ArrowLeftRight className="size-3.5 text-muted-foreground" />

						<div className="flex items-center gap-1.5">
							<span className="text-xs font-semibold">Partner Branch:</span>
							<select
								value={otherBranchId}
								onChange={(e) => setOtherBranchId(e.target.value)}
								className="h-8 px-2.5 rounded-lg border text-xs font-semibold bg-background"
							>
								{branches
									.filter((b) => b.id !== myBranchId)
									.map((b) => (
										<option key={b.id} value={b.id}>
											{b.name}
										</option>
									))}
							</select>
						</div>
					</div>

					<div className="flex items-center gap-2 flex-wrap">
						<div className="inline-flex items-center p-0.5 bg-muted rounded-lg border text-xs">
							{(["month", "range", "all"] as const).map((m) => (
								<button
									key={m}
									type="button"
									onClick={() => setFilterMode(m)}
									className={`px-2.5 py-1 rounded-md text-[11px] font-bold cursor-pointer ${
										filterMode === m
											? "bg-background text-foreground shadow-2xs"
											: "text-muted-foreground"
									}`}
								>
									{m === "month" ? "Monthly" : m === "range" ? "Date Range" : "All Time"}
								</button>
							))}
						</div>

						{filterMode === "month" && (
							<div className="flex items-center gap-1">
								<CalendarIcon className="size-3.5 text-muted-foreground" />
								<Input
									type="month"
									value={selectedMonth}
									onChange={(e) => setSelectedMonth(e.target.value)}
									className="h-8 w-40 text-xs font-mono"
								/>
							</div>
						)}

						{filterMode === "range" && (
							<div className="flex items-center gap-1.5">
								<Input
									type="date"
									value={fromDate}
									onChange={(e) => setFromDate(e.target.value)}
									className="h-8 w-36 text-xs font-mono"
								/>
								<span className="text-xs text-muted-foreground">to</span>
								<Input
									type="date"
									value={toDate}
									onChange={(e) => setToDate(e.target.value)}
									className="h-8 w-36 text-xs font-mono"
								/>
							</div>
						)}

						<Button
							type="button"
							size="sm"
							variant="outline"
							onClick={loadReport}
							className="h-8 text-xs gap-1 cursor-pointer"
						>
							<RefreshCw className="size-3.5" />
							Refresh
						</Button>
					</div>
				</div>

				<div className="flex items-center justify-between gap-2 pt-2 border-t flex-wrap">
					<span className="text-[11px] text-muted-foreground">
						Inter-branch stock transfers are valued automatically using each product&apos;s original purchase cost.
					</span>
					<div className="flex items-center gap-2 flex-wrap">
						<Button
							type="button"
							size="sm"
							onClick={() => setShowPayForm((p) => !p)}
							className="h-8 text-xs font-bold gap-1.5 cursor-pointer"
						>
							<CreditCard className="size-3.5" />
							{showPayForm ? "Cancel Payment" : "+ Record Branch Payment"}
						</Button>
						<Button
							type="button"
							size="sm"
							variant="outline"
							onClick={handleDownloadPdf}
							disabled={!summary}
							className="h-8 text-xs font-semibold gap-1.5 cursor-pointer"
						>
							<Download className="size-3.5" />
							Download PDF
						</Button>
						<Button
							type="button"
							size="sm"
							variant="outline"
							onClick={handleWhatsAppShare}
							disabled={!summary}
							className="h-8 text-xs font-semibold gap-1.5 text-emerald-700 border-emerald-500/30 hover:bg-emerald-500/10 cursor-pointer"
						>
							<MessageCircle className="size-3.5" />
							WhatsApp Report
						</Button>
					</div>
				</div>
			</div>

			{/* Record Payment Form */}
			{showPayForm && myBranch && otherBranch && (
				<form
					onSubmit={handleRecordSettlementPayment}
					className="rounded-2xl border bg-card p-4 shadow-xs space-y-3 animate-in slide-in-from-top-2"
				>
					<h4 className="text-xs font-bold text-foreground flex items-center gap-1.5">
						<CreditCard className="size-3.5 text-primary" />
						Record Inter-Branch Payment Settlement
					</h4>
					<div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-5 gap-3">
						<div>
							<label className="text-[11px] font-semibold text-muted-foreground block mb-1">
								Direction
							</label>
							<select
								value={payDirection}
								onChange={(e) => setPayDirection(e.target.value as "receive" | "pay")}
								className="w-full h-8 px-2 rounded-md border text-xs bg-background font-semibold"
							>
								<option value="receive">
									Received by {myBranch.shortName} (from {otherBranch.shortName})
								</option>
								<option value="pay">
									Paid by {myBranch.shortName} (to {otherBranch.shortName})
								</option>
							</select>
						</div>
						<div>
							<label className="text-[11px] font-semibold text-muted-foreground block mb-1">
								Amount (PKR) *
							</label>
							<Input
								type="text"
								inputMode="decimal"
								placeholder="0"
								value={payAmount > 0 ? String(payAmount) : ""}
								onChange={(e) => {
									const cleaned = e.target.value.replace(/[^0-9.]/g, "");
									setPayAmount(cleaned === "" ? 0 : parseFloat(cleaned) || 0);
								}}
								className="h-8 text-xs font-mono font-bold"
								required
							/>
						</div>
						<div>
							<label className="text-[11px] font-semibold text-muted-foreground block mb-1">
								Settlement Date
							</label>
							<Input
								type="date"
								value={payDate}
								onChange={(e) => setPayDate(e.target.value)}
								className="h-8 text-xs font-mono"
							/>
						</div>
						<div>
							<label className="text-[11px] font-semibold text-muted-foreground block mb-1">
								Payment Mode
							</label>
							<select
								value={paymentMode}
								onChange={(e) =>
									setPaymentMode(e.target.value as "Cash" | "Bank Transfer" | "Cheque")
								}
								className="w-full h-8 px-2 rounded-md border text-xs bg-background"
							>
								<option value="Cash">Cash</option>
								<option value="Bank Transfer">Bank Transfer</option>
								<option value="Cheque">Cheque</option>
							</select>
						</div>
						{paymentMode === "Bank Transfer" && (
							<div>
								<label className="text-[11px] font-semibold text-muted-foreground block mb-1">
									Bank Account *
								</label>
								<select
									value={bankAccountId}
									onChange={(e) => setBankAccountId(e.target.value)}
									className="w-full h-8 px-2 rounded-md border text-xs bg-background"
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
								Ref / Slip #
							</label>
							<Input
								placeholder="e.g. TR-4402"
								value={refNumber}
								onChange={(e) => setRefNumber(e.target.value)}
								className="h-8 text-xs"
							/>
						</div>
					</div>
					<div className="flex items-center justify-between gap-2">
						<Input
							placeholder="Settlement remarks (optional)..."
							value={notes}
							onChange={(e) => setNotes(e.target.value)}
							className="h-8 text-xs flex-1"
						/>
						<Button
							type="submit"
							size="sm"
							disabled={isSubmittingPay || !payAmount}
							className="h-8 text-xs font-bold gap-1 bg-emerald-600 hover:bg-emerald-700 text-white cursor-pointer"
						>
							{isSubmittingPay && <Loader2 className="size-3 animate-spin" />}
							Save Settlement
						</Button>
					</div>
				</form>
			)}

			{/* 5 Summary Cards */}
			{summary && (
				<div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-5 gap-3">
					<div className="rounded-xl border bg-card p-4 shadow-2xs">
						<span className="text-[11px] text-muted-foreground block">
							Goods Sent ({myBranch?.shortName} → {otherBranch?.shortName})
						</span>
						<strong className="font-mono font-black text-lg text-emerald-600 dark:text-emerald-400">
							Rs. {summary.goodsSentValue.toLocaleString()}
						</strong>
					</div>
					<div className="rounded-xl border bg-card p-4 shadow-2xs">
						<span className="text-[11px] text-muted-foreground block">
							Goods Received ({otherBranch?.shortName} → {myBranch?.shortName})
						</span>
						<strong className="font-mono font-black text-lg text-rose-600 dark:text-rose-400">
							Rs. {summary.goodsReceivedValue.toLocaleString()}
						</strong>
					</div>
					<div className="rounded-xl border bg-card p-4 shadow-2xs">
						<span className="text-[11px] text-muted-foreground block">
							Total Transfer Volume (Both Ways)
						</span>
						<strong className="font-mono font-black text-lg text-foreground">
							Rs. {summary.totalTransferVolume.toLocaleString()}
						</strong>
					</div>
					<div className="rounded-xl border bg-card p-4 shadow-2xs">
						<span className="text-[11px] text-muted-foreground block">
							Payments Received / Paid (Period)
						</span>
						<strong className="font-mono font-black text-sm text-foreground block mt-1">
							In: Rs. {summary.paymentsReceived.toLocaleString()}
						</strong>
						<span className="font-mono font-semibold text-xs text-muted-foreground">
							Out: Rs. {summary.paymentsPaid.toLocaleString()}
						</span>
					</div>
					<div
						className={`rounded-xl border p-4 shadow-2xs ${
							summary.overallNetBalance >= 0
								? "bg-emerald-500/10 border-emerald-500/30"
								: "bg-rose-500/10 border-rose-500/30"
						}`}
					>
						<span className="text-[11px] font-semibold text-foreground block">
							{summary.overallNetBalance >= 0
								? `Net Receivable (From ${otherBranch?.shortName})`
								: `Net Payable (To ${otherBranch?.shortName})`}
						</span>
						<strong
							className={`font-mono font-black text-xl ${
								summary.overallNetBalance >= 0
									? "text-emerald-700 dark:text-emerald-300"
									: "text-rose-700 dark:text-rose-300"
							}`}
						>
							Rs. {Math.abs(summary.overallNetBalance).toLocaleString()}
						</strong>
					</div>
				</div>
			)}

			{/* Settlement Ledger Table */}
			<div className="rounded-2xl border bg-card shadow-xs overflow-hidden">
				<div className="overflow-x-auto">
					<table className="w-full text-xs text-left">
						<thead className="bg-muted/40 text-muted-foreground font-semibold border-b">
							<tr>
								<th className="py-2.5 px-3.5">Date</th>
								<th className="py-2.5 px-3.5">Type & Direction</th>
								<th className="py-2.5 px-3.5">Ref / Mode & Notes</th>
								<th className="py-2.5 px-3.5 text-right">Amount (PKR)</th>
								<th className="py-2.5 px-3.5 text-right">Running Net Balance</th>
							</tr>
						</thead>
						<tbody className="divide-y divide-border">
							{isLoading ? (
								<tr>
									<td colSpan={5} className="py-12 text-center text-muted-foreground">
										<Loader2 className="size-5 animate-spin mx-auto mb-2 text-primary" />
										Loading branch settlement ledger...
									</td>
								</tr>
							) : transactions.length === 0 ? (
								<tr>
									<td colSpan={5} className="py-12 text-center text-muted-foreground">
										No branch transfers or settlement payments recorded in this period.
									</td>
								</tr>
							) : (
								transactions.map((tx) => {
									const isPositive = tx.delta >= 0;
									return (
										<tr key={tx.id} className="hover:bg-muted/20">
											<td className="py-2.5 px-3.5 font-mono text-muted-foreground whitespace-nowrap">
												{new Date(tx.transactionDate).toLocaleDateString("en-GB", {
													day: "2-digit",
													month: "short",
													year: "numeric",
												})}
											</td>
											<td className="py-2.5 px-3.5 whitespace-nowrap">
												<Badge
													variant="outline"
													className={`text-[10px] font-bold gap-1 ${
														isPositive
															? "bg-emerald-500/10 border-emerald-500/30 text-emerald-700 dark:text-emerald-300"
															: "bg-rose-500/10 border-rose-500/30 text-rose-700 dark:text-rose-300"
													}`}
												>
													{isPositive ? (
														<ArrowUpRight className="size-2.5" />
													) : (
														<ArrowDownLeft className="size-2.5" />
													)}
													{tx.directionLabel}
												</Badge>
											</td>
											<td className="py-2.5 px-3.5">
												<div className="font-medium text-foreground">
													{tx.notes || `${tx.fromBranchName} -> ${tx.toBranchName}`}
												</div>
												<span className="text-[10px] text-muted-foreground">
													{tx.paymentMode}
													{tx.referenceNumber ? ` • Ref: ${tx.referenceNumber}` : ""}
												</span>
											</td>
											<td
												className={`py-2.5 px-3.5 text-right font-mono font-bold whitespace-nowrap ${
													isPositive
														? "text-emerald-600 dark:text-emerald-400"
														: "text-rose-600 dark:text-rose-400"
												}`}
											>
												{isPositive ? "+" : "-"} Rs. {tx.amount.toLocaleString()}
											</td>
											<td className="py-2.5 px-3.5 text-right font-mono font-black whitespace-nowrap">
												Rs. {Math.abs(tx.runningBalance).toLocaleString()}{" "}
												<span className="text-[10px] font-normal text-muted-foreground">
													{tx.runningBalance >= 0 ? "Recv" : "Pay"}
												</span>
											</td>
										</tr>
									);
								})
							)}
						</tbody>
					</table>
				</div>
			</div>
		</div>
	);
}
