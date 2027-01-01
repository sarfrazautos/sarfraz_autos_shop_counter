export const cents = (value: string | number) => Math.round(Number(value) * 100);
export const money = (value: number) => (value / 100).toFixed(2);

type Entry = { id: string; transactionType: string; netAmount: string; originalTransactionId: string | null };
type Allocation = { dispatchId: string; amount: string };

export function invoiceBalances(entries: Entry[], allocations: Allocation[]) {
  const result = new Map<string, { due: number; paid: number }>();
  for (const row of entries) {
    if (row.transactionType === 'COD_DISPATCH') result.set(row.id, { due: cents(row.netAmount), paid: 0 });
  }
  for (const row of entries) {
    const invoice = row.originalTransactionId && result.get(row.originalTransactionId);
    if (invoice && row.transactionType === 'COD_RETURN') invoice.due += cents(row.netAmount);
  }
  for (const row of allocations) {
    const invoice = result.get(row.dispatchId);
    if (invoice) {
      invoice.paid += cents(row.amount);
      invoice.due -= cents(row.amount);
    }
  }
  return result;
}

export function netReduction(gross: number, net: number, prior: number, refund: number) {
  if (gross <= 0 || net < 0 || net > gross || refund < 0 || prior + refund > gross) throw new Error('Invalid courier amounts');
  const share = (amount: number) => Number((BigInt(2) * BigInt(amount) * BigInt(net) + BigInt(gross)) / (BigInt(2) * BigInt(gross)));
  return share(prior + refund) - share(prior);
}
