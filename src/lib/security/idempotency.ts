import { and, eq, gt, lt } from 'drizzle-orm';
import { db } from '@/db';
import { idempotencyKeys } from '@/schema';

const DEFAULT_TTL_MS = 10 * 60 * 1000;

export async function getIdempotencyResponse<T = Record<string, unknown>>(
	scope: string,
	rawKey?: string | null
): Promise<T | null> {
	const key = rawKey?.trim();
	if (!key || key.length > 128) return null;

	try {
		const scopedKey = `${scope}:${key}`.slice(0, 128);
		const now = new Date();
		const [row] = await db
			.select({ responseJson: idempotencyKeys.responseJson })
			.from(idempotencyKeys)
			.where(
				and(
					eq(idempotencyKeys.key, scopedKey),
					eq(idempotencyKeys.scope, scope),
					gt(idempotencyKeys.expiresAt, now)
				)
			)
			.limit(1);

		return (row?.responseJson as T | undefined) ?? null;
	} catch (err) {
		console.warn('Idempotency lookup warning:', err);
		return null;
	}
}

export async function saveIdempotencyResponse(
	scope: string,
	rawKey: string | null | undefined,
	payload: Record<string, unknown>,
	ttlMs: number = DEFAULT_TTL_MS
): Promise<void> {
	const key = rawKey?.trim();
	if (!key || key.length > 128) return;

	try {
		const scopedKey = `${scope}:${key}`.slice(0, 128);
		const now = new Date();
		const expiresAt = new Date(now.getTime() + ttlMs);

		// Opportunistically prune expired entries without blocking the caller on errors
		await db.delete(idempotencyKeys).where(lt(idempotencyKeys.expiresAt, now)).catch(() => {});

		await db
			.insert(idempotencyKeys)
			.values({
				key: scopedKey,
				scope,
				responseJson: payload,
				createdAt: now,
				expiresAt,
			})
			.onConflictDoUpdate({
				target: idempotencyKeys.key,
				set: {
					responseJson: payload,
					expiresAt,
				},
			});
	} catch (err) {
		console.warn('Idempotency save warning:', err);
	}
}
