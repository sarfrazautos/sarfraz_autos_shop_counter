import { submitOnce } from "@/lib/api/submit-once";
import type { CustomerLedgerAccount, LedgerTransaction } from '@/components/Ledger/types';

type Page = { totalCount: number; totalPages: number; page: number }
type Directory = {
  accounts: CustomerLedgerAccount[]
  selected: CustomerLedgerAccount | null
  accountPagination: Page
  accountCount: number
  staff: { salesman: string; n: number }[]
  teamBalance: number
}
type Statement = {
  transactions: LedgerTransaction[]
  pagination: Page
  totalDebits: number
  totalCredits: number
}

export interface CustomerLedgerResponse {
  success: boolean;
  customer: {
    id: string;
    name: string;
    phone: string;
    city: string;
    route: string;
    salesman: string;
    currentBalance: number;
    creditLimit: number;
  };
  data: LedgerTransaction[];
  pagination: {
    page: number;
    pageSize: number;
    totalCount: number;
    totalPages: number;
    hasNextPage: boolean;
    hasPrevPage: boolean;
  };
  error?: string;
}

export async function fetchLedgerAccounts(params: Record<string, string>, signal?: AbortSignal): Promise<Directory> {
  return (await ledgerRequest({ ...params, scope: "accounts" }, signal)).data
}

export async function fetchStatement(params: Record<string, string>, signal?: AbortSignal): Promise<Statement> {
  return (await ledgerRequest({ ...params, scope: "statement" }, signal)).data
}

export async function exportCustomers(salesman: string) {
  const customers: CustomerLedgerAccount[] = []
  for (let page = 1; ; page++) {
    const data = await fetchLedgerAccounts({ salesman, accountPage: String(page) })
    customers.push(...data.accounts)
    if (page >= data.accountPagination.totalPages) return customers
  }
}

export async function exportTransactions(customerId: string) {
  const transactions: LedgerTransaction[] = []
  for (let page = 1; ; page++) {
    const data = await fetchStatement({ customerId, page: String(page) })
    transactions.push(...data.transactions)
    if (page >= data.pagination.totalPages) return transactions
  }
}

async function ledgerRequest(params: Record<string, string>, signal?: AbortSignal) {
  const query = new URLSearchParams(params)
  const res = await fetch(`/api/ledger?${query.toString()}`, {
    signal,
    method: 'GET',
    headers: { 'Content-Type': 'application/json' },
  });

  if (!res.ok) {
    const errorData = await res.json().catch(() => ({}));
    throw new Error(errorData.error || 'Failed to fetch ledger accounts');
  }

  return res.json();
}

export async function fetchCustomerLedger(
  customerId: string,
  params: { page?: number; type?: string; startDate?: string; endDate?: string } = {}
): Promise<CustomerLedgerResponse> {
  const query = new URLSearchParams();
  if (params.page) query.set('page', params.page.toString());
  if (params.type && params.type !== 'all') query.set('type', params.type);
  if (params.startDate) query.set('startDate', params.startDate);
  if (params.endDate) query.set('endDate', params.endDate);

  const res = await fetch(`/api/customers/${encodeURIComponent(customerId)}/ledger?${query.toString()}`, {
    method: 'GET',
    headers: { 'Content-Type': 'application/json' },
  });

  if (!res.ok) {
    const errorData = await res.json().catch(() => ({}));
    throw new Error(errorData.error || 'Failed to fetch customer ledger');
  }

  return res.json();
}

export async function addLedgerTransaction(
  customerId: string,
  payload: {
    transactionType: string;
    amount: number;
    description?: string;
    collectorName?: string;
    paymentMethod?: string;
    bankAccountId?: string;
    chequeNumber?: string;
    chequeBank?: string;
    chequeDueDate?: string;
    proofUrl?: string;
    transactionDate?: string;
  }
): Promise<{ success: boolean; data: any; message?: string }> {
  const res = await submitOnce(`/api/customers/${encodeURIComponent(customerId)}/ledger`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(payload),
  });

  if (!res.ok) {
    const errorData = await res.json().catch(() => ({}));
    throw new Error(errorData.error || 'Failed to record ledger transaction');
  }

  return res.json();
}
