import { getTableColumns, and, asc, eq, isNull } from "drizzle-orm";
import { z } from "zod";
import type { SessionUser } from "../auth/admin-auth.ts";
import { can } from "../auth/permissions.ts";
import type { AppDb } from "../db/client.ts";
import { workOrderItems, workOrders } from "../db/schema-orders.ts";
import { recordAudit } from "./audit.ts";
import { getService, priceFor } from "./catalog.ts";
import { recomputeOrderTotals } from "./order-totals.ts";
import { getOrderHeader } from "./orders.ts";
import { reverseItemStock } from "./part-stock.ts";
import type { BikeType } from "./rules.ts";
import { TERMINAL_STATUSES } from "./rules.ts";
import { orderListFilter, canAccessOrder } from "./status.ts";

export { recomputeOrderTotals };

// Los mensajes llegan al campo del formulario de Líneas: en español y sin jerga de zod.
const PRICE_MESSAGE = "Escribe un monto entero en pesos, entre 0 y 10.000.000.";
const QUANTITY_MESSAGE = "Escribe una cantidad entera entre 1 y 100.";
const itemPriceSchema = z
  .union([z.number(), z.string().trim().regex(/^\d+$/, PRICE_MESSAGE)])
  .transform(Number)
  .pipe(z.number().int(PRICE_MESSAGE).min(0, PRICE_MESSAGE).max(10_000_000, PRICE_MESSAGE));
const quantitySchema = z.coerce
  .number(QUANTITY_MESSAGE)
  .int(QUANTITY_MESSAGE)
  .min(1, QUANTITY_MESSAGE)
  .max(100, QUANTITY_MESSAGE);
export const catalogItemSchema = z.strictObject({
  serviceId: z.uuid({ error: "Selecciona un servicio del catálogo." }),
  quantity: quantitySchema.default(1),
  origin: z.enum(["inicial", "adicional"]).default("inicial"),
});

export const partItemSchema = z.strictObject({
  description: z
    .string()
    .trim()
    .min(2, "Escribe una descripción de 2 a 200 caracteres.")
    .max(200, "Escribe una descripción de 2 a 200 caracteres."),
  quantity: quantitySchema,
  unitPriceClp: itemPriceSchema,
});
export const priceOverrideSchema = z.strictObject({ unitPriceClp: itemPriceSchema });
export const priceOverridesSchema = z
  .array(z.strictObject({ itemId: z.uuid(), unitPriceClp: itemPriceSchema }))
  .superRefine((prices, ctx) => {
    const seen = new Set<string>();
    for (const [index, price] of prices.entries()) {
      if (seen.has(price.itemId))
        ctx.addIssue({
          code: "custom",
          path: [index, "itemId"],
          message: "La línea está repetida.",
        });
      seen.add(price.itemId);
    }
  });

async function accessibleOrder(db: AppDb, actor: SessionUser, orderId: string) {
  const header = await getOrderHeader(db, actor, orderId);
  if (!header || header.order.voidedAt) return { ok: false, code: "not_found" } as const;
  const { order } = header;
  if (!canAccessOrder(actor, order)) return { ok: false, code: "forbidden" } as const;
  return { ok: true, ...header } as const;
}

async function lockOrder(db: AppDb, actor: SessionUser, orderId: string) {
  await db
    .select({ id: workOrders.id })
    .from(workOrders)
    .where(and(eq(workOrders.branchId, actor.branchId), eq(workOrders.id, orderId)))
    .for("update");
  const access = await accessibleOrder(db, actor, orderId);
  if (!access.ok) return access;
  if ((TERMINAL_STATUSES as readonly string[]).includes(access.order.status))
    return { ok: false, code: "invalid_status" } as const;
  return access;
}

async function insertCatalogItem(
  db: AppDb,
  actor: SessionUser,
  orderId: string,
  input: z.infer<typeof catalogItemSchema>,
  bikeType: BikeType,
  now: Date,
) {
  const service = await getService(db, actor, input.serviceId);
  if (!service) return { ok: false, code: "not_found" } as const;
  const unitPriceClp = await priceFor(db, actor, input.serviceId, bikeType);
  if (unitPriceClp === null) return { ok: false, code: "no_price" } as const;
  const [item] = await db
    .insert(workOrderItems)
    .values({
      ...input,
      branchId: actor.branchId,
      workOrderId: orderId,
      kind: "servicio",
      description: service.name,
      unitPriceClp,
      estimatedMinutes: service.estimatedMinutes,
      createdBy: actor.id,
      createdAt: now,
      updatedAt: now,
    })
    .returning();
  if (!item) throw new Error("No se pudo agregar el servicio.");
  await recomputeOrderTotals(db, orderId, now);
  await auditAddedItem(db, actor, item, now);
  return { ok: true, itemId: item.id } as const;
}

async function auditAddedItem(
  db: AppDb,
  actor: SessionUser,
  item: typeof workOrderItems.$inferSelect,
  now: Date,
) {
  await recordAudit(
    db,
    {
      branchId: actor.branchId,
      actorUserId: actor.id,
      action: "item.added",
      entity: "work_order",
      entityId: item.workOrderId,
      details: {
        itemId: item.id,
        kind: item.kind,
        origin: item.origin,
        ...(item.kind === "servicio" ? { serviceId: item.serviceId } : {}),
        quantity: item.quantity,
        unitPriceClp: item.unitPriceClp,
      },
    },
    now,
  );
}

export async function addCatalogItem(
  db: AppDb,
  actor: SessionUser,
  orderId: string,
  input: unknown,
  now: Date,
) {
  if (!can(actor.role, "items.add_catalog")) return { ok: false, code: "forbidden" } as const;
  const parsed = catalogItemSchema.safeParse(input);
  if (!parsed.success) return { ok: false, code: "validation_error" } as const;
  return db.transaction(async (tx) => {
    const access = await lockOrder(tx, actor, orderId);
    if (!access.ok) return access;
    return insertCatalogItem(
      tx,
      actor,
      orderId,
      parsed.data,
      access.bike.bikeType as BikeType,
      now,
    );
  });
}

export async function addPartItem(
  db: AppDb,
  actor: SessionUser,
  orderId: string,
  input: unknown,
  now: Date,
) {
  if (!can(actor.role, "items.add_part")) return { ok: false, code: "forbidden" } as const;
  const parsed = partItemSchema.safeParse(input);
  if (!parsed.success) return { ok: false, code: "validation_error" } as const;
  return db.transaction(async (tx) => {
    const access = await lockOrder(tx, actor, orderId);
    if (!access.ok) return access;
    const [item] = await tx
      .insert(workOrderItems)
      .values({
        ...parsed.data,
        branchId: actor.branchId,
        workOrderId: orderId,
        kind: "repuesto",
        origin: "inicial",
        createdBy: actor.id,
        createdAt: now,
        updatedAt: now,
      })
      .returning();
    if (!item) throw new Error("No se pudo agregar el repuesto.");
    await recomputeOrderTotals(tx, orderId, now);
    await auditAddedItem(tx, actor, item, now);
    return { ok: true, itemId: item.id } as const;
  });
}

async function lockActiveItem(db: AppDb, actor: SessionUser, itemId: string) {
  const scope = and(eq(workOrderItems.branchId, actor.branchId), eq(workOrderItems.id, itemId));
  const [reference] = await db
    .select({ orderId: workOrderItems.workOrderId })
    .from(workOrderItems)
    .where(and(scope, isNull(workOrderItems.voidedAt)))
    .limit(1);
  if (!reference) return { ok: false, code: "not_found" } as const;
  const access = await lockOrder(db, actor, reference.orderId);
  if (!access.ok) return access;
  const [item] = await db
    .select()
    .from(workOrderItems)
    .where(and(scope, isNull(workOrderItems.voidedAt)))
    .for("update");
  if (!item) return { ok: false, code: "not_found" } as const;
  return { ok: true, item } as const;
}

export async function overrideItemPrice(
  db: AppDb,
  actor: SessionUser,
  itemId: string,
  input: unknown,
  now: Date,
) {
  if (!can(actor.role, "items.override_price")) return { ok: false, code: "forbidden" } as const;
  const parsed = priceOverrideSchema.safeParse(input);
  if (!parsed.success) return { ok: false, code: "validation_error" } as const;
  return db.transaction(async (tx) => {
    const access = await lockActiveItem(tx, actor, itemId);
    if (!access.ok) return access;
    const { item } = access;
    await tx
      .update(workOrderItems)
      .set({ unitPriceClp: parsed.data.unitPriceClp, updatedAt: now })
      .where(and(eq(workOrderItems.branchId, actor.branchId), eq(workOrderItems.id, itemId)));
    await recomputeOrderTotals(tx, item.workOrderId, now);
    await recordAudit(
      tx,
      {
        branchId: actor.branchId,
        actorUserId: actor.id,
        action: "item.price_changed",
        entity: "work_order",
        entityId: item.workOrderId,
        details: { itemId, before: item.unitPriceClp, after: parsed.data.unitPriceClp },
      },
      now,
    );
    return { ok: true } as const;
  });
}

async function writeItemPrice(
  db: AppDb,
  actor: SessionUser,
  item: typeof workOrderItems.$inferSelect,
  unitPriceClp: number,
  now: Date,
) {
  await db
    .update(workOrderItems)
    .set({ unitPriceClp, updatedAt: now })
    .where(and(eq(workOrderItems.branchId, actor.branchId), eq(workOrderItems.id, item.id)));
  await recordAudit(
    db,
    {
      branchId: actor.branchId,
      actorUserId: actor.id,
      action: "item.price_changed",
      entity: "work_order",
      entityId: item.workOrderId,
      details: { itemId: item.id, before: item.unitPriceClp, after: unitPriceClp },
    },
    now,
  );
}

export async function overrideItemPrices(
  db: AppDb,
  actor: SessionUser,
  orderId: string,
  input: unknown,
  now: Date,
) {
  if (!can(actor.role, "items.override_price")) return { ok: false, code: "forbidden" } as const;
  const parsed = priceOverridesSchema.safeParse(input);
  if (!parsed.success) return { ok: false, code: "validation_error" } as const;
  return db.transaction(async (tx) => {
    const access = await lockOrder(tx, actor, orderId);
    if (!access.ok) return access;
    const changes: { item: typeof workOrderItems.$inferSelect; unitPriceClp: number }[] = [];
    // Validar y bloquear todo antes de escribir: devolver un error no revierte una transacción.
    for (const price of parsed.data) {
      const locked = await lockActiveItem(tx, actor, price.itemId);
      if (!locked.ok || locked.item.workOrderId !== orderId)
        return { ok: false, code: "not_found" } as const;
      if (locked.item.unitPriceClp !== price.unitPriceClp)
        changes.push({ item: locked.item, unitPriceClp: price.unitPriceClp });
    }
    for (const change of changes)
      await writeItemPrice(tx, actor, change.item, change.unitPriceClp, now);
    if (changes.length > 0) await recomputeOrderTotals(tx, orderId, now);
    return { ok: true, updated: changes.length } as const;
  });
}

export async function voidItem(db: AppDb, actor: SessionUser, itemId: string, now: Date) {
  if (!can(actor.role, "items.void")) return { ok: false, code: "forbidden" } as const;
  return db.transaction(async (tx) => {
    const [item] = await tx
      .select()
      .from(workOrderItems)
      .where(and(eq(workOrderItems.branchId, actor.branchId), eq(workOrderItems.id, itemId)))
      .limit(1);
    if (!item) return { ok: false, code: "not_found" } as const;
    const access = await lockOrder(tx, actor, item.workOrderId);
    if (!access.ok) return access;
    const changed = await tx
      .update(workOrderItems)
      .set({ voidedAt: now, voidedBy: actor.id, updatedAt: now })
      .where(
        and(
          eq(workOrderItems.branchId, actor.branchId),
          eq(workOrderItems.id, itemId),
          isNull(workOrderItems.voidedAt),
        ),
      )
      .returning({ id: workOrderItems.id });
    if (changed.length > 0) {
      await reverseItemStock(tx, actor, item, now);
      await recomputeOrderTotals(tx, item.workOrderId, now);
      await recordAudit(
        tx,
        {
          branchId: actor.branchId,
          actorUserId: actor.id,
          action: "item.voided",
          entity: "work_order",
          entityId: item.workOrderId,
          details: { itemId },
        },
        now,
      );
    }
    return { ok: true } as const;
  });
}

export async function listItems(db: AppDb, actor: SessionUser, orderId: string) {
  const rows = await db
    .select(getTableColumns(workOrderItems))
    .from(workOrderItems)
    .innerJoin(
      workOrders,
      and(eq(workOrders.id, workOrderItems.workOrderId), orderListFilter(actor, "all")),
    )
    .where(
      and(
        eq(workOrderItems.branchId, actor.branchId),
        eq(workOrderItems.workOrderId, orderId),
        isNull(workOrderItems.voidedAt),
      ),
    )
    .orderBy(asc(workOrderItems.createdAt), asc(workOrderItems.id));
  if (can(actor.role, "costs.view")) return rows;
  // F2-D28: a cost is omitted; a null cost (free-text line) carries no data and keeps the phase-1 shape.
  return rows.map((row) => {
    if (row.unitCostClp === null) return row;
    const { unitCostClp: _unitCostClp, ...visible } = row;
    return visible;
  });
}
