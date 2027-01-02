"use client";

import { useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { Award } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Popover, PopoverContent, PopoverTrigger } from "@/components/ui/popover";
import { Skeleton } from "@/components/ui/skeleton";

type Points = { code:string; name:string; points:number };
const format = (value:number) => value.toLocaleString("en-PK",{ maximumFractionDigits:2 });

export function CounterPoints({id,name}:{id:string;name:string}) {
  const [open,setOpen] = useState(false);
  const {data,error,isFetching} = useQuery<Points[]>({
    queryKey:["counter-points",id], enabled:open, staleTime:0, gcTime:0, retry:false,
    queryFn: async ({signal}) => {
      const res = await fetch("/api/counter-points?customer="+encodeURIComponent(id),{signal,cache:"no-store"});
      if (!res.ok) throw new Error("Unable to load points.");
      return res.json();
    }
  });
  return <Popover open={open} onOpenChange={setOpen}>
    <PopoverTrigger render={<Button type="button" size="xs" variant="outline" />}>
      <Award/> Points
    </PopoverTrigger>
    <PopoverContent align="end" className="max-h-80 overflow-y-auto p-4 tabular-nums">
      <strong className="break-words">{name}</strong>
      {isFetching ? <Skeleton className="h-14"/> : error ? <p role="alert">{error.message}</p> :
        !data?.length ? <p>No tracked purchases yet.</p> : <>
          <div className="flex justify-between border-b pb-2">
            Total points <strong>{format(data.reduce((sum,g)=>sum+Math.round(g.points*100),0)/100)}</strong>
          </div>
          {data.map(g=><div key={g.code} className="flex justify-between gap-2 text-xs">
            <span className="break-all">{g.code==="none" ? g.name : g.code+" · "+g.name}</span>
            <span>{format(g.points)}</span>
          </div>)}
        </>}
    </PopoverContent>
  </Popover>;
}
