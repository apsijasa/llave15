import { and, eq, ilike } from "drizzle-orm";
import type { SessionUser } from "../auth/admin-auth.ts";
import type { AppDb } from "../db/client.ts";
import { products } from "../db/schema-inventory.ts";

export const GENERATED_SKU_PREFIX = "REP";
const SKU_PATTERN = new RegExp(`^${GENERATED_SKU_PREFIX}-(\\d+)$`, "i");

export function cleanSupplierCode(code: string | null): string | null {
  const cleaned = (code ?? "").replace(/\s+/g, "").toUpperCase().slice(0, 40);
  return cleaned || null;
}

export function formatGeneratedSku(sequence: number): string {
  return `${GENERATED_SKU_PREFIX}-${String(sequence).padStart(6, "0")}`;
}

export function nextSequence(skus: string[]): number {
  let max = 0;
  for (const sku of skus) {
    const found = SKU_PATTERN.exec(sku);
    if (found?.[1]) max = Math.max(max, Number(found[1]));
  }
  return max + 1;
}

/** SKU propuesto por línea: el código del proveedor o uno correlativo `REP-000042`. */
export async function suggestSkus(
  db: AppDb,
  actor: SessionUser,
  codes: (string | null)[],
): Promise<string[]> {
  const cleaned = codes.map(cleanSupplierCode);
  if (cleaned.every((code) => code !== null)) return cleaned as string[];
  const rows = await db
    .select({ sku: products.sku })
    .from(products)
    .where(
      and(eq(products.branchId, actor.branchId), ilike(products.sku, `${GENERATED_SKU_PREFIX}-%`)),
    );
  let sequence = nextSequence(rows.map((row) => row.sku));
  return cleaned.map((code) => code ?? formatGeneratedSku(sequence++));
}
