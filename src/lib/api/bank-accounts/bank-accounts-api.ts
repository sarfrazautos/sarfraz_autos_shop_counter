import { correctionFetch } from "@/lib/api/correction";
import { submitOnce } from "@/lib/api/submit-once";
export interface BankAccountItem {
  id: string;
  bankName: string;
  accountTitle: string;
  accountNumber: string;
  branchName?: string | null;
  iban?: string | null;
  isActive: boolean;
  currentBalance?: number;
  notes?: string | null;
  createdAt?: string;
  updatedAt?: string;
}

export interface BankLedgerTransactionItem {
  id: string;
  sourceType: string;
  referenceId?: string | null;
  voucherNumber?: string | null;
  partyName?: string | null;
  description: string;
  inflowAmount: number;
  outflowAmount: number;
  runningBalance: number;
  createdByUserId: string;
  transactionDate: string;
}

export interface BankLedgerResponse {
  success: boolean;
  account: {
    id: string;
    bankName: string;
    accountTitle: string;
    accountNumber: string;
    currentBalance: number;
  };
  summary: {
    totalInflow: number;
    totalOutflow: number;
    currentBalance: number;
  };
  pagination: {page:number; totalPages:number; totalCount:number};
  data: BankLedgerTransactionItem[];
}

export async function fetchBankAccounts(activeOnly = false): Promise<{ success: boolean; data: BankAccountItem[] }> {
  const url = activeOnly ? '/api/bank-accounts?activeOnly=true' : '/api/bank-accounts';
  const res = await fetch(url, {
    method: 'GET',
    headers: { 'Content-Type': 'application/json' },
  });

  if (!res.ok) {
    const errorData = await res.json().catch(() => ({}));
    throw new Error(errorData.error || 'Failed to fetch bank accounts');
  }

  return res.json();
}

export async function createBankAccount(data: Partial<BankAccountItem>): Promise<{ success: boolean; data: BankAccountItem; message?: string }> {
  const res = await fetch('/api/bank-accounts', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(data),
  });

  if (!res.ok) {
    const errorData = await res.json().catch(() => ({}));
    throw new Error(errorData.error || 'Failed to create bank account');
  }

  return res.json();
}

export async function updateBankAccount(data: Partial<BankAccountItem> & { id: string }): Promise<{ success: boolean; message?: string }> {
  const res = await correctionFetch('/api/bank-accounts', {
    method: 'PUT',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(data),
  });

  if (!res.ok) {
    const errorData = await res.json().catch(() => ({}));
    throw new Error(errorData.error || 'Failed to update bank account');
  }

  return res.json();
}

export async function deleteBankAccount(id: string): Promise<{ success: boolean; message?: string }> {
  const res = await correctionFetch(`/api/bank-accounts?id=${encodeURIComponent(id)}`, {
    method: 'DELETE',
    headers: { 'Content-Type': 'application/json' },
  });

  if (!res.ok) {
    const errorData = await res.json().catch(() => ({}));
    throw new Error(errorData.error || 'Failed to delete bank account');
  }

  return res.json();
}

export async function fetchBankLedger(
  bankAccountId: string,
  params?: { page?: number; fromDate?: string; toDate?: string; search?: string }
): Promise<BankLedgerResponse> {
  const qs = new URLSearchParams();
  if (params?.fromDate) qs.set('fromDate', params.fromDate);
  if (params?.toDate) qs.set('toDate', params.toDate);
  if (params?.page) qs.set("page",String(params.page));
  if (params?.search) qs.set('search', params.search);
  const queryStr = qs.toString();
  const url = `/api/bank-accounts/${encodeURIComponent(bankAccountId)}/ledger${queryStr ? `?${queryStr}` : ''}`;

  const res = await fetch(url, {
    method: 'GET',
    headers: { 'Content-Type': 'application/json' },
  });
  if (!res.ok) {
    const errorData = await res.json().catch(() => ({}));
    throw new Error(errorData.error || 'Failed to load bank ledger');
  }
  return res.json();
}

export async function addBankLedgerEntry(
  bankAccountId: string,
  payload: {
    entryType: 'Deposit' | 'Withdrawal';
    referenceNumber: string;
    amount: number;
    partyName?: string;
    description: string;
    transactionDate?: string;
  }
): Promise<{ success: boolean; data: { id?: string; voucherNumber: string; newBalance: number }; message?: string }> {
  const res = await submitOnce(`/api/bank-accounts/${encodeURIComponent(bankAccountId)}/ledger`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(payload),
  });
  if (!res.ok) {
    const errorData = await res.json().catch(() => ({}));
    throw new Error(errorData.error || 'Failed to record bank entry');
  }
  return res.json();
}
