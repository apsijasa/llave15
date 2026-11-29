import { and, eq, isNull } from "drizzle-orm";
import { z } from "zod";
import type { SessionUser } from "../auth/admin-auth.ts";
import { can } from "../auth/permissions.ts";
import type { AppDb } from "../db/client.ts";
import { estimateItems, estimates } from "../db/schema-estimates.ts";
import { products } from "../db/schema-inventory.ts";
import { getService, priceFor } from "./catalog.ts";
import { estimateTotals } from "./estimate-rules.ts";
import {
  activeEstimateLines,
  auditEstimate,
  estimateCanEdit,
  estimateScope,
  lockEstimate,
} from "./estimates.ts";
import { catalogItemSchema, partItemSchema } from "./items.ts";
import { productPartSchema } from "./part-stock.ts";
import { grossOfNet } from "./rules.ts";

type Estimate = typeof estimates.$inferSelect;
type LineInput = Pick<
  typeof estimateItems.$inferInsert,
  | "kind"
  | "description"
  | "quantity"
  | "unitPriceClp"
  | "estimatedMinutes"
  | "serviceId"
  | "productId"
>;
type LineResult =
  | { ok: true; line: LineInput }
  | { ok: false; code: "not_found" | "no_price" | "validation_error" };
const serviceSchema = catalogItemSchema.omit({ origin: true });
const priceSchema = partItemSchema.shape.unitPriceClp;

async function recalculate(db: AppDb, actor: SessionUser, row: Estimate, now: Date) {
  const lines = await activeEstimateLines(db, actor, row.id);
  await db
    .update(estimates)
    .set({ ...estimateTotals(lines, row.pricingMode), updatedAt: now })
    .where(estimateScope(actor, row.id));
}
async function insertLine(
  db: AppDb,
  actor: SessionUser,
  row: Estimate,
  line: LineInput,
  now: Date,
) {
  const [item] = await db
    .insert(estimateItems)
    .values({
      ...line,
      branchId: actor.branchId,
      estimateId: row.id,
      createdBy: actor.id,
      createdAt: now,
      updatedAt: now,
    })
    .returning({ id: estimateItems.id });
  if (!item) throw new Error("No se pudo agregar la línea de cotización.");
  await recalculate(db, actor, row, now);
  await auditEstimate(
    db,
    actor,
    row.id,
    "estimate.item_added",
    {
      itemId: item.id,
      kind: line.kind,
      quantity: line.quantity,
      unitPriceClp: line.unitPriceClp,
    },
    now,
  );
  return { ok: true, itemId: item.id } as const;
}
async function addLine(
  db: AppDb,
  actor: SessionUser,
  id: string,
  now: Date,
  resolve: (tx: AppDb, row: Estimate) => Promise<LineResult>,
) {
  if (!z.uuid().safeParse(id).success) return { ok: false, code: "validation_error" } as const;
  return db.transaction(async (tx) => {
    const row = await lockEstimate(tx, actor, id);
    if (!row) return { ok: false, code: "not_found" } as const;
    if (!estimateCanEdit(row, now)) return { ok: false, code: "not_editable" } as const;
    const result = await resolve(tx, row);
    if (!result.ok) return result;
    return insertLine(tx, actor, row, result.line, now);
  });
}
export async function addEstimateService(
  db: AppDb,
  actor: SessionUser,
  id: string,
  input: unknown,
  now: Date,
) {
  if (!can(actor.role, "estimates.manage")) return { ok: false, code: "forbidden" } as const;
  const parsed = serviceSchema.safeParse(input);
  if (!parsed.success) return { ok: false, code: "validation_error" } as const;
  return addLine(db, actor, id, now, async (tx, row): Promise<LineResult> => {
    const { serviceId, quantity } = parsed.data;
    const service = await getService(tx, actor, serviceId);
    if (!service) return { ok: false, code: "not_found" };
    const unitPriceClp = await priceFor(tx, actor, serviceId, row.bikeType);
    if (unitPriceClp === null) return { ok: false, code: "no_price" };
    if (!priceSchema.safeParse(unitPriceClp).success)
      return { ok: false, code: "validation_error" };
    return {
      ok: true,
      line: {
        kind: "servicio",
        serviceId,
        quantity,
        description: service.name,
        unitPriceClp,
        estimatedMinutes: service.estimatedMinutes,
      },
    };
  });
}
export async function addEstimateProduct(
  db: AppDb,
  actor: SessionUser,
  id: string,
  input: unknown,
  now: Date,
) {
  if (!can(actor.role, "estimates.manage")) return { ok: false, code: "forbidden" } as const;
  const parsed = productPartSchema.safeParse(input);
  if (!parsed.success) return { ok: false, code: "validation_error" } as const;
  return addLine(db, actor, id, now, async (tx, row): Promise<LineResult> => {
    const { productId, quantity } = parsed.data;
    const [product] = await tx
      .select({ name: products.name, priceClp: products.priceClp })
      .from(products)
      .where(
        and(
          eq(products.branchId, actor.branchId),
          eq(products.id, productId),
          eq(products.isActive, true),
          eq(products.forSale, true),
        ),
      );
    if (!product) return { ok: false, code: "not_found" };
    const unitPriceClp =
      row.pricingMode === "neto" ? product.priceClp : grossOfNet(product.priceClp);
    if (!priceSchema.safeParse(unitPriceClp).success)
      return { ok: false, code: "validation_error" };
    return {
      ok: true,
      line: { kind: "repuesto", productId, description: product.name, quantity, unitPriceClp },
    };
  });
}
export async function addEstimatePart(
  db: AppDb,
  actor: SessionUser,
  id: string,
  input: unknown,
  now: Date,
) {
  if (!can(actor.role, "estimates.manage")) return { ok: false, code: "forbidden" } as const;
  const parsed = partItemSchema.safeParse(input);
  if (!parsed.success) return { ok: false, code: "validation_error" } as const;
  return addLine(db, actor, id, now, async () => ({
    ok: true,
    line: { ...parsed.data, kind: "repuesto" },
  }));
}
export async function voidEstimateItem(
  db: AppDb,
  actor: SessionUser,
  itemId: string,
  input: unknown,
  now: Date,
) {
  if (!can(actor.role, "estimates.manage")) return { ok: false, code: "forbidden" } as const;
  if (!z.strictObject({}).safeParse(input).success || !z.uuid().safeParse(itemId).success)
    return { ok: false, code: "validation_error" } as const;
  return db.transaction(async (tx) => {
    const scope = and(eq(estimateItems.branchId, actor.branchId), eq(estimateItems.id, itemId));
    const [reference] = await tx
      .select({ estimateId: estimateItems.estimateId })
      .from(estimateItems)
      .where(scope);
    if (!reference) return { ok: false, code: "not_found" } as const;
    const row = await lockEstimate(tx, actor, reference.estimateId);
    if (!row) return { ok: false, code: "not_found" } as const;
    if (!estimateCanEdit(row, now)) return { ok: false, code: "not_editable" } as const;
    const [item] = await tx
      .select()
      .from(estimateItems)
      .where(and(scope, isNull(estimateItems.voidedAt)))
      .for("update");
    if (!item) return { ok: false, code: "not_found" } as const;
    await tx
      .update(estimateItems)
      .set({ voidedAt: now, voidedBy: actor.id, updatedAt: now })
      .where(scope);
    await recalculate(tx, actor, row, now);
    await auditEstimate(tx, actor, row.id, "estimate.item_voided", { itemId }, now);
    return { ok: true } as const;
  });
}
