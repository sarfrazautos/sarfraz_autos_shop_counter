"use client";

import { amountIssue, bankReferenceIssue, reasonIssue } from "@/lib/payment-checks";
import React, { useState, useEffect, useCallback } from "react";
import {
	Dialog,
	DialogContent,
	DialogHeader,
	DialogTitle,
	DialogDescription,
} from "@/components/ui/dialog";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Badge } from "@/components/ui/badge";
import {
	Landmark,
	Loader2,
	Search,
	RefreshCw,
	ArrowDownLeft,
	ArrowUpRight,
	Plus,
	X,
} from "lucide-react";
import { toast } from "sonner";
import {
	fetchBankLedger,
	addBankLedgerEntry,
	type BankAccountItem,
	type BankLedgerTransactionItem,
} from "@/lib/api/bank-accounts/bank-accounts-api";

interface BankLedgerModalProps {
	account: BankAccountItem | null;
	onClose: () => void;
	onBalanceUpdated?: () => void;
}

export function BankLedgerModal({ account, onClose, onBalanceUpdated }: BankLedgerModalProps) {
	const [rows, setRows] = useState<BankLedgerTransactionItem[]>([]);
	const [summary, setSummary] = useState({ totalInflow: 0, totalOutflow: 0, currentBalance: 0 });
	const [isLoading, setIsLoading] = useState(false);

	// Filters
	const [fromDate, setFromDate] = useState("");
	const [toDate, setToDate] = useState("");
	const [search, setSearch] = useState("");

	// Manual Entry Form
	const [showEntryForm, setShowEntryForm] = useState(false);
	const [entryType, setEntryType] = useState<"Deposit" | "Withdrawal">("Deposit");
	const [entryAmount, setEntryAmount] = useState("");
	const [entryParty, setEntryParty] = useState("");
	const [referenceNumber, setReferenceNumber] = useState("");
	const [entryDesc, setEntryDesc] = useState("");
	const [entryDate, setEntryDate] = useState("");
	const [isSubmitting, setIsSubmitting] = useState(false);

	const loadLedger = useCallback(async () => {
		if (!account) return;
		setIsLoading(true);
		try {
			const res = await fetchBankLedger(account.id, {
				fromDate: fromDate || undefined,
				toDate: toDate || undefined,
				search: search.trim() || undefined,
			});
			setRows(res.data || []);
			setSummary(
				res.summary || {
					totalInflow: 0,
					totalOutflow: 0,
					currentBalance: Number(account.currentBalance || 0),
				}
			);
		} catch (err: unknown) {
			toast.error(err instanceof Error ? err.message : "Failed to load bank ledger");
		} finally {
			setIsLoading(false);
		}
	}, [account, fromDate, toDate, search]);

	useEffect(() => {
		if (!account) return;
		let cancelled = false;
		fetchBankLedger(account.id, {
			fromDate: fromDate || undefined,
			toDate: toDate || undefined,
			search: search.trim() || undefined,
		})
			.then((res) => {
				if (cancelled) return;
				setRows(res.data || []);
				setSummary(
					res.summary || {
						totalInflow: 0,
						totalOutflow: 0,
						currentBalance: Number(account.currentBalance || 0),
					}
				);
			})
			.catch((err: unknown) => {
				if (!cancelled) {
					toast.error(err instanceof Error ? err.message : "Failed to load bank ledger");
				}
			})
			.finally(() => {
				if (!cancelled) setIsLoading(false);
			});
		return () => {
			cancelled = true;
		};
	}, [account, fromDate, toDate, search]);
	const entryIssue = amountIssue(Number(entryAmount)) || reasonIssue(entryDesc) || bankReferenceIssue(referenceNumber);

	const handleSubmitEntry = async (e: React.FormEvent) => {
		e.preventDefault();
		if (!account || isSubmitting) return;
		if (entryIssue) return toast.error(entryIssue);
		const amt = Number(entryAmount);

		setIsSubmitting(true);
		try {
			const res = await addBankLedgerEntry(account.id, {
				entryType,
				amount: amt,
				partyName: entryParty.trim() || undefined,
				description: entryDesc.trim(),
				referenceNumber: referenceNumber.trim(),
				transactionDate: entryDate || undefined,
			});
			toast.success(res.message || "Bank entry recorded!");
			setEntryAmount("");
			setEntryParty("");
			setEntryDesc("");
			setReferenceNumber("");
			setShowEntryForm(false);
			await loadLedger();
			onBalanceUpdated?.();
		} catch (err: unknown) {
			toast.error(err instanceof Error ? err.message : "Failed to record bank entry");
		} finally {
			setIsSubmitting(false);
		}
	};

	return (
		<Dialog open={!!account} onOpenChange={(open) => !open && onClose()}>
			<DialogContent className="sm:max-w-[920px] max-h-[90vh] flex flex-col">
				<DialogHeader>
					<div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2 pr-6">
						<div>
							<DialogTitle className="text-base font-bold flex items-center gap-2">
								<Landmark className="size-5 text-primary" />
								{account?.bankName} — Internal Bank Ledger
							</DialogTitle>
							<DialogDescription className="text-xs mt-0.5">
								{account?.accountTitle} • A/C: <span className="font-mono">{account?.accountNumber}</span>
							</DialogDescription>
						</div>
						<div className="rounded-xl border bg-emerald-500/10 border-emerald-500/30 px-3 py-1.5 text-right">
							<span className="text-[10px] font-bold uppercase text-emerald-700 dark:text-emerald-300 block">
								Current Balance
							</span>
							<span className="text-base font-black font-mono text-emerald-700 dark:text-emerald-300">
								Rs. {summary.currentBalance.toLocaleString()}
							</span>
						</div>
					</div>
				</DialogHeader>

				{/* Summary + Filter Toolbar */}
				<div className="space-y-3 border-y py-3">
					<div className="grid grid-cols-1 sm:grid-cols-3 gap-2">
						<div className="rounded-lg border bg-muted/20 px-3 py-2 flex items-center justify-between">
							<span className="text-[11px] font-semibold text-muted-foreground flex items-center gap-1">
								<ArrowDownLeft className="size-3.5 text-emerald-600" />
								Total Inflows
							</span>
							<span className="font-mono text-xs font-bold text-emerald-600">
								+ Rs. {summary.totalInflow.toLocaleString()}
							</span>
						</div>
						<div className="rounded-lg border bg-muted/20 px-3 py-2 flex items-center justify-between">
							<span className="text-[11px] font-semibold text-muted-foreground flex items-center gap-1">
								<ArrowUpRight className="size-3.5 text-rose-600" />
								Total Outflows
							</span>
							<span className="font-mono text-xs font-bold text-rose-600">
								- Rs. {summary.totalOutflow.toLocaleString()}
							</span>
						</div>
						<div className="flex items-center justify-end gap-2">
							<Button
								type="button"
								size="sm"
								variant={showEntryForm ? "outline" : "default"}
								onClick={() => setShowEntryForm((v) => !v)}
								className="h-8 text-xs gap-1 cursor-pointer w-full sm:w-auto"
							>
								{showEntryForm ? <X className="size-3.5" /> : <Plus className="size-3.5" />}
								{showEntryForm ? "Close Entry" : "Manual Deposit / Withdrawal"}
							</Button>
						</div>
					</div>

					{showEntryForm && (
						<form
							onSubmit={handleSubmitEntry}
							className="rounded-xl border bg-muted/30 p-3 grid grid-cols-1 sm:grid-cols-12 gap-2.5 items-end"
						>
							<div className="sm:col-span-2 space-y-1">
								<label className="text-[10px] font-bold uppercase text-muted-foreground">Type</label>
								<select
									value={entryType}
									onChange={(e) => setEntryType(e.target.value as "Deposit" | "Withdrawal")}
									className="w-full h-8 px-2 rounded-md border text-xs bg-background font-semibold"
								>
									<option value="Deposit">Deposit (+)</option>
									<option value="Withdrawal">Withdrawal (-)</option>
								</select>
							</div>
							<div className="sm:col-span-2 space-y-1">
								<label className="text-[10px] font-bold uppercase text-muted-foreground">Amount *</label>
								<Input
									type="number"
									step="0.01"
									min="1"
									value={entryAmount}
									onChange={(e) => setEntryAmount(e.target.value)}
									placeholder="0.00"
									className="h-8 text-xs font-mono"
									required
								/>
							</div>
							<div className="sm:col-span-3 space-y-1">
								<label className="text-[10px] font-bold uppercase text-muted-foreground">Party / Source</label>
								<Input
									value={entryParty}
									onChange={(e) => setEntryParty(e.target.value)}
									placeholder="e.g. Opening Bal / Owner"
									className="h-8 text-xs"
								/>
							</div>
							<div className="sm:col-span-3 space-y-1">
								<label className="text-[10px] font-bold uppercase text-muted-foreground">Bank reference *</label>
								<Input value={referenceNumber} maxLength={100} placeholder="Transaction ID or voucher #" className="h-8 text-xs"
									onChange={e => setReferenceNumber(e.target.value)} />
							</div>
							<div className="sm:col-span-3 space-y-1">
								<label className="text-[10px] font-bold uppercase text-muted-foreground">Description *</label>
								<Input
									value={entryDesc}
									onChange={(e) => setEntryDesc(e.target.value)}
									placeholder="Reason for adjustment..."
									className="h-8 text-xs"
									required
								/>
							</div>
							<div className="sm:col-span-2 space-y-1">
								<label className="text-[10px] font-bold uppercase text-muted-foreground">Date</label>
								<Input
									type="date"
									value={entryDate}
									onChange={(e) => setEntryDate(e.target.value)}
									className="h-8 text-xs font-mono"
								/>
							</div>
							<div className="sm:col-span-12 flex justify-end">
								{entryIssue && <p role="status" className="text-xs mr-2 text-amber-700">{entryIssue}</p>}
								<Button
									type="submit"
									size="sm"
									disabled={isSubmitting || !!entryIssue}
									className="h-8 text-xs font-bold cursor-pointer"
								>
									{isSubmitting ? <Loader2 className="size-3.5 animate-spin mr-1" /> : null}
									Save Bank Entry
								</Button>
							</div>
						</form>
					)}

					<div className="flex flex-wrap items-center gap-2">
						<Input
							type="date"
							value={fromDate}
							onChange={(e) => setFromDate(e.target.value)}
							className="h-8 w-36 text-xs font-mono"
							title="From date"
						/>
						<Input
							type="date"
							value={toDate}
							onChange={(e) => setToDate(e.target.value)}
							className="h-8 w-36 text-xs font-mono"
							title="To date"
						/>
						<div className="relative flex-1 min-w-[180px]">
							<Search className="size-3.5 text-muted-foreground absolute left-2.5 top-1/2 -translate-y-1/2" />
							<Input
								value={search}
								onChange={(e) => setSearch(e.target.value)}
								placeholder="Search voucher #, party, description..."
								className="h-8 pl-8 text-xs"
							/>
						</div>
						<Button
							type="button"
							variant="outline"
							size="sm"
							onClick={loadLedger}
							className="h-8 text-xs gap-1 cursor-pointer"
						>
							<RefreshCw className={`size-3.5 ${isLoading ? "animate-spin" : ""}`} />
							Refresh
						</Button>
					</div>
				</div>

				{/* Ledger Table */}
				<div className="overflow-y-auto flex-1 min-h-[260px] rounded-xl border">
					{isLoading ? (
						<div className="py-12 text-center text-xs text-muted-foreground">
							<Loader2 className="size-5 animate-spin mx-auto mb-2 text-primary" />
							Loading bank ledger...
						</div>
					) : rows.length === 0 ? (
						<div className="py-12 text-center text-xs text-muted-foreground">
							No bank transactions recorded yet for this account.
						</div>
					) : (
						<table className="w-full text-xs text-left">
							<thead className="bg-muted/50 text-muted-foreground font-semibold border-b sticky top-0">
								<tr>
									<th className="py-2 px-3">Date</th>
									<th className="py-2 px-3">Source</th>
									<th className="py-2 px-3">Voucher #</th>
									<th className="py-2 px-3">Party &amp; Description</th>
									<th className="py-2 px-3 text-right">Inflow (+)</th>
									<th className="py-2 px-3 text-right">Outflow (-)</th>
									<th className="py-2 px-3 text-right">Balance</th>
								</tr>
							</thead>
							<tbody className="divide-y">
								{rows.map((tx) => (
									<tr key={tx.id} className="hover:bg-muted/20">
										<td className="py-2 px-3 text-muted-foreground whitespace-nowrap">
											{new Date(tx.transactionDate).toLocaleDateString("en-GB", {
												day: "2-digit",
												month: "short",
												year: "numeric",
											})}
										</td>
										<td className="py-2 px-3">
											<Badge variant="outline" className="text-[10px]">
												{tx.sourceType}
											</Badge>
										</td>
										<td className="py-2 px-3 font-mono font-semibold text-primary">
											{tx.voucherNumber || "—"}
										</td>
										<td className="py-2 px-3">
											<div className="font-semibold text-foreground">{tx.partyName || "—"}</div>
											<div className="text-[10px] text-muted-foreground">{tx.description}</div>
										</td>
										<td className="py-2 px-3 text-right font-mono font-bold text-emerald-600">
											{tx.inflowAmount > 0 ? `+ ${tx.inflowAmount.toLocaleString()}` : "—"}
										</td>
										<td className="py-2 px-3 text-right font-mono font-bold text-rose-600">
											{tx.outflowAmount > 0 ? `- ${tx.outflowAmount.toLocaleString()}` : "—"}
										</td>
										<td className="py-2 px-3 text-right font-mono font-black text-foreground">
											Rs. {tx.runningBalance.toLocaleString()}
										</td>
									</tr>
								))}
							</tbody>
						</table>
					)}
				</div>
			</DialogContent>
		</Dialog>
	);
}
