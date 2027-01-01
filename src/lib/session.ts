import { SCHEME_OVERRIDE } from "@/lib/scheme-permission";
import { cookies } from "next/headers";
import { NextRequest, NextResponse } from "next/server";

export type SessionUserType = "admin" | "staff";

export interface AdminSessionUser {
	email: string;
	name: string;
	role: string;
	userType: SessionUserType;
	teamMemberId?: string;
	branchId: string;
	allowedPages: string[];
}

interface SessionPayload {
	sub: string;
	name: string;
	role: string;
	userType?: SessionUserType;
	teamMemberId?: string;
	branchId?: string;
	allowedPages?: string[];
	binding: string;
	iat: number;
	exp: number;
}

export const ADMIN_COOKIE_NAME = "sarfraz_auth_session";
const SESSION_TTL_MS = 7 * 24 * 60 * 60 * 1000; // 7 days

function getSigningSecret(): string {
	const secret = process.env.BETTER_AUTH_SECRET;
	if (!secret || secret.trim().length < 16) {
		throw new Error("BETTER_AUTH_SECRET must be configured with at least 16 characters.");
	}
	return secret;
}

function toBase64Url(bytes: Uint8Array): string {
	let binary = "";
	for (let i = 0; i < bytes.length; i++) {
		binary += String.fromCharCode(bytes[i]);
	}
	return btoa(binary).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
}

function fromBase64Url(str: string): Uint8Array {
	const padded = str.replace(/-/g, "+").replace(/_/g, "/") + "=".repeat((4 - (str.length % 4)) % 4);
	const binary = atob(padded);
	const bytes = new Uint8Array(binary.length);
	for (let i = 0; i < binary.length; i++) {
		bytes[i] = binary.charCodeAt(i);
	}
	return bytes;
}

async function importHmacKey(secret: string): Promise<CryptoKey> {
	const enc = new TextEncoder();
	return crypto.subtle.importKey(
		"raw",
		enc.encode(secret),
		{ name: "HMAC", hash: "SHA-256" },
		false,
		["sign", "verify"]
	);
}

async function credentialBinding(email: string, issued: number, credential: string) {
	const key = await importHmacKey(getSigningSecret());
	const bytes = new TextEncoder().encode(JSON.stringify(["shop-login", email, issued, credential]));
	return toBase64Url(new Uint8Array(await crypto.subtle.sign("HMAC", key, bytes)));
}

export async function signAdminSessionToken(user: AdminSessionUser, credential: string): Promise<string> {
	const now = Date.now();
	const payload: SessionPayload = {
		sub: user.email,
		name: user.name,
		role: user.role,
		userType: user.userType,
		teamMemberId: user.teamMemberId,
		branchId: user.branchId,
		allowedPages: user.allowedPages,
		binding: await credentialBinding(user.email, now, credential),
		iat: now,
		exp: now + SESSION_TTL_MS,
	};
	const enc = new TextEncoder();
	const payloadB64 = toBase64Url(enc.encode(JSON.stringify(payload)));
	const key = await importHmacKey(getSigningSecret());
	const sigBuffer = await crypto.subtle.sign("HMAC", key, enc.encode(payloadB64));
	const sigB64 = toBase64Url(new Uint8Array(sigBuffer));
	return `${payloadB64}.${sigB64}`;
}

export async function verifyAdminSessionToken(token?: string | null): Promise<AdminSessionUser | null> {
	if (!token || typeof token !== "string") return null;
	const parts = token.split(".");
	if (parts.length !== 2) return null;

	const [payloadB64, sigB64] = parts;
	if (!payloadB64 || !sigB64) return null;

	try {
		const secret = getSigningSecret();
		const key = await importHmacKey(secret);
		const enc = new TextEncoder();
		const sigBytes = fromBase64Url(sigB64);
		const valid = await crypto.subtle.verify(
			"HMAC",
			key,
			sigBytes.buffer as ArrayBuffer,
			enc.encode(payloadB64)
		);
		if (!valid) return null;

		const payloadJson = new TextDecoder().decode(fromBase64Url(payloadB64));
		const payload = JSON.parse(payloadJson) as SessionPayload;
		if (!payload?.sub || !payload?.exp || Date.now() > payload.exp) {
			return null;
		}

		if (!payload.binding) return null;
		if (payload.userType === "staff") {
			const { db } = await import("@/db");
			const { staffAccounts } = await import("@/schema");
			const { eq } = await import("drizzle-orm");
			const row = await db.query.staffAccounts.findFirst({ where: eq(staffAccounts.email, payload.sub) });
			if (!row?.isActive || row.teamMemberId !== payload.teamMemberId) return null;
			const credential = JSON.stringify([row.id, row.passwordHash, row.updatedAt]);
			if (payload.binding !== await credentialBinding(payload.sub, payload.iat, credential)) return null;
			return { email: row.email, name: payload.name, role: payload.role, userType: "staff",
				teamMemberId: row.teamMemberId, branchId: row.branchId, allowedPages: row.allowedPages };
		}
		const password = process.env.ADMIN_PASSWORD;
		const owner = (process.env.ADMIN_EMAIL || "admin@sarfrazautos-counter.com").trim().toLowerCase();
		if (!password || payload.sub !== owner || payload.userType !== "admin" ||
			payload.binding !== await credentialBinding(owner, payload.iat, password)) return null;
		return {
			email: payload.sub,
			name: payload.name || "Administrator",
			role: payload.role || "Administrator",
			userType: "admin", branchId: "all", allowedPages: ["*"],
		};
	} catch {
		return null;
	}
}

export async function getAdminSession(req?: NextRequest): Promise<AdminSessionUser | null> {
	// 1. Check signed sarfraz_auth_session cookie
	let token: string | undefined;
	if (req) {
		token = req.cookies.get(ADMIN_COOKIE_NAME)?.value;
	} else {
		const cookieStore = await cookies();
		token = cookieStore.get(ADMIN_COOKIE_NAME)?.value;
	}

	return verifyAdminSessionToken(token);
}

export async function requireSession(
	req?: NextRequest
): Promise<{ user: AdminSessionUser; errorResponse?: never } | { user?: never; errorResponse: NextResponse }> {
	const user = await getAdminSession(req);
	if (!user) {
		return {
			errorResponse: NextResponse.json(
				{
					success: false,
					error: "Unauthorized: Authentication required.",
				},
				{ status: 401 }
			),
		};
	}
	return { user };
}

export async function requireAdmin(
	req?: NextRequest
): Promise<{ user: AdminSessionUser; errorResponse?: never } | { user?: never; errorResponse: NextResponse }> {
	const auth = await requireSession(req);
	if (auth.errorResponse) return auth;
	if (auth.user.userType !== "admin") {
		return {
			errorResponse: NextResponse.json(
				{
					success: false,
					error: "Forbidden: Administrator privileges required.",
				},
				{ status: 403 }
			),
		};
	}
	return { user: auth.user };
}

export async function requireMasterAdmin(
	req?: NextRequest
): Promise<{ user: AdminSessionUser; errorResponse?: never } | { user?: never; errorResponse: NextResponse }> {
	return requireAdmin(req);
}

export async function requirePermission(
	req: NextRequest | undefined,
	requiredPages: string | string[]
): Promise<{ user: AdminSessionUser; errorResponse?: never } | { user?: never; errorResponse: NextResponse }> {
	const auth = await requireSession(req);
	if (auth.errorResponse) return auth;
	if (auth.user.userType === "admin") {
		return { user: auth.user };
	}
	const list = Array.isArray(requiredPages) ? requiredPages : [requiredPages];
	const allowed = list.some((p) => auth.user.allowedPages.includes(p));
	if (!allowed) {
		return {
			errorResponse: NextResponse.json(
				{
					success: false,
					error: "Forbidden: You do not have permission for this module.",
				},
				{ status: 403 }
			),
		};
	}
	return { user: auth.user };
}

export function getDefaultLandingPath(user: AdminSessionUser): string {
	if (user.userType === "admin") return "/dashboard";
	const firstPage = user.allowedPages.find(key => key !== SCHEME_OVERRIDE) || "counter";
	if (firstPage === "counter") return "/dashboard/counter";
	if (firstPage === "orders") return "/dashboard/orders";
	if (firstPage === "sale-returns") return "/dashboard/sale-returns";
	if (firstPage === "trade-schemes") return "/dashboard/trade-schemes";
	return "/dashboard/counter";
}

export async function verifyRiderDeviceToken(riderId: string, token?: string | null): Promise<boolean> {
	if (!token) return false;
	try {
		const { db } = await import("@/db");
		const { riderDeviceTokens } = await import("@/schema");
		const { and, eq, gt } = await import("drizzle-orm");
		const digest = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(token));
		const hash = Array.from(new Uint8Array(digest), b => b.toString(16).padStart(2, "0")).join("");
		return Boolean(await db.query.riderDeviceTokens.findFirst({
			columns: { id: true },
			where: and(eq(riderDeviceTokens.riderId, riderId), eq(riderDeviceTokens.tokenHash, hash),
				eq(riderDeviceTokens.isRevoked, false), gt(riderDeviceTokens.expiresAt, new Date()))
		}));
	} catch {
		return false;
	}
}
