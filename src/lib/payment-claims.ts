import { createHash } from "node:crypto";
import { eq } from "drizzle-orm";
import { paymentClaims } from "@/schema";
import type { ShopTx } from "@/lib/security/idempotency";
import { paymentSlipDigest } from "@/lib/r2";

export class PaymentConflict extends Error {}

export async function paymentKeys(proof?: string | null, bank?: string | null, reference?: string | null) {
  const keys: string[] = [];
  if (proof) {
    const digest = await paymentSlipDigest(proof);
    if (!digest) throw new PaymentConflict("Could not confirm the payment slip. Retry or upload it again.");
    keys.push("slip:" + digest);
  }
  const ref = reference?.replace(/\s+/g, "").toUpperCase();
  if (bank && ref) {
    keys.push("reference:" + createHash("sha256").update(JSON.stringify([bank, ref])).digest("hex"));
  }
  return keys.sort();
}

export async function claimPayment(tx: ShopTx, ownerId: string, keys: string[]) {
  for (const fingerprint of keys) {
    const added = await tx.insert(paymentClaims).values({ fingerprint, ownerId })
      .onConflictDoNothing().returning({ ownerId: paymentClaims.ownerId });
    if (added.length) continue;
    const [existing] = await tx.select({ ownerId: paymentClaims.ownerId }).from(paymentClaims)
      .where(eq(paymentClaims.fingerprint, fingerprint));
    if (existing?.ownerId !== ownerId) {
      throw new PaymentConflict("This payment slip or bank reference was already used. Check the earlier payment before continuing.");
    }
  }
}
