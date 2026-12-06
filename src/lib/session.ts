import { cookies, headers } from "next/headers";
import { NextRequest, NextResponse } from "next/server";

export interface AdminSessionUser {
	email: string;
	name: string;
	role: string;
}

interface SessionPayload {
	sub: string;
	name: string;
	role: string;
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

		return {
			email: payload.sub,
			name: payload.name || "Administrator",
			role: payload.role || "Administrator",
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
	const betterAuthCookie = req
		? req.cookies.get("better-auth.session_token")?.value
		: (await cookies()).get("better-auth.session_token")?.value;

	if (betterAuthCookie) {
		try {
			const { auth } = await import("@/lib/auth");
			const reqHeaders = req ? req.headers : await headers();
			const session = await auth.api.getSession({ headers: reqHeaders });
			if (session?.user) {
				return {
					email: session.user.email,
					name: session.user.name || "Administrator",
					role: "Administrator",
				};
			}
		} catch {
			return null;
		}
	}

	return null;
}

export async function requireAdmin(
	req?: NextRequest
): Promise<{ user: AdminSessionUser; errorResponse?: never } | { user?: never; errorResponse: NextResponse }> {
	const user = await getAdminSession(req);
	if (!user) {
		return {
			errorResponse: NextResponse.json(
				{
					success: false,
					error: "Unauthorized: Administrator authentication required.",
				},
				{ status: 401 }
			),
		};
	}
	return { user };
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
	const expected = await generateRiderDeviceToken(riderId);
	if (token.length !== expected.length) return false;
	let diff = 0;
	for (let i = 0; i < token.length; i++) {
		diff |= token.charCodeAt(i) ^ expected.charCodeAt(i);
	}
	return diff === 0;
}
