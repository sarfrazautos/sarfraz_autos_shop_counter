"use client";

import { amountIssue, bankReferenceIssue, reasonIssue } from "@/lib/payment-checks";
import React, { useState } from "react";
import {
	Dialog,
	DialogContent,
	DialogHeader,
	DialogTitle,
	DialogDescription,
} from "@/components/ui/dialog";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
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
} from "@/lib/api/bank-accounts/bank-accounts-api";

import { ReportPager } from "@/components/report-pager"
import { useQuery } from "@tanstack/react-query"
interface BankLedgerModalProps {
	account: BankAccountItem | null;
	onClose: () => void;
	onBalanceUpdated?: () => void;
}

export function BankLedgerModal({ account, onClose, onBalanceUpdated }: BankLedgerModalProps) {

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

	const [position,setPosition] = useState({key:"",page:1})
	const key = JSON.stringify([account?.id,fromDate,toDate,search])
	const page = position.key===key ? position.page : 1
	const query = useQuery({
		queryKey:["bank-accounts","ledger",key,page],
		enabled:!!account,
		queryFn:()=>fetchBankLedger(account!.id,{fromDate,toDate,search:search.trim(),page})
	})
	const loadLedger = () => query.refetch()
	const rows = query.data?.data ?? []
	const summary = query.data?.summary ?? {totalInflow:0,totalOutflow:0,currentBalance:Number(account?.currentBalance ?? 0)}
	const isLoading = query.isLoading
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
			<DialogContent className="sm:max-w-6xl max-h-[90dvh] overflow-y-auto flex flex-col">
				<DialogHeader className="pr-7">
					<DialogTitle className="flex items-center gap-2 text-lg wrap-anywhere">
						<Landmark className="size-5 shrink-0 text-primary" />{account?.bankName} ledger
					</DialogTitle>
					<DialogDescription className="wrap-anywhere">{account?.accountTitle} &middot; {account?.accountNumber}</DialogDescription>
				</DialogHeader>
				<div className="space-y-4">
					<div className="grid grid-cols-2 gap-3 sm:grid-cols-3 lg:grid-cols-[1fr_1fr_1fr_auto]">
						{[
							{ label: "Money in", amount: summary.totalInflow, icon: ArrowDownLeft },
							{ label: "Money out", amount: summary.totalOutflow, icon: ArrowUpRight },
							{ label: "Current balance", amount: summary.currentBalance, icon: Landmark },
						].map(({ label, amount, icon: Icon }) => (
							<div key={label} className="rounded-lg border px-3 py-2">
								<div className="flex items-center gap-1.5 text-xs text-muted-foreground"><Icon className="size-4" />{label}</div>
								<p className="mt-1 font-semibold tabular-nums wrap-anywhere">{query.data ? `Rs. ${amount.toLocaleString()}` : "-"}</p>
							</div>
						))}
						<div className="flex items-center sm:col-span-3 lg:col-span-1">
							<Button
								type="button"
								size="sm"
								variant={showEntryForm ? "outline" : "default"}
								onClick={() => setShowEntryForm((v) => !v)}
								className="h-9 gap-1 cursor-pointer w-full sm:w-auto"
							>
								{showEntryForm ? <X className="size-3.5" /> : <Plus className="size-3.5" />}
								{showEntryForm ? "Close Entry" : "Deposit / withdrawal"}
							</Button>
						</div>
					</div>

					{showEntryForm && (
						<form
							onSubmit={handleSubmitEntry}
							className="rounded-xl border bg-muted/30 p-3 grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-3 items-end"
						>
							<div className="grid min-w-0 gap-1.5">
								<label htmlFor="bank-entry-type" className="text-sm font-medium">Type</label>
								<Select value={entryType} onValueChange={value => {
									if (value === "Deposit" || value === "Withdrawal") setEntryType(value);
								}}>
									<SelectTrigger id="bank-entry-type" className="h-9! w-full bg-background"><SelectValue /></SelectTrigger>
									<SelectContent>
										<SelectItem value="Deposit">Deposit (+)</SelectItem>
										<SelectItem value="Withdrawal">Withdrawal (-)</SelectItem>
									</SelectContent>
								</Select>
							</div>
							<div className="grid min-w-0 gap-1.5">
								<label htmlFor="bank-entry-entryAmount" className="text-sm font-medium">Amount *</label>
								<Input
									type="number"
									step="0.01"
									min="1"
									id="bank-entry-entryAmount" value={entryAmount}
									onChange={(e) => setEntryAmount(e.target.value)}
									placeholder="0.00"
									className="h-9"
									required
								/>
							</div>
							<div className="grid min-w-0 gap-1.5">
								<label htmlFor="bank-entry-entryParty" className="text-sm font-medium">Party / Source</label>
								<Input
									id="bank-entry-entryParty" value={entryParty}
									onChange={(e) => setEntryParty(e.target.value)}
									placeholder="e.g. Opening Bal / Owner"
									className="h-9"
								/>
							</div>
							<div className="grid min-w-0 gap-1.5">
								<label htmlFor="bank-entry-referenceNumber" className="text-sm font-medium">Bank reference *</label>
								<Input id="bank-entry-referenceNumber" value={referenceNumber} maxLength={100} placeholder="Transaction ID or voucher #" className="h-9"
									onChange={e => setReferenceNumber(e.target.value)} />
							</div>
							<div className="grid min-w-0 gap-1.5">
								<label htmlFor="bank-entry-entryDesc" className="text-sm font-medium">Description *</label>
								<Input
									id="bank-entry-entryDesc" value={entryDesc}
									onChange={(e) => setEntryDesc(e.target.value)}
									placeholder="Reason for adjustment..."
									className="h-9"
									required
								/>
							</div>
							<div className="grid min-w-0 gap-1.5">
								<label htmlFor="bank-entry-entryDate" className="text-sm font-medium">Date</label>
								<Input
									type="date"
									id="bank-entry-entryDate" value={entryDate}
									onChange={(e) => setEntryDate(e.target.value)}
									className="h-9"
								/>
							</div>
							<div className="col-span-full flex flex-wrap items-center justify-end gap-2">
								{entryIssue && <p role="status" className="text-xs mr-2 text-amber-700">{entryIssue}</p>}
								<Button
									type="submit"
									size="sm"
									disabled={isSubmitting || !!entryIssue}
									className="h-9 font-bold cursor-pointer"
								>
									{isSubmitting ? <Loader2 className="size-3.5 animate-spin mr-1" /> : null}
									Save Bank Entry
								</Button>
							</div>
						</form>
					)}

					<div className="flex flex-wrap items-center gap-2">
						<label className="flex items-center gap-1.5 text-xs text-muted-foreground">From
							<Input
							type="date"
							value={fromDate}
							onChange={(e) => setFromDate(e.target.value)}
							className="h-9 w-40"
							title="From date"
						/>
						</label>
						<label className="flex items-center gap-1.5 text-xs text-muted-foreground">To
							<Input
							type="date"
							value={toDate}
							onChange={(e) => setToDate(e.target.value)}
							className="h-9 w-40"
							title="To date"
						/>
						</label>
						<div className="relative flex-1 min-w-[180px]">
							<Search className="size-3.5 text-muted-foreground absolute left-2.5 top-1/2 -translate-y-1/2" />
							<Input
								aria-label="Search transactions" value={search}
								onChange={(e) => setSearch(e.target.value)}
								placeholder="Search voucher #, party, description..."
								className="h-9 pl-8"
							/>
						</div>
						<Button
							type="button"
							variant="outline"
							size="sm"
							onClick={loadLedger}
							className="h-9 gap-1 cursor-pointer"
						>
							<RefreshCw className={`size-3.5 ${isLoading ? "animate-spin" : ""}`} />
							Refresh
						</Button>
					</div>
				</div>

				<ReportPager label="Bank ledger" info={query.data?.pagination} onChange={page=>setPosition({key,page})}/>
				{query.isError && <p role="alert">Unable to load bank ledger</p>}
				<div className="overflow-auto flex-1 min-h-48 rounded-xl border">
					{isLoading ? (
						<div className="py-12 text-center text-xs text-muted-foreground">
							<Loader2 className="size-5 animate-spin mx-auto mb-2 text-primary" />
							Loading bank ledger...
						</div>
					) : rows.length === 0 ? (
						<div className="py-12 text-center text-xs text-muted-foreground">
							No transactions to show.
						</div>
					) : (
						<table className="w-full text-sm text-left tabular-nums">
							<thead className="bg-muted text-xs text-muted-foreground whitespace-nowrap border-b sticky top-0 [&_th]:font-medium">
								<tr>
									<th className="py-3 px-3">Date</th>
									<th className="py-3 px-3">Source</th>
									<th className="py-3 px-3">Voucher #</th>
									<th className="py-3 px-3">Details</th>
									<th className="py-3 px-3 text-right">Inflow (Rs.)</th>
									<th className="py-3 px-3 text-right">Outflow (Rs.)</th>
									<th className="py-3 px-3 text-right">Balance</th>
								</tr>
							</thead>
							<tbody className="divide-y">
								{rows.map((tx) => (
									<tr key={tx.id} className="hover:bg-muted/20">
										<td className="py-3 px-3 text-muted-foreground whitespace-nowrap">
											{new Date(tx.transactionDate).toLocaleDateString("en-GB", {
												day: "2-digit",
												month: "short",
												year: "numeric",
											})}
										</td>
										<td className="py-3 px-3">
											<Badge variant="outline" className="text-[10px]">
												{tx.sourceType}
											</Badge>
										</td>
										<td className="py-3 px-3 font-medium whitespace-nowrap">
											{tx.voucherNumber || "—"}
										</td>
										<td className="py-3 px-3">
											<div className="font-semibold text-foreground">{tx.partyName || "—"}</div>
											<div className="text-[10px] text-muted-foreground">{tx.description}</div>
										</td>
										<td className="py-3 px-3 text-right font-medium text-emerald-700 dark:text-emerald-400 whitespace-nowrap">
											{tx.inflowAmount > 0 ? `+ ${tx.inflowAmount.toLocaleString()}` : "—"}
										</td>
										<td className="py-3 px-3 text-right font-medium whitespace-nowrap">
											{tx.outflowAmount > 0 ? `- ${tx.outflowAmount.toLocaleString()}` : "—"}
										</td>
										<td className="py-3 px-3 text-right font-semibold whitespace-nowrap">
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
