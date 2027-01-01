"use client";


import { useEffect, useState } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import Link from "next/link";
import { AlertTriangle, ArrowUpRight, Printer, RefreshCw, Search } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { Card } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Skeleton } from "@/components/ui/skeleton";
import { Tabs, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";

const money = new Intl.NumberFormat("en-PK", { minimumFractionDigits: 2, maximumFractionDigits: 2 });
const timestamp = new Intl.DateTimeFormat("en-GB", {
	timeZone: "Asia/Karachi", day: "numeric", month: "short", year: "numeric", hour: "2-digit", minute: "2-digit",
});

interface BalanceSheetData {
	summary: {
		totalStockUnits: number;
		totalStockCostValue: number;
		totalStockWholesaleValue: number;
		negativeStockItemsCount: number;
		negativeStockUnits: number;
		customerAdvances: number;
		vendorAdvances: number;
		totalVendorPayable: number;
		activeVendorsWithPayable: number;
		totalVendorsCount: number;
		totalCustomerReceivable: number;
		totalCourierReceivable?: number;
		totalCashInHand?: number;
		totalBankBalance?: number;
		activeCustomersWithReceivable: number;
		totalCustomersCount: number;
		totalAssets: number;
		netPosition: number;
	};
}

type Group = "customers" | "vendors";
type Account = {
	id: string; name: string; city: string; phone: string;
	currentBalance: number; openingBalance: number;
	route?: string; salesman?: string;
};
type AccountPage = { accounts: Account[]; total: number; pageSize: number };
type PrintRows = Record<Group, Account[]>;

async function getPage(group: Group, page: number, search = "", signal?: AbortSignal): Promise<AccountPage> {
	const params = new URLSearchParams({group, page: String(page), search});
	const res = await fetch("/api/reports/balance-sheet?" + params, {signal});
	if (!res.ok) throw Error("Failed to load accounts");
	return res.json();
}

async function printGroup(group: Group) {
	const first = await getPage(group, 1);
	const rows = first.accounts;
	for (let page = 2; page <= Math.ceil(first.total / first.pageSize); page++) {
		rows.push(...(await getPage(group, page)).accounts);
	}
	if (rows.length !== first.total || new Set(rows.map(r=>r.id)).size !== first.total) throw Error("Accounts changed");
	return rows;
}

export function BalanceSheetView() {
	const client = useQueryClient();
	const [printing,setPrinting] = useState(false);
	const [printError,setPrintError] = useState(false);
	const [printRows,setPrintRows] = useState<PrintRows | null>(null);
	useEffect(() => {
		if (!printRows) return;
		window.print();
		setPrintRows(null);
		setPrinting(false);
	}, [printRows]);

	async function printAll() {
		setPrinting(true);
		setPrintError(false);
		try {
			const [customers,vendors] = await Promise.all([printGroup("customers"), printGroup("vendors")]);
			setPrintRows({customers,vendors});
		} catch {
			setPrintError(true);
			setPrinting(false);
		}
	}
	const { data, isLoading, isError, isFetching, dataUpdatedAt } = useQuery<{ success: boolean; data: BalanceSheetData }>({
		queryKey: ["reports", "balance-sheet"],
		queryFn: async () => {
			const res = await fetch("/api/reports/balance-sheet");
			if (!res.ok) throw new Error("Failed to load balance sheet");
			return res.json();
		},
		staleTime: 1000 * 60 * 2,
	});

	const report = data?.data;
	const s = report?.summary;

	return (
		<main className="@container w-full min-w-0 space-y-5 pb-8">
			<header className="flex flex-wrap items-center justify-between gap-3">
				<div>
					<h1 className="text-2xl font-semibold tracking-tight">Business balance sheet</h1>
					<p className="mt-1 text-xs text-muted-foreground">
						All amounts in PKR{dataUpdatedAt > 0 && " · Updated " + timestamp.format(dataUpdatedAt) + " PKT"}
					</p>
				</div>
				<div className="flex gap-2 print:hidden">
					<Button variant="outline" size="sm" disabled={isFetching} onClick={() => client.invalidateQueries({queryKey:["reports","balance-sheet"]})}>
						<RefreshCw className={isFetching ? "animate-spin" : ""} />Refresh
					</Button>
					<Button variant="outline" size="sm" disabled={!s || printing} onClick={printAll}><Printer />{printing ? "Preparing…" : "Print all"}</Button>
				</div>
			</header>
			{printError && <p role="alert">Could not prepare all accounts. Refresh and try again.</p>}
			{isError && <p role="alert" className="rounded-lg border p-4 text-sm text-destructive">
				{s ? "Refresh failed. Showing the last available balances." : "Could not load balances. Please try Refresh."}
			</p>}
			{isLoading && <div role="status" aria-label="Loading balances" className="space-y-5">
				<Skeleton className="h-28 w-full" /><Skeleton className="h-64 w-full" /><Skeleton className="h-56 w-full" />
			</div>}
			{s && report && <>
				<Overview summary={s} />
				{s.negativeStockItemsCount > 0 && (
					<div className="flex flex-wrap items-center gap-3 rounded-xl border border-amber-500/30 bg-amber-500/5 px-4 py-3 text-sm">
						<AlertTriangle className="size-4 text-amber-700 dark:text-amber-400" />
						<p className="min-w-0 flex-1 basis-60">
							<strong>Negative stock</strong> · {s.negativeStockItemsCount} products, {s.negativeStockUnits.toLocaleString()} units sold before purchase entry.
						</p>
						<Button size="sm" variant="outline" className="print:hidden" nativeButton={false}
							render={<Link href="/dashboard/purchases/new" />}>New purchase bill<ArrowUpRight /></Button>
					</div>
				)}
				<Accounts report={report} printRows={printRows} />
			</>}
		</main>
	);
}

function Overview({summary: s}: {summary: BalanceSheetData["summary"]}) {
	const liabilities = s.totalVendorPayable + s.customerAdvances;
	const metrics = [
		["Total assets", s.totalAssets],
		["Total liabilities", liabilities],
		["Net business position", s.netPosition],
	] as const;
	return <>
		<Card className="gap-0 py-0 shadow-xs">
			<dl className="grid divide-y @min-[720px]:grid-cols-3 @min-[720px]:divide-x @min-[720px]:divide-y-0">
				{metrics.map(([label,value]) => (
					<div key={label} className="@container px-5 py-4 last:bg-muted/40">
						<dt className="text-sm font-medium text-muted-foreground">{label}</dt>
						<dd className={"mt-1 text-[clamp(1rem,8cqw,1.75rem)] font-semibold tracking-tight tabular-nums " +
							(value < 0 ? "text-destructive" : "")}>{money.format(value)}</dd>
					</div>
				))}
			</dl>
		</Card>
		<div className="grid gap-4 @min-[780px]:grid-cols-2">
			<Card className="gap-3 px-5 shadow-xs">
				<h2 className="font-semibold">Assets</h2>
				<dl className="divide-y">
					<Amount label="Stock at cost" value={s.totalStockCostValue} />
					<Amount label="Customer receivables" value={s.totalCustomerReceivable} />
					<Amount label="Courier receivables" value={s.totalCourierReceivable} />
					<Amount label="Advances paid to vendors" value={s.vendorAdvances} />
					<Amount label="Cash in hand" value={s.totalCashInHand} />
					<Amount label="Bank balances" value={s.totalBankBalance} />
				</dl>
			</Card>
			<Card className="gap-3 px-5 shadow-xs">
				<h2 className="font-semibold">Liabilities</h2>
				<dl className="divide-y">
					<Amount label="Vendor payables" value={s.totalVendorPayable} />
					<Amount label="Advances from customers" value={s.customerAdvances} />
				</dl>
				<div className="mt-auto rounded-lg bg-muted/40 px-4 py-3">
					<h3 className="mb-1 font-medium">Stock valuation</h3>
					<dl>
						<Amount label="Units in stock" text={s.totalStockUnits.toLocaleString()} />
						<Amount label="Wholesale value" value={s.totalStockWholesaleValue} />
					</dl>
					<p className="text-xs text-muted-foreground">Only the cost of stock is included in assets.</p>
				</div>
			</Card>
		</div>
	</>;
}

function Amount({label,value,text}: {label: string; value?: number; text?: string}) {
	return <div className="flex flex-wrap items-baseline justify-between gap-x-3 gap-y-1 py-2">
		<dt className="text-muted-foreground">{label}</dt>
		<dd className="ml-auto font-medium tabular-nums">{text ?? (value == null ? "—" : money.format(value))}</dd>
	</div>;
}

function Accounts({report, printRows}: {report: BalanceSheetData; printRows: PrintRows | null}) {
	const [view,setView] = useState<Group>("customers");
	const [query,setQuery] = useState("");
	const [term,setTerm] = useState("");
	const [page,setPage] = useState(1);
	const s = report.summary;
	useEffect(() => {
		if (term === query.trim()) return;
		const timer = setTimeout(() => { setTerm(query.trim()); setPage(1); }, 350);
		return () => clearTimeout(timer);
	}, [query,term]);
	const list = useQuery({
		queryKey: ["reports","balance-sheet",view,page,term],
		queryFn: ({signal}) => getPage(view,page,term,signal),
		staleTime: 120000,
	});
	const count = list.data?.total ?? 0;
	const size = list.data?.pageSize ?? 25;
	const pages = Math.ceil(count/size);
	const pending = list.isLoading || term !== query.trim();
	useEffect(() => {
		if (list.data && page > 1 && !list.data.accounts.length) setPage(1);
	}, [list.data,page]);
	return <Card className="gap-0 py-0 shadow-xs">
		<div className="flex flex-wrap items-center justify-between gap-3 border-b p-4 print:hidden">
			<Tabs value={view} onValueChange={v => { setView(v === "vendors" ? "vendors" : "customers"); setPage(1); setTerm(""); setQuery(""); }}>
				<TabsList aria-label="Account type">
					<TabsTrigger value="customers">Customers</TabsTrigger>
					<TabsTrigger value="vendors">Vendors</TabsTrigger>
				</TabsList>
			</Tabs>
			<div className="relative w-full @min-[600px]:w-72">
				<Search className="absolute left-3 top-1/2 size-4 -translate-y-1/2 text-muted-foreground" />
				<Input type="search" maxLength={120} aria-label="Search accounts" placeholder="Search name, city or phone" className="pl-9"
					value={query} onChange={e => setQuery(e.target.value)} />
			</div>
		</div>
		{(["customers","vendors"] as const).map(group => {
			const customers = group === "customers";
			const due = customers ? s.activeCustomersWithReceivable : s.activeVendorsWithPayable;
			if (!printRows && group !== view) return null;
			const rows = printRows?.[group] ?? list.data?.accounts ?? [];
			const total = customers ? s.totalCustomersCount : s.totalVendorsCount;
			return <section key={group} className={group === view ? "" : "hidden print:block"}>
				<div className="flex flex-wrap items-center justify-between gap-2 px-4 py-3">
					<div>
						<h2 className="font-semibold">{customers ? "Customer receivables" : "Vendor payables"}</h2>
						<p className="text-xs text-muted-foreground">
							{due} of {total} accounts with dues
							{term && !pending && !list.isError && <span className="print:hidden"> · {count} matches</span>}
						</p>
					</div>
					<Button size="sm" variant="outline" nativeButton={false} className="print:hidden"
						render={<Link href={customers ? "/dashboard/ledger" : "/dashboard/vendors"} />}>
						{customers ? "Open ledger" : "Manage vendors"}<ArrowUpRight />
					</Button>
				</div>
				<Table className="border-t text-sm tabular-nums @max-[680px]:block print:table">
					<TableHeader className="bg-muted/50 @max-[680px]:hidden print:table-header-group">
						<TableRow>
							<TableHead className="pl-4">{customers ? "Customer" : "Vendor"}</TableHead>
							{customers && <TableHead>Collector</TableHead>}
							<TableHead className="text-right">Opening balance</TableHead>
							<TableHead className="text-right">Current balance</TableHead>
							<TableHead className="pr-4 text-right">Status</TableHead>
						</TableRow>
					</TableHeader>
					<TableBody className="@max-[680px]:block print:table-row-group">
						{(!pending || printRows) && rows.map(row => <TableRow key={row.id}
							className="@max-[680px]:grid @max-[680px]:grid-cols-2 @max-[680px]:p-2 print:table-row">
							<TableCell className="col-span-full whitespace-normal py-3 pl-4 [overflow-wrap:anywhere] @max-[680px]:pl-2">
								<div className="font-semibold">{row.name}</div>
								<div className="mt-1 text-xs text-muted-foreground">
									{["route" in row ? row.route : null,row.city,row.phone].filter(v=>v && v!=="--").join(" · ")}
								</div>
							</TableCell>
							{"salesman" in row && <TableCell className="col-span-full whitespace-normal [overflow-wrap:anywhere]">
								<span className="text-muted-foreground @min-[680px]:hidden print:hidden">Collector · </span>{row.salesman}
							</TableCell>}
							<TableCell className="text-right text-muted-foreground @max-[680px]:text-left">
								<span className="block text-xs @min-[680px]:hidden print:hidden">Opening balance</span>
								{money.format(row.openingBalance)}
							</TableCell>
							<TableCell className="text-right font-semibold">
								<span className="block text-xs font-normal text-muted-foreground @min-[680px]:hidden print:hidden">Current balance</span>
								{money.format(row.currentBalance)}
							</TableCell>
							<TableCell className="col-span-full pr-4 text-right @max-[680px]:text-left">
								<Badge variant={row.currentBalance < 0 ? "secondary" : "outline"}>
									{row.currentBalance < 0 ? "Advance" : row.currentBalance === 0 ? "Settled" : customers ? "Receivable" : "Payable"}
								</Badge>
							</TableCell>
						</TableRow>)}
					</TableBody>
				</Table>
				{!printRows && (list.isError ? <p role="alert" className="p-5 text-center">Unable to load accounts. Use Refresh to try again.</p>
					: pending ? <Skeleton className="m-4 h-16" />
					: !count ? <p className="p-8 text-center text-muted-foreground">No matching accounts.</p>
					: <footer className="flex flex-wrap items-center justify-between gap-3 border-t px-4 py-3 text-xs text-muted-foreground print:hidden">
						<span>{(page-1)*size+1}–{Math.min(page*size,count)} of {count} {group}</span>
						<div className="flex items-center gap-3">
							<Button size="sm" variant="outline" disabled={page<=1} onClick={()=>setPage(page-1)}>Previous</Button>
							<span>{page} / {pages}</span>
							<Button size="sm" variant="outline" disabled={page>=pages} onClick={()=>setPage(page+1)}>Next</Button>
						</div>
					</footer>)}
			</section>;
		})}
	</Card>;
}
