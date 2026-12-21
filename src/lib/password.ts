import crypto from "node:crypto";
import { promisify } from "node:util";

const scryptAsync = promisify(crypto.scrypt);
const KEY_LEN = 64;

export function hashPassword(password: string): string {
	const salt = crypto.randomBytes(16).toString("hex");
	const derived = crypto.scryptSync(password, salt, KEY_LEN).toString("hex");
	return `${salt}:${derived}`;
}

export async function hashPasswordAsync(password: string): Promise<string> {
	const salt = crypto.randomBytes(16).toString("hex");
	const derived = (await scryptAsync(password, salt, KEY_LEN)) as Buffer;
	return `${salt}:${derived.toString("hex")}`;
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

export async function verifyPasswordAsync(password: string, storedHash: string): Promise<boolean> {
	if (!password || !storedHash || !storedHash.includes(":")) return false;
	const [salt, keyHex] = storedHash.split(":");
	if (!salt || !keyHex) return false;
	try {
		const keyBuffer = Buffer.from(keyHex, "hex");
		const derivedBuffer = (await scryptAsync(password, salt, KEY_LEN)) as Buffer;
		if (keyBuffer.length !== derivedBuffer.length) return false;
		return crypto.timingSafeEqual(keyBuffer, derivedBuffer);
	} catch {
		return false;
	}
}
