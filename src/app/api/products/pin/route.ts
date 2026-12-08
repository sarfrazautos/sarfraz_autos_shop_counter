import { NextRequest, NextResponse } from "next/server";
import { z } from "zod";
import { eq } from "drizzle-orm";
import { db } from "@/db";
import { products } from "@/schema";
import { requireMasterAdmin } from "@/lib/session";

const pinSchema = z.object({
	productId: z.string().trim().min(1),
	isPinned: z.boolean(),
});

export async function POST(req: NextRequest) {
	try {
		const auth = await requireMasterAdmin(req);
		if (auth.errorResponse) return auth.errorResponse;

		const body = await req.json();
		const parsed = pinSchema.safeParse(body);
		if (!parsed.success) {
			return NextResponse.json(
				{ success: false, error: "Invalid pin payload" },
				{ status: 400 }
			);
		}

		const { productId, isPinned } = parsed.data;
		const [updated] = await db
			.update(products)
			.set({ isPinned, updatedAt: new Date() })
			.where(eq(products.id, productId))
			.returning({ id: products.id, isPinned: products.isPinned });

		if (!updated) {
			return NextResponse.json(
				{ success: false, error: "Product not found" },
				{ status: 404 }
			);
		}

		return NextResponse.json({
			success: true,
			data: updated,
		});
	} catch (error) {
		console.error("POST /api/products/pin error:", error);
		return NextResponse.json(
			{ success: false, error: "Failed to update pin status" },
			{ status: 500 }
		);
	}
}
