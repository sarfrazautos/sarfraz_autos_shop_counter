import { z } from "zod";
import { isAllowedBlobUrl } from "@/lib/purchases/purchase-validation";

export const orderItemInputSchema = z.object({
	productId: z.string().trim().min(1, "Product ID is required").max(50).optional(),
	id: z.string().trim().min(1).max(50).optional(),
	pricingTier: z.string().trim().max(50).optional(),
	unitRate: z.coerce.number().finite().min(0).max(10_000_000).optional(),
	isSchemeApplied: z.boolean().optional(),
	isSchemeActive: z.boolean().optional(),
	isFixedRate: z.boolean().optional().default(false),
	quantity: z.coerce.number().int("Quantity must be a whole number").min(1, "Quantity must be at least 1").max(100_000),
	manualFreeQuantity: z.boolean().default(false),
	freeQuantity: z.coerce.number().int().min(0).max(100_000).default(0),
});

export const createOrderSchema = z
	.object({
		customerId: z.string().trim().min(1).max(50).default("walkin"),
		branchId: z.string().trim().min(1).max(50).default("main"),
		orderType: z.enum(["Wholesale", "Retail"]).default("Wholesale"),
		paymentMethod: z.string().trim().min(1).max(60).default("Cash on Counter"),
		items: z
			.array(orderItemInputSchema)
			.min(1, "Order must contain at least one item")
			.max(200, "Maximum 200 items per order"),
		discountAmount: z.coerce.number().finite().min(0, "Discount cannot be negative").max(100_000_000).default(0),
		groupDiscounts: z.array(z.object({
			code: z.string().regex(/^(?:[A-Z]{1,4}|none)$/),
			percent: z.number().min(0).max(100).refine(n => Number(n.toFixed(2)) === n),
			discount: z.number().finite().nonnegative(),
		})).min(1).max(200).optional(),
		shippingCharges: z.coerce.number().finite().min(0, "Shipping charges cannot be negative").max(1_000_000).default(0),
		cashReceived: z.coerce.number().finite().min(0, "Cash received cannot be negative").max(100_000_000).default(0),
		onlineReceived: z.coerce.number().finite().min(0, "Online received cannot be negative").max(100_000_000).default(0),
		bankAccountId: z.string().trim().max(50).nullable().optional(),
		bankAccountName: z.string().trim().max(100).nullable().optional(),
		courierId: z.string().trim().max(50).nullable().optional(),
		courierName: z.string().trim().max(100).nullable().optional(),
		courierDeductionPercent: z.coerce.number().finite().min(0).max(100).default(0),
		paymentProofUrl: z
			.string()
			.trim()
			.max(1000)
			.nullable()
			.optional()
			.refine((val) => isAllowedBlobUrl(val), "Invalid payment proof URL host"),
		remarks: z.string().trim().max(1000).default(""),
		collectorName: z.string().trim().max(100).default("Counter Cashier"),
		orderDate: z.string().trim().max(30).nullable().optional(),
	})
	.refine(
		(data) => data.items.every((it) => Boolean(it.productId || it.id)),
		"Every order item must reference a valid productId"
	);

export type CreateOrderInput = z.infer<typeof createOrderSchema>;
