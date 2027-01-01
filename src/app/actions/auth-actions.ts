"use server";

import crypto from "node:crypto";
import { cookies, headers } from "next/headers";
import { eq } from "drizzle-orm";
import { db } from "@/db";
import { staffAccounts, teamMembers } from "@/schema";
import { verifyPasswordAsync } from "@/lib/password";
import {
	ADMIN_COOKIE_NAME,
	getDefaultLandingPath,
	signAdminSessionToken,
	type AdminSessionUser,
} from "@/lib/session";

const LOGIN_WINDOW_MS = 15 * 60 * 1000;
const MAX_FAILED_ATTEMPTS = 5;
const failedLoginAttempts = new Map<string, { count: number; resetAt: number }>();

function timingSafeMatch(a: string, b: string): boolean {
	const hashA = crypto.createHash("sha256").update(a).digest();
	const hashB = crypto.createHash("sha256").update(b).digest();
	return crypto.timingSafeEqual(hashA, hashB);
}

export async function loginAdminAction(data: {
	email: string;
	password: string;
}) {
	const emailInput = (data.email || "").trim().toLowerCase();
	const passwordInput = data.password || "";

	const now = Date.now();
	if (failedLoginAttempts.size > 500) {
		for (const [k, v] of failedLoginAttempts.entries()) {
			if (now >= v.resetAt) failedLoginAttempts.delete(k);
		}
	}
	const hdrs = await headers();
	const ip =
		hdrs.get("x-forwarded-for")?.split(",")[0]?.trim() ||
		hdrs.get("x-real-ip")?.trim() ||
		"unknown";
	const rateKey = `${ip}::${emailInput || "__empty__"}`;
	const tracker = failedLoginAttempts.get(rateKey);
	if (tracker && now < tracker.resetAt && tracker.count >= MAX_FAILED_ATTEMPTS) {
		return {
			success: false,
			error: "Too many failed login attempts. Please wait 15 minutes and try again.",
		};
	}

	const targetEmail = (process.env.ADMIN_EMAIL || "admin@sarfrazautos-counter.com")
		.trim()
		.toLowerCase();
	const targetPassword = process.env.ADMIN_PASSWORD;

	if (!targetPassword || targetPassword.trim().length === 0) {
		return {
			success: false,
			error: "Server authentication is not configured. Contact system administrator.",
		};
	}

	await new Promise((res) => setTimeout(res, 400));

	const emailOk = timingSafeMatch(emailInput, targetEmail);
	const passwordOk = timingSafeMatch(passwordInput, targetPassword);

	let credential = targetPassword;
	let authenticatedUser: AdminSessionUser | null = null;

	if (emailOk && passwordOk) {
		authenticatedUser = {
			name: "Shahmeer (Owner)",
			email: targetEmail,
			role: "Administrator",
			userType: "admin",
			branchId: "all",
			allowedPages: ["*"],
		};
	} else {
		const [staffRow] = await db
			.select({
				id: staffAccounts.id,
				teamMemberId: staffAccounts.teamMemberId,
				email: staffAccounts.email,
				passwordHash: staffAccounts.passwordHash,
				updatedAt: staffAccounts.updatedAt,
				role: staffAccounts.role,
				branchId: staffAccounts.branchId,
				allowedPages: staffAccounts.allowedPages,
				isActive: staffAccounts.isActive,
				memberName: teamMembers.name,
				memberRole: teamMembers.role,
			})
			.from(staffAccounts)
			.innerJoin(teamMembers, eq(staffAccounts.teamMemberId, teamMembers.id))
			.where(eq(staffAccounts.email, emailInput))
			.limit(1);

		if (staffRow && staffRow.isActive && (await verifyPasswordAsync(passwordInput, staffRow.passwordHash))) {
			credential = JSON.stringify([staffRow.id, staffRow.passwordHash, staffRow.updatedAt]);
			const pages = Array.isArray(staffRow.allowedPages) && staffRow.allowedPages.length > 0
				? staffRow.allowedPages
				: ["counter"];

			await db
				.update(staffAccounts)
				.set({ lastLoginAt: new Date() })
				.where(eq(staffAccounts.id, staffRow.id));

			authenticatedUser = {
				name: staffRow.memberName,
				email: staffRow.email,
				role: staffRow.memberRole || "Staff Operator",
				userType: "staff",
				teamMemberId: staffRow.teamMemberId,
				branchId: staffRow.branchId,
				allowedPages: pages,
			};
		}
	}

	if (!authenticatedUser) {
		const prev = failedLoginAttempts.get(rateKey);
		if (!prev || now >= prev.resetAt) {
			failedLoginAttempts.set(rateKey, { count: 1, resetAt: now + LOGIN_WINDOW_MS });
		} else {
			failedLoginAttempts.set(rateKey, { count: prev.count + 1, resetAt: prev.resetAt });
		}
		return {
			success: false,
			error: "Invalid email or password, or account is disabled.",
		};
	}

	failedLoginAttempts.delete(rateKey);

	const sessionToken = await signAdminSessionToken(authenticatedUser, credential);

	const cookieStore = await cookies();
	cookieStore.set(ADMIN_COOKIE_NAME, sessionToken, {
		httpOnly: true,
		secure: process.env.NODE_ENV === "production",
		sameSite: "strict",
		path: "/",
		maxAge: 60 * 60 * 24 * 7,
	});

	return {
		success: true,
		user: authenticatedUser,
		redirectTo: getDefaultLandingPath(authenticatedUser),
	};
}

export async function logoutAdminAction() {
	const cookieStore = await cookies();
	cookieStore.delete(ADMIN_COOKIE_NAME);
	cookieStore.delete("better-auth.session_token");
	cookieStore.delete("__Secure-better-auth.session_token");
	return { success: true };
}
