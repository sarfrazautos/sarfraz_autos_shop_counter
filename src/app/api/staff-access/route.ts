import { financialChange } from "@/lib/financial-history";
import crypto from "node:crypto";
import { NextRequest, NextResponse } from "next/server";
import { z } from "zod";
import { desc, eq } from "drizzle-orm";
import { db } from "@/db";
import { branches, staffAccounts, teamMembers } from "@/schema";
import { requireMasterAdmin } from "@/lib/session";
import { hashPasswordAsync } from "@/lib/password";

import { counterOptions, isCounterOption } from "@/lib/scheme-permission";

const staffAccess = z.array(z.enum(["counter", "orders", "sale-returns", "trade-schemes", ...counterOptions]))
	.min(1, "Select at least one allowed page")
	.refine(keys => !keys.some(isCounterOption) || keys.includes("counter"),
		"Counter permissions require Shop Counter access.");

const createStaffSchema = z.object({
	teamMemberId: z.string().min(1, "Employee selection is required"),
	email: z.string().trim().email("Valid email address is required"),
	password: z
		.string()
		.min(8, "Password must be at least 8 characters")
		.max(128, "Password is too long"),
	branchId: z.string().min(1, "Branch selection is required"),
	allowedPages: staffAccess,
	isActive: z.boolean().optional(),
});

const updateStaffSchema = z.object({
	id: z.string().min(1),
	email: z.string().trim().email("Valid email address is required").optional(),
	password: z
		.string()
		.min(8, "Password must be at least 8 characters")
		.max(128, "Password is too long")
		.optional()
		.or(z.literal("")),
	branchId: z.string().min(1).optional(),
	allowedPages: staffAccess.optional(),
	isActive: z.boolean().optional(),
});

export async function GET(req: NextRequest) {
	try {
		const auth = await requireMasterAdmin(req);
		if (auth.errorResponse) return auth.errorResponse;

		const [accounts, members, branchList] = await Promise.all([
			db
				.select({
					id: staffAccounts.id,
					teamMemberId: staffAccounts.teamMemberId,
					email: staffAccounts.email,
					role: staffAccounts.role,
					branchId: staffAccounts.branchId,
					allowedPages: staffAccounts.allowedPages,
					isActive: staffAccounts.isActive,
					lastLoginAt: staffAccounts.lastLoginAt,
					createdAt: staffAccounts.createdAt,
					memberName: teamMembers.name,
					memberRole: teamMembers.role,
					memberPhone: teamMembers.phone,
					branchName: branches.name,
					branchShortName: branches.shortName,
				})
				.from(staffAccounts)
				.innerJoin(teamMembers, eq(staffAccounts.teamMemberId, teamMembers.id))
				.innerJoin(branches, eq(staffAccounts.branchId, branches.id))
				.orderBy(desc(staffAccounts.createdAt)),
			db
				.select({
					id: teamMembers.id,
					name: teamMembers.name,
					role: teamMembers.role,
					email: teamMembers.email,
					phone: teamMembers.phone,
					branchId: teamMembers.branchId,
					status: teamMembers.status,
				})
				.from(teamMembers),
			db
				.select({
					id: branches.id,
					name: branches.name,
					shortName: branches.shortName,
				})
				.from(branches).where(eq(branches.id, "main")),
		]);

		return NextResponse.json({
			success: true,
			accounts,
			teamMembers: members,
			branches: branchList,
		});
	} catch (error) {
		console.error("GET /api/staff-access error:", error);
		return NextResponse.json(
			{ success: false, error: "Failed to load staff access accounts" },
			{ status: 500 }
		);
	}
}

export async function POST(req: NextRequest) {
	try {
		const auth = await requireMasterAdmin(req);
		if (auth.errorResponse) return auth.errorResponse;

		const body = await req.json();
		const parsed = createStaffSchema.safeParse(body);
		if (!parsed.success) {
			return NextResponse.json(
				{
					success: false,
					error: parsed.error.issues[0]?.message || "Invalid input",
				},
				{ status: 400 }
			);
		}

		const { teamMemberId, allowedPages, password } = parsed.data;
		const branchId = "main";
		const normalizedEmail = parsed.data.email.trim().toLowerCase();
		const adminEmail = (process.env.ADMIN_EMAIL || "admin@sarfrazautos-counter.com")
			.trim()
			.toLowerCase();

		if (normalizedEmail === adminEmail) {
			return NextResponse.json(
				{ success: false, error: "Cannot use the Master Admin email for a staff account." },
				{ status: 400 }
			);
		}

		const [member] = await db
			.select()
			.from(teamMembers)
			.where(eq(teamMembers.id, teamMemberId))
			.limit(1);
		if (!member) {
			return NextResponse.json(
				{ success: false, error: "Selected employee does not exist." },
				{ status: 404 }
			);
		}

		const [branch] = await db
			.select()
			.from(branches)
			.where(eq(branches.id, branchId))
			.limit(1);
		if (!branch) {
			return NextResponse.json(
				{ success: false, error: "Selected branch does not exist." },
				{ status: 404 }
			);
		}

		const [existingByMember] = await db
			.select({ id: staffAccounts.id })
			.from(staffAccounts)
			.where(eq(staffAccounts.teamMemberId, teamMemberId))
			.limit(1);
		if (existingByMember) {
			return NextResponse.json(
				{ success: false, error: "This employee already has a login account. Edit it below instead." },
				{ status: 409 }
			);
		}

		const [existingByEmail] = await db
			.select({ id: staffAccounts.id })
			.from(staffAccounts)
			.where(eq(staffAccounts.email, normalizedEmail))
			.limit(1);
		if (existingByEmail) {
			return NextResponse.json(
				{ success: false, error: "An account with this email already exists." },
				{ status: 409 }
			);
		}

		const id = `STF-${crypto.randomUUID().slice(0, 8).toUpperCase()}`;
		const passwordHash = await hashPasswordAsync(password);

		await db.insert(staffAccounts).values({
			id,
			teamMemberId,
			email: normalizedEmail,
			passwordHash,
			role: member.role || "Staff",
			branchId,
			allowedPages: Array.from(new Set(allowedPages)),
			isActive: parsed.data.isActive ?? true,
		});

		return NextResponse.json(
			{ success: true, id, message: "Staff access account created successfully." },
			{ status: 201 }
		);
	} catch (error) {
		console.error("POST /api/staff-access error:", error);
		return NextResponse.json(
			{ success: false, error: "Failed to create staff access account" },
			{ status: 500 }
		);
	}
}

export async function PATCH(req: NextRequest) {
	try {
		const auth = await requireMasterAdmin(req);
		if (auth.errorResponse) return auth.errorResponse;

		const body = await req.json();
		const parsed = updateStaffSchema.safeParse(body);
		if (!parsed.success) {
			return NextResponse.json(
				{
					success: false,
					error: parsed.error.issues[0]?.message || "Invalid input",
				},
				{ status: 400 }
			);
		}

		const { id, email, password, allowedPages, isActive } = parsed.data;
		const branchId = "main";
		const [existing] = await db
			.select()
			.from(staffAccounts)
			.where(eq(staffAccounts.id, id))
			.limit(1);
		if (!existing) {
			return NextResponse.json(
				{ success: false, error: "Staff account not found." },
				{ status: 404 }
			);
		}

		const updates: Record<string, unknown> = {
			updatedAt: new Date(),
		};

		if (email) {
			const normalizedEmail = email.trim().toLowerCase();
			const adminEmail = (process.env.ADMIN_EMAIL || "admin@sarfrazautos-counter.com")
				.trim()
				.toLowerCase();
			if (normalizedEmail === adminEmail) {
				return NextResponse.json(
					{ success: false, error: "Cannot use the Master Admin email." },
					{ status: 400 }
				);
			}
			const [conflict] = await db
				.select({ id: staffAccounts.id })
				.from(staffAccounts)
				.where(eq(staffAccounts.email, normalizedEmail))
				.limit(1);
			if (conflict && conflict.id !== id) {
				return NextResponse.json(
					{ success: false, error: "Another staff account already uses this email." },
					{ status: 409 }
				);
			}
			updates.email = normalizedEmail;
		}

		if (password && password.length >= 8) {
			updates.passwordHash = await hashPasswordAsync(password);
		}

		if (branchId) {
			const [branch] = await db
				.select({ id: branches.id })
				.from(branches)
				.where(eq(branches.id, branchId))
				.limit(1);
			if (!branch) {
				return NextResponse.json(
					{ success: false, error: "Selected branch not found." },
					{ status: 404 }
				);
			}
			updates.branchId = branchId;
		}

		if (allowedPages) {
			updates.allowedPages = Array.from(new Set(allowedPages));
		}

		if (typeof isActive === "boolean") {
			updates.isActive = isActive;
		}

		await financialChange("Staff", id, auth.user.email, tx =>
			tx.update(staffAccounts).set(updates).where(eq(staffAccounts.id, id)));


		return NextResponse.json({
			success: true,
			message: "Staff access updated successfully.",
		});
	} catch (error) {
		console.error("PATCH /api/staff-access error:", error);
		return NextResponse.json(
			{ success: false, error: "Failed to update staff access" },
			{ status: 500 }
		);
	}
}

export async function DELETE(req: NextRequest) {
	try {
		const auth = await requireMasterAdmin(req);
		if (auth.errorResponse) return auth.errorResponse;

		const id = req.nextUrl.searchParams.get("id");
		if (!id) {
			return NextResponse.json(
				{ success: false, error: "Account id is required." },
				{ status: 400 }
			);
		}

		const deleted = await financialChange("Staff", id, auth.user.email, tx => tx
			.delete(staffAccounts)
			.where(eq(staffAccounts.id, id))
			.returning({ id: staffAccounts.id, email: staffAccounts.email }));

		if (deleted.length === 0) {
			return NextResponse.json(
				{ success: false, error: "Staff account not found." },
				{ status: 404 }
			);
		}

		return NextResponse.json({
			success: true,
			message: "Staff access removed.",
		});
	} catch (error) {
		console.error("DELETE /api/staff-access error:", error);
		return NextResponse.json(
			{ success: false, error: "Failed to remove staff access" },
			{ status: 500 }
		);
	}
}
