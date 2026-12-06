"use server";

import crypto from "node:crypto";
import { cookies } from "next/headers";
import { ADMIN_COOKIE_NAME, signAdminSessionToken } from "@/lib/session";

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
	const tracker = failedLoginAttempts.get(emailInput || "__empty__");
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

	if (!emailOk || !passwordOk) {
		const key = emailInput || "__empty__";
		const prev = failedLoginAttempts.get(key);
		if (!prev || now >= prev.resetAt) {
			failedLoginAttempts.set(key, { count: 1, resetAt: now + LOGIN_WINDOW_MS });
		} else {
			failedLoginAttempts.set(key, { count: prev.count + 1, resetAt: prev.resetAt });
		}
		return {
			success: false,
			error: "Invalid email or password.",
		};
	}

	failedLoginAttempts.delete(emailInput);

	const adminUser = {
		name: "Shahmeer (Owner)",
		email: targetEmail,
		role: "Administrator",
	};

	const sessionToken = await signAdminSessionToken(adminUser);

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
		user: adminUser,
	};
}

export async function logoutAdminAction() {
	const cookieStore = await cookies();
	cookieStore.delete(ADMIN_COOKIE_NAME);
	return { success: true };
}
