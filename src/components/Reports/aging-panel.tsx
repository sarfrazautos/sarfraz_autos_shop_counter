import type { ReactNode } from "react";
import { Search, Wallet, CalendarDays, Clock3, CircleAlert } from "lucide-react";
import { Card } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Table, TableHeader, TableHead, TableRow, TableCell, TableBody, TableFooter } from "@/components/ui/table";
import { Pagination, PaginationContent, PaginationItem, PaginationLink, PaginationNext, PaginationPrevious, PaginationEllipsis } from "@/components/ui/pagination";

const filters = ["All", "7+", "15+", "22+", "28+"] as const;
type Age = typeof filters[number];
const periods = ["0–7 days", "8–15 days", "16–22 days", "23–28 days", "Over 28 days"];
const money = new Intl.NumberFormat("en-PK", { minimumFractionDigits: 2, maximumFractionDigits: 2 });
const overdue = "font-semibold text-rose-700 dark:text-rose-400";

type Account = {
	id: string;
	name: string;
	contact: string;
	route?: string;
	collector?: string;
	lastPaymentDate: string;
	totalBalance: number;
	bucket0To7: number;
	bucket8To15: number;
	bucket16To22: number;
	bucket23To28: number;
	bucketAbove28: number;
	actions: ReactNode;
};

type Props = {
	vendor?: boolean;
	rows: Account[];
	total: number;
	amounts: [number, number, number, number, number];
	count: number;
	page: number;
	pageSize: number;
	pages: number;
	onPage: (page: number) => void;
	age: Age;
	onAge: (age: Age) => void;
	search: string;
	onSearch: (text: string) => void;
	loading: boolean;
	error: boolean;
};

export function AgingPanel({ vendor, rows, total, amounts, count, page, pageSize, pages, onPage,
	age, onAge, search, onSearch, loading, error }: Props) {
	const noun = vendor ? "vendors" : "customers";
	const start = (page - 1) * pageSize;
	const cards = [
		{ label: vendor ? "Total payable" : "Total receivable", value: total, icon: Wallet, color: "bg-slate-100 text-slate-700 dark:bg-slate-800 dark:text-slate-200", note: count.toLocaleString() + " " + (count === 1 ? noun.slice(0,-1) : noun) },
		{ label: "0–7 days", value: amounts[0], icon: CalendarDays, color: "bg-emerald-500/10 text-emerald-700 dark:text-emerald-400", note: "Current week" },
		{ label: "8–28 days", value: amounts[1]+amounts[2]+amounts[3], icon: Clock3, color: "bg-amber-500/10 text-amber-700 dark:text-amber-400", note: "Follow up" },
		{ label: "Over 28 days", value: amounts[4], icon: CircleAlert, color: "bg-rose-500/10 text-rose-700 dark:text-rose-400", note: "Oldest balances" },
	];
	const pageNumbers = Array.from({ length: pages }, (_, i) => i+1)
		.filter(n => pages <= 7 || n === 1 || n === pages || Math.abs(n-page) <= 1);

	return <>
		<div className="grid grid-cols-1 gap-3 @min-[420px]:grid-cols-2 @min-[920px]:grid-cols-4 print:grid-cols-4">
			{cards.map(({ label, value, icon: Icon, color, note }) => (
				<Card key={label} className="@container gap-2 px-4 shadow-xs">
					<div className="flex items-center justify-between gap-1 text-sm font-medium">
						{label}<span className={"rounded-lg p-2 " + color}><Icon className="size-4" /></span>
					</div>
					<div className="whitespace-nowrap font-semibold tabular-nums tracking-tight text-[clamp(0.875rem,8cqw,1.625rem)]">
						{loading || error ? "—" : <><span className="mr-1 text-[0.72em] text-muted-foreground">Rs.</span>{money.format(value)}</>}
					</div>
					<div className="flex justify-between text-xs text-muted-foreground">
						<span>{loading || error ? "—" : note}</span>
						{total > 0 && label !== cards[0].label && <span>{(100 * value / total).toFixed(1)}%</span>}
					</div>
				</Card>
			))}
		</div>

		<Card className="gap-0 py-0 shadow-xs">
			<div className="flex flex-wrap items-center justify-between gap-3 border-b p-4 print:hidden">
				<div role="group" aria-label="Balance age" className="flex flex-wrap gap-1 rounded-lg bg-muted p-1">
					{filters.map(f => <Button key={f} size="sm" variant={age === f ? "outline" : "ghost"}
						aria-pressed={age === f} className={age === f ? "bg-background shadow-xs" : "text-muted-foreground"}
						onClick={() => { onAge(f); onPage(1); }}>
						{f === "All" ? "All ages" : "Over " + f.slice(0,-1) + "d"}
					</Button>)}
				</div>
				<div className="relative w-full @min-[800px]:w-72">
					<Search className="absolute top-1/2 left-3 size-4 -translate-y-1/2 text-muted-foreground" />
					<Input className="pl-9" type="search" aria-label={"Search " + noun} value={search}
						placeholder={vendor ? "Search vendor, city or phone" : "Search customer, city or route"}
						onChange={e => { onSearch(e.target.value); onPage(1); }} />
				</div>
			</div>
			{error || loading || !rows.length ? (
				<p role="status" className="py-14 text-center text-sm text-muted-foreground">
					{error ? "Could not load the report. Please refresh." : loading ? "Loading balances…" : "No matching accounts."}
				</p>
			) : <>
				<div className="flex items-center justify-between px-4 py-3 text-xs text-muted-foreground">
					<span>{start+1}–{start+rows.length} of {count} {noun}</span>
					<span>All amounts in PKR</span>
				</div>
				<Table className="text-[13px] tabular-nums [&_td]:tabular-nums @max-[900px]:block print:table print:text-[9px]">
					<TableHeader className="bg-muted/60 @max-[900px]:hidden print:table-header-group">
						<TableRow className="text-xs">
							<TableHead className="pl-4">{vendor ? "Vendor" : "Customer"}</TableHead>
							<TableHead>{vendor ? "Last payment" : "Route / Collector"}</TableHead>
							<TableHead className="text-right font-semibold">Balance</TableHead>
							{periods.map(p => <TableHead key={p} className="text-right">{p}</TableHead>)}
							<TableHead className="pr-4 text-center print:hidden">Actions</TableHead>
						</TableRow>
					</TableHeader>
					<TableBody className="@max-[900px]:block print:table-row-group">
						{rows.map(row => (
							<TableRow key={row.id} className="@max-[900px]:grid @max-[900px]:grid-cols-2 @max-[900px]:p-2 print:table-row">
								<TableCell className="max-w-60 whitespace-normal [overflow-wrap:anywhere] py-3 pl-4 @max-[900px]:pl-2">
									<div className="font-semibold break-words">{row.name}</div>
									<div className="mt-1 text-xs text-muted-foreground break-words">{row.contact}</div>
								</TableCell>
								<TableCell className="max-w-44 whitespace-normal [overflow-wrap:anywhere] @max-[900px]:text-right">
									{vendor ? <><span className="block text-xs text-muted-foreground @min-[900px]:hidden print:hidden">Last payment</span>{row.lastPaymentDate}</> :
										<><div className="font-medium">{row.route}</div>
										<div className="text-xs text-muted-foreground">{row.collector}</div>
										<div className="text-xs text-muted-foreground">Last paid {row.lastPaymentDate}</div></>}
								</TableCell>
								<Amounts balance={row.totalBalance} values={[row.bucket0To7,row.bucket8To15,row.bucket16To22,row.bucket23To28,row.bucketAbove28]} />
								<TableCell className="pr-4 @max-[900px]:col-span-2 print:hidden"><div className="flex justify-center">{row.actions}</div></TableCell>
							</TableRow>
						))}
					</TableBody>
					<TableFooter className="bg-muted/60 font-semibold @max-[900px]:block print:table-footer-group">
						<TableRow className="@max-[900px]:grid @max-[900px]:grid-cols-2 @max-[900px]:p-2 print:table-row">
							<TableCell colSpan={2} className="pl-4 @max-[900px]:col-span-2">Total across all pages</TableCell>
							<Amounts balance={total} values={amounts} footer />
							<TableCell className="@max-[900px]:hidden print:hidden" />
						</TableRow>
					</TableFooter>
				</Table>
				{pages > 1 && <Pagination className="justify-end overflow-x-auto border-t p-3 print:hidden">
					<PaginationContent>
						<PaginationItem><PaginationPrevious href="#" aria-disabled={page===1}
							className={page===1 ? "pointer-events-none opacity-40" : ""}
							onClick={e => { e.preventDefault(); if(page>1) onPage(page-1); }} /></PaginationItem>
						{pageNumbers.map((n,i) => <PaginationItem key={n} className="hidden items-center sm:flex">
							{n-pageNumbers[i-1]>1 && <PaginationEllipsis />}
							<PaginationLink href="#" isActive={page===n} onClick={e=>{e.preventDefault();onPage(n);}}>{n}</PaginationLink>
						</PaginationItem>)}
						<PaginationItem className="text-xs sm:hidden">{page} / {pages}</PaginationItem>
						<PaginationItem><PaginationNext href="#" aria-disabled={page===pages}
							className={page===pages ? "pointer-events-none opacity-40" : ""}
							onClick={e => { e.preventDefault(); if(page<pages) onPage(page+1); }} /></PaginationItem>
					</PaginationContent>
				</Pagination>}
			</>}
		</Card>
	</>;
}

function Amounts({balance, values, footer}: {balance:number; values:number[]; footer?:boolean}) {
	return <>
		<TableCell className="text-right font-semibold py-3 @max-[900px]:text-left">
			<span className="block text-xs text-muted-foreground @min-[900px]:hidden print:hidden">Balance</span>
			{money.format(balance)}
		</TableCell>
		{values.map((value,i) => (
			<TableCell key={periods[i]} className={"text-right @max-[900px]:odd:text-left " + (i===4 && value>0 ? overdue : "")}>
				<span className="block text-xs text-muted-foreground @min-[900px]:hidden print:hidden">{periods[i]}</span>
				{value || footer ? money.format(value) : <span className="text-muted-foreground/60">—</span>}
			</TableCell>
		))}
	</>;
}
