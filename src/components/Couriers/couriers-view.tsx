"use client";
import { correctionFetch } from "@/lib/api/correction";
import { submitOnce } from "@/lib/api/submit-once";

import { ReportPager } from "@/components/report-pager"
import { useState, useEffect } from "react";
import { useQuery, useMutation, useQueryClient } from "@tanstack/react-query";
import {
	Truck,
	Plus,
	Trash2,
	CheckCircle2,
	Loader2,
	Banknote,
	Percent,
	Printer,
	MessageCircle,
	Landmark,
	ArrowDownLeft,
	ArrowUpRight,
	Pencil,
} from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Badge } from "@/components/ui/badge";
import {
	Dialog,
	DialogContent,
	DialogHeader,
	DialogTitle,
	DialogDescription,
	DialogFooter,
} from "@/components/ui/dialog";
import { fetchBankAccounts, type BankAccountItem } from "@/lib/api/bank-accounts/bank-accounts-api";

export interface CourierTransaction {
	id: string;
	courierId: string;
	orderId?: string | null;
	invoiceNumber: string;
	transactionType: "COD_DISPATCH" | "SETTLEMENT" | string;
	due: number;
	paid: number;
	applied?: string;
	grossAmount: number;
	deductionPercent: number;
	deductionAmount: number;
	netAmount: number;
	runningBalance: number;
	bankAccountName?: string;
	description: string;
	transactionDate: string;
}

export interface CourierItem {
	id: string;
	name: string;
	contactPhone: string;
	defaultDeductionPercent: number;
	currentBalance: number;
	isActive: boolean;
	notes: string;

}

type CourierPage<T> = { data: T[]; pagination: { page: number; totalPages: number; totalCount: number } }

function useHistory(id: string | undefined, page: number, unpaid = false) {
	return useQuery<CourierPage<CourierTransaction>>({
		queryKey: ["couriers", "history", id, page, unpaid],
		enabled: !!id,
		queryFn: async () => {
			const res = await fetch(`/api/couriers?courierId=${encodeURIComponent(id!)}&page=${page}&unpaid=${unpaid}`)
			if (!res.ok) throw Error("Unable to load invoices")
			return res.json()
		}
	})
}

export function CouriersView() {
	const queryClient = useQueryClient();

	const [selectedCourierId, setSelectedCourierId] = useState<string>("");
	const [notice, setNotice] = useState<string | null>(null);
	const showNotice = (msg: string) => {
		setNotice(msg);
		setTimeout(() => setNotice(null), 4000);
	};

	// Add / Edit Courier Modal
	const [isCourierModalOpen, setIsCourierModalOpen] = useState(false);
	const [editingCourier, setEditingCourier] = useState<CourierItem | null>(null);
	const [courierName, setCourierName] = useState("");
	const [courierPhone, setCourierPhone] = useState("");
	const [defaultDeduction, setDefaultDeduction] = useState("4");
	const [courierNotes, setCourierNotes] = useState("");

	// Settlement Modal
	const [isSettleModalOpen, setIsSettleModalOpen] = useState(false);
	const [received, setReceived] = useState("");
	const [parts, setParts] = useState<Record<string, string>>({});
	const allocations = Object.entries(parts).filter(([,v]) => Number(v) > 0).map(([dispatchId,v]) => ({ dispatchId, amount: Number(v) }));
	const settleAmount = allocations.reduce((sum, part) => sum + Math.round(part.amount * 100), 0) / 100;
	const [settleBankName, setSettleBankName] = useState<string>("");
	const [settleRef, setSettleRef] = useState<string>("");
	const [settleNotes, setSettleNotes] = useState<string>("");
	const [bankAccounts, setBankAccounts] = useState<BankAccountItem[]>([]);

	useEffect(() => {
		fetchBankAccounts(true)
			.then((res) => {
				if (res.success && Array.isArray(res.data)) {
					setBankAccounts(res.data);
				}
			})
			.catch(console.error);
	}, []);

	const [listPage, setListPage] = useState(1)
	const [page, setPage] = useState(1)
	const [duePage, setDuePage] = useState(1)
	const [limits, setLimits] = useState<Record<string, number>>({})
	const { data, isLoading, isError } = useQuery<CourierPage<CourierItem> & { totalReceivable: number; totalDeductedAll: number }>({
		queryKey: ["couriers", "list", listPage],
		queryFn: async () => {
			const res = await fetch(`/api/couriers?page=${listPage}`)
			if (!res.ok) throw new Error("Failed to fetch couriers")
			return res.json()
		},
	})
	const couriers = data?.data ?? []
	const activeCourier = couriers.find(c => c.id === selectedCourierId) ?? couriers[0]
	const history = useHistory(activeCourier?.id, page)
	const unpaid = useHistory(isSettleModalOpen ? activeCourier?.id : undefined, duePage, true)
	const { totalReceivable = 0, totalDeductedAll = 0 } = data ?? {}

	const saveCourierMutation = useMutation({
		mutationFn: async (payload: any) => {
			const method = editingCourier ? "PUT" : "POST";
			const res = await correctionFetch("/api/couriers", {
				method,
				headers: { "Content-Type": "application/json" },
				body: JSON.stringify(payload),
			});
			const json = await res.json();
			if (!res.ok || !json.success) throw new Error(json.error || "Failed to save courier");
			return json;
		},
		onSuccess: () => {
			queryClient.invalidateQueries({ queryKey: ["couriers"] });
			setIsCourierModalOpen(false);
			setEditingCourier(null);
			showNotice("Courier account saved successfully!");
		},
		onError: (err: Error) => {
			alert(err.message || "Failed to save courier");
		},
	});

	const deleteCourierMutation = useMutation({
		mutationFn: async (id: string) => {
			const res = await correctionFetch(`/api/couriers?id=${encodeURIComponent(id)}`, { method: "DELETE" });
			const json = await res.json();
			if (!res.ok || !json.success) throw new Error(json.error || "Failed to delete courier");
			return json;
		},
		onSuccess: () => {
			queryClient.invalidateQueries({ queryKey: ["couriers"] });
			setSelectedCourierId("");
			showNotice("Courier removed.");
		},
		onError: (err: Error) => {
			alert(err.message || "Failed to delete courier");
		},
	});

	const settleMutation = useMutation({
		mutationFn: async (payload: any) => {
			const res = await submitOnce("/api/couriers/settle", {
				method: "POST",
				headers: { "Content-Type": "application/json" },
				body: JSON.stringify(payload),
			});
			const json = await res.json();
			if (!res.ok || !json.success) throw new Error(json.error || "Failed to settle payment");
			return json;
		},
		onSuccess: () => {
			queryClient.invalidateQueries({ queryKey: ["couriers"] });
			queryClient.invalidateQueries({ queryKey: ["bank-accounts"] });
			queryClient.invalidateQueries({ queryKey: ["cash-register"] });
			queryClient.invalidateQueries({ queryKey: ["reports"] });
			setIsSettleModalOpen(false);
			setSettleRef("");
			setSettleNotes("");
			showNotice("COD settlement recorded and balance updated!");
		},
		onError: (err: Error) => {
			alert(err.message || "Failed to settle courier payment");
		},
	});

	const openAddCourier = () => {
		setEditingCourier(null);
		setCourierName("");
		setCourierPhone("");
		setDefaultDeduction("4");
		setCourierNotes("");
		setIsCourierModalOpen(true);
	};

	const openEditCourier = (c: CourierItem) => {
		setEditingCourier(c);
		setCourierName(c.name);
		setCourierPhone(c.contactPhone);
		setDefaultDeduction(String(c.defaultDeductionPercent));
		setCourierNotes(c.notes);
		setIsCourierModalOpen(true);
	};

	const handleWhatsAppCourierSummary = () => {
		if (!activeCourier) return;
		const msg =
			`*SARFRAZ AUTOS — COURIER COD LEDGER*\n` +
			`━━━━━━━━━━━━━━━━━━━━━━━━━\n` +
			`*Courier:* ${activeCourier.name}\n` +
			`*Default Tax/Fee:* ${activeCourier.defaultDeductionPercent}%\n` +
			`*Date:* ${new Date().toLocaleDateString("en-GB")}\n` +
			`*Pending Receivable:* Rs. ${activeCourier.currentBalance.toLocaleString()}\n` +
			`━━━━━━━━━━━━━━━━━━━━━━━━━`;
		window.open(`https://wa.me/?text=${encodeURIComponent(msg)}`, "_blank", "noopener,noreferrer");
	};

	return (
		<div className="flex flex-col gap-6 w-full max-w-[1600px] mx-auto pb-16">
			{notice && (
				<div className="rounded-xl border border-emerald-500/40 bg-emerald-500/10 text-emerald-800 dark:text-emerald-300 px-4 py-2.5 text-xs font-semibold flex items-center gap-2 shadow-xs">
					<CheckCircle2 className="size-4 text-emerald-600" />
					<span>{notice}</span>
				</div>
			)}

			{/* HEADER */}
			<div className="rounded-2xl border bg-card p-4 sm:p-5 shadow-xs flex flex-col sm:flex-row sm:items-center sm:justify-between gap-4">
				<div className="flex items-center gap-3">
					<div className="size-11 rounded-xl bg-primary/10 text-primary flex items-center justify-center shrink-0">
						<Truck className="size-6" />
					</div>
					<div>
						<div className="flex items-center gap-2">
							<h1 className="font-heading text-2xl font-bold tracking-tight text-foreground">
								Couriers & COD Ledger
							</h1>
							<Badge variant="outline" className="text-[10px] py-0 px-2 font-mono">
								PostEx / COD Tax
							</Badge>
						</div>
						<p className="text-xs text-muted-foreground mt-0.5">
							Track COD dispatches, automatic 2%–4% tax/fee deductions, pending courier receivables, and bank settlements.
						</p>
					</div>
				</div>

				<Button
					type="button"
					size="sm"
					onClick={openAddCourier}
					className="h-9 px-4 gap-1.5 text-xs font-bold cursor-pointer shrink-0"
				>
					<Plus className="size-4" />
					+ Add Courier Service
				</Button>
			</div>

			{/* 3 KPI CARDS */}
			<div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
				<div className="rounded-2xl border bg-card p-4 shadow-xs space-y-1">
					<span className="text-[11px] font-bold uppercase tracking-wider text-muted-foreground">
						Total Pending COD Receivable
					</span>
					<div className="text-2xl font-mono font-black text-emerald-600 dark:text-emerald-400">
						Rs. {totalReceivable.toLocaleString()}
					</div>
					<p className="text-[11px] text-muted-foreground">Net cash expected from courier partners</p>
				</div>

				<div className="rounded-2xl border bg-card p-4 shadow-xs space-y-1">
					<span className="text-[11px] font-bold uppercase tracking-wider text-muted-foreground">
						Total Tax & COD Fee Deducted
					</span>
					<div className="text-2xl font-mono font-black text-rose-600 dark:text-rose-400">
						Rs. {totalDeductedAll.toLocaleString()}
					</div>
					<p className="text-[11px] text-muted-foreground">Cumulative courier tax/service deductions</p>
				</div>

				<div className="rounded-2xl border bg-card p-4 shadow-xs space-y-1">
					<span className="text-[11px] font-bold uppercase tracking-wider text-muted-foreground">
						Registered Courier Partners
					</span>
					<div className="text-2xl font-mono font-black text-foreground">
						{data?.pagination.totalCount ?? 0}
					</div>
					<p className="text-[11px] text-muted-foreground">Dynamic COD accounts (PostEx, etc.)</p>
				</div>
			</div>

			{/* COURIER SELECTOR CARDS */}
			{isError ? <p role="alert">Unable to load couriers</p> : isLoading ? (
				<div className="p-8 text-center text-xs text-muted-foreground">Loading couriers...</div>
			) : couriers.length === 0 ? (
				<div className="rounded-2xl border bg-card p-10 text-center space-y-3">
					<Truck className="size-8 mx-auto text-muted-foreground opacity-50" />
					<p className="text-sm font-bold">No Couriers Added Yet</p>
					<Button size="sm" onClick={openAddCourier}>
						+ Add First Courier (e.g. PostEx)
					</Button>
				</div>
			) : (
				<div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
					{/* Left: Courier List */}
					<div className="lg:col-span-4 space-y-3">
						{couriers.map((c) => {
							const isSelected = activeCourier?.id === c.id;
							return (
								<div
									key={c.id}
									onClick={() => { setSelectedCourierId(c.id); setPage(1) }}
									className={`rounded-2xl border p-4 cursor-pointer transition-all space-y-2 ${
										isSelected
											? "border-primary bg-primary/5 shadow-xs"
											: "bg-card hover:bg-muted/30"
									}`}
								>
									<div className="flex items-start justify-between gap-2">
										<div>
											<div className="flex items-center gap-2">
												<span className="font-bold text-sm text-foreground">{c.name}</span>
												<Badge variant="secondary" className="text-[10px] font-mono">
													-{c.defaultDeductionPercent}% Fee/Tax
												</Badge>
											</div>
											{c.contactPhone && (
												<span className="text-[11px] text-muted-foreground block mt-0.5">
													{c.contactPhone}
												</span>
											)}
										</div>
										<div className="flex items-center gap-1">
											<Button
												type="button"
												size="icon-xs"
												variant="ghost"
												onClick={(e) => {
													e.stopPropagation();
													openEditCourier(c);
												}}
												className="size-7 cursor-pointer"
											>
												<Pencil className="size-3.5" />
											</Button>
											<Button
												type="button"
												size="icon-xs"
												variant="ghost"
												onClick={(e) => {
													e.stopPropagation();
													if (confirm(`Delete courier "${c.name}"?`)) {
														deleteCourierMutation.mutate(c.id);
													}
												}}
												className="size-7 text-rose-600 hover:text-rose-700 cursor-pointer"
											>
												<Trash2 className="size-3.5" />
											</Button>
										</div>
									</div>

									<div className="flex items-center justify-between pt-2 border-t border-border/50 text-xs">
										<span className="text-muted-foreground">Pending Receivable:</span>
										<span className="font-mono font-black text-emerald-600 dark:text-emerald-400 text-sm">
											Rs. {c.currentBalance.toLocaleString()}
										</span>
									</div>
								</div>
							);
						})}
						<ReportPager label="Couriers" info={data?.pagination} onChange={p => { setSelectedCourierId(""); setListPage(p); setPage(1) }} />
					</div>

					{/* Right: Selected Courier Ledger */}
					{activeCourier && (
						<div className="lg:col-span-8 rounded-2xl border bg-card shadow-xs overflow-hidden flex flex-col">
							<div className="p-4 sm:p-5 border-b bg-muted/20 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
								<div>
									<h2 className="text-base font-bold text-foreground flex items-center gap-2">
										{activeCourier.name} — COD Ledger
									</h2>
									<p className="text-xs text-muted-foreground mt-0.5">
										Pending Receivable:{" "}
										<strong className="font-mono text-emerald-600">
											Rs. {activeCourier.currentBalance.toLocaleString()}
										</strong>{" "}
										• Default Deduction: <strong>{activeCourier.defaultDeductionPercent}%</strong>
									</p>
								</div>

								<div className="flex items-center gap-2 flex-wrap print:hidden">
									<Button
										type="button"
										size="sm"
										disabled={activeCourier.currentBalance <= 0}
										title={
											activeCourier.currentBalance <= 0
												? "No pending COD receivable to settle"
												: "Record COD settlement received"
										}
										onClick={() => {
											setSettleBankName("");
											setReceived("");
											setParts({}); setLimits({}); setDuePage(1); setSelectedCourierId(activeCourier.id);
											setIsSettleModalOpen(true);
										}}
										className="h-8 px-3 gap-1.5 bg-emerald-600 hover:bg-emerald-700 text-white text-xs font-bold cursor-pointer disabled:opacity-50 disabled:cursor-not-allowed"
									>
										<Banknote className="size-3.5" />
										Record Settlement
									</Button>
									<Button
										type="button"
										size="sm"
										variant="outline"
										onClick={handleWhatsAppCourierSummary}
										className="h-8 px-3 gap-1.5 text-xs font-semibold cursor-pointer"
									>
										<MessageCircle className="size-3.5 text-emerald-600" />
										WhatsApp
									</Button>
									<Button
										type="button"
										size="sm"
										variant="outline"
										onClick={() => window.print()}
										className="h-8 px-3 gap-1.5 text-xs font-semibold cursor-pointer"
									>
										<Printer className="size-3.5" />
										Print
									</Button>
								</div>
							</div>

							<div className="overflow-x-auto">
								<table className="w-full text-xs text-left">
									<thead className="bg-muted/40 text-muted-foreground font-semibold border-b">
										<tr>
											<th className="py-2.5 px-3">Date & Ref</th>
											<th className="py-2.5 px-3">Type & Description</th>
											<th className="py-2.5 px-3 text-right">Gross Bill</th>
											<th className="py-2.5 px-3 text-right">Tax/Fee Deducted</th>
											<th className="py-2.5 px-3 text-right">Net (+/-)</th>
											<th className="py-2.5 px-3 text-right">Running Bal</th>
										</tr>
									</thead>
									<tbody className="divide-y divide-border/50">
										{!history.data?.data.length ? (
											<tr>
												<td colSpan={6} className="py-10 text-center text-muted-foreground">
													{history.isLoading ? "Loading history..." : history.isError ? "Unable to load history" : "No COD entries yet."}
												</td>
											</tr>
										) : (
											history.data.data.map((tx) => {
												const isSettlement = tx.transactionType === "SETTLEMENT";
												return (
													<tr key={tx.id} className="hover:bg-muted/20">
														<td className="py-2.5 px-3 whitespace-nowrap">
															<div className="font-mono font-bold text-foreground">
																{tx.invoiceNumber}
															</div>
															<div className="text-[10px] text-muted-foreground">
																{new Date(tx.transactionDate).toLocaleDateString("en-GB")}
															</div>
														</td>
														<td className="py-2.5 px-3">
															<div className="flex items-center gap-1.5">
																{isSettlement ? (
																	<ArrowDownLeft className="size-3.5 text-emerald-600 shrink-0" />
																) : (
																	<ArrowUpRight className="size-3.5 text-amber-600 shrink-0" />
																)}
																<span className="font-semibold text-foreground">
																	{isSettlement ? "Settlement Received" : tx.transactionType === "COD_RETURN" ? "Courier return" : "COD Dispatch"}
																</span>
															</div>
															<div className="text-[10.5px] text-muted-foreground mt-0.5">
																{tx.description}
																{tx.applied && <div>{tx.applied}</div>}
																{tx.transactionType === "COD_DISPATCH" && <div>Paid Rs. {tx.paid.toFixed(2)} · Due Rs. {tx.due.toFixed(2)}</div>}
															</div>
														</td>
														<td className="py-2.5 px-3 text-right font-mono">
															Rs. {tx.grossAmount.toLocaleString()}
														</td>
														<td className="py-2.5 px-3 text-right font-mono text-rose-600">
															{tx.deductionAmount < 0 ? "Fee reversed Rs. " + Math.abs(tx.deductionAmount).toFixed(2) : tx.deductionAmount > 0
																? `-Rs. ${tx.deductionAmount.toLocaleString()} (${tx.deductionPercent}%)`
																: "--"}
														</td>
														<td
															className={`py-2.5 px-3 text-right font-mono font-bold ${
																isSettlement ? "text-emerald-600" : "text-foreground"
															}`}
														>
															{isSettlement || tx.netAmount < 0 ? "-" : "+"}Rs. {Math.abs(tx.netAmount).toLocaleString()}
														</td>
														<td className="py-2.5 px-3 text-right font-mono font-black text-foreground">
															Rs. {tx.runningBalance.toLocaleString()}
														</td>
													</tr>
												);
											})
										)}
									</tbody>
								</table>
							</div>
							<ReportPager label="Courier history" info={history.data?.pagination} onChange={setPage} />
						</div>
					)}
				</div>
			)}

			{/* ADD / EDIT COURIER MODAL */}
			<Dialog open={isCourierModalOpen} onOpenChange={setIsCourierModalOpen}>
				<DialogContent className="sm:max-w-md">
					<DialogHeader>
						<DialogTitle>{editingCourier ? "Edit Courier Service" : "Add New Courier Service"}</DialogTitle>
						<DialogDescription className="text-xs">
							Configure courier name and default COD tax/fee deduction percentage (editable per order).
						</DialogDescription>
					</DialogHeader>
					<div className="space-y-3 py-2">
						<div className="space-y-1">
							<label className="text-xs font-semibold">Courier Name *</label>
							<Input
								value={courierName}
								onChange={(e) => setCourierName(e.target.value)}
								placeholder="e.g. PostEx, Leopards, TCS"
								className="h-9 text-xs"
							/>
						</div>
						<div className="grid grid-cols-2 gap-3">
							<div className="space-y-1">
								<label className="text-xs font-semibold">Default Deduction (%) *</label>
								<Input
									type="number"
									step="0.1"
									min={0}
									max={100}
									value={defaultDeduction}
									onChange={(e) => setDefaultDeduction(e.target.value)}
									className="h-9 text-xs font-mono font-bold"
								/>
							</div>
							<div className="space-y-1">
								<label className="text-xs font-semibold">Contact / Helpline</label>
								<Input
									value={courierPhone}
									onChange={(e) => setCourierPhone(e.target.value)}
									placeholder="042-..."
									className="h-9 text-xs"
								/>
							</div>
						</div>
						<div className="space-y-1">
							<label className="text-xs font-semibold">Notes</label>
							<Input
								value={courierNotes}
								onChange={(e) => setCourierNotes(e.target.value)}
								placeholder="e.g. 2% Sales Tax + 2% COD Fee"
								className="h-9 text-xs"
							/>
						</div>
					</div>
					<DialogFooter>
						<Button variant="outline" size="sm" onClick={() => setIsCourierModalOpen(false)}>
							Cancel
						</Button>
						<Button
							size="sm"
							disabled={saveCourierMutation.isPending || !courierName.trim()}
							onClick={() =>
								saveCourierMutation.mutate({
									id: editingCourier?.id,
									name: courierName,
									contactPhone: courierPhone,
									defaultDeductionPercent: defaultDeduction,
									notes: courierNotes,
								})
							}
						>
							{saveCourierMutation.isPending ? "Saving..." : "Save Courier"}
						</Button>
					</DialogFooter>
				</DialogContent>
			</Dialog>

			{/* SETTLEMENT MODAL */}
			<Dialog open={isSettleModalOpen} onOpenChange={setIsSettleModalOpen}>
				<DialogContent className="sm:max-w-md max-h-[90vh] overflow-y-auto">
					<DialogHeader>
						<DialogTitle className="flex items-center gap-2">
							<Banknote className="size-5 text-emerald-600" />
							Record Courier Payment
						</DialogTitle>
						<DialogDescription className="text-xs">
							Record payment received from <strong>{activeCourier?.name}</strong> by invoice. Leave unpaid invoices blank.
						</DialogDescription>
					</DialogHeader>
					<div className="space-y-3 py-2">
						<div className="space-y-1">
							<label className="text-xs font-semibold flex items-center gap-1">
								<Landmark className="size-3.5 text-sky-600" />
								Payment destination
							</label>
							<select
								value={settleBankName}
								onChange={(e) => setSettleBankName(e.target.value)}
								className="w-full h-9 px-2.5 text-xs font-semibold rounded-lg border bg-background"
							>
								<option value="">Choose deposit destination</option>
								{bankAccounts.map((b) => {
									const label = `${b.bankName} - ${b.accountNumber}`;
									return (
										<option key={b.id} value={label}>
											{label} ({b.accountTitle})
										</option>
									);
								})}
								<option value="Cash on Counter">Cash on Counter</option>
							</select>
						</div>
						<div className="space-y-1">
							<label className="text-xs font-semibold">Amount received (Rs.)
								<Input type="number" min="0.01" step="0.01" value={received} onChange={e => setReceived(e.target.value)} />
							</label>
							<p className="text-xs font-semibold">Payment by invoice</p>
							<div className="max-h-44 overflow-auto">
								{unpaid.data?.data.map(t => (
									<label key={t.id} className="flex items-center justify-between gap-2 py-1 text-xs">
										<span>{t.invoiceNumber} · Rs. {t.due.toFixed(2)} due</span>
										<Input type="number" min={0} step="0.01" max={t.due} className="w-28" placeholder="0.00"
											value={parts[t.id] ?? ""} onChange={e => { setParts({ ...parts, [t.id]: e.target.value }); setLimits({ ...limits, [t.id]: t.due }) }} />
									</label>
								))}
							</div>
							{unpaid.isLoading && <p>Loading invoices...</p>}
							{unpaid.isError && <p role="alert">Unable to load unpaid invoices</p>}
							<ReportPager label="Unpaid invoices" info={unpaid.data?.pagination} onChange={setDuePage} />
							<p className="text-sm font-bold">Assigned Rs. {settleAmount.toFixed(2)} · Remaining Rs. {(Number(received) - settleAmount).toFixed(2)}</p>
						</div>
						<div className="space-y-1">
							<label className="text-xs font-semibold">Reference / IBFT Slip #</label>
							<Input
								value={settleRef}
								onChange={(e) => setSettleRef(e.target.value)}
								placeholder="e.g. POSTEX-BATCH-04"
								className="h-9 text-xs"
							/>
						</div>
						<div className="space-y-1">
							<label className="text-xs font-semibold">Notes</label>
							<Input
								value={settleNotes}
								onChange={(e) => setSettleNotes(e.target.value)}
								placeholder="e.g. 4-day COD settlement batch"
								className="h-9 text-xs"
							/>
						</div>
					</div>
					<DialogFooter>
						<Button variant="outline" size="sm" onClick={() => setIsSettleModalOpen(false)}>
							Cancel
						</Button>
						<Button
							size="sm"
							disabled={settleMutation.isPending || !unpaid.data || activeCourier?.id !== selectedCourierId || !settleBankName || settleAmount <= 0 || Number(received) !== settleAmount || allocations.some(a => a.amount > (limits[a.dispatchId] ?? 0))}
							onClick={() => {
								const matchedBank = bankAccounts.find(
									(b) => `${b.bankName} - ${b.accountNumber}` === settleBankName
								);
								settleMutation.mutate({
									courierId: activeCourier?.id,
									amount: Number(received), allocations,
									bankAccountId: matchedBank?.id || null,
									bankAccountName: settleBankName,
									referenceNumber: settleRef,
									notes: settleNotes,
								});
							}}
							className="bg-emerald-600 hover:bg-emerald-700 text-white"
						>
							{settleMutation.isPending ? "Recording..." : "Save Settlement"}
						</Button>
					</DialogFooter>
				</DialogContent>
			</Dialog>
		</div>
	);
}
