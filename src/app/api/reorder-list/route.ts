import crypto from "node:crypto";
import { NextRequest, NextResponse } from "next/server";
import { z } from "zod";
import { and, desc, eq, inArray } from "drizzle-orm";
import { db } from "@/db";
import { branches, productBranchStock, products, reorderQueue } from "@/schema";
import { requireMasterAdmin, requirePermission } from "@/lib/session";

const addReorderSchema = z.object({
	productId: z.string().trim().min(1),
	branchId: z.string().trim().min(1).default("main"),
	requestedQty: z.coerce.number().int().min(1).max(100_000).optional(),
	note: z.string().trim().max(300).optional(),
});

const patchReorderSchema = z.object({
	id: z.string().trim().min(1),
	requestedQty: z.coerce.number().int().min(1).max(100_000).optional(),
	note: z.string().trim().max(300).nullable().optional(),
	status: z.enum(["pending", "ordered"]).optional(),
});

export async function GET(req: NextRequest) {
	try {
		const auth = await requireMasterAdmin(req);
		if (auth.errorResponse) return auth.errorResponse;

		const rows = await db
			.select({
				id: reorderQueue.id,
				productId: reorderQueue.productId,
				branchId: reorderQueue.branchId,
				requestedQty: reorderQueue.requestedQty,
				note: reorderQueue.note,
				status: reorderQueue.status,
				createdAt: reorderQueue.createdAt,
				productName: products.name,
				sku: products.sku,
				bikeModel: products.bikeModel,
				costPrice: products.costPrice,
				wholesalePrice: products.wholesalePrice,
				lowStockThreshold: products.lowStockThreshold,
				unit: products.unit,
				branchName: branches.name,
				branchShortName: branches.shortName,
			})
			.from(reorderQueue)
			.innerJoin(products, eq(reorderQueue.productId, products.id))
			.innerJoin(branches, eq(reorderQueue.branchId, branches.id))
			.where(eq(reorderQueue.status, "pending"))
			.orderBy(desc(reorderQueue.createdAt));

		const pendingProdIds = Array.from(new Set(rows.map((r) => r.productId)));
		const branchStocks =
			pendingProdIds.length > 0
				? await db
						.select({
							productId: productBranchStock.productId,
							branchId: productBranchStock.branchId,
							stockQuantity: productBranchStock.stockQuantity,
						})
						.from(productBranchStock)
						.where(inArray(productBranchStock.productId, pendingProdIds))
				: [];

		const stockMap = new Map(
			branchStocks.map((s) => [`${s.productId}:${s.branchId}`, s.stockQuantity])
		);

		const data = rows.map((r) => ({
			...r,
			costPrice: Number(r.costPrice || 0),
			wholesalePrice: Number(r.wholesalePrice || 0),
			currentBranchStock: stockMap.get(`${r.productId}:${r.branchId}`) ?? 0,
		}));

		return NextResponse.json({ success: true, data });
	} catch (error) {
		console.error("GET /api/reorder-list error:", error);
		return NextResponse.json(
			{ success: false, error: "Failed to fetch reorder list" },
			{ status: 500 }
		);
	}
}

export async function POST(req: NextRequest) {
	try {
		const auth = await requirePermission(req, ["counter", "orders"]);
		if (auth.errorResponse) return auth.errorResponse;

		const body = await req.json();
		const parsed = addReorderSchema.safeParse(body);
		if (!parsed.success) {
			return NextResponse.json(
				{ success: false, error: parsed.error.issues[0]?.message || "Invalid reorder payload" },
				{ status: 400 }
			);
		}

		const { productId, note } = parsed.data;
		const branchId =
			auth.user.userType === "staff" ? auth.user.branchId : parsed.data.branchId;

		const [prod] = await db
			.select({ id: products.id, name: products.name, lowStockThreshold: products.lowStockThreshold })
			.from(products)
			.where(eq(products.id, productId))
			.limit(1);

		if (!prod) {
			return NextResponse.json({ success: false, error: "Product not found" }, { status: 404 });
		}

		const [existing] = await db
			.select()
			.from(reorderQueue)
			.where(
				and(
					eq(reorderQueue.productId, productId),
					eq(reorderQueue.branchId, branchId),
					eq(reorderQueue.status, "pending")
				)
			)
			.limit(1);

		if (existing) {
			const nextQty = parsed.data.requestedQty ?? existing.requestedQty;
			await db
				.update(reorderQueue)
				.set({
					requestedQty: nextQty,
					note: note ?? existing.note,
					updatedAt: new Date(),
				})
				.where(eq(reorderQueue.id, existing.id));

			return NextResponse.json({
				success: true,
				id: existing.id,
				alreadyQueued: true,
				message: `${prod.name} is already in your Reorder List.`,
			});
		}

		const id = `REQ-${crypto.randomUUID().slice(0, 8).toUpperCase()}`;
		const defaultQty = parsed.data.requestedQty ?? Math.max(10, prod.lowStockThreshold || 10);

		await db.insert(reorderQueue).values({
			id,
			productId,
			branchId,
			requestedQty: defaultQty,
			note: note || null,
			status: "pending",
		});

		return NextResponse.json(
			{
				success: true,
				id,
				message: `${prod.name} added to Vendor Reorder List.`,
			},
			{ status: 201 }
		);
	} catch (error) {
		console.error("POST /api/reorder-list error:", error);
		return NextResponse.json(
			{ success: false, error: "Failed to add to reorder list" },
			{ status: 500 }
		);
	}
}

export async function PATCH(req: NextRequest) {
	try {
		const auth = await requireMasterAdmin(req);
		if (auth.errorResponse) return auth.errorResponse;

		const body = await req.json();
		const parsed = patchReorderSchema.safeParse(body);
		if (!parsed.success) {
			return NextResponse.json(
				{ success: false, error: parsed.error.issues[0]?.message || "Invalid payload" },
				{ status: 400 }
			);
		}

		const { id, requestedQty, note, status } = parsed.data;
		const updates: Record<string, unknown> = { updatedAt: new Date() };
		if (requestedQty !== undefined) updates.requestedQty = requestedQty;
		if (note !== undefined) updates.note = note;
		if (status !== undefined) updates.status = status;

		await db.update(reorderQueue).set(updates).where(eq(reorderQueue.id, id));
		return NextResponse.json({ success: true });
	} catch (error) {
		console.error("PATCH /api/reorder-list error:", error);
		return NextResponse.json(
			{ success: false, error: "Failed to update reorder item" },
			{ status: 500 }
		);
	}
}

export async function DELETE(req: NextRequest) {
	try {
		const auth = await requireMasterAdmin(req);
		if (auth.errorResponse) return auth.errorResponse;

		const clearAll = req.nextUrl.searchParams.get("clear") === "true";
		const id = req.nextUrl.searchParams.get("id");

		if (clearAll) {
			await db.delete(reorderQueue).where(eq(reorderQueue.status, "pending"));
			return NextResponse.json({ success: true });
		}

		if (!id) {
			return NextResponse.json({ success: false, error: "id is required" }, { status: 400 });
		}

		await db.delete(reorderQueue).where(eq(reorderQueue.id, id));
		return NextResponse.json({ success: true });
	} catch (error) {
		console.error("DELETE /api/reorder-list error:", error);
		return NextResponse.json(
			{ success: false, error: "Failed to delete reorder item" },
			{ status: 500 }
		);
	}
}
