"use client";

import { useState } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { Archive, History, ReceiptText, RefreshCw } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Badge } from "@/components/ui/badge";
import { Tabs, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { Dialog, DialogContent, DialogHeader, DialogTitle, DialogDescription } from "@/components/ui/dialog";

type Data = Record<string, unknown>;
type Entry = {
  id: number; record_type: string; record_id: string; action: string; recorded_at: string;
  actor: string; reason: string | null; before_data: Data; after_data: Data | null; canRestore: boolean;
};
const sections = [
  {key:"financial", title:"Financial Corrections", icon:ReceiptText, hint:"Review changes to bills, payments and cash. Financial transactions are view-only."},
  {key:"archive", title:"Archived Records", icon:Archive, hint:"Saved removals and staff deactivations. Only eligible zero-balance contacts and zero-stock products can be restored."},
  {key:"activity", title:"Activity History", icon:History, hint:"All recorded changes and daily closings, newest first."},
];
const dateTime = new Intl.DateTimeFormat("en-GB", {timeZone:"Asia/Karachi", dateStyle:"medium", timeStyle:"short"});
const readable = (key:string) => key.replaceAll("_"," ").replace(/([a-z])([A-Z])/g,"$1 $2").replace(/^./,s=>s.toUpperCase());

function Details({data}:{data:Data}) {
  return <dl className="divide-y text-sm">{Object.entries(data).filter(([,v])=>v!=null && v!=="").map(([key,value])=>
    <div key={key} className="py-2">
      <dt className="text-xs text-muted-foreground">{readable(key)}</dt>
      <dd className="break-words">{typeof value === "object"
        ? <div className="pl-3 border-l"><Details data={value as Data}/></div> : String(value)}</dd>
    </div>)}</dl>;
}

function summary(entry:Entry) {
  const d = entry.action === "Restored" ? entry.after_data! : entry.before_data;
  const amount = d.total_amount ?? d.amount ?? d.net_amount ?? d.openingCash ?? d.current_balance;
  return {
    reference:String(d.invoice_number ?? d.return_number ?? d.voucher_number ?? entry.record_id),
    name:String(d.customer_name ?? d.vendor_name ?? d.name ?? d.title ?? d.bank_name ?? d.email ?? ""),
    amount:amount == null ? "—" : "Rs. "+Number(amount).toLocaleString("en-PK",{maximumFractionDigits:2})
  };
}

export function RecordsHistory() {
  const client = useQueryClient();
  const [tab,setTab] = useState("financial");
  const [page,setPage] = useState(1);
  const [filters,setFilters] = useState({q:"",from:"",to:""});
  const [selected,select] = useState<Entry|null>(null);
  const [reason,setReason] = useState("");
  const [busy,setBusy] = useState(false);
  const [notice,setNotice] = useState("");
  const [failure,setFailure] = useState("");
  const section = sections.find(s=>s.key===tab)!;
  const history = useQuery<{rows:Entry[];more:boolean}>({
    queryKey:["records-history",tab,filters,page],
    queryFn:async ({signal})=>{
      const params = new URLSearchParams({...filters,tab,page:String(page)});
      const res = await fetch("/api/history?"+params,{signal,cache:"no-store"});
      if (!res.ok) throw Error("Unable to load history. Check your dates and access.");
      return res.json();
    },retry:false
  });
  async function restore() {
    if (!selected || busy || !reason.trim()) return;
    setBusy(true);
    try {
      const res = await fetch("/api/history",{method:"POST", headers:{"Content-Type":"application/json"},
        body:JSON.stringify({id:selected.id,reason})});
      if (!res.ok) throw Error((await res.json()).error);
      select(null);
      setPage(1);
      setNotice("Record restored. The restoration is listed in Activity History.");
      await client.invalidateQueries();
    } catch (e) { setFailure(e instanceof Error ? e.message : "Check the history before retrying."); }
    finally { setBusy(false); }
  }
  return <main className="space-y-5 p-4 md:p-6">
    <div className="flex items-center justify-between gap-3">
      <div><h1 className="text-2xl font-bold tracking-tight">Deleted Records & History</h1>
        <p className="text-sm text-muted-foreground">Admin only · Pakistan time · Only saved history is available</p></div>
      <Button variant="outline" onClick={()=>history.refetch()} disabled={history.isFetching}><RefreshCw/>Refresh</Button>
    </div>
    <Tabs value={tab} onValueChange={v=>{setTab(String(v));setPage(1);setNotice("");}}>
      <div className="overflow-x-auto"><TabsList>{sections.map(s=>
        <TabsTrigger key={s.key} value={s.key}><s.icon/>{s.title}</TabsTrigger>)}</TabsList></div>
    </Tabs>
    <p className="text-sm text-muted-foreground">{section.hint}</p>
    {notice && <p role="status" className="text-sm font-medium">{notice}</p>}
    <section className="rounded-xl border bg-card shadow-sm">
      <form onReset={()=>{setFilters({q:"",from:"",to:""});setPage(1);}} onSubmit={e=>{
        e.preventDefault();
        const f = new FormData(e.currentTarget);
        setFilters({q:String(f.get("q")),from:String(f.get("from")),to:String(f.get("to"))});setPage(1);
      }} className="flex flex-wrap items-end gap-3 p-4">
        <div className="grid gap-2 grow"><Label htmlFor="q">Search history</Label>
          <Input id="q" name="q" maxLength={100} placeholder="Invoice, name, action or admin"/></div>
        {["from","to"].map(k=><div key={k} className="grid gap-2"><Label htmlFor={k}>{readable(k)}</Label>
          <Input type="date" id={k} name={k}/></div>)}
        <Button type="submit">Apply</Button><Button type="reset" variant="outline">Clear</Button>
      </form>
      {history.isError ? <p role="alert" className="p-6 text-destructive">{history.error.message}</p> :
        !history.data?.rows.length ? <p className="border-t p-10 text-center text-muted-foreground">{history.isPending?"Loading history…":"No records found for this selection."}</p> :
        <Table><TableHeader className="border-t bg-muted/40"><TableRow>
          {["Date and time","Record","Action","Original amount","Changed by","Reason","Details"].map(h=><TableHead key={h}>{h}</TableHead>)}
        </TableRow></TableHeader><TableBody>{history.data.rows.map(e=>{
          const s = summary(e);
          return <TableRow key={e.id}>
            <TableCell>{dateTime.format(new Date(e.recorded_at))}</TableCell>
            <TableCell><strong>{e.record_type} · {s.reference}</strong><div className="text-xs text-muted-foreground">{s.name}</div></TableCell>
            <TableCell><Badge variant={e.action==="Deleted"?"destructive":"secondary"}>{e.action}</Badge></TableCell>
            <TableCell className="tabular-nums">{s.amount}</TableCell><TableCell>{e.actor}</TableCell>
            <TableCell className="max-w-48 truncate">{e.reason || "Not recorded"}</TableCell>
            <TableCell><Button size="sm" variant="outline" onClick={()=>{select(e);setReason("");setFailure("");}}>View</Button></TableCell>
          </TableRow>;
        })}</TableBody></Table>}
      <div className="flex items-center justify-end gap-3 border-t p-3 text-sm">
        <Button variant="outline" size="sm" disabled={page===1} onClick={()=>setPage(page-1)}>Previous</Button>
        Page {page}<Button variant="outline" size="sm" disabled={!history.data?.more} onClick={()=>setPage(page+1)}>Next</Button>
      </div>
    </section>
    <Dialog open={!!selected} onOpenChange={open=>{if(!open && !busy) select(null);}}>
      <DialogContent className="sm:max-w-3xl max-h-[85vh] overflow-y-auto">
        {selected && <>
          <DialogHeader><DialogTitle>{selected.record_type} · {summary(selected).reference}</DialogTitle>
            <DialogDescription>{selected.action} · {selected.actor} · {dateTime.format(new Date(selected.recorded_at))}</DialogDescription></DialogHeader>
          <p className="break-words text-sm">{selected.reason || "No reason recorded."}</p>
          <div className="grid gap-4 sm:grid-cols-2">
            {[selected.before_data,selected.after_data].map((data,i)=>data && <div key={i} className="rounded-lg border p-3 min-w-0">
              <h3 className="font-semibold">{i?"After":"Original details"}</h3><Details data={data}/></div>)}
          </div>
          {selected.canRestore && <div className="space-y-3 rounded-lg bg-muted p-4">
            <Label htmlFor="reason">Reason for restoring this record</Label>
            <Input id="reason" maxLength={500} value={reason} onChange={e=>setReason(e.target.value)}/>
            <p className="text-xs">Only the saved profile will be added. Linked transactions and offers stay unchanged.</p>
            <Button onClick={restore} disabled={busy || !reason.trim()}>{busy?"Restoring…":"Restore record"}</Button>
            {failure && <p role="alert" className="text-sm text-destructive">{failure}</p>}
          </div>}
        </>}
      </DialogContent>
    </Dialog>
  </main>;
}
