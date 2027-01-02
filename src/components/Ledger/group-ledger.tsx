"use client";

import { useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { Award, RefreshCw } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { Dialog, DialogContent, DialogHeader, DialogTitle, DialogDescription } from "@/components/ui/dialog";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { Skeleton } from "@/components/ui/skeleton";
import { ReportPager } from "@/components/report-pager";
import type { RewardReport } from "@/lib/orders/rewards";

const fmt = (n:number) => n.toLocaleString("en-PK",{minimumFractionDigits:2,maximumFractionDigits:2});
const label = (g:{code:string;name:string}) => g.code==="none" ? "Unassigned" : g.code+" · "+g.name;

export function GroupLedger({customer,name}:{customer:string;name:string}) {
  const [open,setOpen] = useState(false);
  const [group,setGroup] = useState("all");
  const [page,setPage] = useState(1);
  const {data,error,isFetching,refetch} = useQuery<RewardReport>({
    queryKey:["customer-rewards",customer,group,page], enabled:open, retry:false, staleTime:0,
    queryFn:async ({signal}) => {
      const res = await fetch("/api/customers/"+encodeURIComponent(customer)+"/rewards?group="+group+"&page="+page,{signal,cache:"no-store"});
      const body = await res.json();
      if (!res.ok) throw new Error(body.error || "Could not load rewards.");
      return body;
    }
  });
  const selected = data?.groups.filter(g=>group==="all" || g.code===group) ?? [];
  const sum = (field:"gross"|"discount"|"refunded"|"net"|"points"|"count") =>
    selected.reduce((total,g)=>total+Math.round(g[field]*100),0)/100;
  const count = sum("count");
  return <>
    <Button type="button" variant="outline" onClick={()=>{setGroup("all");setPage(1);setOpen(true)}}><Award/>Groups &amp; points</Button>
    <Dialog open={open} onOpenChange={setOpen}>
      <DialogContent className="max-h-[90dvh] overflow-y-auto sm:max-w-5xl sm:p-6">
        <DialogHeader className="pr-8">
          <DialogTitle>Groups &amp; points · {name}</DialogTitle>
          <DialogDescription>All tracked sales, after discounts and returns. Points do not change the customer’s balance.</DialogDescription>
        </DialogHeader>
        <div className="flex flex-wrap gap-2">
          {[{code:"all",name:"All groups"},...(data?.groups ?? [])].map(g=>
            <Button key={g.code} variant={group===g.code?"default":"outline"} aria-pressed={group===g.code}
              size="sm" className="max-w-full whitespace-normal h-auto break-all"
              onClick={()=>{setGroup(g.code);setPage(1)}}>
              {g.code==="all" ? g.name : label(g)}
              {"points" in g && typeof g.points==="number" && <span className="tabular-nums opacity-80">{fmt(g.points)} pts</span>}
            </Button>)}
          <Button className="ml-auto" variant="outline" size="icon-sm" aria-label="Refresh activity"
            disabled={isFetching} onClick={()=>refetch()}><RefreshCw className={isFetching?"animate-spin":""}/></Button>
        </div>
        {error ? <p role="alert">{error.message}</p> : !data ? <Skeleton className="h-48"/> :
          !data.groups.length ? <p className="py-10 text-center text-muted-foreground">No tracked sales yet. Older bills without saved reward rates are excluded.</p> :
          <div className="min-w-0 space-y-4 tabular-nums">
            <div className="grid grid-cols-2 gap-2 lg:grid-cols-5">
              {([["Gross","gross"],["Discounts","discount"],["Returns","refunded"],["Net sales","net"],["Points","points"]] as const).map(([title,key])=>
                <Card key={key} className={"gap-1 p-3 shadow-none "+(key==="points"?"bg-primary/5 border-primary/20":"")}>
                  <span className="text-xs text-muted-foreground">{title}{key!=="points" && " (Rs.)"}</span>
                  <strong className="break-all text-base">{fmt(sum(key))}</strong>
                </Card>)}
            </div>
            <div className="rounded-xl border">
              <Table>
                <TableHeader><TableRow>{["Invoice","Group","Gross","Discount","Returns","Net (Rs.)","Rate","Points"].map((h,i)=>
                  <TableHead key={h} className={i>1?"text-right":""}>{h}</TableHead>)}</TableRow></TableHeader>
                <TableBody>{data.rows.map(r=><TableRow key={JSON.stringify([r.id,r.code,r.rate,r.name])}>
                  <TableCell>{r.invoice}<div className="text-xs text-muted-foreground">{r.day}</div></TableCell>
                  <TableCell className="max-w-48 break-words whitespace-normal">{label(r)}</TableCell>
                  {[r.gross,r.discount,r.refunded,r.net].map((n,i)=><TableCell key={i} className="text-right">{fmt(n)}</TableCell>)}
                  <TableCell className="text-right">{r.rate}%</TableCell>
                  <TableCell className="text-right font-semibold">{fmt(r.points)}</TableCell>
                </TableRow>)}</TableBody>
              </Table>
            </div>
            <ReportPager label="Group activity" info={{page,totalPages:Math.ceil(count/12),totalCount:count}} onChange={setPage}/>
          </div>}
      </DialogContent>
    </Dialog>
  </>;
}
