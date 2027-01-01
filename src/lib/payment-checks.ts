type Text = string | null | undefined;

export function amountIssue(amount: number) {
  return Number.isFinite(amount) && amount >= 0.01 && Math.abs(Number(amount.toFixed(2)) - amount) < 1e-7
    ? "" : "Enter a positive amount with up to two decimal places.";
}

export function supplierPaymentIssue(amount: number, mode: string, bank: Text, cheque?: Text) {
  const issue = amountIssue(amount);
  if (issue) return issue;
  if (mode === "Cash") return bank ? "Clear the bank account for a cash payment." : "";
  if (!["Online / Bank", "Bank Transfer", "Cheque"].includes(mode)) return "Choose a payment method.";
  if (!bank?.trim()) return "Choose the active bank account paying the supplier.";
  if (mode === "Cheque" && !cheque?.trim()) return "Enter the cheque number.";
  return "";
}

export function purchasePaymentIssue(amount: number, total: number, mode: string, bank: Text) {
  if (amount === 0) return bank || mode !== "Cash" ? "An unpaid bill cannot include a bank payment." : "";
  if (amount > total) return "The payment cannot exceed the bill total.";
  return supplierPaymentIssue(amount, mode, bank);
}

export function receiptIssue(amount: number, bank: Text, needsSlip: boolean, proof: Text, cheque?: Text) {
  if (amountIssue(amount)) return amountIssue(amount);
  if (!bank?.trim()) return "Choose an active bank account.";
  if (cheque !== undefined && !cheque?.trim()) return "Enter the cheque number.";
  if (needsSlip && !/\/(?:payment-slips|slips)\/[a-f0-9-]{36}\.(?:jpg|jpeg|png|webp|pdf)$/i.test(proof || ""))
    return "Upload the payment slip. Anyone with its link can view it.";
  return "";
}

export function salePaymentMismatch(method: string, cash = 0, online = 0, bank?: Text) {
  const acceptsOnline = method === "Online Transfer" || method === "Split (Cash + Online)";
  if ((!acceptsOnline && (online > 0 || bank)) || (method === "Online Transfer" && cash > 0))
    return "Check the payment method, amounts and bank selection.";
  return online > 0 ? amountIssue(online) : "";
}

export function saleIssue(method: string, cash: number, online: number, total: number, bank: Text, proof: Text) {
  if (["Cash on Counter", "Cash"].includes(method)) return total > 0 ? amountIssue(cash) : "";
  if (["Credit / Khata", "On Credit / COD", "COD / Courier"].includes(method)) return "";
  if (!["Online Transfer", "Split (Cash + Online)"].includes(method)) return "Choose a payment method.";
  if (method.includes("Split") && amountIssue(cash)) return "Enter the cash portion or choose online only.";
  if (Number(online.toFixed(2)) > Number(total.toFixed(2))) return "Online payment exceeds the bill.";
  return receiptIssue(online, bank, true, proof);
}

export function bankReferenceIssue(value: unknown) {
  return typeof value === "string" && value.trim().length <= 100 && /[\p{L}\p{N}]/u.test(value)
    ? "" : "Enter the bank transaction ID or unique voucher number.";
}

export function reasonIssue(reason: string) {
  const details = reason.replace(/\b(adj|adjustment|manual|balance|correction|deposit|withdrawal|cash|bank|entry|test)\b/gi, "");
  return /\p{L}/u.test(details) ? "" : "Explain what the money was for, such as rent or owner deposit.";
}
