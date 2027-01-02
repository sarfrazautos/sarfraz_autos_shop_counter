import type { getTxDb } from '@/db'
import { invoiceGroups } from './group-storage'
import { orders, saleReturns } from '@/schema'
import { eq } from 'drizzle-orm'
import { refundQuote, ReturnError } from './refund'

type Tx = Parameters<Parameters<ReturnType<typeof getTxDb>['transaction']>[0]>[0]

export class ConfirmRefund extends ReturnError {
  constructor(readonly amount: number) {
    super('Invoice discounts, free pieces and previous returns give a return value of Rs. ' + amount.toFixed(2) + '. Continue with this amount?')
  }
}

export async function checkReturn(tx: Tx, orderId: string, customer: string, staffBranch: string | null,
  rows: { productId: string; quantity: number; lineTotal: string }[], proposed: number, mode: string, editing?: string, shopRefund = false) {
  await tx.select({ id: orders.id }).from(orders).where(eq(orders.id, orderId)).for('update')
  const sale = await tx.query.orders.findFirst({
    where: eq(orders.id, orderId),
    with: { items: { orderBy: (items, { asc }) => asc(items.id) } }
  })
  if (!sale || sale.orderStatus === 'Cancelled') throw new ReturnError('Invoice is missing or cancelled.')
  if (editing && sale.paymentMethod === 'COD / Courier' && mode !== 'Stock Replacement')
    throw new ReturnError('Courier refunds must be entered through a new return with a payment decision.')
  if ((sale.customerId || 'walkin') !== customer || (staffBranch !== null && sale.branchId !== staffBranch))
    throw new ReturnError('Check the customer and your access to this invoice.')
  const history = await tx.query.saleReturns.findMany({
    where: eq(saleReturns.orderId, orderId), with: { items: true }
  })
  const previous = history.filter(r => r.id !== editing)
  const lines = await invoiceGroups(tx,[orderId])
  const quote = lines.size ? refundQuote(sale.items.map(item => {
    const line = lines.get(item.id)
    if (!line) throw new ReturnError('Group discount details are incomplete. Check this invoice.')
    return {...item,lineTotal:(line.gross-line.discount).toFixed(2)}
  }), '0', previous, rows) : refundQuote(sale.items, sale.discountAmount, previous, rows)
  const monetary = (method: string) => method === 'Cash Refund' || method === 'Bank Refund'
  if (monetary(mode) && !(shopRefund && sale.paymentMethod === 'COD / Courier')) {
    const refunded = previous.filter(r => monetary(r.refundMode)).reduce((sum, r) => sum + Number(r.totalAmount), 0)
    const received = Number(sale.cashReceived) + Number(sale.onlineReceived) - Number(sale.changeReturned)
    if (quote.total > Number((received - refunded).toFixed(2)))
      throw new ReturnError('This exceeds the payment recorded on this invoice. Check later collections or use customer credit for an unpaid bill.')
  }
  if (quote.total !== proposed) throw new ConfirmRefund(quote.total)
  rows.forEach((row, i) => { row.lineTotal = quote.lines[i] })
  return quote.total
}
