const rateBuckets = new Map<string, { count: number; resetAt: number }>();

export function checkRateLimit(key: string, maxRequests: number, windowMs: number): boolean {
	const now = Date.now();
	if (rateBuckets.size > 1000) {
		for (const [k, v] of rateBuckets.entries()) {
			if (now >= v.resetAt) rateBuckets.delete(k);
		}
	}
	const bucket = rateBuckets.get(key);
	if (!bucket || now >= bucket.resetAt) {
		rateBuckets.set(key, { count: 1, resetAt: now + windowMs });
		return true;
	}
	if (bucket.count >= maxRequests) {
		return false;
	}
	bucket.count += 1;
	return true;
}

export function isPdfMagic(bytes: Uint8Array): boolean {
	// %PDF-
	return (
		bytes.length >= 5 &&
		bytes[0] === 0x25 &&
		bytes[1] === 0x50 &&
		bytes[2] === 0x44 &&
		bytes[3] === 0x46 &&
		bytes[4] === 0x2d
	);
}

export function isImageMagic(bytes: Uint8Array, mime: string): boolean {
	if (bytes.length < 12) return false;
	// JPEG: FF D8 FF
	if (mime === "image/jpeg" || mime === "image/jpg") {
		return bytes[0] === 0xff && bytes[1] === 0xd8 && bytes[2] === 0xff;
	}
	// PNG: 89 50 4E 47 0D 0A 1A 0A
	if (mime === "image/png") {
		return (
			bytes[0] === 0x89 &&
			bytes[1] === 0x50 &&
			bytes[2] === 0x4e &&
			bytes[3] === 0x47 &&
			bytes[4] === 0x0d &&
			bytes[5] === 0x0a &&
			bytes[6] === 0x1a &&
			bytes[7] === 0x0a
		);
	}
	// WebP: RIFF....WEBP
	if (mime === "image/webp") {
		return (
			bytes[0] === 0x52 &&
			bytes[1] === 0x49 &&
			bytes[2] === 0x46 &&
			bytes[3] === 0x46 &&
			bytes[8] === 0x57 &&
			bytes[9] === 0x45 &&
			bytes[10] === 0x42 &&
			bytes[11] === 0x50
		);
	}
	return false;
}

export function isSpreadsheetMagic(bytes: Uint8Array, ext: string): boolean {
	if (ext === ".csv") {
		// Reject binary executables, archives, PDFs, or NUL-byte payloads disguised as CSV
		if (bytes.length >= 2 && bytes[0] === 0x4d && bytes[1] === 0x5a) return false; // MZ
		if (bytes.length >= 4 && bytes[0] === 0x7f && bytes[1] === 0x45 && bytes[2] === 0x4c && bytes[3] === 0x46) return false; // ELF
		if (bytes.length >= 4 && bytes[0] === 0x50 && bytes[1] === 0x4b && bytes[2] === 0x03 && bytes[3] === 0x04) return false; // ZIP
		if (isPdfMagic(bytes)) return false;
		const sampleLen = Math.min(bytes.length, 4096);
		for (let i = 0; i < sampleLen; i++) {
			if (bytes[i] === 0x00) return false;
		}
		return true;
	}
	if (ext === ".xlsx") {
		// PK zip header: 50 4B 03 04
		return bytes.length >= 4 && bytes[0] === 0x50 && bytes[1] === 0x4b && bytes[2] === 0x03 && bytes[3] === 0x04;
	}
	if (ext === ".xls") {
		// OLE2 Compound File: D0 CF 11 E0
		return bytes.length >= 4 && bytes[0] === 0xd0 && bytes[1] === 0xcf && bytes[2] === 0x11 && bytes[3] === 0xe0;
	}
	return false;
}
