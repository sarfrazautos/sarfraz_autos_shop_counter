"use client";

import Link from "next/link";
import { useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { ArrowUpRight, ChartNoAxesCombined, Download, RefreshCw } from "lucide-react";
import { Card, CardContent } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { Input } from "@/components/ui/input";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { getTodayPktDateString } from "@/lib/date-utils";

type Row = {
  code?: string; label: string; bills: number; missing: number; sales: string; refunds: string;
  cost: string | null; fees: string; expenses: string; profit: string | null;
  lines?: {name: string; qty: number; cost: number | null; sales: number}[];
};
const money = (n: number) => n.toLocaleString("en-PK", { maximumFractionDigits: 2 });
const tone = (n: number) => n < 0 ? "text-rose-600" : "text-emerald-600";
const day = (date: string) => new Date(date).toLocaleDateString("en-GB", { day:"numeric",month:"short",year:"numeric",timeZone:"UTC" });
const shift = (date: string, days: number) => new Date(Date.parse(date)+days*86400000).toISOString().slice(0,10);

type Report = {items:Row[];summary:Row;chart:Pick<Row,"label"|"profit">[];pagination:{page:number;totalPages:number;totalCount:number}}
function useProfit<T=Row[]>(params: string, enabled = true) {
  const {data} = useQuery({
    queryKey: ["auth","me"],
    queryFn: async () => (await fetch("/api/auth/me")).json(),
    staleTime: 60000
  });
  const admin = data?.user?.userType === "admin";
  const query = useQuery<T>({
    queryKey: ["profit", data?.user?.email, params],
    enabled: admin && enabled,
    queryFn: async () => {
      const res = await fetch("/api/reports/profit?" + params, {cache:"no-store"});
      if (!res.ok) throw new Error("Could not load profit");
      return res.json();
    },
    retry: false, gcTime: 0, refetchInterval: 60000
  });
  return {...query, admin};
}

export function useBillProfits(invoices: string[]) {
  const params = new URLSearchParams();
  for (const invoice of invoices) params.append("bill",invoice);
  return useProfit(params.toString(),invoices.length > 0);
}

export function ProfitValue({query,invoice}:{query: ReturnType<typeof useBillProfits>;invoice:string}) {
  if (!query.admin) return null;
  const row = query.data?.find(r => r.label === invoice);
  const n = Number(row?.profit);
  return <span className={"print:hidden text-[11px] font-medium " + (row?.profit == null ? "text-muted-foreground" : tone(n))}>
    {query.isLoading ? "Loading profit…" : row?.profit == null ? "Profit unavailable" : "Profit Rs. " + money(n)}
  </span>;
}

export function InvoiceProfit({invoice}:{invoice:string}) {
  const query = useBillProfits([invoice]);
  if (!query.admin) return null;
  const row = query.data?.[0];
  return <details className="print:hidden w-full max-w-[340px] mb-3 rounded-lg border bg-card p-3 text-xs">
    <summary className="cursor-pointer font-medium">Admin · <ProfitValue query={query} invoice={invoice}/></summary>
    {row && <div className="mt-3 space-y-2">
      {row.lines?.map((line,i) => <div key={i} className="flex justify-between gap-3">
        <span>{line.name} × {line.qty}</span>
        <span className="shrink-0">{line.cost && line.cost > 0 ? "Cost " + money(line.cost) : "Cost unknown"}</span>
      </div>)}
      <div className="text-muted-foreground">Line profit before bill discounts and fees</div>
      {row.lines?.map((line,i)=><div className="flex justify-between gap-2" key={i}><span>{line.name}</span><span>{line.cost && line.cost > 0 ? money(line.sales-line.cost) : "Unknown"}</span></div>)}
      <div className="border-t pt-2">Billed Rs. {money(+row.sales)} · Refunds {money(+row.refunds)} · Courier fees {money(+row.fees)}</div>
      <div>Net product cost including free pieces and returns: {row.missing ? "Unknown" : money(Number(row.cost))}</div>
      <p className="text-muted-foreground">After linked returns, before shop expenses. Visible to admin only.</p>
    </div>}
  </details>;
}

export function TodayProfit() {
  const q = useProfit("");
  if (!q.admin) return null;
  const row = q.data?.[0];
  return <Link href="/dashboard/reports/profit" className="print:hidden flex flex-wrap items-center gap-3 rounded-xl border bg-card p-4 shadow-sm hover:bg-muted/40">
    <ChartNoAxesCombined className="size-9 rounded-lg bg-emerald-500/10 text-emerald-600 p-2"/>
    <div className="flex-1 basis-28"><p className="text-sm font-semibold">Today&apos;s profit</p>
    <p className="text-xs text-muted-foreground">{row?.missing ? "Missing product costs" : "After recorded expenses · Admin only"}</p></div>
    <strong className={"tabular-nums "+tone(Number(row?.profit))}>{q.isLoading ? "…" : q.isError || row?.missing ? "Unavailable" : "Rs. "+money(Number(row?.profit ?? 0))}</strong>
    <ArrowUpRight className="size-4"/>
  </Link>;
}

export function ProfitReport() {
  const today = getTodayPktDateString();
  const [from,setFrom] = useState(today);
  const [to,setTo] = useState(today);
  const valid = !!from && !!to && from <= to;
  const [group,setGroup] = useState("daily");
  const [page,setPage] = useState(0);
  const daily = group === "daily";
  const q = useProfit<Report>(new URLSearchParams({from,to,page:String(daily?page+1:1)}).toString(),valid);
  const breakdown = useProfit<Report>(new URLSearchParams({from,to,group,page:String(page+1)}).toString(),valid && !daily);
  if (!q.admin) return null;
  const rows = q.data?.chart ?? [];
  const sum = (key: Exclude<keyof Row,"label"|"lines">) => Number(q.data?.summary?.[key] ?? 0);
  const missing = sum("missing");
  const revenue = sum("sales")-sum("refunds");
  const gross = revenue-sum("cost");
  const net = sum("profit");
  const metrics = [
    ["Net sales", revenue, money(sum("refunds"))+" refunded"],
    ["Gross profit", missing ? null : gross, missing ? "Product costs incomplete" : money(sum("cost"))+" product cost"],
    ["Fees & expenses",sum("fees")+sum("expenses"),money(sum("fees"))+" courier · "+money(sum("expenses"))+" shop" ],
    ["Net profit",missing ? null : net, !missing && revenue>0 ? (100*net/revenue).toFixed(1)+"% net margin" : "After recorded expenses"]
  ] as const;
  const report = daily ? q.data : breakdown.data
  const table = report?.items ?? []
  const current = (report?.pagination.page ?? 1)-1
  const totalPages = report?.pagination.totalPages ?? 0
  async function exportRows() {
    const all:Row[]=[]
    try {
      for(let p=1;p<=totalPages;p++) {
        const res=await fetch("/api/reports/profit?"+new URLSearchParams({from,to,group,page:String(p),export:"1"}),{cache:"no-store"})
        if(!res.ok) throw Error()
        const part:Report=await res.json()
        if(part.pagination.page!==p || part.pagination.totalCount!==report?.pagination.totalCount) throw Error()
        all.push(...part.items)
      }
      if(new Set(all.map(r=>daily?r.label:r.code)).size!==report?.pagination.totalCount) throw Error()
      return all
    } catch { alert("Could not export the complete report. Refresh and retry.") }
  }
  const columns = [daily?"Date":group==="product"?"Product":"Customer","Bills","Net sales","Product cost","Courier fees",...(daily?["Expenses","Net profit"]:["Bill profit"])];
  const values = (r:Row) => [r.label,r.bills,Math.round((+r.sales- +r.refunds)*100)/100,r.missing ? null : Number(r.cost),+r.fees,...(daily?[+r.expenses]:[]),r.profit === null ? null : +r.profit];
  const peak = rows.reduce((max,r)=>Math.max(max,Math.abs(Number(r.profit))),1);
  async function pdf() {
    const table=await exportRows(); if(!table) return
    const {default:PDF} = await import("jspdf");
    const {default:autoTable} = await import("jspdf-autotable");
    const doc = new PDF({orientation:"landscape"});
    doc.setFontSize(16);
    doc.text("Profit & Loss   /   "+group,14,16);
    doc.setFontSize(10);
    doc.text(from+" to "+to+"   |   PKR   |   "+(daily?"Net after recorded expenses":"Before shop expenses"),14,24);
    if (daily) doc.text(missing ? "Period profit unavailable due to missing costs" : "Net profit: Rs. "+money(net),14,31);
    autoTable(doc,{startY:36, head:[columns], body:table.map(r=>values(r).map(v=>v==null?"Unknown":typeof v==="number"?money(v):v))});
    doc.save("Profit-"+group+"-"+from+"-"+to+".pdf");
  }
  async function download() {
    const table=await exportRows(); if(!table) return
    const x = await import("xlsx");
    const book = x.utils.book_new();
    const sheet = x.utils.aoa_to_sheet([columns,...table.map(r=>values(r).map(v=>v??"Unknown"))]);
    sheet["!cols"] = columns.map(()=>({wch:18}));
    x.utils.book_append_sheet(book,sheet,"Profit");
    x.writeFile(book,"Profit-"+group+"-"+from+"-"+to+".xlsx");
  }
  return <div className="space-y-5 pb-10">
    <header className="flex flex-wrap items-center justify-between gap-3">
      <div><div className="flex items-center gap-2"><h1 className="text-2xl font-bold tracking-tight">Profit & Loss</h1><Badge variant="secondary">Admin only</Badge></div>
      <p className="text-sm text-muted-foreground mt-1">Completed sales · Pakistan time · PKR</p></div>
      <div className="flex gap-2 print:hidden">
        <Button variant="outline" size="sm" disabled={!table.length || !valid} onClick={pdf}>PDF</Button>
        <Button size="sm" disabled={!table.length || !valid} onClick={download}><Download/> Excel</Button>
      </div>
    </header>
    <div className="flex flex-wrap items-end gap-2">
      {([["Today",today],["Last 7 days",shift(today,-6)],["This month",today.slice(0,8)+"01"]] as const).map(([label,start])=>
        <Button size="sm" key={label} variant={from===start && to===today?"default":"outline"} onClick={()=>{setPage(0);setFrom(start);setTo(today)}}>{label}</Button>)}
      <label className="text-xs font-medium sm:ml-auto">From<Input type="date" className="mt-1 h-8" value={from} onChange={e=>{setPage(0);setFrom(e.target.value)}}/></label>
      <label className="text-xs font-medium">To<Input type="date" className="mt-1 h-8" value={to} onChange={e=>{setPage(0);setTo(e.target.value)}}/></label>
      <Button size="sm" variant="outline" aria-label="Refresh report" disabled={!valid} onClick={()=>{void q.refetch();if(!daily) void breakdown.refetch()}}><RefreshCw className={q.isFetching?"animate-spin":""}/></Button>
    </div>
    {!valid || q.isLoading || q.isError ? <p role="status">{!valid ? "Choose a valid date range." : q.isLoading ? "Loading profit…" : "Unable to load report. Try refreshing."}</p> : <>
    {missing>0 && <div role="status" className="rounded-lg border border-amber-500/40 bg-amber-500/10 p-3 text-sm">{missing} sales or returns lack reliable costs. Affected days and period profit are unavailable. No current prices were substituted.</div>}
    <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-4">
      {metrics.map(([title,value,note])=><Card key={title} className={"py-4 "+(title==="Net profit"?"border-primary/40 bg-primary/5":"")}>
        <CardContent className="px-4"><p className="text-sm font-medium text-muted-foreground">{title}</p>
        <p className={"my-1 text-2xl font-bold tracking-tight tabular-nums "+(title.includes("profit") && value!==null?tone(value):"")}>{value===null?"Unavailable":money(value)}</p>
        <p className="text-xs text-muted-foreground">{note}</p></CardContent></Card>)}
    </div>
    {rows.length>1 && rows.some(r=>r.profit!==null) && <Card className="gap-3 py-4">
      <CardContent>
        <div className="flex items-center justify-between text-xs text-muted-foreground"><h2 className="font-semibold text-sm text-foreground">Daily profit</h2>PKR · Activity dates</div>
        <div className="mt-2 flex h-28 items-center gap-1 border-b">
          {rows.slice().reverse().map(r=><div key={r.label} className="relative flex-1 h-full group" title={day(r.label)+" · "+(r.profit===null?"Unknown":"Rs. "+money(+r.profit))}>
            <div className="absolute top-1/2 w-full border-t"/>
            {r.profit===null ? <span className="absolute top-1/2 -translate-y-1/2 text-xs text-muted-foreground">?</span> :
            <div className={"absolute w-full max-w-16 rounded-sm inset-x-0 mx-auto "+(+r.profit<0?"top-1/2 bg-rose-500":"bottom-1/2 bg-emerald-500")} style={{height:Math.max(1,Math.abs(+r.profit)/peak*49)+"%"}}/>}
          </div>)}
        </div>
        <div className="mt-2 flex justify-between text-xs text-muted-foreground"><span>{day(rows[rows.length-1].label)}</span><span>{day(rows[0].label)}</span></div>
      </CardContent>
    </Card>}
    <Card className="py-0 gap-0 overflow-hidden">
      <div className="flex flex-wrap items-center gap-1 p-3 border-b">
        {["daily","product","customer"].map(key=><Button key={key} size="sm" variant={group===key?"secondary":"ghost"} onClick={()=>{setGroup(key);setPage(0)}}>{key==="daily"?"Daily":key==="product"?"By product":"By customer"}</Button>)}
        <Badge className="ml-auto" variant="secondary">{sum("bills")} bills</Badge>
      </div>
      {!daily && <p className="text-xs text-muted-foreground px-4 pt-3">Ranked by profit before shop expenses. {group==="product"?"Discounts, delivery and fees are shared by line value.":"Walk-in sales are grouped together."}</p>}
      <Table><TableHeader><TableRow>{columns.map(c=><TableHead key={c} className="text-right first:text-left px-4">{c}</TableHead>)}</TableRow></TableHeader>
      <TableBody>{table.map(r=><TableRow key={r.code??r.label}>{values(r).map((value,i)=>
        <TableCell key={i} className={"px-4 text-right first:text-left tabular-nums "+(i===columns.length-1 && value!==null?"font-semibold "+tone(Number(value)):"")}>{typeof value==="string"?(daily?day(value):value):value===null?"Unknown":money(value)}</TableCell>)}</TableRow>)}
      {!table.length && <TableRow><TableCell colSpan={columns.length} className="text-center p-8 text-muted-foreground">{!daily && breakdown.isLoading?"Loading…":!daily && breakdown.isError?"Could not load breakdown.":"No recorded activity for these dates."}</TableCell></TableRow>}</TableBody></Table>
      {totalPages>1 && <div className="border-t flex items-center gap-2 justify-end p-3 text-xs">
        Page {current+1} of {totalPages}
        <Button size="sm" variant="outline" disabled={!current} onClick={()=>setPage(current-1)}>Previous</Button>
        <Button size="sm" variant="outline" disabled={current+1>=totalPages} onClick={()=>setPage(current+1)}>Next</Button>
      </div>}
    </Card>
    <p className="text-xs leading-relaxed text-muted-foreground">Sales include delivery charges and credit sales after discounts. Free pieces count toward cost. Returns affect the day recorded. Damaged goods do not restore sellable stock. Expenses include shop expenses entered in the register, excluding owner withdrawals. Check individual bills in Orders.</p>
    </>}
  </div>;
}
