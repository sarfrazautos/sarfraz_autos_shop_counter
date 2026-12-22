import { cookies, headers } from "next/headers";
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

export async function signAdminSessionToken(user: AdminSessionUser): Promise<string> {
	const now = Date.now();
	const payload: SessionPayload = {
		sub: user.email,
		name: user.name,
		role: user.role,
		userType: user.userType,
		teamMemberId: user.teamMemberId,
		branchId: user.branchId,
		allowedPages: user.allowedPages,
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

		const isStaff = payload.userType === "staff";
		return {
			email: payload.sub,
			name: payload.name || "Administrator",
			role: payload.role || "Administrator",
			userType: isStaff ? "staff" : "admin",
			teamMemberId: payload.teamMemberId,
			branchId: payload.branchId || (isStaff ? "main" : "all"),
			allowedPages: Array.isArray(payload.allowedPages)
				? payload.allowedPages
				: isStaff
					? []
					: ["*"],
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

	const customUser = await verifyAdminSessionToken(token);
	if (customUser) return customUser;

	// 2. Fallback: verify Better Auth session cookie if present
	const cookieStore = req ? req.cookies : await cookies();
	const betterAuthCookie =
		cookieStore.get("__Secure-better-auth.session_token")?.value ||
		cookieStore.get("better-auth.session_token")?.value;

	if (betterAuthCookie) {
		try {
			const { auth } = await import("@/lib/auth");
			const reqHeaders = req ? req.headers : await headers();
			const session = await auth.api.getSession({ headers: reqHeaders });
			const allowedAdminEmail = (process.env.ADMIN_EMAIL || "admin@sarfrazautos-counter.com")
				.trim()
				.toLowerCase();
			if (
				session?.user?.email &&
				session.user.email.trim().toLowerCase() === allowedAdminEmail
			) {
				return {
					email: session.user.email,
					name: session.user.name || "Administrator",
					role: "Administrator",
					userType: "admin",
					branchId: "all",
					allowedPages: ["*"],
				};
			}
		} catch {
			return null;
		}
	}

	return null;
}

const staffCheckCache = new Map<
	string,
	{ active: boolean; branchId: string; allowedPages: string[]; expiresAt: number }
>();

export async function invalidateStaffSessionCache(email?: string): Promise<void> {
	if (email) {
		staffCheckCache.delete(email.trim().toLowerCase());
	} else {
		staffCheckCache.clear();
	}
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
	// Live revocation & permission refresh for staff accounts (no DB schema migration required)
	if (user.userType === "staff") {
		const cacheKey = user.email.trim().toLowerCase();
		const now = Date.now();
		let cached = staffCheckCache.get(cacheKey);
		if (!cached || now >= cached.expiresAt) {
			if (staffCheckCache.size > 500) {
				for (const [k, v] of staffCheckCache.entries()) {
					if (now >= v.expiresAt) staffCheckCache.delete(k);
				}
			}
			try {
				const { db } = await import("@/db");
				const { staffAccounts } = await import("@/schema");
				const { eq } = await import("drizzle-orm");
				const [row] = await db
					.select({
						isActive: staffAccounts.isActive,
						branchId: staffAccounts.branchId,
						allowedPages: staffAccounts.allowedPages,
					})
					.from(staffAccounts)
					.where(eq(staffAccounts.email, cacheKey))
					.limit(1);
				cached = row
					? {
							active: Boolean(row.isActive),
							branchId: row.branchId,
							allowedPages: Array.isArray(row.allowedPages) ? row.allowedPages : [],
							expiresAt: now + 15_000,
						}
					: { active: false, branchId: "main", allowedPages: [], expiresAt: now + 15_000 };
				staffCheckCache.set(cacheKey, cached);
			} catch {
				// Leave token payload as fallback only if transient DB lookup fails
			}
		}
		if (cached && !cached.active) {
			return {
				errorResponse: NextResponse.json(
					{ success: false, error: "Unauthorized: Staff account has been disabled or removed." },
					{ status: 401 }
				),
			};
		}
		if (cached) {
			return {
				user: {
					...user,
					branchId: cached.branchId,
					allowedPages: cached.allowedPages,
				},
			};
		}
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
	const firstPage = user.allowedPages[0] || "counter";
	if (firstPage === "counter") return "/dashboard/counter";
	if (firstPage === "orders") return "/dashboard/orders";
	if (firstPage === "sale-returns") return "/dashboard/sale-returns";
	if (firstPage === "trade-schemes") return "/dashboard/trade-schemes";
	return "/dashboard/counter";
}

/**
 * Generates a deterministic HMAC device token for a delivery rider so location pings
 * can be authenticated without an admin cookie.
 */
export async function generateRiderDeviceToken(riderId: string): Promise<string> {
	const enc = new TextEncoder();
	const key = await importHmacKey(getSigningSecret());
	const sig = await crypto.subtle.sign("HMAC", key, enc.encode(`rider:${riderId}`));
	return toBase64Url(new Uint8Array(sig)).slice(0, 24);
}

export async function verifyRiderDeviceToken(riderId: string, token?: string | null): Promise<boolean> {
	if (!token) return false;
	try {
		const expected = await generateRiderDeviceToken(riderId);
		if (token.length !== expected.length) return false;
		let diff = 0;
		for (let i = 0; i < token.length; i++) {
			diff |= token.charCodeAt(i) ^ expected.charCodeAt(i);
		}
		return diff === 0;
	} catch {
		return false;
	}
}
