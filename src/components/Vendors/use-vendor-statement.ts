import { useState } from "react"
import { useQuery, useQueryClient } from "@tanstack/react-query"
import type { VendorProfile, VendorTransaction } from "./types"

export function useVendorList(search: string, page: number) {
  return useQuery({
    queryKey: ["vendors", "ledger-list", search, page],
    queryFn: async ({ signal }): Promise<{
      vendors: VendorProfile[]
      totalPayable: number
      pagination: { page: number; totalPages: number; totalCount: number }
    }> => {
      const params = new URLSearchParams({ limit: "25", page: String(page), search })
      const response = await fetch(`/api/vendors?${params}`, { signal })
      if (!response.ok) throw Error("Unable to load vendors")
      return response.json()
    },
  })
}

type Statement = {
  vendor: VendorProfile
  transactions: VendorTransaction[]
  totalBilled: number
  totalPaid: number
  pagination: { page: number; totalPages: number; totalCount: number }
}

async function readStatement(id: string, page: number, from = "", to = "", limit = 25): Promise<Statement> {
  const params = new URLSearchParams({ page: String(page), limit: String(limit), from, to })
  const response = await fetch(`/api/vendors/${encodeURIComponent(id)}/ledger?${params}`)
  if (!response.ok) throw Error("Unable to load vendor statement")
  return response.json()
}

export async function vendorExport(id: string) {
  const entries: VendorTransaction[] = []
  for (let page = 1; ; page++) {
    const result = await readStatement(id, page, "", "", 100)
    entries.push(...result.transactions)
    if (page >= result.pagination.totalPages) return entries
  }
}

export function useVendorStatement(id: string, from = "", to = "") {
  const client = useQueryClient()
  const [position, setPosition] = useState({ key: "", page: 1 })
  const key = JSON.stringify([id, from, to])
  const page = position.key === key ? position.page : 1
  const query = useQuery({
    queryKey: ["vendors", "ledger", id, from, to, page],
    queryFn: () => readStatement(id, page, from, to),
    enabled: !!id,
  })
  return {
    ...query,
    change: (page: number) => setPosition({ key, page }),
    reload: () => {
      setPosition({ key, page: 1 })
      return client.invalidateQueries({ queryKey: ["vendors"] })
    },
  }
}
