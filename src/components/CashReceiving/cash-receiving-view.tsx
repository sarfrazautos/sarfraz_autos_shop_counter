"use client";

import React, { useState, useEffect } from "react";
import { useQueryClient } from "@tanstack/react-query";
import { queryKeys } from "@/lib/query-keys";
import { addLedgerTransaction } from "@/lib/api/ledger/ledger-api";
import { fetchBankAccounts, type BankAccountItem } from "@/lib/api/bank-accounts/bank-accounts-api";
import { CustomerSearchSelect } from "@/components/Counter/customer-search-select";
import type { CustomerProfile } from "@/components/Counter/types";
import { useSession } from "@/lib/auth-client";
import { escapeHtml } from "@/lib/security/html-escape";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Badge } from "@/components/ui/badge";
import {
	Receipt,
	Banknote,
	Landmark,
	Printer,
	CheckCircle2,
	AlertTriangle,
	Loader2,
	RefreshCw,
	Paperclip,
	ExternalLink,
} from "lucide-react";

interface ReceiptRow {
	id: string;
	customerId: string;
	customerName: string;
	customerPhone: string;
	customerCity: string;
	voucherNumber: string;
	transactionType: string;
	description: string;
	amount: number;
	runningBalance: number;
	collectorName: string;
	proofUrl: string | null;
	transactionDate: string;
}

export function CashReceivingView() {
	const queryClient = useQueryClient();
	const { data: session } = useSession();

	const [selectedCustomer, setSelectedCustomer] = useState<CustomerProfile | null>(null);
	const [paymentMode, setPaymentMode] = useState<"Cash Recovery" | "Bank Transfer">("Cash Recovery");
	const [amount, setAmount] = useState<string>("");
	const [receivingDate, setReceivingDate] = useState<string>("");
	const [notes, setNotes] = useState<string>("");
	const [bankAccounts, setBankAccounts] = useState<BankAccountItem[]>([]);
	const [selectedBankId, setSelectedBankId] = useState<string>("");
	const [teamStaff, setTeamStaff] = useState<{ id: string; name: string; role: string }[]>([]);
	const [collectorName, setCollectorName] = useState<string>("");
	const [isCustomCollector, setIsCustomCollector] = useState(false);

	const [slipUrl, setSlipUrl] = useState<string>("");
	const [isUploadingSlip, setIsUploadingSlip] = useState(false);

	const [receipts, setReceipts] = useState<ReceiptRow[]>([]);
	const [isLoadingReceipts, setIsLoadingReceipts] = useState(true);
	const [isSubmitting, setIsSubmitting] = useState(false);
	const [notice, setNotice] = useState<{ type: "success" | "error"; text: string } | null>(null);

	const loadReceipts = async () => {
		setIsLoadingReceipts(true);
		try {
			const res = await fetch("/api/cash-receiving");
			const json = await res.json();
			if (json.success && Array.isArray(json.data)) {
				setReceipts(json.data);
			}
		} catch (err) {
			console.error("Failed to fetch receipts:", err);
		} finally {
			setIsLoadingReceipts(false);
		}
	};

	useEffect(() => {
		const todayPkt = new Date(Date.now() + 5 * 60 * 60 * 1000).toISOString().split("T")[0];
		setReceivingDate(todayPkt);
		loadReceipts();

		fetchBankAccounts(true)
			.then((res) => {
				if (res.success && Array.isArray(res.data)) {
					setBankAccounts(res.data);
					if (res.data.length > 0) setSelectedBankId(res.data[0].id);
				}
			})
			.catch(console.error);

		fetch("/api/team")
			.then((r) => r.json())
			.then((res) => {
				if (res.success && Array.isArray(res.data)) {
					const active = res.data.filter((m: any) => m.status === "active" || !m.status);
					setTeamStaff(active);
					setCollectorName((prev) => prev || session?.user?.name || active[0]?.name || "Counter Cashier");
				}
			})
			.catch(console.error);
	}, [session?.user?.name]);

	const handleUploadSlip = async (file: File) => {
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
			setSlipUrl(json.url);
		} catch (err: any) {
			setNotice({ type: "error", text: err.message || "Failed to upload slip" });
		} finally {
			setIsUploadingSlip(false);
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
  <title>Receipt ${escapeHtml(rec.voucherNumber)} - Sarfraz Autos</title>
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
    <div style="font-size:16px;font-weight:700;">SARFRAZ AUTOS</div>
    <div style="font-size:11px;font-weight:600;">PAYMENT RECEIPT SLIP</div>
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

	const handleSubmit = async (e: React.FormEvent) => {
		e.preventDefault();
		setNotice(null);

		if (!selectedCustomer?.id || selectedCustomer.id === "walkin") {
			setNotice({ type: "error", text: "Please select a registered Khata customer." });
			return;
		}
		const amtNum = parseFloat(amount) || 0;
		if (amtNum <= 0) {
			setNotice({ type: "error", text: "Please enter a valid receiving amount greater than 0." });
			return;
		}

		const selectedBank = bankAccounts.find((b) => b.id === selectedBankId);
		const bankTag =
			paymentMode === "Bank Transfer" && selectedBank
				? ` [${selectedBank.bankName} - ${selectedBank.accountNumber}]`
				: "";
		const finalCollector = collectorName.trim() || "Counter Cashier";
		const desc = notes.trim()
			? `${notes.trim()}${bankTag}`
			: `Payment collected by ${finalCollector}${bankTag}`;

		setIsSubmitting(true);
		try {
			const res = await addLedgerTransaction(selectedCustomer.id, {
				amount: amtNum,
				transactionType: paymentMode,
				description: desc,
				collectorName: finalCollector,
				bankAccountId: paymentMode === "Bank Transfer" ? selectedBankId || undefined : undefined,
				proofUrl: slipUrl || undefined,
				transactionDate: receivingDate || undefined,
			});

			const newBal = Number((res as any)?.data?.newBalance ?? Math.max(0, (selectedCustomer.currentBalance || 0) - amtNum));
			const voucherNo = (res as any)?.data?.voucherNumber || `VCH-${Date.now().toString().slice(-6)}`;

			queryClient.invalidateQueries({ queryKey: queryKeys.ledger.all });
			queryClient.invalidateQueries({ queryKey: queryKeys.customers.all });

			setSelectedCustomer((prev) => (prev ? { ...prev, currentBalance: newBal } : null));
			setAmount("");
			setNotes("");
			setSlipUrl("");

			setNotice({
				type: "success",
				text: `Received Rs. ${amtNum.toLocaleString()} (${paymentMode}) from ${selectedCustomer.name}. Remaining Bal: Rs. ${newBal.toLocaleString()}`,
			});

			await loadReceipts();

			const slipDateObj = receivingDate ? new Date(`${receivingDate}T12:00:00+05:00`) : new Date();
			printReceiptSlip({
				voucherNumber: voucherNo,
				customerName: selectedCustomer.name,
				customerPhone: selectedCustomer.phone,
				transactionType: paymentMode,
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

	const currentBal = Number(selectedCustomer?.currentBalance || 0);
	const amtPreview = parseFloat(amount) || 0;
	const remainingPreview = currentBal - amtPreview;

	return (
		<div className="space-y-6 pb-16">
			{/* Page Heading — using font-bold text-foreground (no black font) */}
			<div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4 border-b pb-4">
				<div>
					<div className="flex items-center gap-2">
						<Receipt className="size-6 text-primary" />
						<h1 className="font-heading font-bold text-xl text-foreground">
							Cash &amp; Online Receiving
						</h1>
					</div>
					<p className="text-xs text-muted-foreground mt-0.5">
						Record customer Cash or Bank receipts, update Khata &amp; Day-End Cash Register, and print Receipt Slips
					</p>
				</div>

				<Button
					type="button"
					variant="outline"
					size="sm"
					onClick={loadReceipts}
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

			<div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
				{/* Left: Cash / Online Receiving Form */}
				<form
					onSubmit={handleSubmit}
					className="lg:col-span-5 rounded-2xl border bg-card p-5 shadow-xs space-y-4"
				>
					<h2 className="font-heading font-semibold text-sm text-foreground border-b pb-2.5">
						New Payment Receipt Entry
					</h2>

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

					{/* Payment Mode */}
					<div className="space-y-1.5">
						<label className="text-xs font-semibold text-foreground">Payment Mode *</label>
						<div className="grid grid-cols-2 gap-2">
							<button
								type="button"
								onClick={() => setPaymentMode("Cash Recovery")}
								className={`py-2 px-3 rounded-lg text-xs font-semibold border flex items-center justify-center gap-1.5 cursor-pointer transition-colors ${
									paymentMode === "Cash Recovery"
										? "bg-emerald-500/15 border-emerald-500 text-emerald-700 dark:text-emerald-300"
										: "bg-background text-muted-foreground hover:text-foreground"
								}`}
							>
								<Banknote className="size-4" />
								Cash Receiving
							</button>
							<button
								type="button"
								onClick={() => setPaymentMode("Bank Transfer")}
								className={`py-2 px-3 rounded-lg text-xs font-semibold border flex items-center justify-center gap-1.5 cursor-pointer transition-colors ${
									paymentMode === "Bank Transfer"
										? "bg-blue-500/15 border-blue-500 text-blue-700 dark:text-blue-300"
										: "bg-background text-muted-foreground hover:text-foreground"
								}`}
							>
								<Landmark className="size-4" />
								Online / Bank
							</button>
						</div>
					</div>

					{/* Bank Account selector for Bank Transfer */}
					{paymentMode === "Bank Transfer" && (
						<div className="space-y-1.5">
							<label className="text-xs font-semibold text-foreground">Receiving Bank Account</label>
							<select
								value={selectedBankId}
								onChange={(e) => setSelectedBankId(e.target.value)}
								className="w-full h-9 px-2.5 rounded-lg border text-xs bg-background font-semibold"
							>
								{bankAccounts.map((b) => (
									<option key={b.id} value={b.id}>
										{b.bankName} — {b.accountTitle} ({b.accountNumber})
									</option>
								))}
							</select>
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
									type="number"
									step="any"
									min="1"
									placeholder="e.g. 15000"
									value={amount}
									onChange={(e) => setAmount(e.target.value)}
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
								onChange={(e) => setCollectorName(e.target.value)}
								placeholder="e.g. Shahmeer"
								className="h-9 text-xs"
							/>
						) : (
							<select
								value={collectorName}
								onChange={(e) => setCollectorName(e.target.value)}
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

					<Button
						type="submit"
						disabled={isSubmitting || isUploadingSlip}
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

				{/* Right: Recent Cash & Online Receipts */}
				<div className="lg:col-span-7 rounded-2xl border bg-card shadow-xs overflow-hidden">
					<div className="px-5 py-3.5 border-b bg-muted/20 flex items-center justify-between">
						<h2 className="font-heading font-semibold text-sm text-foreground">
							Recent Cash &amp; Online Receipts ({receipts.length})
						</h2>
					</div>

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
										<th className="py-2.5 px-3 text-right">Slip</th>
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
												<div className="font-semibold text-foreground">{r.customerName}</div>
												<div className="text-[10px] text-muted-foreground">By {r.collectorName}</div>
											</td>
											<td className="py-2.5 px-3">
												<Badge
													variant="outline"
													className={
														r.transactionType === "Cash Recovery"
															? "text-[10px] bg-emerald-500/10 text-emerald-700 border-emerald-500/30"
															: "text-[10px] bg-blue-500/10 text-blue-700 border-blue-500/30"
													}
												>
													{r.transactionType === "Cash Recovery" ? "Cash" : "Online"}
												</Badge>
											</td>
											<td className="py-2.5 px-3 text-right font-mono font-bold text-emerald-700 dark:text-emerald-400">
												Rs. {r.amount.toLocaleString()}
											</td>
											<td className="py-2.5 px-3 text-right">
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
											</td>
										</tr>
									))}
								</tbody>
							</table>
						</div>
					)}
				</div>
			</div>
		</div>
	);
}
