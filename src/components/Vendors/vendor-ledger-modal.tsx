"use client";
import { supplierPaymentIssue } from "@/lib/payment-checks";
import { submitOnce } from "@/lib/api/submit-once";

import React, { useState, useEffect } from "react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { BRAND_HEADER_WITH_BRANCH, BRAND_NAME_WITH_BRANCH } from "@/lib/branch-config";
import { computeFifoAgingBuckets, getDaysAgoInfo } from "@/lib/aging-utils";
import {
	X,
	BookOpen,
	ArrowUpRight,
	ArrowDownLeft,
	CreditCard,
	Loader2,
	Building2,
	Receipt,
	Download,
	MessageCircle,
} from "lucide-react";
import { toast } from "sonner";
import type { VendorProfile, VendorTransaction } from "./types";
import type { PurchaseRecord } from "@/components/Purchases/types";
import { PurchaseBillSheet } from "@/components/Purchases/purchase-bill-sheet";
import { fetchBankAccounts, type BankAccountItem } from "@/lib/api/bank-accounts/bank-accounts-api";

interface VendorLedgerModalProps {
	vendor: VendorProfile | null;
	isOpen: boolean;
	onClose: () => void;
	onPaymentRecorded?: () => void;
}

export function VendorLedgerModal({ vendor, isOpen, onClose, onPaymentRecorded }: VendorLedgerModalProps) {
	const [transactions, setTransactions] = useState<VendorTransaction[]>([]);
	const [isLoading, setIsLoading] = useState(false);
	const [isSubmittingPayment, setIsSubmittingPayment] = useState(false);
	const [showPaymentForm, setShowPaymentForm] = useState(false);

	// New payment inputs
	const [payAmount, setPayAmount] = useState<number>(0);
	const [paymentDate, setPaymentDate] = useState<string>("");
	const [paymentMode, setPaymentMode] = useState<string>("Cash");
	const [bankAccounts, setBankAccounts] = useState<BankAccountItem[]>([]);
	const [bankAccountId, setBankAccountId] = useState<string>("");
	const [refNumber, setRefNumber] = useState<string>("");
	const [description, setDescription] = useState<string>("");
	const [currentBalance, setCurrentBalance] = useState<number>(vendor?.currentBalance || 0);
	const [activeBill, setActiveBill] = useState<PurchaseRecord | null>(null);
	const [loadingBillTxId, setLoadingBillTxId] = useState<string | null>(null);

	const handleViewBill = async (tx: VendorTransaction) => {
		if (!tx.purchaseId) return;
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
			toast.error("Failed to load purchase bill.");
		} finally {
			setLoadingBillTxId(null);
		}
	};

	const handleDownloadPdf = async () => {
		if (!vendor) return;
		const { jsPDF } = await import("jspdf");
		const autoTable = (await import("jspdf-autotable")).default;
		const doc = new jsPDF({ orientation: "portrait", unit: "mm", format: "a4" });
		doc.setFontSize(14);
		doc.setFont("helvetica", "bold");
		doc.text(`${BRAND_HEADER_WITH_BRANCH} - VENDOR KHATA STATEMENT`, 14, 16);
		const todayLabel = new Date().toLocaleDateString("en-GB");
		doc.setFontSize(10);
		doc.setFont("helvetica", "normal");
		doc.text(`Today's Date: ${todayLabel}`, 196, 16, { align: "right" });
		doc.text(`Vendor: ${vendor.name}  |  Phone: ${vendor.phone || "--"}  |  City: ${vendor.city || "--"}`, 14, 24);
		doc.text(`Current Payable: Rs. ${currentBalance.toLocaleString()}`, 14, 30);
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
		const aging = computeFifoAgingBuckets(currentBalance, agingEntries, new Date());
		doc.setFontSize(8.2);
		doc.setFont("helvetica", "bold");
		doc.setTextColor(71, 85, 105);
		doc.text(
			`Aging: 0-7d: Rs. ${aging.bucket0To7.toLocaleString()} | 8-15d: Rs. ${aging.bucket8To15.toLocaleString()} | 16-22d: Rs. ${aging.bucket16To22.toLocaleString()} | 23-28d: Rs. ${aging.bucket23To28.toLocaleString()} | 28+d: Rs. ${aging.bucketAbove28.toLocaleString()}`,
			14,
			35
		);
		doc.setTextColor(0, 0, 0);
		autoTable(doc, {
			startY: 39,
			head: [["Date", "Days", "Type", "Description", "Bill (+)", "Paid (-)", "Balance"]],
			body: [...transactions].reverse().map((tx) => {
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
					tx.description,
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
		doc.save(`Vendor_Ledger_${vendor.name.replace(/[^a-zA-Z0-9_-]/g, "_")}.pdf`);
	};

	const sendWhatsAppBill = (amount: number, dateStr: string, balAfter: number, ref?: string | null) => {
		if (!vendor) return;
		const raw = (vendor.phone || "").replace(/[^0-9]/g, "");
		const waPhone = raw.startsWith("0") ? `92${raw.slice(1)}` : raw;
		const msg =
			`Assalam-o-Alaikum ${vendor.name},\n` +
			`Purchase Bill Logged — ${BRAND_NAME_WITH_BRANCH}:\n` +
			`• Bill Amount: Rs. ${amount.toLocaleString()}\n` +
			`• Date: ${dateStr}\n` +
			(ref ? `• Bill #: ${ref}\n` : "") +
			`• Current Payable: Rs. ${balAfter.toLocaleString()}\n\n` +
			`JazakAllah!`;
		window.open(`https://wa.me/${waPhone}?text=${encodeURIComponent(msg)}`, "_blank", "noopener,noreferrer");
	};

	const sendWhatsAppPay = (amount: number, dateStr: string, mode: string, balAfter: number, ref?: string | null) => {
		if (!vendor) return;
		const raw = (vendor.phone || "").replace(/[^0-9]/g, "");
		const waPhone = raw.startsWith("0") ? `92${raw.slice(1)}` : raw;
		const msg =
			`Assalam-o-Alaikum ${vendor.name},\n` +
			`Payment Confirmation from ${BRAND_NAME_WITH_BRANCH}:\n` +
			`• Paid: Rs. ${amount.toLocaleString()}\n` +
			`• Date: ${dateStr}\n` +
			`• Mode: ${mode}${ref ? ` (Ref: ${ref})` : ""}\n` +
			`• Remaining Payable: Rs. ${balAfter.toLocaleString()}\n\n` +
			`JazakAllah!`;
		window.open(`https://wa.me/${waPhone}?text=${encodeURIComponent(msg)}`, "_blank", "noopener,noreferrer");
	};

	const fetchLedger = async () => {
		if (!vendor) return;
		setIsLoading(true);
		try {
			const res = await fetch(`/api/vendors/${vendor.id}/ledger`);
			const data = await res.json();
			if (data.transactions) {
				setTransactions(data.transactions);
			}
			if (data.vendor) {
				setCurrentBalance(data.vendor.currentBalance);
			}
		} catch (err) {
			console.error("Failed to load vendor ledger:", err);
		} finally {
			setIsLoading(false);
		}
	};

	useEffect(() => {
		const todayPkt = new Date(Date.now() + 5 * 60 * 60 * 1000).toISOString().split("T")[0];
		setPaymentDate(todayPkt);
		if (isOpen && vendor) {
			setBankAccountId("");
			setPayAmount(0);
			setRefNumber("");
			setDescription("");
			setCurrentBalance(vendor.currentBalance || 0);
			setShowPaymentForm(false);
			setTransactions([]);
			fetchLedger();
			if (bankAccounts.length === 0) {
				fetchBankAccounts(true)
					.then((res) => {
						if (res.success && Array.isArray(res.data)) {
							setBankAccounts(res.data);
						}
					})
					.catch(() => {});
			}
		}
	}, [isOpen, vendor]);

	if (!isOpen || !vendor) return null;

	const needsBank = paymentMode === "Bank Transfer" || paymentMode === "Cheque";
	const paymentIssue = supplierPaymentIssue(payAmount, paymentMode,
		bankAccounts.find(b => b.id === bankAccountId && b.isActive)?.id, refNumber);

	const handleRecordPayment = async (e: React.FormEvent) => {
		e.preventDefault();
		if (isSubmittingPayment) return;
		if (paymentIssue) return toast.error(paymentIssue);

		setIsSubmittingPayment(true);
		try {
			const res = await submitOnce(`/api/vendors/${vendor.id}/ledger`, {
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
					description: description || `Payment to ${vendor.name} via ${paymentMode}`,
					transactionDate: paymentDate || undefined,
				}),
			});

			const json = await res.json().catch(() => ({}));
			if (!res.ok) {
				alert(json.error || "Failed to record vendor payment");
				return;
			}
			setBankAccountId("");
			setPayAmount(0);
			setRefNumber("");
			setDescription("");
			setShowPaymentForm(false);
			await fetchLedger();
			onPaymentRecorded?.();
		} catch (err) {
			console.error("Failed to record payment:", err);
		} finally {
			setIsSubmittingPayment(false);
		}
	};

	return (
		<div
			className="fixed inset-0 z-50 bg-black/60 backdrop-blur-xs flex items-center justify-center p-4 animate-in fade-in"
			onClick={onClose}
		>
			<div
				className="bg-card border rounded-2xl max-w-5xl w-full max-h-[90vh] shadow-2xl flex flex-col overflow-hidden animate-in zoom-in-95"
				onClick={(e) => e.stopPropagation()}
			>
				{/* Header */}
				<div className="p-4 border-b flex items-center justify-between bg-muted/30">
					<div className="flex items-center gap-3">
						<div className="size-10 rounded-xl bg-primary/10 flex items-center justify-center text-primary shrink-0">
							<Building2 className="size-5" />
						</div>
						<div>
							<div className="flex items-center gap-2">
								<h3 className="font-heading font-bold text-sm text-foreground">
									{vendor.name}
								</h3>
								<span className="text-[10px] font-mono px-1.5 py-0.5 rounded bg-muted text-muted-foreground border">
									{vendor.id}
								</span>
							</div>
							<p className="text-xs text-muted-foreground">
								Vendor Khata Ledger • Phone: {vendor.phone} • {vendor.city}
							</p>
						</div>
					</div>
					<button
						type="button"
						onClick={onClose}
						className="size-7 rounded-lg hover:bg-muted text-muted-foreground hover:text-foreground flex items-center justify-center cursor-pointer"
					>
						<X className="size-4" />
					</button>
				</div>

				{/* Balance Summary Bar */}
				<div className="p-4 bg-muted/20 border-b flex items-center justify-between flex-wrap gap-3">
					<div>
						<span className="text-xs text-muted-foreground block">
							Current Outstanding Balance (Payable):
						</span>
						<span
							className={`font-mono font-black text-xl ${
								currentBalance > 0
									? "text-rose-600 dark:text-rose-400"
									: "text-emerald-600 dark:text-emerald-400"
							}`}
						>
							Rs. {currentBalance.toLocaleString()}
						</span>
					</div>

					<div className="flex items-center gap-2 flex-wrap">
						<Button
							type="button"
							size="sm"
							variant="outline"
							onClick={handleDownloadPdf}
							className="gap-1.5 text-xs font-semibold cursor-pointer"
						>
							<Download className="size-3.5" />
							PDF
						</Button>
						<Button
							type="button"
							size="sm"
							onClick={() => { setBankAccountId(""); setShowPaymentForm(!showPaymentForm); }}
							className="gap-1.5 text-xs font-bold cursor-pointer"
						>
							<CreditCard className="size-3.5" />
							{showPaymentForm ? "Cancel Payment" : "+ Record Payment to Vendor"}
						</Button>
					</div>
				</div>

				{/* Optional Payment Form */}
				{showPaymentForm && (
					<form
						onSubmit={handleRecordPayment}
						className="p-4 bg-muted/40 border-b space-y-3 animate-in slide-in-from-top-2"
					>
						<h4 className="text-xs font-bold text-foreground flex items-center gap-1.5">
							<CreditCard className="size-3.5 text-primary" />
							Record Payment Made to Supplier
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
									onChange={(e) => setPayAmount(parseFloat(e.target.value) || 0)}
									className="h-8 text-xs font-mono font-bold"
									required
								/>
							</div>
							<div>
								<label htmlFor="vendor-pay-date" className="text-[11px] font-semibold text-muted-foreground block mb-1">
									Payment Date
								</label>
								<Input
									id="vendor-pay-date"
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
								disabled={isSubmittingPayment || !!paymentIssue}
								className="h-8 text-xs font-bold gap-1 cursor-pointer bg-emerald-600 hover:bg-emerald-700 text-white shrink-0"
							>
								{isSubmittingPayment && <Loader2 className="size-3 animate-spin" />}
								Save Payment
							</Button>
						</div>
					</form>
				)}

				{/* Transactions Table */}
				<div className="flex-1 overflow-y-auto p-4">
					{isLoading ? (
						<div className="py-12 flex flex-col items-center justify-center gap-2 text-muted-foreground text-xs">
							<Loader2 className="size-6 animate-spin text-primary" />
							<span>Loading vendor transactions...</span>
						</div>
					) : transactions.length === 0 ? (
						<div className="py-12 text-center text-muted-foreground text-xs space-y-1">
							<Receipt className="size-8 mx-auto opacity-30" />
							<p className="font-medium">No ledger transactions yet.</p>
							<p className="text-[11px]">
								Purchases recorded for this vendor will automatically appear here.
							</p>
						</div>
					) : (
						<div className="rounded-xl border overflow-hidden">
							<table className="w-full text-xs text-left">
								<thead className="bg-muted/40 text-muted-foreground font-semibold border-b">
									<tr>
										<th className="py-2 px-3">Date</th>
										<th className="py-2 px-2 text-center">Days</th>
										<th className="py-2 px-3">Type</th>
										<th className="py-2 px-3">Description</th>
										<th className="py-2 px-3 text-right">Amount (PKR)</th>
										<th className="py-2 px-3 text-right">Balance After</th>
										<th className="py-2 px-3 text-right">Actions</th>
									</tr>
								</thead>
								<tbody className="divide-y divide-border">
									{transactions.map((tx) => {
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
												<td className="py-2 px-3 font-mono text-[11px] whitespace-nowrap text-muted-foreground">
													{dateStr}
												</td>
												<td className="py-2 px-2 text-center whitespace-nowrap">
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
												<td className="py-2 px-3 whitespace-nowrap">
													<span
														className={`inline-flex items-center gap-1 text-[10px] font-bold px-1.5 py-0.5 rounded border ${
															isOpening
																? "bg-slate-500/10 border-slate-500/30 text-slate-700 dark:text-slate-300"
																: isDebit
																? "bg-rose-500/10 border-rose-500/30 text-rose-700 dark:text-rose-300"
																: "bg-emerald-500/10 border-emerald-500/30 text-emerald-700 dark:text-emerald-300"
														}`}
													>
														{isOpening ? (
															"Opening Balance (+)"
														) : tx.transactionType === "DEBIT_NOTE" ? (
															<>
																<ArrowUpRight className="size-2.5" />
																Debit Note (+)
															</>
														) : isDebit ? (
															<>
																<ArrowUpRight className="size-2.5" />
																Bill (Payable +)
															</>
														) : tx.transactionType === "CREDIT_NOTE" ? (
															<>
																<ArrowDownLeft className="size-2.5" />
																Credit Note (-)
															</>
														) : (
															<>
																<ArrowDownLeft className="size-2.5" />
																Payment (-)
															</>
														)}
													</span>
												</td>
												<td className="py-2 px-3">
													<div className="font-medium text-foreground text-xs">
														{tx.description}
													</div>
													{tx.referenceNumber && (
														<span className="text-[10px] text-muted-foreground">
															Ref: {tx.referenceNumber}
														</span>
													)}
												</td>
												<td
													className={`py-2 px-3 text-right font-mono font-bold whitespace-nowrap ${
														isDebit ? "text-rose-600 dark:text-rose-400" : "text-emerald-600 dark:text-emerald-400"
													}`}
												>
													{isDebit ? "+" : "-"} Rs. {tx.amount.toLocaleString()}
												</td>
												<td className="py-2 px-3 text-right font-mono font-bold whitespace-nowrap text-foreground">
													Rs. {tx.balanceAfter.toLocaleString()}
												</td>
												<td className="py-2 px-3 text-right whitespace-nowrap">
													<div className="inline-flex items-center justify-end gap-1">
														{isBill && tx.purchaseId && (
															<button
																type="button"
																disabled={loadingBillTxId === tx.id}
																onClick={() => handleViewBill(tx)}
																className="inline-flex items-center gap-1 px-1.5 py-0.5 text-[10px] font-semibold rounded border bg-primary/10 text-primary border-primary/30 hover:bg-primary/20 cursor-pointer"
															>
																{loadingBillTxId === tx.id ? (
																	<Loader2 className="size-2.5 animate-spin" />
																) : (
																	<Receipt className="size-2.5" />
																)}
																Bill
															</button>
														)}
														{!isOpening && (
															<button
																type="button"
																onClick={() =>
																	isBill
																		? sendWhatsAppBill(
																				tx.amount,
																				dateStr,
																				tx.balanceAfter,
																				tx.referenceNumber
																			)
																		: sendWhatsAppPay(
																				tx.amount,
																				dateStr,
																				tx.paymentMode,
																				tx.balanceAfter,
																				tx.referenceNumber
																			)
																}
																className="inline-flex items-center gap-1 px-1.5 py-0.5 text-[10px] font-semibold rounded border bg-emerald-500/10 text-emerald-700 border-emerald-500/30 hover:bg-emerald-500/20 cursor-pointer"
															>
																<MessageCircle className="size-2.5" />
																WA
															</button>
														)}
														{isOpening && "—"}
													</div>
												</td>
											</tr>
										);
									})}
								</tbody>
							</table>
						</div>
					)}
				</div>

				{/* Footer */}
				<div className="p-3 border-t bg-muted/20 flex items-center justify-between text-xs">
					<span className="text-muted-foreground text-[11px]">
						Total Transactions: <strong>{transactions.length}</strong>
					</span>
					<Button
						type="button"
						variant="outline"
						size="sm"
						onClick={onClose}
						className="h-7 text-xs cursor-pointer"
					>
						Close
					</Button>
				</div>
			</div>
			<PurchaseBillSheet purchase={activeBill} onClose={() => setActiveBill(null)} />
		</div>
	);
}
