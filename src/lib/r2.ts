import { createHash } from "node:crypto";
import { S3Client, GetObjectCommand, PutObjectCommand, ListObjectsV2Command } from '@aws-sdk/client-s3';

export interface R2Config {
	accountId: string;
	bucketName: string;
	endpoint: string;
	publicUrl: string;
	accessKeyId: string;
	secretAccessKey: string;
}

export function getR2Config(): R2Config | null {
	const accountId = process.env.R2_ACCOUNT_ID?.trim() || '';
	const bucketName = process.env.R2_BUCKET_NAME?.trim() || '';
	const accessKeyId = process.env.R2_ACCESS_KEY_ID?.trim() || '';
	const secretAccessKey = process.env.R2_SECRET_ACCESS_KEY?.trim() || '';
	const publicUrl = (process.env.R2_PUBLIC_URL?.trim() || '').replace(/\/+$/, '');
	const endpoint =
		(process.env.R2_S3_ENDPOINT?.trim() || '').replace(/\/+$/, '') ||
		(accountId ? `https://${accountId}.r2.cloudflarestorage.com` : '');

	if (!bucketName || !endpoint || !publicUrl || !accessKeyId || !secretAccessKey) {
		return null;
	}

	return { accountId, bucketName, endpoint, publicUrl, accessKeyId, secretAccessKey };
}

let cachedClient: S3Client | null = null;
let cachedKey = '';

export function getR2Client(config: R2Config): S3Client {
	const key = `${config.endpoint}|${config.accessKeyId}`;
	if (!cachedClient || cachedKey !== key) {
		cachedClient = new S3Client({
			region: 'auto',
			endpoint: config.endpoint,
			credentials: {
				accessKeyId: config.accessKeyId,
				secretAccessKey: config.secretAccessKey,
			},
		});
		cachedKey = key;
	}
	return cachedClient;
}

export async function paymentSlipDigest(url?: string | null) {
	const config = getR2Config();
	if (!config || !url?.startsWith(config.publicUrl + '/')) return false;
	const key = url.slice(config.publicUrl.length + 1);
	if (!/^(?:payment-slips|slips)\/[a-f0-9-]{36}\.(?:jpg|png|webp|pdf)$/.test(key)) return false;
	try {
		const result = await getR2Client(config).send(new GetObjectCommand({ Bucket: config.bucketName, Key: key }));
		if (!result.Body || !result.ContentLength || result.ContentLength > 20 * 1024 * 1024) return false;
		const bytes = await result.Body.transformToByteArray();
		return bytes.length === result.ContentLength && createHash("sha256").update(bytes).digest("hex");
	} catch {
		return false;
	}
}

export function isPublicUploadFolder(folder: string) {
	return folder === 'products' || folder === 'payment-slips' || folder === 'slips';
}

export function privateBucket() {
	const name = process.env.R2_PRIVATE_BUCKET_NAME?.trim();
	return name && name !== process.env.R2_BUCKET_NAME?.trim() ? name : null;
}

export async function uploadToR2(
	objectKey: string,
	body: Buffer | Uint8Array,
	contentType: string
): Promise<{ url: string; pathname: string; contentType: string }> {
	const config = getR2Config();
	if (!config) {
		throw new Error('Cloudflare R2 storage is not configured on the server.');
	}

	const normalizedKey = objectKey.replace(/^\/+/, '');
	const privateFile = !isPublicUploadFolder(normalizedKey.split('/')[0]);
	const bucket = privateFile ? privateBucket() : config.bucketName;
	if (!bucket) throw new Error('Private storage missing');
	const client = getR2Client(config);

	await client.send(
		new PutObjectCommand({
			Bucket: bucket,
			Key: normalizedKey,
			Body: body,
			ContentType: contentType,
			CacheControl: privateFile ? 'private, no-store' : 'public, max-age=31536000, immutable',
		})
	);

	return {
		url: privateFile ? "/api/proofs/" + normalizedKey : `${config.publicUrl}/${normalizedKey}`,
		pathname: normalizedKey,
		contentType,
	};
}

export async function listR2Usage(maxPages = 20): Promise<{
	filesCount: number;
	totalBytes: number;
	bucketName: string;
}> {
	const config = getR2Config();
	if (!config) {
		throw new Error('Cloudflare R2 storage is not configured.');
	}

	const client = getR2Client(config);
	let continuationToken: string | undefined;
	let filesCount = 0;
	let totalBytes = 0;
	let pages = 0;

	do {
		const res = await client.send(
			new ListObjectsV2Command({
				Bucket: config.bucketName,
				ContinuationToken: continuationToken,
				MaxKeys: 1000,
			})
		);
		const contents = res.Contents || [];
		filesCount += contents.length;
		totalBytes += contents.reduce((sum, obj) => sum + Number(obj.Size || 0), 0);
		continuationToken = res.IsTruncated ? res.NextContinuationToken : undefined;
		pages += 1;
	} while (continuationToken && pages < maxPages);

	return {
		filesCount,
		totalBytes,
		bucketName: config.bucketName,
	};
}
