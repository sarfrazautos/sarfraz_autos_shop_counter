type Piece = { productId: string; quantity: number }
type Sold = { productId: string | null; quantity: number; freeQuantity: number; lineTotal: string; isFixedRate: boolean }
type Prior = { totalAmount: string; items: (Piece & { lineTotal?: string })[] }

export function recordSnapshot(record: { items: { id: string }[] }) {
  return JSON.stringify({ ...record, items: [...record.items].sort((a, b) => a.id.localeCompare(b.id)) })
}

export class ReturnError extends Error {}

const cents = (value: string) => Math.round(Number(value) * 100)

// Allocate cumulative amounts so rounding never loses the last paisa.
export function refundQuote(sold: Sold[], discount: string, previous: Prior[], requested: Piece[]) {
  const gross = sold.reduce((s, i) => s + cents(i.lineTotal), 0)
  const flexible = sold.reduce((s, i) => s + (i.isFixedRate ? 0 : cents(i.lineTotal)), 0)
  const off = cents(discount)
  if (off > gross) throw new ReturnError('Check the original invoice discount.')
  const base = flexible >= off ? flexible : gross
  let weighted = 0
  let assigned = 0
  const groups = new Map<string, { qty: number; value: number; used: number }>()
  for (const item of sold) {
    if (!item.productId) throw new ReturnError('The original product is missing.')
    const amount = cents(item.lineTotal)
    if (!item.isFixedRate || off > flexible) weighted += amount
    const next = base ? Math.round(weighted * off / base) : 0
    const group = groups.get(item.productId) ?? { qty: 0, value: 0, used: 0 }
    group.qty += item.quantity + item.freeQuantity
    group.value += amount - (next - assigned)
    assigned = next
    groups.set(item.productId, group)
  }
  let remaining = gross - off
  for (const prior of previous) {
    const amount = cents(prior.totalAmount)
    const sum = prior.items.reduce((s, item) => s + cents(item.lineTotal ?? '0'), 0)
    if (sum !== amount && new Set(prior.items.map(i => i.productId)).size > 1)
      throw new ReturnError('Earlier discounts cannot be matched to individual products. Review the previous return.')
    const consumed = new Set<string>()
    for (const item of prior.items) {
      const group = groups.get(item.productId)
      if (!group) throw new ReturnError('Earlier return does not match the invoice.')
      group.qty -= item.quantity
      group.value -= sum === amount ? cents(item.lineTotal ?? '0') : consumed.has(item.productId) ? 0 : amount
      consumed.add(item.productId)
      if (group.qty < 0 || group.value < 0) throw new ReturnError('Earlier returns exceed the invoice. Review the previous return.')
    }
    remaining -= amount
  }
  function allocate(item: Piece) {
    const group = groups.get(item.productId)
    if (!group || group.used + item.quantity > group.qty) {
      throw new ReturnError('Check the invoice. Remaining pieces for ' + item.productId + ' = ' + (group ? group.qty - group.used : 0))
    }
    const before = Math.round(group.value * group.used / group.qty)
    group.used += item.quantity
    return Math.round(group.value * group.used / group.qty) - before
  }
  const lines = requested.map(allocate)
  const total = lines.reduce((sum, amount) => sum + amount, 0)
  if (total > remaining) throw new ReturnError('Earlier returns leave less value than this refund. Review the invoice.')
  return { total: total / 100, lines: lines.map(value => (value / 100).toFixed(2)) }
}
