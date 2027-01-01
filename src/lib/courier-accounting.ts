import { and, eq } from 'drizzle-orm';
import { randomUUID } from 'node:crypto';
import { courierLedgerTransactions as ledger, courierPaymentAllocations as allocations, couriers, orders } from '@/schema';
import type { ShopTx } from '@/lib/security/idempotency';
import { cents, invoiceBalances, money, netReduction } from './courier-amounts';
import { ReturnError } from './orders/refund';

export async function lockCourier(tx: ShopTx, courierId: string) {
  const [row] = await tx.select().from(couriers).where(eq(couriers.id, courierId)).for('update');
  if (!row) throw new ReturnError('Courier missing.');
  return row;
}

export async function protectPayment(tx: ShopTx, courierId: string, orderId: string, nextNet?: number) {
  await lockCourier(tx, courierId);
  const [paid] = await tx.select({ id: ledger.id }).from(ledger)
    .innerJoin(allocations, eq(allocations.dispatchId, ledger.id)).where(eq(ledger.orderId, orderId)).limit(1);
  if (paid && (nextNet === undefined || !await tx.query.courierLedgerTransactions.findFirst({
    where: and(eq(ledger.id, paid.id), eq(ledger.netAmount, nextNet.toFixed(2)))
  }))) throw new Error('BAD_INPUT:This invoice has a courier payment. Use a return instead of changing or cancelling it.');
}

export async function prepareReturn(tx: ShopTx, orderId: string | null, amount: number, mode: string, status?: string) {
  const order = orderId ? await tx.query.orders.findFirst({ where: eq(orders.id, orderId) }) : null;
  if (order?.paymentMethod !== 'COD / Courier' || mode === 'Stock Replacement') {
    if (status || mode === 'Courier Return') throw new ReturnError('Select the original courier invoice.');
    return null;
  }
  if (!order.courierId || !status) throw new ReturnError('Confirm who collected and refunded the delivery payment.');
  const shop = status === 'Shop refund';
  if (shop ? !['Cash Refund','Bank Refund','Ledger Credit'].includes(mode) : mode !== 'Courier Return')
    throw new ReturnError('Check who is refunding this order.');
  const courier = await lockCourier(tx, order.courierId);
  const rows = await tx.select().from(ledger).where(and(eq(ledger.orderId, order.id), eq(ledger.courierId, courier.id)));
  const dispatch = rows.find(r => r.transactionType === 'COD_DISPATCH');
  if (!dispatch) throw new ReturnError('Missing courier dispatch. Review the invoice first.');
  const paid = await tx.select().from(allocations).where(eq(allocations.dispatchId, dispatch.id));
  const balance = invoiceBalances(rows, paid).get(dispatch.id)!;
  const prior = rows.filter(r => r.transactionType === 'COD_RETURN').reduce((s,r) => s + cents(r.grossAmount), 0);
  const gross = cents(amount);
  if (prior + gross > cents(dispatch.grossAmount)) throw new ReturnError('Return exceeds the courier invoice.');
  const reduction = shop ? 0 : netReduction(cents(dispatch.grossAmount), cents(dispatch.netAmount), prior, gross);
  if (reduction > balance.due || reduction > cents(courier.currentBalance))
    throw new ReturnError('This would reverse money already received. Check the courier payment and who owes the refund.');
  const details = {
    courierCollectionStatus: status === 'Not collected' ? 'Not collected' : 'Collected',
    refundResponsibility: shop ? 'Shop' : status === 'Not collected' ? 'None' : 'Courier',
    courierAdjustmentAmount: money(reduction)
  };
  return { details, async post(returnId: string, date: Date) {
    if (shop) return;
    const currentBalance = money(cents(courier.currentBalance) - reduction);
    await tx.update(couriers).set({ currentBalance, updatedAt: new Date() }).where(eq(couriers.id, courier.id));
    await tx.insert(ledger).values({
      id: randomUUID(), courierId: courier.id, orderId, returnId, originalTransactionId: dispatch.id,
      transactionType: 'COD_RETURN', invoiceNumber: order.invoiceNumber, adjustmentReason: status,
      grossAmount: money(gross), deductionAmount: money(reduction - gross), netAmount: money(-reduction),
      runningBalance: currentBalance, description: status + ' • ' + order.invoiceNumber, transactionDate: date
    });
  }};
}
