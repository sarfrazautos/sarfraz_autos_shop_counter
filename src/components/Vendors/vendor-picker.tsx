import { useState } from "react"
import { Input } from "@/components/ui/input"
import { ReportPager } from "@/components/report-pager"
import { useVendorList } from "./use-vendor-statement"
import type { VendorProfile } from "./types"

export function VendorPicker({ id, name, onSelect }: {
  id: string
  name?: string
  onSelect: (vendor: VendorProfile) => void
}) {
  const [search,setSearch] = useState("")
  const [page,setPage] = useState(1)
  const list = useVendorList(search,page)
  const vendors = list.data?.vendors ?? []
  return <>
    <Input aria-label="Search vendors" placeholder="Search vendors" value={search}
      onChange={e=>{setSearch(e.target.value);setPage(1)}}/>
    <select aria-label="Select vendor" className="w-full h-9 px-2 rounded-lg border text-xs bg-background"
      value={id} onChange={e=>{
        const vendor = vendors.find(v=>v.id===e.target.value)
        if (vendor) onSelect(vendor)
      }}>
      {!vendors.some(v=>v.id===id) && <option disabled value={id}>{name || id || "Choose vendor"}</option>}
      {vendors.map(v=><option key={v.id} value={v.id}>{v.name} ({v.city})</option>)}
    </select>
    {list.isError && <span role="alert">Unable to load vendors</span>}
    <ReportPager label="Vendors" info={list.data?.pagination} onChange={setPage}/>
  </>
}
