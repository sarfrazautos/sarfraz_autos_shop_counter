import { useState, useEffect } from "react"
import { useQuery } from "@tanstack/react-query"
import type { ProductItem } from "./types"
import { ReportPager } from "@/components/report-pager"

type Result = { data: ProductItem[]; pagination: { page: number; totalCount: number; totalPages: number } }

export async function catalogPage(params: URLSearchParams, signal?: AbortSignal): Promise<Result> {
  params.set("limit","25")
  const res = await fetch(`/api/products?${params}`, { signal })
  if (!res.ok) throw Error("Unable to load products")
  return res.json()
}

export async function matchingCatalog(field: "id" | "sku", values: string[]) {
  const found = new Map<string, ProductItem>()
  const unique = [...new Set(values.filter(Boolean))]
  for (let start=0; start<unique.length; start+=25) {
    const params = new URLSearchParams()
    unique.slice(start,start+25).forEach(value => params.append(field,value))
    for (let page=1; ; page++) {
      params.set("page",String(page))
      const result = await catalogPage(params)
      for (const item of result.data) found.set(field==="sku" ? item.sku.trim().toLowerCase() : item.id,item)
      if (page>=result.pagination.totalPages) break
    }
  }
  return found
}

export function useCatalogSearch(value: string) {
  const term = value.trim()
  const [search,setSearch] = useState("")
  const [page,setPage] = useState(1)
  useEffect(()=>{
    const timer = setTimeout(()=>{ setPage(1); setSearch(term) },250)
    return ()=>clearTimeout(timer)
  },[term])
  const query = useQuery({
    queryKey:["products","lookup",search,page],
    enabled: !!term && term===search,
    queryFn:({signal})=>catalogPage(new URLSearchParams({search,page:String(page)}),signal)
  })
  const result = term && term===search ? query.data : undefined
  return {
    items:result?.data ?? [],
    total:result?.pagination.totalCount ?? 0,
    status:term && !result?.data.length && <p className="text-xs p-2" role="status">
      {term !== search || query.isLoading ? "Searching..." : query.isError ? "Unable to load products" : "No matching products"}
    </p>,
    pager:<ReportPager label="Products" info={result?.pagination} onChange={setPage}/>
  }
}
