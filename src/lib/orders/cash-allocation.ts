const cents = (n: number) => Math.round(n * 100);

export function allocateCash(bill: number, cash: number, online: number, previous: number) {
  const paid = cents(cash) + cents(online);
  const extra = Math.max(0, paid - cents(bill));
  const applied = Math.min(extra, cents(cash), Math.max(0, cents(previous)));
  const change = extra - applied;
  return {
    applied: applied / 100,
    change: change / 100,
    credit: (paid - change) / 100,
    balanceChange: (cents(bill) - paid + change) / 100,
  };
}
