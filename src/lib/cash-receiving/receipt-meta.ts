/**
 * Shared helpers for Cash Receiving receipts.
 *
 * A receipt is stored as a customer/vendor ledger row. The payment mode and cheque
 * details live inside the free-text `description` (that is how the create flow writes
 * them), so both the list API and the edit API must read/write that text the same way.
 */

export const CUSTOMER_RECEIPT_TYPES = [
	'Cash Recovery',
	'Bank Transfer',
	'Cheque Receipt',
	'Cash Payout',
	'Online Payout',
	'Cheque Payout',
] as const;

export type CustomerReceiptType = (typeof CUSTOMER_RECEIPT_TYPES)[number];

export const PAYMENT_MODES = ['Cash', 'Online / Bank', 'Cheque'] as const;
export type PaymentMode = (typeof PAYMENT_MODES)[number];

export function isCustomerReceiptType(value: string): value is CustomerReceiptType {
	return (CUSTOMER_RECEIPT_TYPES as readonly string[]).includes(value);
}

/** True for money leaving the shop (payouts). */
export function isPayoutType(value: string): boolean {
	return value === 'Cash Payout' || value === 'Online Payout' || value === 'Cheque Payout';
}

/** True for any stored type that reduces the party's balance. */
export function isOutflowType(value: string): boolean {
	return isPayoutType(value) || value === 'PAYMENT';
}

export function modeFromReceiptType(type: string): PaymentMode {
	if (type === 'Cheque Receipt' || type === 'Cheque Payout') return 'Cheque';
	if (type === 'Bank Transfer' || type === 'Online Payout') return 'Online / Bank';
	return 'Cash';
}

export function receiptTypeFromMode(mode: PaymentMode, direction: 'IN' | 'OUT'): CustomerReceiptType {
	if (direction === 'OUT') {
		return mode === 'Cash' ? 'Cash Payout' : mode === 'Online / Bank' ? 'Online Payout' : 'Cheque Payout';
	}
	return mode === 'Cash' ? 'Cash Recovery' : mode === 'Online / Bank' ? 'Bank Transfer' : 'Cheque Receipt';
}

/** Payment modes stored on vendor ledger rows are free text, so normalise them. */
export function modeFromVendorPaymentMode(value?: string | null): PaymentMode {
	const v = (value || '').toLowerCase();
	if (v.includes('cheque')) return 'Cheque';
	if (v.includes('online') || v.includes('bank') || v.includes('transfer')) return 'Online / Bank';
	return 'Cash';
}

export function vendorPaymentModeFromMode(mode: PaymentMode): string {
	return mode === 'Cheque' ? 'Cheque' : mode === 'Online / Bank' ? 'Online / Bank' : 'Cash';
}

export interface ParsedReceiptDescription {
	note: string;
	bankLabel: string | null;
	chequeNumber: string;
	chequeBank: string;
	chequeDueDate: string;
	createdBy: string | null;
	editedBy: string | null;
}

const TAG_EDITED = /\s*\[edited by ([^\]]+)\]\s*$/i;
const TAG_BY = /\s*\[by ([^\]]+)\]\s*$/i;
const TAG_CHEQUE =
	/\s*\[Cheque\s*#([^|\]]*?)(?:\s*\|\s*Bank:\s*([^|\]]*?))?(?:\s*\|\s*Due:\s*([^\]]*?))?\]\s*$/i;
// Bank tags are written as " [Meezan Bank - 0123456789]"
const TAG_BANK = /\s*\[\s*([^[\]]+?)\s+-\s+([^[\]]+?)\s*\]\s*$/;

/**
 * Split a stored description back into its editable parts.
 * Only the tags this app writes are removed, so a normal note is never touched.
 */
export function parseReceiptDescription(raw: string): ParsedReceiptDescription {
	let rest = (raw || '').trim();
	const result: ParsedReceiptDescription = {
		note: '',
		bankLabel: null,
		chequeNumber: '',
		chequeBank: '',
		chequeDueDate: '',
		createdBy: null,
		editedBy: null,
	};

	const take = (re: RegExp): RegExpMatchArray | null => {
		const match = rest.match(re);
		if (!match) return null;
		rest = rest.replace(re, '').trim();
		return match;
	};

	const edited = take(TAG_EDITED);
	if (edited) result.editedBy = edited[1].trim();

	const by = take(TAG_BY);
	if (by) result.createdBy = by[1].trim();

	const cheque = take(TAG_CHEQUE);
	if (cheque) {
		result.chequeNumber = (cheque[1] || '').trim();
		result.chequeBank = (cheque[2] || '').trim();
		result.chequeDueDate = (cheque[3] || '').trim();
	}

	const bank = take(TAG_BANK);
	if (bank) result.bankLabel = `${bank[1].trim()} - ${bank[2].trim()}`;

	result.note = rest;
	return result;
}

export interface BuildReceiptDescriptionInput {
	note?: string | null;
	bankLabel?: string | null;
	chequeNumber?: string | null;
	chequeBank?: string | null;
	chequeDueDate?: string | null;
	createdBy?: string | null;
	editedBy?: string | null;
}

/** Rebuild the stored description in the exact shape the create flow uses. */
export function buildReceiptDescription(input: BuildReceiptDescriptionInput): string {
	const chequeParts = [
		input.chequeNumber?.trim() ? `Cheque #${input.chequeNumber.trim()}` : '',
		input.chequeBank?.trim() ? `Bank: ${input.chequeBank.trim()}` : '',
		input.chequeDueDate?.trim() ? `Due: ${input.chequeDueDate.trim()}` : '',
	].filter(Boolean);

	const chequeTag = chequeParts.length > 0 ? ` [${chequeParts.join(' | ')}]` : '';
	const bankTag = input.bankLabel?.trim() ? ` [${input.bankLabel.trim()}]` : '';
	const byTag = input.createdBy?.trim() ? ` [by ${input.createdBy.trim()}]` : '';
	const editedBy = input.editedBy?.trim();
	const editedTag = editedBy && editedBy !== input.createdBy?.trim() ? ` [edited by ${editedBy}]` : '';

	const note = (input.note || '').trim() || 'Payment receipt';
	return `${note}${bankTag}${chequeTag}${byTag}${editedTag}`;
}

export function roundMoney(value: number): number {
	return Number(value.toFixed(2));
}
