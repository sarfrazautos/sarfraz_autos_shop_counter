"use client";

import { useState } from "react";
import Link from "next/link";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { Layers, Plus, Pencil } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { Input } from "@/components/ui/input";
import { Card } from "@/components/ui/card";
import { Checkbox } from "@/components/ui/checkbox";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Dialog, DialogContent, DialogHeader, DialogTitle, DialogDescription, DialogFooter } from "@/components/ui/dialog";

type Group = {code:string;name:string;discount:string;reward:string;active:boolean;count:number};
const blank:Group = {code:"",name:"",discount:"0",reward:"0",active:true,count:0};

export function useGroups() {
  return useQuery({
    queryKey:["products","groups"],retry:false,staleTime:30000,
    queryFn:async ():Promise<Group[]> => {
      const res = await fetch("/api/product-groups");
      if (!res.ok) throw Error("Groups unavailable. Check the branch migration.");
      return res.json();
    },
  });
}

function useSaveGroup() {
  const client = useQueryClient();
  return useMutation({
    mutationFn:async (body:object) => {
      const res = await fetch("/api/product-groups",{method:"POST",headers:{"Content-Type":"application/json"},body:JSON.stringify(body)});
      const result = await res.json();
      if (!res.ok) throw Error(result.error || "Could not save.");
      return result;
    },
    onSuccess:()=>client.invalidateQueries({queryKey:["products"]}),
  });
}

export function GroupSelect({value,onChange,filter=false,keep=false,disabled=false}:{
  value:string;onChange:(v:string)=>void;filter?:boolean;keep?:boolean;disabled?:boolean
}) {
  const groups = useGroups();
  const options = [
    ...(filter ? [{code:"all",name:"All groups"}] : []),
    ...(keep ? [{code:"keep",name:"Keep current groups"}] : []),
    {code:"none",name:"Unassigned"},
    ...(groups.data ?? []).filter(g=>filter || g.active || g.code===value)
      .map(g=>({code:g.code,name:g.code+" · "+g.name+(g.active?"":" (disabled)")})),
  ];
  return <Select value={value} onValueChange={v=>{if(v) onChange(v)}} disabled={disabled || !groups.data}>
    <SelectTrigger aria-label="Product group" className="max-w-full">
      <SelectValue>{groups.isError ? "Groups unavailable" : options.find(o=>o.code===value)?.name ?? "Select group"}</SelectValue>
    </SelectTrigger>
    <SelectContent>{options.map(o=><SelectItem key={o.code} value={o.code}>{o.name}</SelectItem>)}</SelectContent>
  </Select>;
}

export function BulkGroup({ids,done}:{ids:string[];done:()=>void}) {
  const [open,setOpen]=useState(false);
  const [code,setCode]=useState("");
  const save=useSaveGroup();
  return <Dialog open={open} onOpenChange={v=>{if(!save.isPending)setOpen(v)}}>
    <Button size="sm" variant="outline" onClick={()=>{save.reset();setCode("");setOpen(true)}}>Assign group</Button>
    <DialogContent>
      <DialogHeader><DialogTitle>Assign {ids.length} selected products</DialogTitle>
        <DialogDescription>This replaces the group for selected products across all pages. Prices and stock stay unchanged.</DialogDescription>
      </DialogHeader>
      <GroupSelect value={code} onChange={setCode} disabled={save.isPending}/>
      {save.error && <p role="alert">{save.error.message}</p>}
      <DialogFooter>
        <Button variant="outline" disabled={save.isPending} onClick={()=>setOpen(false)}>Cancel</Button>
        <Button disabled={!code || save.isPending} onClick={()=>save.mutate({action:"assign",ids,code},{onSuccess:()=>{setOpen(false);done()}})}>
          {code==="none"?"Remove assignment":"Confirm assignment"}
        </Button>
      </DialogFooter>
    </DialogContent>
  </Dialog>;
}

export function ProductGroups() {
  const groups=useGroups();
  const save=useSaveGroup();
  const [draft,setDraft]=useState<Group|null>(null);
  const [editing,setEditing]=useState(false);
  function start(group?:Group) {
    save.reset();
    setEditing(!!group);
    setDraft(group ?? blank);
  }
  return <div className="space-y-5">
    <header className="flex flex-wrap items-center gap-3">
      <Layers className="size-10 rounded-xl bg-primary/10 p-2 text-primary"/>
      <h1 className="mr-auto text-2xl font-semibold">Product groups</h1>
      <Button nativeButton={false} variant="outline" render={<Link href="/dashboard/products"/>}>All products</Button>
      <Button nativeButton={false} variant="outline" render={<Link href="/dashboard/products/upload"/>}>Excel upload</Button>
      <Button disabled={!groups.data} onClick={()=>start()}><Plus/>New group</Button>
    </header>
    <p className="text-sm text-muted-foreground">Assign products in All Products or Excel upload. Check points in Customer Ledgers → Groups &amp; points.</p>
    {groups.isLoading && <p role="status">Loading groups…</p>}
    {groups.error && <p role="alert">{groups.error.message} <Button variant="outline" onClick={()=>groups.refetch()}>Retry</Button></p>}
    <div className="grid gap-4 md:grid-cols-2 2xl:grid-cols-3">
      {groups.data?.map(group=><Card key={group.code} className="gap-5 p-5 shadow-none">
        <div className="flex items-center gap-3">
          <Badge variant="secondary">{group.code}</Badge>
          <h2 className="mr-auto wrap-anywhere font-semibold">{group.name}</h2>
          {!group.active && <Badge variant="outline">Disabled</Badge>}
          <Button size="sm" variant="outline" onClick={()=>start(group)}><Pencil/>Edit</Button>
        </div>
        <dl className="grid grid-cols-3 border-t pt-4">
          {Object.entries({Products:group.count,Discount:group.discount+"%",Rewards:group.reward+"%"}).map(([key,val])=>
            <div key={key}><dt className="text-sm text-muted-foreground">{key}</dt><dd className="font-semibold tabular-nums">{val}</dd></div>)}
        </dl>
      </Card>)}
    </div>
    <Dialog open={!!draft} onOpenChange={v=>{if(!v && !save.isPending)setDraft(null)}}>
      {draft && <DialogContent>
        <DialogHeader><DialogTitle>{editing?"Edit group":"New group"}</DialogTitle>
          <DialogDescription>Disabling a group keeps its products together and stops new assignments.</DialogDescription>
        </DialogHeader>
        <form className="grid gap-4" onSubmit={e=>{
          e.preventDefault();
          save.mutate({...draft,action:editing?"edit":"create",discount:Number(draft.discount),reward:Number(draft.reward)},{onSuccess:()=>setDraft(null)});
        }}>
          <label>Code (1–4 letters)<Input required pattern="[A-Z]{1,4}" disabled={editing} maxLength={4} value={draft.code} onChange={e=>setDraft({...draft,code:e.target.value.toUpperCase()})}/></label>
          <label>Group name<Input required maxLength={60} value={draft.name} onChange={e=>setDraft({...draft,name:e.target.value})}/></label>
          <div className="grid grid-cols-2 gap-3">{(["discount","reward"] as const).map(key=>
            <label key={key}>{key==="discount"?"Default discount":"Reward rate"} (%)
              <Input required type="number" min="0" max="100" step="0.01" value={draft[key]} onChange={e=>setDraft({...draft,[key]:e.target.value})}/>
            </label>)}</div>
          <label className="flex items-center gap-2"><Checkbox checked={draft.active} onCheckedChange={active=>setDraft({...draft,active:!!active})}/>Active</label>
          {save.error && <p role="alert">{save.error.message}</p>}
          <DialogFooter><Button type="button" variant="outline" disabled={save.isPending} onClick={()=>setDraft(null)}>Cancel</Button>
            <Button disabled={save.isPending} type="submit">Save group</Button></DialogFooter>
        </form>
      </DialogContent>}
    </Dialog>
  </div>;
}
