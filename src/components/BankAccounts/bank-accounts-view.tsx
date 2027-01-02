"use client";

import { useState, useEffect, useMemo } from "react";
import {
	Landmark,
	Plus,
	Search,
	Copy,
	Check,
	Edit2,
	Trash2,
	CheckCircle2,
	XCircle,
	AlertCircle,
	Smartphone,
	Building,
	CreditCard,
	RotateCw,
	BookOpen,
	Wallet,
} from "lucide-react";
import { BankLedgerModal } from "./bank-ledger-modal";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Card } from "@/components/ui/card";
import { Checkbox } from "@/components/ui/checkbox";
import { Skeleton } from "@/components/ui/skeleton";
import { Badge } from "@/components/ui/badge";
import {
	Dialog,
	DialogContent,
	DialogHeader,
	DialogTitle,
	DialogDescription,
	DialogFooter,
} from "@/components/ui/dialog";
import {
	fetchBankAccounts,
	createBankAccount,
	updateBankAccount,
	deleteBankAccount,
	type BankAccountItem,
} from "@/lib/api/bank-accounts/bank-accounts-api";

const PRESET_BANKS = [
	"Meezan Bank",
	"Habib Bank Limited (HBL)",
	"Bank Alfalah",
	"MCB Bank",
	"Allied Bank (ABL)",
	"United Bank Limited (UBL)",
	"Faysal Bank",
	"Askari Bank",
	"Dubai Islamic Bank",
	"Standard Chartered",
	"JazzCash Merchant",
	"EasyPaisa Account",
	"Nayapay / Sadapay",
];

export function BankAccountsView() {
	const [accounts, setAccounts] = useState<BankAccountItem[]>([]);
	const [isLoading, setIsLoading] = useState(true);
	const [loadError, setLoadError] = useState(false);
	const [searchQuery, setSearchQuery] = useState("");
	const [copiedId, setCopiedId] = useState<string | null>(null);

	// Dialog states
	const [isDialogOpen, setIsDialogOpen] = useState(false);
	const [editingAccount, setEditingAccount] = useState<BankAccountItem | null>(null);
	const [isSubmitting, setIsSubmitting] = useState(false);
	const [errorMessage, setErrorMessage] = useState("");

	// Delete Confirmation state
	const [deleteTarget, setDeleteTarget] = useState<BankAccountItem | null>(null);
	const [isDeleting, setIsDeleting] = useState(false);
	const [ledgerTarget, setLedgerTarget] = useState<BankAccountItem | null>(null);

	// Form values
	const [formData, setFormData] = useState({
		bankName: "",
		accountTitle: "",
		accountNumber: "",
		branchName: "",
		iban: "",
		isActive: true,
		notes: "",
	});

	// Load Accounts
	const loadAccounts = async () => {
		try {
			setIsLoading(true);
			setLoadError(false);
			const res = await fetchBankAccounts();
			if (res.success && Array.isArray(res.data)) {
				setAccounts(res.data);
			} else {
				setLoadError(true);
			}
		} catch (err: any) {
			setLoadError(true);
			console.error("Failed to load accounts:", err);
		} finally {
			setIsLoading(false);
		}
	};

	useEffect(() => {
		loadAccounts();
	}, []);

	// Filtered accounts
	const filteredAccounts = useMemo(() => {
		const q = searchQuery.toLowerCase().trim();
		if (!q) return accounts;
		return accounts.filter(
			(a) =>
				a.bankName.toLowerCase().includes(q) ||
				a.accountTitle.toLowerCase().includes(q) ||
				a.accountNumber.toLowerCase().includes(q) ||
				(a.branchName && a.branchName.toLowerCase().includes(q))
		);
	}, [accounts, searchQuery]);

	// Active count
	const activeCount = useMemo(() => accounts.filter((a) => a.isActive).length, [accounts]);

	// Open dialog for new account
	const handleOpenNew = () => {
		setEditingAccount(null);
		setFormData({
			bankName: "Meezan Bank",
			accountTitle: "Sarfraz Autos",
			accountNumber: "",
			branchName: "Saddar Branch Karachi",
			iban: "",
			isActive: true,
			notes: "",
		});
		setErrorMessage("");
		setIsDialogOpen(true);
	};

	// Open dialog for edit
	const handleOpenEdit = (acc: BankAccountItem) => {
		setEditingAccount(acc);
		setFormData({
			bankName: acc.bankName,
			accountTitle: acc.accountTitle,
			accountNumber: acc.accountNumber,
			branchName: acc.branchName || "",
			iban: acc.iban || "",
			isActive: acc.isActive,
			notes: acc.notes || "",
		});
		setErrorMessage("");
		setIsDialogOpen(true);
	};

	// Save or Update
	const handleSubmit = async (e: React.FormEvent) => {
		e.preventDefault();
		if (!formData.bankName.trim() || !formData.accountTitle.trim() || !formData.accountNumber.trim()) {
			setErrorMessage("Bank name, account title, and account number are required.");
			return;
		}

		try {
			setIsSubmitting(true);
			setErrorMessage("");

			if (editingAccount) {
				const res = await updateBankAccount({
					id: editingAccount.id,
					...formData,
				});
				if (res.success) {
					setIsDialogOpen(false);
					await loadAccounts();
				}
			} else {
				const res = await createBankAccount(formData);
				if (res.success) {
					setIsDialogOpen(false);
					await loadAccounts();
				}
			}
		} catch (err: any) {
			setErrorMessage(err.message || "Failed to save bank account");
		} finally {
			setIsSubmitting(false);
		}
	};

	// Toggle active/inactive directly
	const handleToggleActive = async (acc: BankAccountItem) => {
		try {
			const updatedStatus = !acc.isActive;
			setAccounts((prev) =>
				prev.map((a) => (a.id === acc.id ? { ...a, isActive: updatedStatus } : a))
			);
			await updateBankAccount({ id: acc.id, isActive: updatedStatus });
		} catch (err) {
			console.error("Toggle error:", err);
			loadAccounts();
		}
	};

	// Confirm delete
	const handleConfirmDelete = async () => {
		if (!deleteTarget) return;
		try {
			setIsDeleting(true);
			await deleteBankAccount(deleteTarget.id);
			setDeleteTarget(null);
			await loadAccounts();
		} catch (err: any) {
			alert(err.message || "Failed to delete account");
		} finally {
			setIsDeleting(false);
		}
	};

	// Copy account number helper
	const handleCopy = (text: string, id: string) => {
		navigator.clipboard.writeText(text);
		setCopiedId(id);
		setTimeout(() => setCopiedId(null), 2000);
	};

	return (
		<div className="@container flex w-full min-w-0 flex-col gap-5 pb-8">
			<header className="flex flex-wrap items-center justify-between gap-3">
				<div className="flex items-center gap-3">
					<div className="grid size-11 place-items-center rounded-xl bg-primary/10 text-primary">
						<Landmark className="size-6" />
					</div>
					<h1 className="text-2xl font-semibold tracking-tight">Bank accounts</h1>
				</div>
				<div className="flex gap-2">
					<Button variant="outline" onClick={loadAccounts} disabled={isLoading}>
						<RotateCw className={isLoading ? "animate-spin" : ""} />Refresh
					</Button>
					<Button onClick={handleOpenNew}><Plus />Add account</Button>
				</div>
			</header>

			{!loadError && (
				<Card className="gap-0 py-0">
					<div className="grid grid-cols-2 gap-px bg-border @4xl:grid-cols-[1fr_1fr_1fr_1.4fr]">
						{[
							{ label: "Accounts", value: accounts.length, icon: CreditCard },
							{ label: "Active", value: activeCount, icon: CheckCircle2 },
							{ label: "Inactive", value: accounts.length - activeCount, icon: XCircle },
							{ label: "Total balance", value: accounts.reduce((sum, a) => sum + Number(a.currentBalance || 0), 0), icon: Wallet, money: true },
						].map(({ label, value, icon: Icon, money }) => (
							<div key={label} className="min-w-0 bg-card p-4 sm:px-5">
								<div className="flex items-center gap-2 text-sm text-muted-foreground">
									<Icon className={money ? "size-4 text-primary" : "size-4"} />{label}
								</div>
								{isLoading ? <Skeleton className="mt-1.5 h-7 w-2/3" /> : (
									<p className="mt-1.5 text-xl font-semibold tracking-tight tabular-nums wrap-anywhere">
										{money && <span className="text-sm font-medium text-muted-foreground">Rs. </span>}
										{value.toLocaleString()}
									</p>
								)}
							</div>
						))}
					</div>
				</Card>
			)}

			<div className="flex flex-wrap items-center justify-between gap-3">
				<h2 className="flex items-center gap-2 font-semibold">
					{searchQuery.trim() ? "Search results" : "Banks and wallets"}
					{!isLoading && !loadError && <Badge variant="secondary">{filteredAccounts.length}</Badge>}
				</h2>
				<div className="relative w-full @2xl:w-96">
					<Search className="pointer-events-none absolute top-2.5 left-3 size-4 text-muted-foreground" />
					<Input type="search" value={searchQuery} onChange={e => setSearchQuery(e.target.value)}
						aria-label="Search accounts" placeholder="Bank, account title, number or branch" className="h-9 pl-9" />
				</div>
			</div>

			{loadError ? (
				<Card className="items-center py-10" role="alert">
					<p>Unable to load bank accounts.</p>
					<Button variant="outline" onClick={loadAccounts}>Try again</Button>
				</Card>
			) : isLoading ? (
				<div role="status" aria-label="Loading accounts" className="grid gap-4 @2xl:grid-cols-2 @5xl:grid-cols-3 @min-[1180px]:grid-cols-4">
					{[1, 2, 3].map(n => <Skeleton key={n} className="h-72" />)}
				</div>
			) : !filteredAccounts.length ? (
				<Card className="items-center py-12">
					<Landmark className="size-7 text-muted-foreground" />
					<p className="font-medium">{searchQuery ? "No matching accounts" : "No bank accounts yet"}</p>
					{searchQuery ? <Button variant="outline" onClick={() => setSearchQuery("")}>Clear search</Button>
						: <Button onClick={handleOpenNew}><Plus />Add account</Button>}
				</Card>
			) : (
				<div className="grid gap-4 @2xl:grid-cols-2 @5xl:grid-cols-3 @min-[1180px]:grid-cols-4">
					{filteredAccounts.map(acc => {
						const Icon = /jazz|easy|naya|sada/i.test(acc.bankName) ? Smartphone : Building;
						return (
							<Card key={acc.id} className="min-w-0 gap-0 py-0">
								<div className="flex flex-1 flex-col gap-4 p-5">
									<div className="flex flex-wrap items-start justify-between gap-2">
										<div className="flex min-w-0 flex-1 items-center gap-3">
											<div className="grid size-10 shrink-0 place-items-center rounded-lg bg-muted"><Icon className="size-5" /></div>
											<div className="min-w-0 wrap-anywhere">
												<h3 className="text-base leading-snug font-semibold">{acc.bankName}</h3>
												{acc.branchName && <p className="mt-0.5 text-xs text-muted-foreground">{acc.branchName}</p>}
											</div>
										</div>
										<Button variant="secondary" size="xs" aria-pressed={acc.isActive}
											title={acc.isActive ? "Deactivate account" : "Activate account"}
											aria-label={`Active status for ${acc.bankName} ${acc.accountNumber}`}
											onClick={() => handleToggleActive(acc)}
											className="rounded-full aria-pressed:bg-emerald-500/10 aria-pressed:text-emerald-700 dark:aria-pressed:text-emerald-300">
											<span className="size-1.5 rounded-full bg-current" />{acc.isActive ? "Active" : "Inactive"}
										</Button>
									</div>
									<div className="rounded-lg bg-muted/55 px-4 py-3">
										<p className="text-xs text-muted-foreground">Current balance</p>
										<p className="mt-1 text-xl font-semibold tracking-tight tabular-nums wrap-anywhere">
											<span className="text-sm font-medium text-muted-foreground">Rs. </span>{Number(acc.currentBalance || 0).toLocaleString()}
										</p>
									</div>
									<div className="space-y-1 wrap-anywhere">
										<p className="font-medium">{acc.accountTitle}</p>
										<div className="flex items-center gap-2">
											<span className="font-mono text-sm">{acc.accountNumber}</span>
											<Button variant="ghost" size="icon-xs" aria-label="Copy account number" title="Copy account number"
												onClick={() => handleCopy(acc.accountNumber, acc.id)}>
												{copiedId === acc.id ? <Check /> : <Copy />}
											</Button>
										</div>
										{acc.iban && <p className="text-xs text-muted-foreground">IBAN <span className="font-mono">{acc.iban}</span></p>}
									</div>
									{acc.notes && <p className="text-xs text-muted-foreground wrap-anywhere">{acc.notes}</p>}
								</div>
								<div className="flex flex-wrap items-center gap-2 border-t px-4 py-3">
									<Button variant="outline" size="sm" onClick={() => setLedgerTarget(acc)}><BookOpen />View ledger</Button>
									<Button variant="ghost" size="sm" onClick={() => handleOpenEdit(acc)}><Edit2 />Edit</Button>
									<Button variant="ghost" size="icon-sm" className="ml-auto text-muted-foreground hover:text-destructive"
										title="Delete account" aria-label={`Delete ${acc.bankName} ${acc.accountNumber}`} onClick={() => setDeleteTarget(acc)}><Trash2 /></Button>
								</div>
							</Card>
						);
					})}
				</div>
			)}

			{/* ADD / EDIT DIALOG MODAL */}
			<Dialog open={isDialogOpen} onOpenChange={setIsDialogOpen}>
				<DialogContent className="max-h-[90dvh] overflow-y-auto sm:max-w-lg">
					<DialogHeader>
						<DialogTitle className="text-base font-bold flex items-center gap-2">
							<Landmark className="size-5 text-primary" />
							{editingAccount ? "Edit Bank Account" : "Add New Bank Account"}
						</DialogTitle>
						<DialogDescription className="text-xs">
							Enter the bank or mobile wallet details.
						</DialogDescription>
					</DialogHeader>

					<form onSubmit={handleSubmit} className="space-y-3.5 py-2">
						{errorMessage && (
							<div className="rounded-lg bg-rose-500/10 border border-rose-500/30 p-2 text-xs text-rose-700 dark:text-rose-300 flex items-center gap-2">
								<AlertCircle className="size-4 shrink-0" />
								<span>{errorMessage}</span>
							</div>
						)}

						{/* Bank Name with Presets */}
						<div className="space-y-1">
							<Label htmlFor="bankName" className="text-sm font-medium">
								Bank or wallet *
							</Label>
							<div className="space-y-1.5">
								<Input
									id="bankName"
									list="preset-banks-list"
									value={formData.bankName}
									onChange={(e) => setFormData({ ...formData, bankName: e.target.value })}
									placeholder="e.g. Meezan Bank, HBL, JazzCash"
									className="h-9"
									required
								/>
								<datalist id="preset-banks-list">
									{PRESET_BANKS.map((b) => (
										<option key={b} value={b} />
									))}
								</datalist>
								<div className="flex flex-wrap gap-1">
									{["Meezan Bank", "HBL", "Bank Alfalah", "JazzCash"].map((preset) => (
										<Button size="xs" variant="secondary"
											key={preset}
											type="button"
											onClick={() => setFormData({ ...formData, bankName: preset })}
										>
											{preset}
										</Button>
									))}
								</div>
							</div>
						</div>

						{/* Account Title */}
						<div className="space-y-1">
							<Label htmlFor="accountTitle" className="text-sm font-medium">
								Account holder *
							</Label>
							<Input
								id="accountTitle"
								value={formData.accountTitle}
								onChange={(e) => setFormData({ ...formData, accountTitle: e.target.value })}
								placeholder="e.g. Sarfraz Autos or Muhammad Sarfraz"
								className="h-9"
								required
							/>
						</div>

						{/* Account Number & Branch Name */}
						<div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
							<div className="space-y-1">
								<Label htmlFor="accountNumber" className="text-sm font-medium">
									Account Number / Till ID *
								</Label>
								<Input
									id="accountNumber"
									value={formData.accountNumber}
									onChange={(e) => setFormData({ ...formData, accountNumber: e.target.value })}
									placeholder="0102-0105488172"
									className="h-9"
									required
								/>
							</div>

							<div className="space-y-1">
								<Label htmlFor="branchName" className="text-sm font-medium">
									Branch / City Name
								</Label>
								<Input
									id="branchName"
									value={formData.branchName}
									onChange={(e) => setFormData({ ...formData, branchName: e.target.value })}
									placeholder="e.g. Saddar Karachi"
									className="h-9"
								/>
							</div>
						</div>

						{/* IBAN */}
						<div className="space-y-1">
							<Label htmlFor="iban" className="text-sm font-medium">
								IBAN (Optional)
							</Label>
							<Input
								id="iban"
								value={formData.iban}
								onChange={(e) => setFormData({ ...formData, iban: e.target.value })}
								placeholder="PK36MEZN0001020105488172"
								className="h-9"
							/>
						</div>

						{/* Notes */}
						<div className="space-y-1">
							<Label htmlFor="notes" className="text-sm font-medium">
								Notes
							</Label>
							<Input
								id="notes"
								value={formData.notes}
								onChange={(e) => setFormData({ ...formData, notes: e.target.value })}
								placeholder="e.g. Primary wholesale counter collection account"
								className="h-9"
							/>
						</div>

						{/* Active Status Checkbox */}
						<div className="flex items-center gap-2 pt-1">
							<Checkbox id="isActive" checked={formData.isActive}
								onCheckedChange={checked => setFormData({ ...formData, isActive: checked })} />
							<Label htmlFor="isActive" className="text-xs font-medium cursor-pointer">
								Available for online and split payments at the counter
							</Label>
						</div>

						<DialogFooter className="pt-2">
							<Button
								type="button"
								variant="outline"
								size="sm"
								onClick={() => setIsDialogOpen(false)}
								disabled={isSubmitting}
								className="h-9"
							>
								Cancel
							</Button>
							<Button
								type="submit"
								size="sm"
								disabled={isSubmitting}
								className="h-9"
							>
								{isSubmitting ? "Saving..." : editingAccount ? "Update Account" : "Add Account"}
							</Button>
						</DialogFooter>
					</form>
				</DialogContent>
			</Dialog>

			{/* DELETE CONFIRMATION DIALOG */}
			<Dialog open={!!deleteTarget} onOpenChange={(open) => !open && setDeleteTarget(null)}>
				<DialogContent className="sm:max-w-[400px]">
					<DialogHeader>
						<DialogTitle className="text-base font-bold text-rose-600 flex items-center gap-2">
							<AlertCircle className="size-5" />
							Delete Bank Account?
						</DialogTitle>
						<DialogDescription className="text-xs">
							Are you sure you want to remove <strong>{deleteTarget?.bankName}</strong> ({deleteTarget?.accountNumber})? Existing completed orders will preserve their historical records.
						</DialogDescription>
					</DialogHeader>
					<DialogFooter className="pt-3">
						<Button
							variant="outline"
							size="sm"
							onClick={() => setDeleteTarget(null)}
							disabled={isDeleting}
							className="h-9"
						>
							Cancel
						</Button>
						<Button
							variant="destructive"
							size="sm"
							onClick={handleConfirmDelete}
							disabled={isDeleting}
							className="h-9"
						>
							{isDeleting ? "Deleting..." : "Yes, Delete Account"}
						</Button>
					</DialogFooter>
				</DialogContent>
			</Dialog>
			{/* BANK LEDGER MODAL */}
			<BankLedgerModal
				account={ledgerTarget}
				onClose={() => setLedgerTarget(null)}
				onBalanceUpdated={loadAccounts}
			/>
		</div>
	);
}
