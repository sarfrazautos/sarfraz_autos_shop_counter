"use client";
import { amountIssue, bankReferenceIssue, reasonIssue } from "@/lib/payment-checks";
import { submitOnce } from "@/lib/api/submit-once";

import React, { useState, useEffect } from "react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Card } from "@/components/ui/card";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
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
		<div className="@container w-full min-w-0 space-y-5 pb-8">
			<header className="flex flex-wrap items-center justify-between gap-3">
				<div className="flex flex-wrap items-center gap-3">
					<div className="grid size-11 place-items-center rounded-xl bg-primary/10 text-primary"><Wallet className="size-6" /></div>
					<h1 className="text-2xl font-semibold tracking-tight">Day-end cash register</h1>
					{data?.session && data.registerDate === registerDate && (
						<Badge variant="secondary" className={isClosed ? "" : "bg-emerald-500/10 text-emerald-700 dark:text-emerald-300"}>
							{isClosed ? <Lock /> : <Unlock />}{isClosed ? "Closed" : "Open"}
						</Badge>
					)}
				</div>
				<div className="flex flex-wrap items-center gap-2">
					<span className="mr-1 text-sm text-muted-foreground">{BRANCH_DISPLAY_NAME}</span>
					<Input type="date" aria-label="Register date" className="h-9 w-40" value={registerDate} onChange={e => setRegisterDate(e.target.value)} />
					<Button variant="outline" disabled={isLoading} onClick={() => void loadRegister()}>
						<RefreshCw className={isLoading ? "animate-spin" : ""} />Refresh
					</Button>
					<Button variant="outline" disabled={!data || isLoading || downloadingPdfKey === "current"} onClick={handleDownloadCurrentPdf}>
						{downloadingPdfKey === "current" ? <Loader2 className="animate-spin" /> : <FileDown />}PDF
					</Button>
					<Button variant="outline" disabled={!data || isLoading} onClick={printDay}><Printer />Print</Button>
				</div>
			</header>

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

			{!data && !isLoading ? null : !data || data.registerDate !== registerDate ? (
				<div className="py-20 text-center text-xs text-muted-foreground">
					<Loader2 className="size-6 animate-spin mx-auto mb-2 text-primary" />
					Loading live cash register...
				</div>
			) : (
				<>
					<Card className="gap-0 py-0">
						<div className="flex flex-wrap items-center justify-between gap-3 border-b px-5 py-4">
							<div>
								<h2 className="text-base font-semibold">Cash drawer</h2>
								{data.suggestedOpeningCash > 0 && <p className="text-xs text-muted-foreground">Previous closing &middot; Rs. {data.suggestedOpeningCash.toLocaleString()}</p>}
							</div>
							{!isClosed && (
								<div className="flex flex-wrap items-center gap-2">
									<label htmlFor="opening" className="text-sm text-muted-foreground">Opening cash (Rs.)</label>
									<Input id="opening" className="h-9 w-36 text-right tabular-nums" type="number" step="any" min="0"
										value={openingInput} onChange={e => setOpeningInput(e.target.value)} />
									<Button variant="outline" disabled={isSaving || isLoading} onClick={() => postAction({
										action: "set_opening", openingCash: parseFloat(openingInput) || 0,
									})}>Save opening</Button>
								</div>
							)}
						</div>
						<div className="grid grid-cols-2 gap-px bg-border @2xl:grid-cols-3 @6xl:grid-cols-6">
							{[
								{ label: "Opening", amount: summary.openingCash, icon: Wallet },
								{ label: "Cash sales", amount: summary.cashSales, icon: ArrowDownLeft, hint: `${data.billCount ?? data.cashOrders.length} bills` },
								{ label: "Recoveries", amount: summary.cashRecoveries, icon: ArrowDownLeft, hint: `${data.recoveryCount ?? data.cashRecoveries.length} receipts` },
								{ label: "Cash deposits", amount: summary.manualCashIn, icon: PlusCircle },
								{ label: "Cash out", amount: summary.vendorCashPaid + (summary.customerCashPayouts || 0) + (summary.saleReturnCashRefunds || 0) + summary.manualExpensesOut, icon: MinusCircle },
								{ label: "Expected cash", amount: summary.expectedClosingCash, icon: Calculator, expected: true },
							].map(({ label, amount, icon: Icon, hint, expected }) => (
								<div key={label} className="min-w-0 bg-card p-4">
									<div className="flex items-center gap-2 text-sm text-muted-foreground">
										<Icon className={expected ? "size-4 text-primary" : "size-4"} />{label}
									</div>
									<p className="mt-1.5 text-lg font-semibold tracking-tight tabular-nums wrap-anywhere">
										<span className="text-sm font-medium text-muted-foreground">Rs. </span>{amount.toLocaleString()}
									</p>
									{hint && <p className="text-xs text-muted-foreground">{hint}</p>}
								</div>
							))}
						</div>
						<div className="flex flex-wrap gap-x-6 gap-y-2 border-t bg-muted/30 px-5 py-3 text-xs text-muted-foreground">
							<span className="font-medium text-foreground">Cash out</span>
							{[
								["Vendors", summary.vendorCashPaid],
								["Customer payouts", summary.customerCashPayouts || 0],
								["Refunds", summary.saleReturnCashRefunds || 0],
								["Expenses & withdrawals", summary.manualExpensesOut],
							].map(([label, amount]) => (
								<span key={label}>{label} <span className="ml-1 font-medium text-foreground tabular-nums">Rs. {amount.toLocaleString()}</span></span>
							))}
						</div>
					</Card>

					<div className="grid gap-5 @4xl:grid-cols-2">
						<Card className="min-w-0 gap-4 p-5">
							<h2 className="flex items-center gap-2 text-base font-semibold">
								<PlusCircle className="size-4 text-primary" />{isClosed ? "Manual entries" : "New entry"}
							</h2>
							{!isClosed && <>
							<div className="grid grid-cols-3 gap-1 rounded-xl bg-muted p-1">
								{(["EXPENSE", "CASH_OUT", "CASH_IN"] as const).map(t => (
									<Button key={t} variant="ghost" aria-pressed={entryType === t} onClick={() => setEntryType(t)}
										className="px-1 text-xs text-muted-foreground aria-pressed:bg-background aria-pressed:text-foreground aria-pressed:shadow-xs sm:text-sm">
										{t === "EXPENSE" ? "Expense" : t === "CASH_OUT" ? "Withdrawal" : "Deposit"}
									</Button>
								))}
							</div>
							<div className="grid gap-3 @2xl:grid-cols-2">
								<label className="grid min-w-0 gap-1.5 font-medium">
									Account
									<Select value={paymentSource} onValueChange={v => { if (v === "Cash" || v === "Online / Bank") setPaymentSource(v) }}>
										<SelectTrigger aria-label="Account" className="h-9! w-full"><SelectValue>{paymentSource === "Cash" ? "Cash drawer" : "Bank account"}</SelectValue></SelectTrigger>
										<SelectContent>
											<SelectItem value="Cash">Cash drawer</SelectItem>
											<SelectItem value="Online / Bank">Bank account</SelectItem>
										</SelectContent>
									</Select>
								</label>
								<label className="grid min-w-0 gap-1.5 font-medium">Amount (Rs.)
									<Input type="number" min="1" step="any" className="h-9" placeholder="0.00" value={entryAmount} onChange={e => setEntryAmount(e.target.value)} />
								</label>
								{paymentSource === "Online / Bank" && <>
									<Select value={selectedBankId || null} onValueChange={id => { setSelectedBankId(id || ""); setReferenceNumber(""); }}>
										<SelectTrigger aria-label="Bank account" className="h-9! w-full min-w-0">
											<SelectValue className="truncate" placeholder="Select bank account">
												{data.bankAccounts?.filter(b => b.id === selectedBankId).map(b => b.bankName + " / " + b.accountNumber).join("") || undefined}
											</SelectValue>
										</SelectTrigger>
										<SelectContent>
											{data.bankAccounts?.map(b => <SelectItem key={b.id} value={b.id}>{b.bankName} / {b.accountNumber}</SelectItem>)}
										</SelectContent>
									</Select>
									<Input className="h-9" aria-label="Bank reference" placeholder="Transaction ID or voucher #" disabled={isSaving} maxLength={100} value={referenceNumber} onChange={e => setReferenceNumber(e.target.value)} />
								</>}
							</div>
							<Input aria-label="Description" className="h-9" placeholder="Description" value={entryDesc} onChange={e => setEntryDesc(e.target.value)} />
							{paymentSource === "Online / Bank" && <p className="text-xs text-muted-foreground">Bank entries leave drawer cash unchanged.</p>}
							{entryIssue && (entryAmount || entryDesc || referenceNumber) && <p role="status" className="text-xs text-destructive">{entryIssue}</p>}
							<Button
								type="button"
								disabled={isSaving || isLoading || !!entryIssue}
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
								className="w-full h-9"
							>
								{paymentSource === "Online / Bank" ? "Record Bank Entry" : "Record Entry"}
							</Button>

							</>}
							{pager("entries")}
							<div className="border-t pt-3 space-y-2 max-h-48 overflow-y-auto print:max-h-none print:overflow-visible">
								{(data?.entries || []).length === 0 ? (
									<p className="text-xs text-muted-foreground text-center py-3">
										No manual entries for this date.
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
												<span className={`tabular-nums font-semibold ${e.entryType === "CASH_IN" ? "text-emerald-600" : "text-rose-600"}`}>
													{e.entryType === "CASH_IN" ? "+" : "-"} Rs. {e.amount.toLocaleString()}
												</span>
												{!isClosed && (
													<button
														type="button"
														aria-label={`Delete entry ${e.description}`} onClick={() => postAction({ action: "delete_entry", entryId: e.id })}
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
						</Card>
						<Card className="min-w-0 gap-4 p-5">
							<h2 className="flex items-center gap-2 text-base font-semibold">
								<Calculator className="size-4 text-primary" />Day-end closing
							</h2>
							<div className="space-y-4 rounded-xl border bg-muted/30 p-4">
								<div className="flex flex-wrap justify-between gap-2">
									<span className="text-muted-foreground">Expected cash</span>
									<span className="font-semibold tabular-nums">Rs. {summary.expectedClosingCash.toLocaleString()}</span>
								</div>
								<div className="flex flex-wrap items-center justify-between gap-2">
									<label htmlFor="counted">Counted cash (Rs.)</label>
									<Input
										type="number"
										step="any"
										min="0"
										disabled={isClosed}
										id="counted" placeholder="0.00" value={countedInput}
										onChange={(e) => setCountedInput(e.target.value)}
										className="h-9 w-40 text-right font-semibold tabular-nums bg-background"
									/>
								</div>
								<div className="flex justify-between border-t pt-2">
									<span className="font-semibold">{!countedInput || !liveDiff ? "Difference" : liveDiff > 0 ? "Cash over" : "Cash short"}</span>
									<span
										className={`tabular-nums font-semibold ${
											!countedInput ? "text-muted-foreground" : liveDiff === 0 ? "text-emerald-700 dark:text-emerald-400" : "text-destructive"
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
								aria-label="Closing notes" placeholder="Closing notes (optional)"
								className="h-9"
							/>

							{isClosed ? (
								<Button
									type="button"
									variant="outline"
									disabled={isSaving}
									onClick={() => postAction({ action: "reopen_register" })}
									className="w-full h-9"
								>
									<Unlock className="size-3.5" />
									Reopen register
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
									className="w-full h-9"
								>
									<Lock className="size-3.5" />
									Close and lock register
								</Button>
							)}
						</Card>
					</div>

					{!!data.bankAccounts?.length && (
						<Card className="gap-0 py-0">
							<div className="flex flex-wrap items-center justify-between gap-2 border-b px-5 py-4">
								<h2 className="flex items-center gap-2 text-base font-semibold"><Landmark className="size-4 text-primary" />Bank balances</h2>
								<span className="font-semibold tabular-nums">Total &middot; Rs. {(summary.totalBankBalance || 0).toLocaleString()}</span>
							</div>
							<div className="grid gap-px bg-border @xl:grid-cols-2 @5xl:grid-cols-4">
								{data.bankAccounts.map(b => (
									<div key={b.id} className="min-w-0 bg-card px-5 py-4 wrap-anywhere">
										<p className="font-medium">{b.bankName}</p>
										<p className="mt-1 text-xs text-muted-foreground">{b.accountTitle} &middot; {b.accountNumber}</p>
										<p className="mt-2 text-lg font-semibold tabular-nums">Rs. {b.currentBalance.toLocaleString()}</p>
									</div>
								))}
							</div>
						</Card>
					)}
					{((data?.vendorOnlinePayments || []).length > 0 || (data?.bankAdjustments || []).length > 0) && (
						<div className="grid grid-cols-1 lg:grid-cols-2 gap-5">
							{(data?.vendorOnlinePayments || []).length > 0 && (
								<div className="rounded-2xl border bg-card shadow-xs overflow-hidden">
									<div className="px-4 py-3 border-b bg-muted/30 flex items-center justify-between">
										<h3 className="font-semibold text-sm text-foreground">
											Bank payments to vendors
										</h3>
										<span className="tabular-nums font-semibold text-xs text-foreground">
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
												<span className="tabular-nums font-semibold text-foreground shrink-0">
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
										<h3 className="font-semibold text-sm text-foreground">
											Bank expenses and adjustments
										</h3>
										<span className="tabular-nums font-semibold text-xs text-rose-600">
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
												<span className={`tabular-nums font-semibold shrink-0 ${b.inflowAmount > 0 ? "text-emerald-600" : "text-rose-600"}`}>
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
							<h3 className="text-base font-semibold">Recent registers</h3>
						</div>
						<div className="overflow-x-auto">
							<table className="w-full text-sm text-left whitespace-nowrap">
								<thead className="bg-muted/40 text-muted-foreground text-xs border-b [&_th]:font-medium">
									<tr>
										<th className="py-2.5 px-4">Date</th>
										<th className="py-2.5 px-3">Branch</th>
										<th className="py-2.5 px-3 text-right">Opening Cash</th>
										<th className="py-2.5 px-3 text-right">Expected</th>
										<th className="py-2.5 px-3 text-right">Counted</th>
										<th className="py-2.5 px-3 text-center">Status</th>
										<th className="py-2.5 px-3 text-right">PDF</th>
									</tr>
								</thead>
								<tbody className="divide-y">
									{(data?.recentSessions || []).length === 0 ? (
										<tr>
											<td colSpan={7} className="py-8 text-center text-muted-foreground">
												No saved registers yet.
											</td>
										</tr>
									) : (
										data?.recentSessions.map((s) => (
											<tr key={s.id} className="hover:bg-muted/20">
												<td className="py-2.5 px-4 tabular-nums font-semibold">{s.registerDate}</td>
												<td className="py-2.5 px-3">{s.branchName}</td>
												<td className="py-2.5 px-3 text-right tabular-nums">
													Rs. {s.openingCash.toLocaleString()}
												</td>
												<td className="py-2.5 px-3 text-right tabular-nums">
													Rs. {s.expectedClosingCash.toLocaleString()}
												</td>
												<td className="py-2.5 px-3 text-right tabular-nums font-semibold">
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
