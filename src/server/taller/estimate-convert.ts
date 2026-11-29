import { and, eq } from "drizzle-orm";
import { z } from "zod";
import type { SessionUser } from "../auth/admin-auth.ts";
import { can } from "../auth/permissions.ts";
import type { AppDb } from "../db/client.ts";
import { estimates } from "../db/schema-estimates.ts";
import type { estimateItems } from "../db/schema-estimates.ts";
import { products } from "../db/schema-inventory.ts";
import { workOrderItems } from "../db/schema-orders.ts";
import type { WorkOrder } from "../db/schema-orders.ts";
import { formatEstimateNumber } from "./estimate-rules.ts";
import {
  activeEstimateLines,
  auditEstimate,
  estimateCanEdit,
  estimateScope,
  getEstimate,
  lockEstimate,
} from "./estimates.ts";
import { recomputeOrderTotals } from "./order-totals.ts";
import { insertProductPartWithPrice, StockFailure } from "./part-stock.ts";

type ConversionCode =
  | "forbidden"
  | "estimate_unavailable"
  | "pricing_mode_changed"
  | "product_unavailable"
  | "out_of_stock";
export class EstimateConversionError extends Error {
  code: ConversionCode;
  constructor(code: ConversionCode) {
    super(code);
    this.code = code;
  }
}
export async function prefillFromEstimate(db: AppDb, actor: SessionUser, id: string, now: Date) {
  if (!can(actor.role, "estimates.manage")) return null;
  const detail = await getEstimate(db, actor, id, now);
  if (!detail?.canEdit) return null;
  return {
    estimateId: id,
    number: formatEstimateNumber(detail.estimate.number),
    customerId: detail.customer.id,
    bikeType: detail.estimate.bikeType,
    requestedService: detail.lines
      .map((line) => line.description)
      .join(", ")
      .slice(0, 2000),
  };
}
export async function estimateForOrder(db: AppDb, actor: SessionUser, orderId: string) {
  if (!can(actor.role, "estimates.manage") || !z.uuid().safeParse(orderId).success) return null;
  const [row] = await db
    .select({ id: estimates.id, number: estimates.number })
    .from(estimates)
    .where(and(eq(estimates.branchId, actor.branchId), eq(estimates.workOrderId, orderId)));
  return row ? { id: row.id, number: formatEstimateNumber(row.number) } : null;
}
async function copyProduct(
  tx: AppDb,
  actor: SessionUser,
  order: WorkOrder,
  line: typeof estimateItems.$inferSelect,
  now: Date,
) {
  if (!line.productId) throw new EstimateConversionError("product_unavailable");
  const [product] = await tx
    .select()
    .from(products)
    .where(
      and(
        eq(products.branchId, actor.branchId),
        eq(products.id, line.productId),
        eq(products.isActive, true),
        eq(products.forSale, true),
      ),
    )
    .for("update");
  if (!product) throw new EstimateConversionError("product_unavailable");
  try {
    await insertProductPartWithPrice(
      tx,
      actor,
      order,
      { ...product, name: line.description },
      line.quantity,
      line.unitPriceClp,
      now,
    );
  } catch (error) {
    if (error instanceof StockFailure)
      throw new EstimateConversionError(
        error.code === "out_of_stock" ? "out_of_stock" : "product_unavailable",
      );
    throw error;
  }
}
async function copyLine(
  tx: AppDb,
  actor: SessionUser,
  order: WorkOrder,
  line: typeof estimateItems.$inferSelect,
  now: Date,
) {
  if (line.productId) return copyProduct(tx, actor, order, line, now);
  await tx.insert(workOrderItems).values({
    branchId: actor.branchId,
    workOrderId: order.id,
    kind: line.kind,
    origin: "inicial",
    serviceId: line.serviceId,
    description: line.description,
    quantity: line.quantity,
    unitPriceClp: line.unitPriceClp,
    estimatedMinutes: line.estimatedMinutes,
    createdBy: actor.id,
    createdAt: now,
    updatedAt: now,
  });
}
/** Solo se llama dentro de la transacción que creó la recepción; todo fallo debe revertirla. */
export async function convertEstimateIntoOrder(
  tx: AppDb,
  actor: SessionUser,
  id: string,
  order: WorkOrder,
  now: Date,
) {
  if (!can(actor.role, "estimates.manage")) throw new EstimateConversionError("forbidden");
  const row = await lockEstimate(tx, actor, id);
  if (
    !row ||
    !estimateCanEdit(row, now) ||
    order.branchId !== actor.branchId ||
    row.customerId !== order.customerId
  )
    throw new EstimateConversionError("estimate_unavailable");
  if (row.pricingMode !== order.pricingMode)
    throw new EstimateConversionError("pricing_mode_changed");
  for (const line of await activeEstimateLines(tx, actor, id))
    await copyLine(tx, actor, order, line, now);
  await recomputeOrderTotals(tx, order.id, now);
  await tx
    .update(estimates)
    .set({ status: "convertida", workOrderId: order.id, convertedAt: now, updatedAt: now })
    .where(estimateScope(actor, id));
  await auditEstimate(
    tx,
    actor,
    id,
    "estimate.converted",
    { workOrderId: order.id, number: formatEstimateNumber(row.number) },
    now,
  );
}
