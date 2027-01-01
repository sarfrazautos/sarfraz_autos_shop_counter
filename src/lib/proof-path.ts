export function isProofPath(path: string) {
  return /^\/api\/proofs\/(?:slips|payment-slips|bills|vendors|orders|general)\/[a-f0-9-]{36}\.(?:jpg|png|webp|pdf)$/.test(path);
}
