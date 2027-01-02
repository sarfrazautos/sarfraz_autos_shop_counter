"use client";
import { useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { Tabs, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { Button } from "@/components/ui/button";
import type { CashRegisterData } from "./cash-register-view";

type Values = Record<string, unknown>;
type HistoryRow = {
  id: number; actor: string; recordedAt: string; reason: string | null;
  event?: string; snapshot?: CashRegisterData;
  action?: string; recordType?: string; recordId?: string; beforeData?: Values; afterData?: Values;
};

function label(key: string) {
  return key.replace(/_/g, " ").replace(/([a-z])([A-Z])/g, "$1 $2").replace(/^./, c => c.toUpperCase());
}

function display(value: unknown): string {
  if (value == null || value === "") return "—";
  if (Array.isArray(value)) return value.map((v, i) => (i+1) + ". " + display(v)).join("\n");
  if (typeof value === "object") return Object.entries(value).filter(([,v]) => v != null)
    .map(([k,v]) => label(k) + ": " + display(v)).join(" · ");
  return String(value);
}

function Changes({ before, after }: { before: Values; after?: Values }) {
  const keys = [...new Set([...Object.keys(before), ...Object.keys(after ?? {})])].filter(k =>
    JSON.stringify(before[k]) !== JSON.stringify(after?.[k]));
  return <table className="w-full table-fixed text-left text-xs">
    <thead><tr><th className="w-1/4">Field</th><th>Before</th><th>After</th></tr></thead>
    <tbody>{keys.map(k => <tr key={k} className="border-t align-top">
      <td className="py-2">{label(k)}</td>
      {[before, after].map((row,i) => <td className="whitespace-pre-wrap break-words p-2" key={i}>{display(row?.[k])}</td>)}
    </tr>)}</tbody>
  </table>;
}

export function FinancialHistory({ date, download }: { date: string; download: (report: CashRegisterData, id: number) => void }) {
  const [view, setView] = useState("closings");
  const [page, setPage] = useState(1);
  const history = useQuery<{ rows: HistoryRow[]; more: boolean }>({
    queryKey: ["financial-history", date, view, page],
    queryFn: async () => {
      const res = await fetch("/api/financial-history?date=" + encodeURIComponent(date) + "&view=" + view + "&page=" + page);
      if (!res.ok) throw new Error("Unable to load history.");
      return res.json();
    },
    staleTime: 0,
  });
  return <section className="rounded-2xl border bg-card p-5 space-y-3">
    <div className="flex flex-wrap gap-2 items-center">
      <h3 className="mr-auto text-base font-semibold">Register history <span className="ml-1 text-sm font-normal text-muted-foreground">{date}</span></h3>
      <Tabs value={view} onValueChange={tab => { setView(String(tab)); setPage(1); }}>
        <TabsList aria-label="Register history">
          <TabsTrigger value="closings">Closings</TabsTrigger>
          <TabsTrigger value="corrections">Corrections</TabsTrigger>
        </TabsList>
      </Tabs>
    </div>
    {view === "corrections" && <p className="text-xs text-muted-foreground">Changes made on this date, including older bills. Times shown in Pakistan time.</p>}
    {history.isLoading && <p>Loading history…</p>}
    {history.isError && <Button onClick={() => history.refetch()}>Could not load history. Retry</Button>}
    {history.data?.rows.length === 0 && <p className="text-sm text-muted-foreground">No entries for this date.</p>}
    {history.data?.rows.map(row => {
      const report = row.snapshot;
      const session = report?.session;
      return <details key={view + row.id} className="border-t py-2 text-sm">
        <summary className="cursor-pointer">
          <strong>{row.event || [row.action, row.recordType, row.beforeData?.invoice_number || row.beforeData?.voucher_number || row.beforeData?.return_number || row.recordId].join(" ")}</strong>
          {" · "}{new Date(row.recordedAt).toLocaleString("en-GB", {timeZone: "Asia/Karachi"})} · {row.actor}
          {session && " · Counted Rs. " + Number(session.actualCountedCash).toLocaleString()}
        </summary>
        <p className="my-2 text-xs break-words">{row.reason || "No note recorded"}</p>
        {row.beforeData && <Changes before={row.beforeData} after={row.afterData} />}
        {session && <p>Expected Rs. {session.expectedClosingCash} · Difference Rs. {session.difference}</p>}
        {report?.summary && <>
          <dl className="my-3 grid gap-2 sm:grid-cols-2">{Object.entries(report.summary).map(([name,value]) =>
            <div key={name} className="flex justify-between gap-2 border-b text-xs py-1"><dt>{label(name)}</dt><dd>Rs. {Number(value).toFixed(2)}</dd></div>)}</dl>
          <Button size="sm" variant="outline" onClick={() => download(report, row.id)}>Download saved closing PDF</Button>
        </>}
      </details>;
    })}
    {(page > 1 || history.data?.more) && <div className="flex items-center gap-3">
      <Button size="sm" disabled={page === 1} onClick={() => setPage(page - 1)}>Previous</Button>
      {page}
      <Button size="sm" disabled={!history.data?.more} onClick={() => setPage(page + 1)}>Next</Button>
    </div>}
  </section>;
}
