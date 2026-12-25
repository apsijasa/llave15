import { and, asc, eq, gt } from "drizzle-orm";
import type { SessionUser } from "../auth/admin-auth.ts";
import { can } from "../auth/permissions.ts";
import type { AppDb } from "../db/client.ts";
import { products } from "../db/schema-inventory.ts";

/** Solo los campos visibles en el selector de venta y repuestos. */
export async function saleOptions(db: AppDb, actor: SessionUser) {
  if (!can(actor.role, "inventory.view")) return [];
  return db
    .select({
      id: products.id,
      sku: products.sku,
      name: products.name,
      stockQty: products.stockQty,
      priceClp: products.priceClp,
    })
    .from(products)
    .where(
      and(
        eq(products.branchId, actor.branchId),
        eq(products.forSale, true),
        eq(products.isActive, true),
        gt(products.stockQty, 0),
      ),
    )
    .orderBy(asc(products.name), asc(products.id))
    .limit(300);
}
