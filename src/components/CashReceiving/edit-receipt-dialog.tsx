"use client";

import { amountIssue, receiptIssue } from "@/lib/payment-checks";
import React, { useState } from "react";
import {
	Dialog,
	DialogContent,
	DialogDescription,
	DialogHeader,
	DialogTitle,
} from "@/components/ui/dialog";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";
import type { BankAccountItem } from "@/lib/api/bank-accounts/bank-accounts-api";
import { updateCashReceipt } from "@/lib/api/cash-receiving/cash-receiving-api";
import {
	receiptTypeFromMode,
	type PaymentMode,
} from "@/lib/cash-receiving/receipt-meta";
import {
	AlertTriangle,
	Banknote,
	Landmark,
	Loader2,
	Paperclip,
	Save,
	StickyNote,
	Wallet,
} from "lucide-react";

export interface EditableReceipt {
	id: string;
	partyType?: "Customer" | "Vendor";
	direction?: "IN" | "OUT";
	customerName: string;
	voucherNumber: string;
	transactionType: string;
	rawTransactionType?: string;
	paymentMode?: PaymentMode;
	bankAccountId?: string | null;
	chequeNumber?: string;
	chequeBank?: string;
	chequeDueDate?: string;
	amount: number;
	note?: string;
	collectorName?: string;
	proofUrl?: string | null;
	transactionDate: string;
}

interface EditReceiptDialogProps {
	receipt: EditableReceipt;
	bankAccounts: BankAccountItem[];
	teamStaff: { id: string; name: string; role: string }[];
	onClose: () => void;
	onSaved: (result: {
		partyName: string;
		previousAmount: number;
		newAmount: number;
		newBalance: number;
	}) => void;
}

function toDateInputValue(iso: string): string {
	if (!iso) return "";
	const date = new Date(iso);
	if (Number.isNaN(date.getTime())) return "";
	const pkt = new Date(date.getTime() + 5 * 60 * 60 * 1000);
	return pkt.toISOString().split("T")[0];
}

const MODE_ICONS: Record<PaymentMode, React.ElementType> = {
	Cash: Banknote,
	"Online / Bank": Landmark,
	Cheque: StickyNote,
};

export function EditReceiptDialog({
	receipt,
	bankAccounts,
	teamStaff,
	onClose,
	onSaved,
}: EditReceiptDialogProps) {
	const isVendor = receipt.partyType === "Vendor";
	const initialMode: PaymentMode = receipt.paymentMode ?? "Cash";

	const [amount, setAmount] = useState(String(receipt.amount ?? ""));
	const [date, setDate] = useState(toDateInputValue(receipt.transactionDate));
	const [mode, setMode] = useState<PaymentMode>(initialMode);
	const [bankId, setBankId] = useState(receipt.bankAccountId || "");
	const [chequeNumber, setChequeNumber] = useState(receipt.chequeNumber || "");
	const [chequeBank, setChequeBank] = useState(receipt.chequeBank || "");
	const [chequeDueDate, setChequeDueDate] = useState(receipt.chequeDueDate || "");
	const [collectorName, setCollectorName] = useState(receipt.collectorName || "");
	const [isCustomCollector, setIsCustomCollector] = useState(
		!teamStaff.some((member) => member.name === receipt.collectorName)
	);
	const [note, setNote] = useState(receipt.note || "");
	const [slipUrl, setSlipUrl] = useState(receipt.proofUrl || "");
	const [isUploading, setIsUploading] = useState(false);
	const [isSaving, setIsSaving] = useState(false);
	const [error, setError] = useState<string | null>(null);

	const amountNumber = Number(amount) || 0;
	const rawDiff = Number((amountNumber - receipt.amount).toFixed(2));
	const isCustomerPayout = !isVendor && receipt.direction === "OUT";
	const difference = isCustomerPayout ? rawDiff : Number((-rawDiff).toFixed(2));

	const paymentIssue = isUploading ? "Wait for the slip to finish uploading." : mode === "Cash" ? amountIssue(amountNumber)
		: receiptIssue(amountNumber, bankAccounts.find(b => b.id === bankId)?.id,
			!isVendor && receipt.direction === "IN" && mode === "Online / Bank", slipUrl, mode === "Cheque" ? chequeNumber : undefined);

	const handleUpload = async (file: File) => {
		if (isUploading || isSaving) return;
		setSlipUrl("");
		setIsUploading(true);
		try {
			const formData = new FormData();
			formData.append("file", file);
			formData.append("folder", "slips");
			const res = await fetch("/api/upload", { method: "POST", body: formData });
			const json = await res.json();
			if (!res.ok || !json.success) throw new Error(json.error || "Upload failed");
			setSlipUrl(json.url);
		} catch (err) {
			setError(err instanceof Error ? err.message : "Failed to upload slip");
		} finally {
			setIsUploading(false);
		}
	};

	const handleSave = async (e: React.FormEvent) => {
		e.preventDefault();
		if (isSaving || paymentIssue) return;
		setError(null);

		const nextType = isVendor
			? "PAYMENT"
			: receiptTypeFromMode(mode, receipt.direction === "OUT" ? "OUT" : "IN");

		setIsSaving(true);
		try {
			const result = await updateCashReceipt(receipt.id, {
				amount: amountNumber,
				transactionType: nextType,
				paymentMode: mode,
				transactionDate: date || undefined,
				description: note.trim(),
				collectorName: isVendor ? undefined : collectorName.trim() || undefined,
				proofUrl: slipUrl.trim() || null,
				bankAccountId: mode === "Online / Bank" || mode === "Cheque" ? bankId : null,
				chequeNumber: mode === "Cheque" ? chequeNumber.trim() : null,
				chequeBank: mode === "Cheque" ? chequeBank.trim() : null,
				chequeDueDate: mode === "Cheque" ? chequeDueDate : null,
			});

			onSaved(result.data);
		} catch (err) {
			setError(err instanceof Error ? err.message : "Failed to update receipt");
		} finally {
			setIsSaving(false);
		}
	};

	return (
		<Dialog open onOpenChange={(open) => !open && onClose()}>
			<DialogContent className="sm:max-w-lg max-h-[92vh] overflow-y-auto p-0">
				<form onSubmit={handleSave}>
					<div className="p-4 pb-3 border-b">
						<DialogHeader>
							<DialogTitle className="text-sm font-heading font-bold flex items-center gap-2">
								<Wallet className="size-4 text-primary" />
								Edit Receipt — {receipt.voucherNumber}
							</DialogTitle>
							<DialogDescription className="text-[11px]">
								{receipt.customerName} · {receipt.transactionType}
							</DialogDescription>
						</DialogHeader>
					</div>

					<div className="p-4 space-y-3.5">
						{error && (
							<div className="text-[11px] rounded-lg border border-rose-500/40 bg-rose-500/10 text-rose-700 dark:text-rose-300 p-2 flex items-start gap-1.5">
								<AlertTriangle className="size-3.5 shrink-0 mt-0.5" />
								<span>{error}</span>
							</div>
						)}

						<div className="grid grid-cols-2 gap-3">
							<div className="space-y-1">
								<label className="text-[11px] font-semibold text-foreground">
									Amount (Rs.) *
								</label>
								<Input
									type="number"
									step="any"
									min="0.01"
									value={amount}
									onChange={(e) => setAmount(e.target.value)}
									className="h-9 font-mono font-bold text-sm"
									required
								/>
							</div>
							<div className="space-y-1">
								<label className="text-[11px] font-semibold text-foreground">Date</label>
								<Input
									type="date"
									value={date}
									onChange={(e) => setDate(e.target.value)}
									className="h-9 font-mono text-xs"
								/>
							</div>
						</div>

						<div className="space-y-1">
							<label className="text-[11px] font-semibold text-foreground">Payment Mode</label>
							<div className="grid grid-cols-3 gap-1.5">
								{(["Cash", "Online / Bank", "Cheque"] as PaymentMode[]).map((option) => {
									const Icon = MODE_ICONS[option];
									const active = mode === option;
									return (
										<button
											key={option}
											type="button"
											onClick={() => setMode(option)}
											className={`h-8 rounded-lg border text-[11px] font-semibold flex items-center justify-center gap-1 cursor-pointer transition-colors ${
												active
													? "bg-primary text-primary-foreground border-primary"
													: "bg-background text-muted-foreground hover:bg-muted"
											}`}
										>
											<Icon className="size-3" />
											{option === "Online / Bank" ? "Bank" : option}
										</button>
									);
								})}
							</div>
						</div>

						{(mode === "Online / Bank" || mode === "Cheque") && (
							<div className="space-y-1">
								<label className="text-[11px] font-semibold text-foreground">Bank Account</label>
								<select
									value={bankId}
									onChange={(e) => setBankId(e.target.value)}
									className="w-full h-9 px-2.5 rounded-lg border text-xs bg-background font-semibold"
								>
									<option value="">Select bank account…</option>
									{bankAccounts.length === 0 && <option value="" disabled>No bank account found</option>}
									{bankAccounts.map((account) => (
										<option key={account.id} value={account.id}>
											{account.bankName} — {account.accountTitle} ({account.accountNumber})
										</option>
									))}
								</select>
							</div>
						)}

						{mode === "Cheque" && (
							<div className="grid grid-cols-3 gap-2 rounded-xl border border-amber-500/30 bg-amber-500/5 p-2.5">
								<div className="space-y-1">
									<label className="text-[10px] font-semibold text-foreground">Cheque #</label>
									<Input
										value={chequeNumber}
										onChange={(e) => setChequeNumber(e.target.value)}
										className="h-8 text-xs font-mono"
									/>
								</div>
								<div className="space-y-1">
									<label className="text-[10px] font-semibold text-foreground">Bank</label>
									<Input
										value={chequeBank}
										onChange={(e) => setChequeBank(e.target.value)}
										className="h-8 text-xs"
									/>
								</div>
								<div className="space-y-1">
									<label className="text-[10px] font-semibold text-foreground">Due Date</label>
									<Input
										type="date"
										value={chequeDueDate}
										onChange={(e) => setChequeDueDate(e.target.value)}
										className="h-8 text-xs font-mono"
									/>
								</div>
							</div>
						)}

						{!isVendor && (
							<div className="space-y-1">
								<div className="flex items-center justify-between">
									<label className="text-[11px] font-semibold text-foreground">Collected By</label>
									<button
										type="button"
										onClick={() => setIsCustomCollector((prev) => !prev)}
										className="text-[10px] font-semibold text-primary hover:underline cursor-pointer"
									>
										{isCustomCollector ? "Choose from team" : "Type custom name"}
									</button>
								</div>
								{isCustomCollector ? (
									<Input
										value={collectorName}
										onChange={(e) => setCollectorName(e.target.value)}
										placeholder="e.g. Counter Cashier"
										className="h-8 text-xs"
									/>
								) : (
									<select
										value={collectorName}
										onChange={(e) => setCollectorName(e.target.value)}
										className="w-full h-8 px-2.5 rounded-lg border text-xs bg-background"
									>
										{teamStaff.map((member) => (
											<option key={member.id} value={member.name}>
												{member.name} — {member.role}
											</option>
										))}
										{!teamStaff.some((member) => member.name === collectorName) && (
											<option value={collectorName}>{collectorName || "Select"}</option>
										)}
									</select>
								)}
							</div>
						)}

						<div className="space-y-1">
							<label className="text-[11px] font-semibold text-foreground">Note</label>
							<Textarea
								value={note}
								onChange={(e) => setNote(e.target.value)}
								rows={2}
								placeholder="Reason for the correction / reference"
								className="text-xs resize-none"
							/>
						</div>

						<div className="space-y-1">
							<label className="text-[11px] font-semibold text-foreground">Payment Slip</label>
							<div className="flex items-center gap-2">
								<label className="inline-flex items-center gap-1.5 h-8 px-2.5 rounded-lg border text-[11px] font-semibold cursor-pointer hover:bg-muted">
									<Paperclip className="size-3" />
									{isUploading ? "Uploading…" : slipUrl ? "Replace slip" : "Attach slip"}
									<input
										type="file"
										accept="image/*,.pdf"
										className="hidden"
										onChange={(e) => {
											const file = e.target.files?.[0];
											if (file) handleUpload(file);
										}}
									/>
								</label>
								{slipUrl && (
									<>
										<a
											href={slipUrl}
											target="_blank"
											rel="noreferrer"
											className="text-[11px] text-primary underline"
										>
											View current
										</a>
										<button
											type="button"
											onClick={() => setSlipUrl("")}
											className="text-[11px] text-rose-600 hover:underline cursor-pointer"
										>
											Remove
										</button>
									</>
								)}
							</div>
						</div>

						<div className="rounded-lg border bg-muted/40 p-2.5 text-[11px] space-y-1">
							<div className="flex items-center justify-between">
								<span className="text-muted-foreground">Old amount</span>
								<span className="font-mono font-semibold">Rs. {receipt.amount.toLocaleString()}</span>
							</div>
							<div className="flex items-center justify-between">
								<span className="text-muted-foreground">New amount</span>
								<span className="font-mono font-bold">Rs. {amountNumber.toLocaleString()}</span>
							</div>
							{difference !== 0 && (
								<div className="flex items-center justify-between text-amber-700 dark:text-amber-300">
									<span>Balance change</span>
									<span className="font-mono font-bold">
										{difference > 0 ? "+" : "-"}Rs. {Math.abs(difference).toLocaleString()}
									</span>
								</div>
							)}
						</div>

						<p className="text-[10.5px] text-muted-foreground leading-relaxed">
							Saving will correct the {isVendor ? "vendor payable" : "customer khata balance"}, rebuild the
							ledger running balances, and update the bank ledger if this receipt was deposited in a bank.
						</p>
					</div>

					<div className="flex items-center justify-end gap-2 border-t bg-muted/30 p-3">
						<Button
							type="button"
							variant="outline"
							size="sm"
							onClick={onClose}
							disabled={isSaving}
							className="h-8 text-xs cursor-pointer"
						>
							Cancel
						</Button>
						{paymentIssue && <p role="status" className="text-xs text-amber-700">{paymentIssue}</p>}
						<Button
							type="submit"
							size="sm"
							disabled={isSaving || !!paymentIssue}
							className="h-8 text-xs font-bold gap-1.5 cursor-pointer"
						>
							{isSaving ? <Loader2 className="size-3.5 animate-spin" /> : <Save className="size-3.5" />}
							Save Changes
						</Button>
					</div>
				</form>
			</DialogContent>
		</Dialog>
	);
}
