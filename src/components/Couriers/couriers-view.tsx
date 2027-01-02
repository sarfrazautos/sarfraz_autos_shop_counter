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
import { Card } from "@/components/ui/card";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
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
		<div className="@container flex w-full min-w-0 flex-col gap-5 pb-8">
			{notice && (
				<div className="rounded-xl border border-emerald-500/40 bg-emerald-500/10 text-emerald-800 dark:text-emerald-300 px-4 py-2.5 text-xs font-semibold flex items-center gap-2 shadow-xs">
					<CheckCircle2 className="size-4 text-emerald-600" />
					<span>{notice}</span>
				</div>
			)}

			<header className="flex flex-wrap items-center justify-between gap-3">
				<div className="flex items-center gap-3">
					<div className="grid size-11 shrink-0 place-items-center rounded-xl bg-primary/10 text-primary"><Truck className="size-6" /></div>
					<h1 className="text-2xl font-semibold tracking-tight">Couriers &amp; COD ledger</h1>
				</div>
				<Button onClick={openAddCourier} className="print:hidden"><Plus />Add courier</Button>
			</header>

			{isError ? <Card role="alert" className="items-center py-10">Unable to load couriers</Card> : isLoading ? (
				<div role="status" aria-label="Loading couriers" className="space-y-5">
					<Skeleton className="h-24 w-full" />
					<Skeleton className="h-80 w-full" />
				</div>
			) : (
				<>
					<Card className="grid grid-cols-2 gap-px bg-border py-0 @2xl:grid-cols-3 print:hidden">
						{[
							{ label: "Total pending COD", amount: totalReceivable, icon: Banknote },
							{ label: "Total fees and tax", amount: totalDeductedAll, icon: Percent },
							{ label: "Couriers", amount: data?.pagination.totalCount ?? 0, icon: Truck, count: true },
						].map(({ label, amount, icon: Icon, count }) => (
							<div key={label} className={`min-w-0 bg-card px-5 py-4 ${count ? "col-span-2 @2xl:col-span-1" : ""}`}>
								<p className="flex items-center gap-2 text-sm text-muted-foreground"><Icon className="size-4 shrink-0" />{label}</p>
								<p className="mt-1.5 text-xl font-semibold tracking-tight tabular-nums wrap-anywhere">
									{!count && <span className="text-sm font-medium text-muted-foreground">Rs. </span>}{amount.toLocaleString()}
								</p>
							</div>
						))}
					</Card>

					{!activeCourier ? (
						<Card className="items-center gap-3 py-12">
							<Truck className="size-7 text-muted-foreground" />
							<h2 className="font-semibold">No couriers on this page</h2>
							<ReportPager label="Couriers" info={data?.pagination} onChange={p => { setListPage(p); setPage(1) }} />
						</Card>
					) : (
						<Card className="min-w-0 gap-0 py-0 print:overflow-visible">
							<div className="flex flex-wrap items-center justify-between gap-3 border-b p-4 print:hidden">
								<div className="flex min-w-0 flex-wrap items-center gap-2">
									<Select value={activeCourier.id} onValueChange={id => { if (id) { setSelectedCourierId(id); setPage(1); } }}>
										<SelectTrigger aria-label="Select courier" className="h-9! w-64 max-w-full">
											<Truck className="size-4 text-muted-foreground" /><SelectValue className="truncate">{activeCourier.name}</SelectValue>
										</SelectTrigger>
										<SelectContent className="max-w-[90vw]">
											{couriers.map(c => (
												<SelectItem key={c.id} value={c.id}>
													<span className="grid gap-0.5">
														<span className="font-medium wrap-anywhere">{c.name}</span>
														<span className="text-xs text-muted-foreground">Rs. {c.currentBalance.toLocaleString()} pending &middot; {c.defaultDeductionPercent}% fee</span>
													</span>
												</SelectItem>
											))}
										</SelectContent>
									</Select>
									<Button variant="ghost" size="sm" onClick={() => openEditCourier(activeCourier)}><Pencil />Edit</Button>
									<Button variant="ghost" size="icon-sm" title="Delete courier" aria-label={`Delete ${activeCourier.name}`}
										className="text-muted-foreground hover:text-destructive" onClick={() => {
											if (confirm(`Delete courier "${activeCourier.name}"?`)) deleteCourierMutation.mutate(activeCourier.id);
										}}><Trash2 /></Button>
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
										className="h-9"
									>
										<Banknote className="size-3.5" />
										Record settlement
									</Button>
									<Button
										type="button"
										size="sm"
										variant="outline"
										onClick={handleWhatsAppCourierSummary}
										className="h-9"
									>
										<MessageCircle className="size-3.5 text-emerald-600" />
										WhatsApp
									</Button>
									<Button
										type="button"
										size="sm"
										variant="outline"
										onClick={() => window.print()}
										className="h-9"
									>
										<Printer className="size-3.5" />
										Print
									</Button>
								</div>
							</div>
							<ReportPager label="Couriers" info={data?.pagination} onChange={p => { setSelectedCourierId(""); setListPage(p); setPage(1) }} />
							<div className="flex flex-wrap items-center justify-between gap-3 border-b px-5 py-4">
								<div className="min-w-0">
									<div className="flex flex-wrap items-center gap-2">
										<h2 className="text-lg font-semibold tracking-tight wrap-anywhere">{activeCourier.name}</h2>
										{history.data && <Badge variant="secondary">{history.data.pagination.totalCount} entries</Badge>}
									</div>
									<p className="mt-1 text-sm text-muted-foreground">
										{activeCourier.contactPhone && <>{activeCourier.contactPhone} &middot; </>}Default deduction {activeCourier.defaultDeductionPercent}%
									</p>
								</div>
								<div className="@xl:text-right">
									<p className="text-sm text-muted-foreground">Pending balance</p>
									<p className="text-xl font-semibold tracking-tight tabular-nums"><span className="text-sm font-medium text-muted-foreground">Rs. </span>{activeCourier.currentBalance.toLocaleString()}</p>
								</div>
							</div>
							<div className="overflow-x-auto print:overflow-visible">
								<table className="w-full text-sm text-left tabular-nums print:text-xs">
									<thead className="bg-muted/50 text-xs text-muted-foreground whitespace-nowrap border-b [&_th]:font-medium">
										<tr>
											<th className="py-3 px-4">Reference / date</th>
											<th className="py-3 px-4">Details</th>
											<th className="py-3 px-4 text-right">Gross (Rs.)</th>
											<th className="py-3 px-4 text-right">Tax &amp; fees (Rs.)</th>
											<th className="py-3 px-4 text-right">Net (Rs.)</th>
											<th className="py-3 px-4 text-right">Balance (Rs.)</th>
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
														<td className="py-3 px-4 whitespace-nowrap">
															<div className="font-medium">
																{tx.invoiceNumber}
															</div>
															<div className="text-xs text-muted-foreground">
																{new Date(tx.transactionDate).toLocaleDateString("en-GB")}
															</div>
														</td>
														<td className="py-3 px-4">
															<div className="flex items-center gap-1.5">
																{isSettlement ? (
																	<ArrowDownLeft className="size-3.5 text-emerald-600 shrink-0" />
																) : (
																	<ArrowUpRight className="size-3.5 text-muted-foreground shrink-0" />
																)}
																<span className="font-semibold text-foreground">
																	{isSettlement ? "Settlement Received" : tx.transactionType === "COD_RETURN" ? "Courier return" : "COD Dispatch"}
																</span>
															</div>
															<div className="min-w-48 max-w-lg text-xs text-muted-foreground mt-1 wrap-anywhere">
																{tx.description}
																{tx.applied && <div>{tx.applied}</div>}
																{tx.transactionType === "COD_DISPATCH" && <div>Paid Rs. {tx.paid.toFixed(2)} · Due Rs. {tx.due.toFixed(2)}</div>}
															</div>
														</td>
														<td className="py-3 px-4 text-right whitespace-nowrap">
															{tx.grossAmount.toLocaleString()}
														</td>
														<td className="py-3 px-4 text-right text-muted-foreground">
															{tx.deductionAmount < 0 ? (
																	<span className="text-emerald-700 dark:text-emerald-400">+{Math.abs(tx.deductionAmount).toFixed(2)}<span className="block text-xs">Reversed</span></span>
																) : tx.deductionAmount > 0 ? (
																	<>-{tx.deductionAmount.toLocaleString()}<span className="block text-xs">{tx.deductionPercent}%</span></>
																) : <>&mdash;</>}
														</td>
														<td
															className={`py-3 px-4 text-right font-medium whitespace-nowrap ${
																isSettlement ? "text-emerald-600" : "text-foreground"
															}`}
														>
															{isSettlement || tx.netAmount < 0 ? "-" : "+"}{Math.abs(tx.netAmount).toLocaleString()}
														</td>
														<td className="py-3 px-4 text-right font-semibold whitespace-nowrap">
															{tx.runningBalance.toLocaleString()}
														</td>
													</tr>
												);
											})
										)}
									</tbody>
								</table>
							</div>
							<ReportPager label="Courier history" info={history.data?.pagination} onChange={setPage} />
						</Card>
					)}
				</>
			)}

			{/* ADD / EDIT COURIER MODAL */}
			<Dialog open={isCourierModalOpen} onOpenChange={setIsCourierModalOpen}>
				<DialogContent className="max-h-[90dvh] overflow-y-auto sm:max-w-lg">
					<DialogHeader>
						<DialogTitle>{editingCourier ? "Edit courier" : "Add courier"}</DialogTitle>
						<DialogDescription className="text-xs">
							You can change the deduction for individual orders.
						</DialogDescription>
					</DialogHeader>
					<div className="space-y-4 py-2">
						<div className="space-y-1">
							<label htmlFor="courierName" className="block text-sm font-medium">Courier Name *</label>
							<Input
								id="courierName" value={courierName}
								onChange={(e) => setCourierName(e.target.value)}
								placeholder="e.g. PostEx, Leopards, TCS"
								className="h-9"
							/>
						</div>
						<div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
							<div className="space-y-1">
								<label htmlFor="defaultDeduction" className="block text-sm font-medium">Default Deduction (%) *</label>
								<Input
									type="number"
									step="0.1"
									min={0}
									max={100}
									id="defaultDeduction" value={defaultDeduction}
									onChange={(e) => setDefaultDeduction(e.target.value)}
									className="h-9 font-mono font-bold"
								/>
							</div>
							<div className="space-y-1">
								<label htmlFor="courierPhone" className="block text-sm font-medium">Contact / Helpline</label>
								<Input
									id="courierPhone" value={courierPhone}
									onChange={(e) => setCourierPhone(e.target.value)}
									placeholder="042-..."
									className="h-9"
								/>
							</div>
						</div>
						<div className="space-y-1">
							<label htmlFor="courierNotes" className="block text-sm font-medium">Notes</label>
							<Input
								id="courierNotes" value={courierNotes}
								onChange={(e) => setCourierNotes(e.target.value)}
								placeholder="e.g. 2% Sales Tax + 2% COD Fee"
								className="h-9"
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
				<DialogContent className="sm:max-w-2xl max-h-[90dvh] overflow-y-auto">
					<DialogHeader>
						<DialogTitle className="flex items-center gap-2">
							<Banknote className="size-5 text-primary" />
							Record settlement
						</DialogTitle>
						<DialogDescription className="text-xs">
							Match the payment from <strong>{activeCourier?.name}</strong> to invoices. Leave unpaid invoices blank.
						</DialogDescription>
					</DialogHeader>
					<div className="space-y-4 py-2">
						<div className="space-y-1">
							<div className="grid gap-4 sm:grid-cols-[1.4fr_1fr]">
								<div className="min-w-0 space-y-1.5">
									<label htmlFor="destination" className="block text-sm font-medium">Payment destination</label>
									<Select value={settleBankName || null} onValueChange={value => setSettleBankName(value ?? "")}>
										<SelectTrigger id="destination" className="h-9! w-full">
											<Landmark className="size-4 text-muted-foreground" />
											<SelectValue className="truncate" placeholder="Select account">{settleBankName || undefined}</SelectValue>
										</SelectTrigger>
										<SelectContent className="max-w-[90vw]">
											{bankAccounts.map(b => (
												<SelectItem key={b.id} value={`${b.bankName} - ${b.accountNumber}`}>
													{b.bankName} / {b.accountNumber} ({b.accountTitle})
												</SelectItem>
											))}
											<SelectItem value="Cash on Counter">Cash on Counter</SelectItem>
										</SelectContent>
									</Select>
								</div>
								<label className="grid gap-1.5 text-sm font-medium">Amount received (Rs.)
									<Input className="h-9 text-right tabular-nums" type="number" min="0.01" step="0.01" placeholder="0.00" value={received} onChange={e => setReceived(e.target.value)} />
								</label>
							</div>
						</div>
						<div className="space-y-2">
							<p className="text-sm font-medium">Payment by invoice</p>
							<div className="max-h-56 divide-y overflow-auto rounded-lg border">
								{unpaid.data?.data.map(t => (
									<label key={t.id} className="flex items-center justify-between gap-2 px-3 py-2 text-sm tabular-nums">
										<span>{t.invoiceNumber} · Rs. {t.due.toFixed(2)} due</span>
										<Input type="number" min={0} step="0.01" max={t.due} className="w-28 shrink-0 text-right" placeholder="0.00"
											value={parts[t.id] ?? ""} onChange={e => { setParts({ ...parts, [t.id]: e.target.value }); setLimits({ ...limits, [t.id]: t.due }) }} />
									</label>
								))}
							</div>
							{unpaid.isLoading && <p>Loading invoices...</p>}
							{unpaid.isError && <p role="alert">Unable to load unpaid invoices</p>}
							<ReportPager label="Unpaid invoices" info={unpaid.data?.pagination} onChange={setDuePage} />
							<p className="flex flex-wrap justify-between gap-2 rounded-lg bg-muted/60 p-3 text-sm tabular-nums" aria-live="polite">
								<span>Assigned <strong>Rs. {settleAmount.toFixed(2)}</strong></span>
								<span className={settleAmount > Number(received) ? "text-destructive" : ""}>
									{settleAmount > Number(received) ? "Over by" : "Remaining"} <strong>Rs. {Math.abs(Number(received) - settleAmount).toFixed(2)}</strong>
								</span>
							</p>
						</div>
						<div className="space-y-1">
							<label htmlFor="settleRef" className="block text-sm font-medium">Reference / IBFT Slip #</label>
							<Input
								id="settleRef" value={settleRef}
								onChange={(e) => setSettleRef(e.target.value)}
								placeholder="e.g. POSTEX-BATCH-04"
								className="h-9"
							/>
						</div>
						<div className="space-y-1">
							<label htmlFor="settleNotes" className="block text-sm font-medium">Notes</label>
							<Input
								id="settleNotes" value={settleNotes}
								onChange={(e) => setSettleNotes(e.target.value)}
								placeholder="e.g. 4-day COD settlement batch"
								className="h-9"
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
