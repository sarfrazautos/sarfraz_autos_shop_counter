import { isProofPath } from "@/lib/proof-path";
import { z } from "zod";

export const ALLOWED_BLOB_HOSTS = [
	".r2.dev",
	"pub-c524804ef14c479d9a4381705811101f.r2.dev",
	".public.blob.vercel-storage.com",
	"vercel-storage.com",
];

export function isAllowedBlobUrl(urlStr?: string | null): boolean {
	if (!urlStr || isProofPath(urlStr)) return true;
	try {
		const parsed = new URL(urlStr);
		if (parsed.protocol !== "https:") return false;
		return ALLOWED_BLOB_HOSTS.some(
			(suffix) => parsed.hostname === suffix.replace(/^\./, "") || parsed.hostname.endsWith(suffix)
		);
	} catch {
		return false;
	}
}

export const purchaseItemInputSchema = z.object({
	productId: z.string().trim().min(1).max(50).optional(),
	productName: z.string().trim().max(255).optional(),
	name: z.string().trim().max(255).optional(),
	sku: z.string().trim().max(100).optional(),
	purchaseRate: z.coerce.number().finite().positive("Purchase rate must be greater than 0").max(10_000_000),
	quantity: z.coerce.number().int("Quantity must be a whole number").min(1, "Quantity must be at least 1").max(100_000),
	freeQuantity: z.coerce.number().int("Free quantity must be a whole number").min(0).max(100_000).default(0),
	discountPercent: z.coerce.number().finite().min(0).max(100).default(0),
	isNetScheme: z.boolean().default(false),
	isFixedRate: z.boolean().default(false),
	schemeNote: z.string().trim().max(100).nullable().optional(),
});

export const createPurchaseSchema = z.object({
	vendorId: z.string().trim().min(1, "Vendor is required").max(50),
	invoiceNumber: z.string().trim().min(1).max(100).optional(),
	branchId: z.string().trim().min(1).max(50).default("main"),
	paidAmount: z.coerce.number().finite().min(0, "Paid amount cannot be negative").max(100_000_000).default(0),
	paymentMode: z.enum(["Cash", "Online / Bank"]).optional().default("Cash"),
	bankAccountId: z.string().trim().max(50).nullable().optional(),
	discountMode: z.enum(["percent", "fixed"]).default("percent"),
	discountInput: z.coerce.number().finite().min(0).optional(),
	discountAmount: z.coerce.number().finite().min(0).optional(),
	billAttachmentUrl: z
		.string()
		.trim()
		.max(1000)
		.nullable()
		.optional()
		.refine((val) => isAllowedBlobUrl(val), "Invalid bill attachment URL host"),
	remarks: z.string().trim().max(1000).nullable().optional(),
	purchaseDate: z.string().trim().max(30).nullable().optional(),
	items: z.array(purchaseItemInputSchema).min(1, "At least 1 item is required").max(200, "Maximum 200 items per bill"),
});

export type CreatePurchaseInput = z.infer<typeof createPurchaseSchema>;

export const VENDOR_LEDGER_TYPES = ["PAYMENT", "BILL", "DEBIT_NOTE", "CREDIT_NOTE"] as const;

export const vendorLedgerPostSchema = z.object({
	amount: z.coerce.number().finite().positive("Amount must be greater than 0").max(100_000_000),
	transactionType: z.enum(VENDOR_LEDGER_TYPES),
	paymentMode: z.string().trim().min(1).max(50).default("Cash"),
	bankAccountId: z.string().trim().max(50).nullable().optional(),
	chequeNumber: z.string().trim().max(80).nullable().optional(),
	chequeBank: z.string().trim().max(120).nullable().optional(),
	chequeDueDate: z.string().trim().max(30).nullable().optional(),
	referenceNumber: z.string().trim().max(100).nullable().optional(),
	description: z.string().trim().max(500).nullable().optional(),
	proofAttachmentUrl: z
		.string()
		.trim()
		.max(1000)
		.nullable()
		.optional()
		.refine((val) => isAllowedBlobUrl(val), "Invalid proof attachment URL host"),
	transactionDate: z.string().trim().max(30).nullable().optional(),
});

export type VendorLedgerPostInput = z.infer<typeof vendorLedgerPostSchema>;
