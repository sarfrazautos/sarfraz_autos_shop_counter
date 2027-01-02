"use client";
import { amountIssue, bankReferenceIssue, reasonIssue } from "@/lib/payment-checks";
import { submitOnce } from "@/lib/api/submit-once";

import React, { useState, useEffect } from "react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Badge } from "@/components/ui/badge";
import { FinancialHistory } from "./financial-history";
import { useQueryClient } from "@tanstack/react-query";
import { BRANCH_DISPLAY_NAME, BRAND_NAME_UPPER, resolveBranchLabel } from "@/lib/branch-config";
import {
	Wallet,
	PlusCircle,
	MinusCircle,
	CheckCircle2,
	AlertTriangle,
	Loader2,
	Printer,
	RefreshCw,
	Lock,
	Unlock,
	Trash2,
	ArrowDownLeft,
	ArrowUpRight,
	Calculator,
	FileDown,
	Landmark,
} from "lucide-react";

import { ReportPager } from "@/components/report-pager"
import { flushSync } from "react-dom"

type Section = "entries" | "sessions" | "bank" | "online"
export interface CashRegisterData {
	pagination?:Record<Section,{page:number;totalCount:number;totalPages:number}>
	billCount?:number
	recoveryCount?:number
	branchId: string;
	registerDate: string;
	branches: { id: string; name: string; shortName: string }[];
	session: {
		id: string;
		branchId: string;
		registerDate: string;
		openingCash: number;
		actualCountedCash: number | null;
		expectedClosingCash: number;
		difference: number;
		status: string;
		notes: string;
		openedBy: string;
		closedBy: string | null;
		closedAt: string | null;
	} | null;
	suggestedOpeningCash: number;
	summary: {
		openingCash: number;
		cashSales: number;
		cashRecoveries: number;
		manualCashIn: number;
		vendorCashPaid: number;
		vendorOnlinePaid?: number;
		bankExpenses?: number;
		customerCashPayouts?: number;
		saleReturnCashRefunds?: number;
		manualExpensesOut: number;
		expectedClosingCash: number;
		totalBankBalance?: number;
	};
	bankAccounts?: {
		id: string;
		bankName: string;
		accountTitle: string;
		accountNumber: string;
		currentBalance: number;
	}[];
	bankAdjustments?: {
		id: string;
		bankAccountId: string;
		bankLabel: string;
		description: string;
		inflowAmount: number;
		outflowAmount: number;
		recordedBy: string;
		date: string;
	}[];
	entries: {
		id: string;
		entryType: string;
		amount: number;
		description: string;
		recordedBy: string;
		createdAt: string;
	}[];
	cashOrders: {
		id: string;
		invoiceNumber: string;
		customerName: string;
		paymentMethod: string;
		netCash: number;
		time: string;
	}[];
	cashRecoveries: {
		id: string;
		voucherNumber: string;
		description: string;
		amount: number;
		collectorName: string;
		date: string;
	}[];
	vendorCashPayments: {
		id: string;
		vendorName?: string;
		description: string;
		amount: number;
		date: string;
	}[];
	vendorOnlinePayments?: {
		id: string;
		vendorName?: string;
		description: string;
		paymentMode: string;
		referenceNumber?: string;
		amount: number;
		date: string;
	}[];
	recentSessions: {
		id: string;
		branchId: string;
		branchName: string;
		registerDate: string;
		openingCash: number;
		expectedClosingCash: number;
		actualCountedCash: number | null;
		difference: number;
		status: string;
		closedBy: string | null;
	}[];
}

function getTodayPkt(): string {
	const now = new Date();
	const pkt = new Date(now.getTime() + 5 * 60 * 60 * 1000);
	return pkt.toISOString().split("T")[0];
}

export function CashRegisterView() {
	const queryClient = useQueryClient();
	const loadVersion = React.useRef(0);

	const [branchId, setBranchId] = useState<string>("main");
	const [registerDate, setRegisterDate] = useState<string>("");
	const [data, setData] = useState<CashRegisterData | null>(null);
	const [isLoading, setIsLoading] = useState(true);

	const [openingInput, setOpeningInput] = useState<string>("0");
	const [entryType, setEntryType] = useState<"EXPENSE" | "CASH_IN" | "CASH_OUT">("EXPENSE");
	const [paymentSource, setPaymentSource] = useState<"Cash" | "Online / Bank">("Cash");
	const [selectedBankId, setSelectedBankId] = useState<string>("");
	const [entryAmount, setEntryAmount] = useState<string>("");
	const [referenceNumber, setReferenceNumber] = useState("");
	const [entryDesc, setEntryDesc] = useState<string>("");
	const [countedInput, setCountedInput] = useState<string>("");
	const [closeNotes, setCloseNotes] = useState<string>("");
	const entryIssue = amountIssue(Number(entryAmount)) || reasonIssue(entryDesc)
		|| (paymentSource === "Online / Bank" && !data?.bankAccounts?.some(b => b.id === selectedBankId) ? "Select an active bank." : "")
		|| (paymentSource === "Online / Bank" ? bankReferenceIssue(referenceNumber) : "");

	const [isSaving, setIsSaving] = useState(false);
	const [downloadingPdfKey, setDownloadingPdfKey] = useState<string | null>(null);
	const [notice, setNotice] = useState<{ type: "success" | "error"; text: string } | null>(null);

	const loadRegister = async (section?:Section,page=1) => {
		const params = new URLSearchParams({branchId,date:registerDate})
		if(section && data?.pagination){
			for(const [name,info] of Object.entries(data.pagination)) params.set(name,String(info.page))
			params.set(section,String(page))
		}
		const version = ++loadVersion.current;
		setIsLoading(true);
		try {
			const res = await fetch(
				"/api/cash-register?"+params
			);
			const json = await res.json();
			if (version !== loadVersion.current) return;
			if (!res.ok || !json.success || !json.data) throw new Error(json.error || "Could not load register");
			if (json.success && json.data) {
				if(section){ setData(json.data); return }
				setCloseNotes(json.data.session?.status === "Closed" ? json.data.session.notes || "" : "");
				setData(json.data);
				setOpeningInput(String(json.data.summary.openingCash ?? 0));
				setCountedInput(
					json.data.session?.actualCountedCash !== null &&
						json.data.session?.actualCountedCash !== undefined
						? String(json.data.session.actualCountedCash)
						: ""
				);
			}
		} catch (err) {
			if (version === loadVersion.current) {
				setData(null);
				setNotice({ type: "error", text: "Failed to load cash register. Refresh before making changes." });
			}
		} finally {
			if (version === loadVersion.current) setIsLoading(false);
		}
	};

	useEffect(() => {
		if (!registerDate) {
			setRegisterDate(getTodayPkt());
			return;
		}
		loadRegister();
	}, [branchId, registerDate]);

	const postAction = async (payload: Record<string, any>): Promise<boolean> => {
		if (isSaving || isLoading || data?.registerDate !== registerDate) return false;
		const reopening = payload.action === "reopen_register";
		if (reopening || payload.action === "delete_entry" || (payload.action === "set_opening" && data?.session)) {
			const reason = window.prompt(reopening ? "Why are you reopening this day?" : "Reason for the correction (optional)");
			if (reason === null) return false;
			if (reopening && !reason.trim()) {
				setNotice({ type: "error", text: "Enter a reason to reopen this day." });
				return false;
			}
			payload.reason = reason.trim();
		}
		setIsSaving(true);
		setNotice(null);
		try {
			const res = await submitOnce("/api/cash-register", {
				method: "POST",
				headers: { "Content-Type": "application/json" },
				body: JSON.stringify({
					...payload,
					branchId,
					registerDate,

				}),
			});
			const json = await res.json();
			if (!res.ok || !json.success) {
				throw new Error(json.error || "Action failed");
			}
			setNotice({ type: "success", text: json.message || "Updated successfully" });
			await queryClient.invalidateQueries({ queryKey: ["financial-history"] });
			await loadRegister();
			return true;
		} catch (err: any) {
			setNotice({ type: "error", text: err.message || "Operation failed" });
			return false;
		} finally {
			setIsSaving(false);
		}
	};

	const isClosed = data?.session?.status === "Closed";

	const generateCashRegisterPdf = async (reg: CashRegisterData, branchLabel: string, version?: number) => {
		const { default: jsPDF } = await import("jspdf");
		const { default: autoTable } = await import("jspdf-autotable");

		const doc = new jsPDF({ orientation: "portrait", unit: "mm", format: "a4" });
		const pageWidth = doc.internal.pageSize.getWidth();

		// Header
		doc.setFontSize(16);
		doc.setFont("helvetica", "bold");
		doc.text(BRAND_NAME_UPPER, 14, 16);

		doc.setFontSize(11);
		doc.setFont("helvetica", "normal");
		doc.text("Day-End Cash Register Report", 14, 22);

		doc.setFontSize(9.5);
		doc.text(`Branch: ${resolveBranchLabel(branchLabel)}`, 14, 29);
		doc.text(`Date: ${reg.registerDate}`, 14, 34);
		doc.text(`Status: ${reg.session?.status || "Open"}`, pageWidth - 14, 29, { align: "right" });
		doc.text(
			`Generated: ${new Date().toLocaleDateString("en-GB", { day: "2-digit", month: "short", year: "numeric" })}`,
			pageWidth - 14,
			34,
			{ align: "right" }
		);

		const actualCounted = reg.session?.actualCountedCash;
		const diff =
			actualCounted !== null && actualCounted !== undefined
				? actualCounted - reg.summary.expectedClosingCash
				: null;

		const summaryRows: Array<[string, string]> = [
			["Opening Cash (Morning Galla)", `Rs. ${reg.summary.openingCash.toLocaleString()}`],
			[`(+) Counter Cash Sales (${reg.cashOrders.length} bills)`, `Rs. ${reg.summary.cashSales.toLocaleString()}`],
			[`(+) Customer Cash Recoveries (${reg.cashRecoveries.length} receipts)`, `Rs. ${reg.summary.cashRecoveries.toLocaleString()}`],
			["(+) Manual Cash Deposit", `Rs. ${reg.summary.manualCashIn.toLocaleString()}`],
			["(-) Vendor Cash Paid", `Rs. ${reg.summary.vendorCashPaid.toLocaleString()}`],
			["(-) Customer Cash Payouts", `Rs. ${(reg.summary.customerCashPayouts || 0).toLocaleString()}`],
			["(-) Sale Return Cash Refunds", `Rs. ${(reg.summary.saleReturnCashRefunds || 0).toLocaleString()}`],
			["(-) Shop Expenses & Withdrawals", `Rs. ${reg.summary.manualExpensesOut.toLocaleString()}`],
			["Expected Drawer Cash", `Rs. ${reg.summary.expectedClosingCash.toLocaleString()}`],
			[
				"Actual Counted Cash",
				actualCounted !== null && actualCounted !== undefined
					? `Rs. ${actualCounted.toLocaleString()}`
					: "Not Closed Yet",
			],
		];

		if (diff !== null) {
			summaryRows.push([
				"Difference (Over / Short)",
				`${diff >= 0 ? "+" : ""}Rs. ${diff.toLocaleString()}`,
			]);
		}
		if (reg.session?.closedBy) summaryRows.push(["Closed by", reg.session.closedBy]);
		if (reg.session?.closedAt) summaryRows.push(["Closed at (Pakistan)", new Date(reg.session.closedAt).toLocaleString("en-GB", { timeZone: "Asia/Karachi" })]);
		if (reg.session?.notes) {
			summaryRows.push(["Closing Notes", reg.session.notes]);
		}

		autoTable(doc, {
			startY: 40,
			head: [["Cash Register Summary", "Amount / Value"]],
			body: summaryRows,
			theme: "grid",
			headStyles: { fillColor: [24, 24, 27], textColor: 255, fontSize: 9.5 },
			styles: { fontSize: 9, cellPadding: 2.5 },
			columnStyles: {
				0: { fontStyle: "bold", cellWidth: 115 },
				1: { halign: "right" },
			},
		});

		let nextY = (doc as any).lastAutoTable?.finalY ? (doc as any).lastAutoTable.finalY + 8 : 110;

		if (reg.entries.length > 0) {
			autoTable(doc, {
				startY: nextY,
				head: [["Manual Entries / Expenses", "Type", "By", "Amount"]],
				body: reg.entries.map((e) => [
					e.description,
					e.entryType,
					e.recordedBy || "-",
					`${e.entryType === "CASH_IN" ? "+" : "-"}Rs. ${e.amount.toLocaleString()}`,
				]),
				theme: "striped",
				headStyles: { fillColor: [55, 65, 81], textColor: 255, fontSize: 8.5 },
				styles: { fontSize: 8.5, cellPadding: 2 },
				columnStyles: { 3: { halign: "right" } },
			});
			nextY = (doc as any).lastAutoTable.finalY + 7;
		}

		if (reg.cashOrders.length > 0) {
			autoTable(doc, {
				startY: nextY,
				head: [["Invoice #", "Customer", "Mode", "Cash Received"]],
				body: reg.cashOrders.map((o) => [
					o.invoiceNumber,
					o.customerName,
					o.paymentMethod,
					`Rs. ${o.netCash.toLocaleString()}`,
				]),
				theme: "striped",
				headStyles: { fillColor: [55, 65, 81], textColor: 255, fontSize: 8.5 },
				styles: { fontSize: 8.5, cellPadding: 2 },
				columnStyles: { 3: { halign: "right" } },
			});
			nextY = (doc as any).lastAutoTable.finalY + 7;
		}

		if (reg.cashRecoveries.length > 0) {
			autoTable(doc, {
				startY: nextY,
				head: [["Receipt #", "Details", "Collector", "Amount"]],
				body: reg.cashRecoveries.map((r) => [
					r.voucherNumber,
					r.description,
					r.collectorName || "-",
					`Rs. ${r.amount.toLocaleString()}`,
				]),
				theme: "striped",
				headStyles: { fillColor: [55, 65, 81], textColor: 255, fontSize: 8.5 },
				styles: { fontSize: 8.5, cellPadding: 2 },
				columnStyles: { 3: { halign: "right" } },
			});
			nextY = (doc as any).lastAutoTable.finalY + 7;
		}

		if (reg.vendorCashPayments.length > 0) {
			autoTable(doc, {
				startY: nextY,
				head: [["Vendor (Cash Paid Today)", "Details", "Amount"]],
				body: reg.vendorCashPayments.map((v) => [
					v.vendorName || "-",
					v.description,
					`Rs. ${v.amount.toLocaleString()}`,
				]),
				theme: "striped",
				headStyles: { fillColor: [185, 28, 28], textColor: 255, fontSize: 8.5 },
				styles: { fontSize: 8.5, cellPadding: 2 },
				columnStyles: { 2: { halign: "right" } },
			});
			nextY = (doc as any).lastAutoTable.finalY + 7;
		}

		if ((reg.vendorOnlinePayments || []).length > 0) {
			autoTable(doc, {
				startY: nextY,
				head: [["Vendor (Online/Bank Paid Today — Not in Cash Drawer)", "Mode / Ref", "Amount"]],
				body: (reg.vendorOnlinePayments || []).map((v) => [
					v.vendorName || v.description,
					`${v.paymentMode}${v.referenceNumber ? ` • ${v.referenceNumber}` : ""}`,
					`Rs. ${v.amount.toLocaleString()}`,
				]),
				theme: "striped",
				headStyles: { fillColor: [2, 132, 199], textColor: 255, fontSize: 8.5 },
				styles: { fontSize: 8.5, cellPadding: 2 },
				columnStyles: { 2: { halign: "right" } },
			});
			nextY = (doc as any).lastAutoTable.finalY + 7;
		}

		if ((reg.bankAdjustments || []).length > 0) {
			autoTable(doc, {
				startY: nextY,
				head: [["Bank Expense / Adjustment (Not in Cash Drawer)", "Bank", "Amount"]],
				body: (reg.bankAdjustments || []).map((b) => [
					b.description,
					b.bankLabel,
					b.inflowAmount > 0
						? `+Rs. ${b.inflowAmount.toLocaleString()}`
						: `-Rs. ${b.outflowAmount.toLocaleString()}`,
				]),
				theme: "striped",
				headStyles: { fillColor: [14, 116, 144], textColor: 255, fontSize: 8.5 },
				styles: { fontSize: 8.5, cellPadding: 2 },
				columnStyles: { 2: { halign: "right" } },
			});
			nextY = (doc as any).lastAutoTable.finalY + 7;
		}

		if ((reg.bankAccounts || []).length > 0) {
			const bankRows = (reg.bankAccounts || []).map((b) => [
				`${b.bankName} — ${b.accountTitle}`,
				b.accountNumber,
				`Rs. ${b.currentBalance.toLocaleString()}`,
			]);
			bankRows.push([
				"TOTAL BANK BALANCE (Shop-Wide)",
				"",
				`Rs. ${(reg.summary.totalBankBalance || 0).toLocaleString()}`,
			]);
			autoTable(doc, {
				startY: nextY,
				head: [["Bank Account (Shop-Wide Current Balance)", "Account #", "Balance"]],
				body: bankRows,
				theme: "grid",
				headStyles: { fillColor: [15, 23, 42], textColor: 255, fontSize: 8.5 },
				styles: { fontSize: 8.5, cellPadding: 2 },
				columnStyles: { 2: { halign: "right", fontStyle: "bold" } },
			});
		}

		const safeBranch = branchLabel.replace(/[^a-zA-Z0-9_-]+/g, "-");
		doc.save(`Day-End-Cash-Register-${safeBranch}-${reg.registerDate}${version ? "-closing-" + version : ""}.pdf`);
	};

	const pager = (key:Section) => <ReportPager label={"Register "+key} info={data?.pagination?.[key]} onChange={p=>void loadRegister(key,p)}/>
	const fullDay = async () => {
		const response=await fetch("/api/cash-register?export=1&date="+encodeURIComponent(registerDate))
		if(!response.ok) throw Error("Unable to load full register")
		return (await response.json()).data as CashRegisterData
	}
	const printDay = async () => {
		const version=loadVersion.current
		try {
			const full=await fullDay()
			if(version!==loadVersion.current) return
			flushSync(()=>setData(full))
			try {window.print()} finally {setData(data)}
		} catch {setNotice({type:"error",text:"Could not print the register."})}
	}
	const handleDownloadCurrentPdf = async () => {
		if (!data) return;
		setDownloadingPdfKey("current");
		try {
			const branchName =
				data.branches.find((b) => b.id === branchId)?.name || branchId;
			await generateCashRegisterPdf(await fullDay(), branchName);
		} catch (err: any) {
			setNotice({ type: "error", text: err?.message || "Failed to generate PDF" });
		} finally {
			setDownloadingPdfKey(null);
		}
	};

	const handleDownloadHistoryPdf = async (
		sessionBranchId: string,
		sessionBranchName: string,
		sessionDate: string,
		sessionId: string
	) => {
		setDownloadingPdfKey(sessionId);
		try {
			const res = await fetch(
				`/api/cash-register?export=1&branchId=${encodeURIComponent(sessionBranchId)}&date=${encodeURIComponent(sessionDate)}`
			);
			const json = await res.json();
			if (!res.ok || !json.success) {
				throw new Error(json.error || "Failed to load day record");
			}
			await generateCashRegisterPdf(json.data, sessionBranchName);
		} catch (err: any) {
			setNotice({ type: "error", text: err?.message || "Failed to download PDF" });
		} finally {
			setDownloadingPdfKey(null);
		}
	};
	const summary = data?.summary || {
		openingCash: 0,
		cashSales: 0,
		cashRecoveries: 0,
		manualCashIn: 0,
		vendorCashPaid: 0,
		customerCashPayouts: 0,
		saleReturnCashRefunds: 0,
		manualExpensesOut: 0,
		expectedClosingCash: 0,
	};

	const countedNum = parseFloat(countedInput) || 0;
	const liveDiff = Number((countedNum - summary.expectedClosingCash).toFixed(2));

	return (
		<div className="space-y-6 pb-16">
			{/* Header */}
			<div className="flex flex-col md:flex-row md:items-center justify-between gap-4 border-b pb-4">
				<div>
					<div className="flex items-center gap-2">
						<Wallet className="size-6 text-primary" />
						<h1 className="font-heading font-black text-xl text-foreground">
							Day-End Cash Register
						</h1>
						{data?.session && (
							<Badge
								variant={isClosed ? "secondary" : "default"}
								className={
									isClosed
										? "bg-emerald-500/15 text-emerald-700 dark:text-emerald-300 border-emerald-500/30"
										: "bg-amber-500/15 text-amber-800 dark:text-amber-300 border-amber-500/30"
								}
							>
								{isClosed ? "Closed" : "Open"}
							</Badge>
						)}
					</div>
					<p className="text-xs text-muted-foreground mt-0.5">
						Synced live with Counter Cash Sales, Customer Cash Recoveries, Vendor Cash Payments &amp; Shop Expenses
					</p>
				</div>

				<div className="flex flex-wrap items-center gap-2">
					<Badge variant="outline" className="h-8 px-3 text-xs font-semibold bg-background">
						{BRANCH_DISPLAY_NAME}
					</Badge>

					<Input
						type="date"
						value={registerDate}
						onChange={(e) => setRegisterDate(e.target.value)}
						className="h-8 w-36 text-xs font-mono"
					/>

					<Button
						type="button"
						variant="outline"
						size="sm"
						onClick={()=>void loadRegister()}
						className="h-8 text-xs gap-1.5 cursor-pointer"
					>
						<RefreshCw className="size-3.5" />
						Sync
					</Button>

					<Button
						type="button"
						variant="outline"
						size="sm"
						disabled={!data || downloadingPdfKey === "current"}
						onClick={handleDownloadCurrentPdf}
						className="h-8 text-xs gap-1.5 cursor-pointer print:hidden"
					>
						{downloadingPdfKey === "current" ? (
							<Loader2 className="size-3.5 animate-spin" />
						) : (
							<FileDown className="size-3.5 text-primary" />
						)}
						Download PDF
					</Button>

					<Button
						type="button"
						variant="outline"
						size="sm"
						onClick={printDay}
						className="h-8 text-xs gap-1.5 cursor-pointer print:hidden"
					>
						<Printer className="size-3.5" />
						Print
					</Button>
				</div>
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

			{isLoading && !data ? (
				<div className="py-20 text-center text-xs text-muted-foreground">
					<Loader2 className="size-6 animate-spin mx-auto mb-2 text-primary" />
					Loading live cash register...
				</div>
			) : (
				<>
					{/* Opening Balance Setup Bar */}
					<div className="rounded-2xl border bg-card p-4 shadow-xs flex flex-col sm:flex-row sm:items-center justify-between gap-4">
						<div>
							<h2 className="text-sm font-bold text-foreground">
								Opening Cash Balance (Morning Galla)
							</h2>
							<p className="text-[11px] text-muted-foreground">
								{data?.suggestedOpeningCash
									? `Previous closing cash carried forward: Rs. ${data.suggestedOpeningCash.toLocaleString()}`
									: "Enter starting cash in the counter drawer for this date"}
							</p>
						</div>
						<div className="flex items-center gap-2">
							<Input
								type="number"
								step="any"
								min="0"
								disabled={isClosed}
								value={openingInput}
								onChange={(e) => setOpeningInput(e.target.value)}
								className="h-9 w-36 text-right font-mono font-bold text-sm"
							/>
							<Button
								type="button"
								size="sm"
								disabled={isSaving || isClosed}
								onClick={() =>
									postAction({
										action: "set_opening",
										openingCash: parseFloat(openingInput) || 0,
									})
								}
								className="h-9 px-4 text-xs font-bold cursor-pointer"
							>
								Save Opening Cash
							</Button>
						</div>
					</div>

					{/* 6 Summary Cards */}
					<div className="grid grid-cols-2 md:grid-cols-3 lg:grid-cols-6 gap-3">
						<div className="rounded-xl border bg-card p-3.5 space-y-1">
							<span className="text-[10.5px] font-bold uppercase text-muted-foreground">Opening Cash</span>
							<div className="text-lg font-mono font-black text-foreground">
								Rs. {summary.openingCash.toLocaleString()}
							</div>
						</div>

						<div className="rounded-xl border bg-card p-3.5 space-y-1">
							<span className="text-[10.5px] font-bold uppercase text-emerald-600">+ Cash Sales</span>
							<div className="text-lg font-mono font-black text-emerald-600">
								Rs. {summary.cashSales.toLocaleString()}
							</div>
							<span className="text-[10px] text-muted-foreground">
								{data?.billCount ?? data?.cashOrders.length ?? 0} bills (Counter POS)
							</span>
						</div>

						<div className="rounded-xl border bg-card p-3.5 space-y-1">
							<span className="text-[10.5px] font-bold uppercase text-emerald-600">+ Recoveries</span>
							<div className="text-lg font-mono font-black text-emerald-600">
								Rs. {summary.cashRecoveries.toLocaleString()}
							</div>
							<span className="text-[10px] text-muted-foreground">
								{data?.recoveryCount ?? data?.cashRecoveries.length ?? 0} khata receipts
							</span>
						</div>

						<div className="rounded-xl border bg-card p-3.5 space-y-1">
							<span className="text-[10.5px] font-bold uppercase text-blue-600">+ Manual Cash In</span>
							<div className="text-lg font-mono font-black text-blue-600">
								Rs. {summary.manualCashIn.toLocaleString()}
							</div>
						</div>

						<div className="rounded-xl border bg-card p-3.5 space-y-1">
							<span className="text-[10.5px] font-bold uppercase text-rose-600">- Cash Out / Paid</span>
							<div className="text-lg font-mono font-black text-rose-600">
								Rs. {(summary.vendorCashPaid + (summary.customerCashPayouts || 0) + (summary.saleReturnCashRefunds || 0) + summary.manualExpensesOut).toLocaleString()}
							</div>
							<span className="text-[10px] text-muted-foreground">
								Vendors: {summary.vendorCashPaid.toLocaleString()} | Payouts: {(summary.customerCashPayouts || 0).toLocaleString()} | Refunds: {(summary.saleReturnCashRefunds || 0).toLocaleString()} | Exp: {summary.manualExpensesOut.toLocaleString()}
							</span>
						</div>

						<div className="rounded-xl border-2 border-primary/40 bg-primary/5 p-3.5 space-y-1">
							<span className="text-[10.5px] font-bold uppercase text-primary">Day-End Cash</span>
							<div className="text-lg font-mono font-black text-primary">
								Rs. {summary.expectedClosingCash.toLocaleString()}
							</div>
							<span className="text-[10px] text-muted-foreground">Expected Drawer Balance</span>
						</div>
					</div>

					{/* Bank Accounts Balance Overview (Shop-Wide) */}
					{(data?.bankAccounts || []).length > 0 && (
						<div className="rounded-2xl border bg-card p-4 shadow-xs space-y-3">
							<div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2">
								<div className="flex items-center gap-2">
									<Landmark className="size-4 text-sky-600" />
									<h3 className="font-heading font-bold text-sm text-foreground">
										Bank Accounts Balance (Shop-Wide)
									</h3>
									<Badge variant="outline" className="text-[10px] font-normal">
										Separate from Cash Drawer
									</Badge>
								</div>
								<div className="text-sm font-mono font-black text-sky-700 dark:text-sky-400">
									Total Bank: Rs. {(summary.totalBankBalance || 0).toLocaleString()}
								</div>
							</div>
							<div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-2.5">
								{data?.bankAccounts?.map((b) => (
									<div key={b.id} className="rounded-xl border bg-muted/20 p-3 space-y-0.5">
										<div className="text-xs font-bold text-foreground truncate">{b.bankName}</div>
										<div className="text-[10px] text-muted-foreground truncate">
											{b.accountTitle} • {b.accountNumber}
										</div>
										<div className="text-sm font-mono font-black text-sky-700 dark:text-sky-400 pt-1">
											Rs. {b.currentBalance.toLocaleString()}
										</div>
									</div>
								))}
							</div>
						</div>
					)}

					{/* Two-Column: Manual Cash Entry + Day-End Closing */}
					<div className="grid grid-cols-1 lg:grid-cols-2 gap-5">
						{/* Add Shop Expense / Cash In / Cash Out */}
						<div className="rounded-2xl border bg-card p-5 shadow-xs space-y-4">
							<h3 className="font-heading font-bold text-sm flex items-center gap-2">
								<PlusCircle className="size-4 text-primary" />
								Add Shop Expense / Cash Adjustment
							</h3>

							<div className="grid grid-cols-3 gap-2">
								{(["EXPENSE", "CASH_OUT", "CASH_IN"] as const).map((t) => (
									<button
										key={t}
										type="button"
										disabled={isClosed}
										onClick={() => setEntryType(t)}
										className={`py-2 px-2 rounded-lg text-xs font-bold border transition-colors cursor-pointer ${
											entryType === t
												? t === "CASH_IN"
													? "bg-emerald-500/15 border-emerald-500 text-emerald-700"
													: "bg-rose-500/15 border-rose-500 text-rose-700"
												: "bg-background text-muted-foreground hover:text-foreground"
										}`}
									>
										{t === "EXPENSE" ? "Shop Expense" : t === "CASH_OUT" ? "Cash Withdrawal" : "+ Cash Deposit"}
									</button>
								))}
							</div>

							<div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
								<select
									value={paymentSource}
									onChange={(e) => setPaymentSource(e.target.value as "Cash" | "Online / Bank")}
									className="h-9 px-2.5 rounded-lg border text-xs bg-background font-semibold"
								>
									<option value="Cash">Paid from Cash Drawer</option>
									<option value="Online / Bank">Paid Online / From Bank</option>
								</select>
								{paymentSource === "Online / Bank" && (
									<select
										value={selectedBankId}
										onChange={(e) => { setSelectedBankId(e.target.value); setReferenceNumber(""); }}
										className="h-9 px-2.5 rounded-lg border text-xs bg-background font-semibold"
									>
										<option value="">Select bank account...</option>
										{(data?.bankAccounts || []).map((b) => (
											<option key={b.id} value={b.id}>
												{b.bankName} — {b.accountNumber}
											</option>
										))}
									</select>
								)}
							</div>
							{paymentSource === "Online / Bank" && (
								<p className="text-[10.5px] text-sky-700 dark:text-sky-400">
									Recorded directly in the selected bank account ledger — cash drawer balance will NOT change.
								</p>
							)}

							<div className="grid grid-cols-1 sm:grid-cols-3 gap-2.5">
								<Input
									type="number"
									min="1"
									step="any"
									disabled={isClosed}
									placeholder="Amount (Rs.)"
									value={entryAmount}
									onChange={(e) => setEntryAmount(e.target.value)}
									className="h-9 text-xs font-mono font-bold"
								/>
								<Input
									disabled={isClosed}
									placeholder="Description (e.g. Tea, Bill, Owner)"
									value={entryDesc}
									onChange={(e) => setEntryDesc(e.target.value)}
									className="h-9 text-xs sm:col-span-2"
								/>
							</div>
							{paymentSource === "Online / Bank" && <Input aria-label="Bank reference" placeholder="Bank transaction ID or unique voucher number"
								disabled={isClosed || isSaving} maxLength={100} value={referenceNumber} onChange={e => setReferenceNumber(e.target.value)} />}
							{entryIssue && <p role="status" className="text-xs text-amber-700">{entryIssue}</p>}
							<Button
								type="button"
								disabled={isSaving || isClosed || !!entryIssue}
								onClick={async () => {
									const ok = await postAction({
										action: "add_entry",
										openingCash: openingInput,
										entryType,
										paymentSource,
										bankAccountId: paymentSource === "Online / Bank" ? selectedBankId || undefined : undefined,
										amount: parseFloat(entryAmount) || 0,
										description: entryDesc,
										referenceNumber: paymentSource === "Online / Bank" ? referenceNumber.trim() : undefined,
									});
									if (ok) {
										setEntryAmount("");
										setEntryDesc("");
										setReferenceNumber("");
										setSelectedBankId("");
									}
								}}
								className="w-full h-9 text-xs font-bold cursor-pointer"
							>
								{paymentSource === "Online / Bank" ? "Record Bank Entry" : "Record Entry"}
							</Button>

							{pager("entries")}
							<div className="border-t pt-3 space-y-2 max-h-48 overflow-y-auto print:max-h-none print:overflow-visible">
								{(data?.entries || []).length === 0 ? (
									<p className="text-xs text-muted-foreground text-center py-3">
										No manual expenses or adjustments for {registerDate}.
									</p>
								) : (
									data?.entries.map((e) => (
										<div key={e.id} className="flex items-center justify-between text-xs p-2 rounded-lg bg-muted/30">
											<div className="flex items-center gap-2 min-w-0">
												{e.entryType === "CASH_IN" ? (
													<ArrowDownLeft className="size-3.5 text-emerald-600 shrink-0" />
												) : (
													<ArrowUpRight className="size-3.5 text-rose-600 shrink-0" />
												)}
												<div className="truncate">
													<span className="font-semibold">{e.description}</span>
													<span className="text-[10px] text-muted-foreground ml-2">({e.recordedBy})</span>
												</div>
											</div>
											<div className="flex items-center gap-2 shrink-0">
												<span className={`font-mono font-bold ${e.entryType === "CASH_IN" ? "text-emerald-600" : "text-rose-600"}`}>
													{e.entryType === "CASH_IN" ? "+" : "-"} Rs. {e.amount.toLocaleString()}
												</span>
												{!isClosed && (
													<button
														type="button"
														onClick={() => postAction({ action: "delete_entry", entryId: e.id })}
														className="text-muted-foreground hover:text-rose-600 cursor-pointer"
													>
														<Trash2 className="size-3.5" />
													</button>
												)}
											</div>
										</div>
									))
								)}
							</div>
						</div>

						{/* Close Day-End Register */}
						<div className="rounded-2xl border bg-card p-5 shadow-xs space-y-4">
							<h3 className="font-heading font-bold text-sm flex items-center gap-2">
								<Calculator className="size-4 text-primary" />
								Day-End Closing &amp; Cash Count
							</h3>

							<div className="rounded-xl bg-muted/30 border p-3.5 space-y-2 text-xs">
								<div className="flex justify-between">
									<span className="text-muted-foreground">Expected Drawer Cash:</span>
									<span className="font-mono font-bold">Rs. {summary.expectedClosingCash.toLocaleString()}</span>
								</div>
								<div className="flex justify-between items-center gap-3">
									<span className="text-muted-foreground">Actual Counted Cash (Rs.):</span>
									<Input
										type="number"
										step="any"
										min="0"
										disabled={isClosed}
										value={countedInput}
										onChange={(e) => setCountedInput(e.target.value)}
										className="h-8 w-36 text-right font-mono font-bold text-xs bg-background"
									/>
								</div>
								<div className="flex justify-between border-t pt-2">
									<span className="font-semibold">Difference (Over / Short):</span>
									<span
										className={`font-mono font-bold ${
											liveDiff === 0 ? "text-emerald-600" : liveDiff > 0 ? "text-blue-600" : "text-rose-600"
										}`}
									>
										{countedInput ? (liveDiff >= 0 ? "+" : "") + "Rs. " + liveDiff.toLocaleString() : "Enter count"}
									</span>
								</div>
							</div>

							<Input
								disabled={isClosed}
								value={closeNotes}
								onChange={(e) => setCloseNotes(e.target.value)}
								placeholder="Closing notes (optional)..."
								className="h-9 text-xs"
							/>

							{isClosed ? (
								<Button
									type="button"
									variant="outline"
									disabled={isSaving}
									onClick={() => postAction({ action: "reopen_register" })}
									className="w-full h-9 text-xs font-bold gap-2 cursor-pointer"
								>
									<Unlock className="size-3.5" />
									Reopen Day-End Register
								</Button>
							) : (
								<Button
									type="button"
									disabled={isSaving || !/^\d+(?:\.\d{1,2})?$/.test(countedInput)}
									onClick={() =>
										postAction({
											action: "close_register",
											openingCash: parseFloat(openingInput) || 0,
											actualCountedCash: parseFloat(countedInput) || 0,
											notes: closeNotes,
										})
									}
									className="w-full h-9 text-xs font-bold gap-2 bg-emerald-600 hover:bg-emerald-700 text-white cursor-pointer"
								>
									<Lock className="size-3.5" />
									Close &amp; Lock Day-End Cash
								</Button>
							)}
						</div>
					</div>

					{/* Today's Online Vendor Payments & Bank Adjustments */}
					{((data?.vendorOnlinePayments || []).length > 0 || (data?.bankAdjustments || []).length > 0) && (
						<div className="grid grid-cols-1 lg:grid-cols-2 gap-5">
							{(data?.vendorOnlinePayments || []).length > 0 && (
								<div className="rounded-2xl border bg-card shadow-xs overflow-hidden">
									<div className="px-4 py-3 border-b bg-sky-500/10 flex items-center justify-between">
										<h3 className="font-heading font-bold text-xs text-sky-900 dark:text-sky-200">
											Online / Bank Vendor Payments Today (Not in Drawer)
										</h3>
										<span className="font-mono font-bold text-xs text-sky-700 dark:text-sky-300">
											Rs. {(summary.vendorOnlinePaid || 0).toLocaleString()}
										</span>
									</div>
									<div className="divide-y max-h-56 overflow-y-auto print:max-h-none print:overflow-visible">
										{pager("online")}
										{data?.vendorOnlinePayments?.map((v) => (
											<div key={v.id} className="px-4 py-2.5 flex items-center justify-between text-xs gap-2">
												<div className="min-w-0">
													<div className="font-semibold truncate">{v.vendorName || v.description}</div>
													<div className="text-[10px] text-muted-foreground truncate">
														{v.paymentMode}{v.referenceNumber ? ` • Ref: ${v.referenceNumber}` : ""}
													</div>
												</div>
												<span className="font-mono font-bold text-sky-700 dark:text-sky-300 shrink-0">
													Rs. {v.amount.toLocaleString()}
												</span>
											</div>
										))}
									</div>
								</div>
							)}

							{(data?.bankAdjustments || []).length > 0 && (
								<div className="rounded-2xl border bg-card shadow-xs overflow-hidden">
									<div className="px-4 py-3 border-b bg-muted/30 flex items-center justify-between">
										<h3 className="font-heading font-bold text-xs text-foreground">
											Bank Expenses / Adjustments Today (Not in Drawer)
										</h3>
										<span className="font-mono font-bold text-xs text-rose-600">
											-Rs. {(summary.bankExpenses || 0).toLocaleString()}
										</span>
									</div>
									<div className="divide-y max-h-56 overflow-y-auto print:max-h-none print:overflow-visible">
										{pager("bank")}
										{data?.bankAdjustments?.map((b) => (
											<div key={b.id} className="px-4 py-2.5 flex items-center justify-between text-xs gap-2">
												<div className="min-w-0">
													<div className="font-semibold truncate">{b.description}</div>
													<div className="text-[10px] text-muted-foreground truncate">
														{b.bankLabel} • {b.recordedBy}
													</div>
												</div>
												<span className={`font-mono font-bold shrink-0 ${b.inflowAmount > 0 ? "text-emerald-600" : "text-rose-600"}`}>
													{b.inflowAmount > 0
														? `+Rs. ${b.inflowAmount.toLocaleString()}`
														: `-Rs. ${b.outflowAmount.toLocaleString()}`}
												</span>
											</div>
										))}
									</div>
								</div>
							)}
						</div>
					)}

					<FinancialHistory key={registerDate} date={registerDate} download={(report, id) => {
						generateCashRegisterPdf(report, BRANCH_DISPLAY_NAME, id).catch(() => setNotice({ type: "error", text: "Could not generate closing PDF." }));
					}} />
					<div className="rounded-2xl border bg-card shadow-xs overflow-hidden">
						<div className="px-5 py-3.5 border-b bg-muted/20">
							<h3 className="font-heading font-bold text-sm">Recent Daily Cash Register History</h3>
						</div>
						<div className="overflow-x-auto">
							<table className="w-full text-xs text-left">
								<thead className="bg-muted/40 text-muted-foreground font-semibold border-b">
									<tr>
										<th className="py-2.5 px-4">Date</th>
										<th className="py-2.5 px-3">Branch</th>
										<th className="py-2.5 px-3 text-right">Opening Cash</th>
										<th className="py-2.5 px-3 text-right">Expected</th>
										<th className="py-2.5 px-3 text-right">Actual Counted</th>
										<th className="py-2.5 px-3 text-center">Status</th>
										<th className="py-2.5 px-3 text-right">PDF</th>
									</tr>
								</thead>
								<tbody className="divide-y">
									{(data?.recentSessions || []).length === 0 ? (
										<tr>
											<td colSpan={7} className="py-8 text-center text-muted-foreground">
												No cash register sessions saved yet. Set Opening Cash above to start.
											</td>
										</tr>
									) : (
										data?.recentSessions.map((s) => (
											<tr key={s.id} className="hover:bg-muted/20">
												<td className="py-2.5 px-4 font-mono font-bold">{s.registerDate}</td>
												<td className="py-2.5 px-3">{s.branchName}</td>
												<td className="py-2.5 px-3 text-right font-mono">
													Rs. {s.openingCash.toLocaleString()}
												</td>
												<td className="py-2.5 px-3 text-right font-mono">
													Rs. {s.expectedClosingCash.toLocaleString()}
												</td>
												<td className="py-2.5 px-3 text-right font-mono font-bold">
													{s.actualCountedCash !== null ? `Rs. ${s.actualCountedCash.toLocaleString()}` : "-"}
												</td>
												<td className="py-2.5 px-3 text-center">
													<Badge variant={s.status === "Closed" ? "secondary" : "outline"} className="text-[10px]">
														{s.status}
													</Badge>
												</td>
												<td className="py-2.5 px-3 text-right">
													<Button
														type="button"
														variant="outline"
														size="xs"
														disabled={downloadingPdfKey === s.id}
														onClick={() =>
															handleDownloadHistoryPdf(
																s.branchId,
																s.branchName,
																s.registerDate,
																s.id
															)
														}
														className="h-7 px-2.5 text-[11px] gap-1 cursor-pointer"
														title={`Download PDF for ${s.registerDate}`}
													>
														{downloadingPdfKey === s.id ? (
															<Loader2 className="size-3 animate-spin" />
														) : (
															<FileDown className="size-3 text-primary" />
														)}
														PDF
													</Button>
												</td>
											</tr>
										))
									)}
								</tbody>
							</table>
							{pager("sessions")}
						</div>
					</div>
				</>
			)}
		</div>
	);
}
