import { correctionFetch } from "@/lib/api/correction";
export interface UpdateCashReceiptPayload {
	amount: number;
	transactionType?: string;
	paymentMode?: 'Cash' | 'Online / Bank' | 'Cheque';
	transactionDate?: string;
	description?: string;
	collectorName?: string;
	proofUrl?: string | null;
	bankAccountId?: string | null;
	chequeNumber?: string | null;
	chequeBank?: string | null;
	chequeDueDate?: string | null;
}

export interface UpdateCashReceiptResult {
	success: boolean;
	data: {
		id: string;
		transactionType: string;
		previousAmount: number;
		newAmount: number;
		newBalance: number;
		partyName: string;
	};
	message?: string;
}

export async function updateCashReceipt(
	id: string,
	payload: UpdateCashReceiptPayload
): Promise<UpdateCashReceiptResult> {
	const res = await correctionFetch(`/api/cash-receiving/${encodeURIComponent(id)}`, {
		method: 'PATCH',
		headers: { 'Content-Type': 'application/json' },
		body: JSON.stringify(payload),
	});

	const json = await res.json().catch(() => ({}));
	if (!res.ok || !json.success) {
		throw new Error(json.error || 'Failed to update receipt');
	}

	return json;
}
