export async function purchasePages<T extends {productId:string}>(url:string, field:"data"|"items"="data") {
  const rows:T[]=[]
  const seen = new Set<string>()
  for(let page=1; ;page++) {
    const res=await fetch(url+(url.includes("?")?"&":"?")+"page="+page)
    if(!res.ok) throw Error("Could not load the complete list")
    const result=await res.json()
    if(!result.success || !result.pagination || result.pagination.page!==page) throw Error("List changed. Please retry.")
    for(const row of result[field]) {
      if(seen.has(row.productId)) throw Error("List changed. Please retry.")
      seen.add(row.productId)
      rows.push(row)
    }
    if(!result.pagination.hasNextPage) {
      if(rows.length!==result.pagination.totalCount) throw Error("List changed. Please retry.")
      return rows
    }
  }
}
