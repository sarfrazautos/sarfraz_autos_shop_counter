import crypto from "node:crypto";

const KEY_LEN = 64;

export function hashPassword(password: string): string {
	const salt = crypto.randomBytes(16).toString("hex");
	const derived = crypto.scryptSync(password, salt, KEY_LEN).toString("hex");
	return `${salt}:${derived}`;
}

export function verifyPassword(password: string, storedHash: string): boolean {
	if (!password || !storedHash || !storedHash.includes(":")) return false;
	const [salt, keyHex] = storedHash.split(":");
	if (!salt || !keyHex) return false;
	try {
		const keyBuffer = Buffer.from(keyHex, "hex");
		const derivedBuffer = crypto.scryptSync(password, salt, KEY_LEN);
		if (keyBuffer.length !== derivedBuffer.length) return false;
		return crypto.timingSafeEqual(keyBuffer, derivedBuffer);
	} catch {
		return false;
	}
}
