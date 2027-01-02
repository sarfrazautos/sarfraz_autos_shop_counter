import { GetObjectCommand } from "@aws-sdk/client-s3";
import { TextReader, Uint8ArrayReader, ZipWriter } from "@zip.js/zip.js";
import { getR2Client, getR2Config, privateBucket } from "./r2";
import { isProofPath } from "./proof-path";
import type { Archive } from "./backup-options";

export function fileArchive(kind: Archive | "all", refs: string[], signal: AbortSignal, entries = new Map<string, Uint8Array>()) {
	const config = getR2Config();
	const prefix = config?.publicUrl + "/";
	const objects = refs.flatMap(url => {
		if (!config) return [];
		const privateFile = isProofPath(url);
		if (!privateFile && !url.startsWith(prefix)) return [];
		const key = url.slice(privateFile ? "/api/proofs/".length : prefix.length);
		if (!/^[a-z-]+\/[a-zA-Z0-9_-]+(?:\.[a-zA-Z0-9_-]+)*\.(?:jpg|jpeg|png|webp|pdf)$/i.test(key)) return [];
		const folder = key.split("/")[0];
		const allowed = kind === "all" ? ["products", "orders", "payment-slips", "slips", "vendors", "general", "bills"] :
			kind === "images" ? ["products"] :
			kind === "slips" ? ["orders", "payment-slips", "slips", "vendors", "general"] : ["bills", "vendors", "general"];
		const bucket = privateFile ? privateBucket() : config.bucketName;
		if (!allowed.includes(folder) || !bucket) return [];
		return [{ key, bucket, path: (privateFile ? "private/" : "public/") + key }];
	});
	if (!objects.length && !entries.size) return null;
	const client = config && getR2Client(config);
	const stream = new TransformStream<Uint8Array, Uint8Array>();
	const output = stream.writable.getWriter();
	const zip = new ZipWriter(new WritableStream<Uint8Array>({
		write: chunk => output.write(chunk),
		close: () => output.close(),
	}), { level: 0, useWebWorkers: false });
	const skipped = refs.length - objects.length;

	async function writeFiles() {
		for (const [path, bytes] of entries) {
			signal.throwIfAborted();
			await zip.add(path, new Uint8ArrayReader(bytes), { level: path.endsWith(".json") ? 6 : 0 });
		}
		for (let i = 0; i < objects.length; i += 5) {
			signal.throwIfAborted();
			const batch = await Promise.all(objects.slice(i, i + 5).map(async ({ key, bucket, path }) => {
				if (!client) throw new Error("Missing storage");
				const result = await client.send(new GetObjectCommand({ Bucket: bucket, Key: key }), { abortSignal: signal });
				if (!result.Body || !result.ContentLength || result.ContentLength > 20 * 1024 * 1024) throw new Error("Invalid attachment");
				const bytes = await result.Body.transformToByteArray();
				if (bytes.length !== result.ContentLength) throw new Error("Incomplete attachment");
				return { bytes, path };
			}));
			for (const { bytes, path } of batch) await zip.add(path, new Uint8ArrayReader(bytes));
		}
		await zip.add("summary.txt", new TextReader("Files: " + objects.length + "\nUnsupported links: " + skipped));
		await zip.close();
	}

	void writeFiles().catch(() => output.abort(new Error("File download interrupted"))).catch(() => {});
	return { stream: stream.readable, skipped };
}
