import { and, eq, sql } from "drizzle-orm";
import { z } from "zod";
import type { SessionUser } from "../auth/admin-auth.ts";
import { can } from "../auth/permissions.ts";
import type { AppDb } from "../db/client.ts";
import { workOrderItems, workOrders, workOrderStatusHistory } from "../db/schema-orders.ts";
import { bikes, customers } from "../db/schema-taller.ts";
import { bookingBikes, bookings } from "../db/schema.ts";
import { recordAudit } from "./audit.ts";
import { bookingInActorShop } from "./booking-reception.ts";
import { bikeFormSchema, insertBike, listBikesOfCustomer } from "./bikes.ts";
import { customerFormSchema, findCustomerByPhone, insertCustomer } from "./customers.ts";
import { allocateNewOrder } from "./order-creation.ts";
import { recomputeOrderTotals } from "./order-totals.ts";
import { grossOfNet, isAllowedTransition, normalizeOrderStatus, TAX_DOC_TYPES } from "./rules.ts";
import type { OrderStatus } from "./rules.ts";
import { canAccessOrder } from "./status.ts";

export const PICKUP_FEE_DESCRIPTION = "Retiro y devolución a domicilio";

export function formatOrderNumber(n: number): string {
  return `OT-${String(n).padStart(5, "0")}`;
}

type StatusChange = {
  branchId: string;
  orderId: string;
  from: OrderStatus | null;
  to: OrderStatus;
  actorUserId: string | null;
  note?: string;
};
export async function recordStatusChange(db: AppDb, change: StatusChange, now: Date) {
  if (change.from !== null && !isAllowedTransition(change.from, change.to)) {
    return { ok: false, code: "invalid_transition" } as const;
  }
  await db.insert(workOrderStatusHistory).values({
    branchId: change.branchId,
    workOrderId: change.orderId,
    fromStatus: change.from,
    toStatus: change.to,
    actorUserId: change.actorUserId,
    note: change.note ?? null,
    createdAt: now,
    updatedAt: now,
  });
  return { ok: true } as const;
}
async function nextBookingBike(
  db: AppDb,
  actor: SessionUser,
  booking: { id: string; branchId: string; bike: string; description: string },
): Promise<{ bike: string; description: string }> {
  const [taken] = await db
    .select({ n: sql<number>`count(*)` })
    .from(workOrders)
    .where(and(eq(workOrders.branchId, actor.branchId), eq(workOrders.bookingId, booking.id)));
  const position = Number(taken?.n ?? 0) + 1;
  if (position <= 1) return { bike: booking.bike, description: booking.description };
  const [extra] = await db
    .select({ bike: bookingBikes.bike, description: bookingBikes.description })
    .from(bookingBikes)
    .where(
      and(
        eq(bookingBikes.branchId, booking.branchId),
        eq(bookingBikes.bookingId, booking.id),
        eq(bookingBikes.position, position),
      ),
    )
    .limit(1);
  return extra ?? { bike: booking.bike, description: booking.description };
}
export async function prefillFromBooking(db: AppDb, actor: SessionUser, bookingId: string) {
  const [booking] = await db
    .select()
    .from(bookings)
    .where(and(eq(bookings.id, bookingId), bookingInActorShop(actor)))
    .limit(1);
  if (!booking) return null;
  const customer = await findCustomerByPhone(db, actor, booking.phoneE164);
  // La siguiente bici vive en la reserva (posición 1) o en booking_bikes.
  const next = await nextBookingBike(db, actor, booking);
  const [brand = "", ...model] = next.bike.trim().split(/\s+/);
  return {
    booking,
    existingCustomer: customer
      ? {
          id: customer.id,
          name: customer.name,
          bikes: await listBikesOfCustomer(db, actor, customer.id),
        }
      : null,
    prefill: {
      name: booking.customerName,
      phoneE164: booking.phoneE164,
      email: booking.email,
      brand,
      model: model.join(" "),
      requestedService: next.description,
    },
  };
}
export const startReceptionSchema = z
  .object({
    bookingId: z.uuid({ error: "Selecciona una reserva válida." }).nullable().default(null),
    customerId: z.uuid({ error: "Selecciona un cliente válido." }).nullable().default(null),
    customer: customerFormSchema.optional(),
    bikeId: z.uuid({ error: "Selecciona una bicicleta válida." }).nullable().default(null),
    bike: bikeFormSchema.optional(),
    requestedService: z
      .string({ error: "Ingresa el servicio solicitado." })
      .trim()
      .min(1, "Ingresa el servicio solicitado.")
      .max(2000, "El servicio solicitado no puede superar los 2000 caracteres."),
  })
  .refine((input) => Boolean(input.customerId) !== Boolean(input.customer), {
    path: ["customerId"],
    message: "Selecciona un cliente o ingresa uno nuevo.",
  })
  .refine((input) => Boolean(input.bikeId) !== Boolean(input.bike), {
    path: ["bikeId"],
    message: "Selecciona una bicicleta o ingresa una nueva.",
  });
type ReceptionInput = z.infer<typeof startReceptionSchema>;
type ReceptionFailure =
  | { ok: false; code: "forbidden" | "booking_taken" | "not_found" | "validation_error" }
  | { ok: false; code: "duplicate"; existing: { id: string; name: string } | null };
type ReceptionResult = { ok: true; orderId: string; number: number } | ReceptionFailure;
class ReceptionError extends Error {
  result: ReceptionFailure;
  constructor(result: ReceptionFailure) {
    super("No se pudo iniciar la recepción.");
    this.result = result;
  }
}
/**
 * Posición que le toca a esta recepción, o `booking_taken` si la reserva ya no tiene bicis
 * pendientes. El lock de la reserva serializa dos recepciones simultáneas; el índice único
 * `uq_work_orders_booking_position` es la garantía final si algo se cuela.
 */
async function requireAvailableBooking(
  db: AppDb,
  actor: SessionUser,
  bookingId: string | null,
): Promise<{ position: number; pickupFeeClp: number }> {
  if (bookingId === null) return { position: 1, pickupFeeClp: 0 };
  const [booking] = await db
    .select({ id: bookings.id, bikeCount: bookings.bikeCount, pickupFeeClp: bookings.pickupFeeClp })
    .from(bookings)
    .where(and(eq(bookings.id, bookingId), eq(bookings.branchId, actor.branchId)))
    .for("update");
  if (!booking) throw new ReceptionError({ ok: false, code: "booking_taken" });
  const [taken] = await db
    .select({ n: sql<number>`count(*)` })
    .from(workOrders)
    .where(and(eq(workOrders.branchId, actor.branchId), eq(workOrders.bookingId, bookingId)));
  const already = Number(taken?.n ?? 0);
  if (already >= booking.bikeCount) {
    throw new ReceptionError({ ok: false, code: "booking_taken" });
  }
  return { position: already + 1, pickupFeeClp: booking.pickupFeeClp };
}
async function receptionCustomer(db: AppDb, actor: SessionUser, input: ReceptionInput, now: Date) {
  if (input.customerId !== null) {
    const [customer] = await db
      .select()
      .from(customers)
      .where(and(eq(customers.branchId, actor.branchId), eq(customers.id, input.customerId)))
      .limit(1);
    if (!customer) throw new ReceptionError({ ok: false, code: "not_found" });
    return customer;
  }
  if (!input.customer) throw new ReceptionError({ ok: false, code: "validation_error" });
  const result = await insertCustomer(db, actor.branchId, input.customer, now);
  if (!result.ok) throw new ReceptionError(result);
  return result.customer;
}
async function receptionBike(
  db: AppDb,
  actor: SessionUser,
  customerId: string,
  input: ReceptionInput,
  now: Date,
) {
  if (input.bikeId !== null) {
    const [bike] = await db
      .select()
      .from(bikes)
      .where(
        and(
          eq(bikes.branchId, actor.branchId),
          eq(bikes.customerId, customerId),
          eq(bikes.id, input.bikeId),
        ),
      )
      .limit(1);
    if (!bike) throw new ReceptionError({ ok: false, code: "not_found" });
    return bike;
  }
  if (!input.bike) throw new ReceptionError({ ok: false, code: "validation_error" });
  const result = await insertBike(db, actor.branchId, customerId, input.bike, now);
  if (!result.ok) throw new ReceptionError(result);
  return result.bike;
}
async function insertReceptionOrder(
  db: AppDb,
  actor: SessionUser,
  input: ReceptionInput,
  now: Date,
) {
  const { position: bookingPosition, pickupFeeClp } = await requireAvailableBooking(
    db,
    actor,
    input.bookingId,
  );
  const customer = await receptionCustomer(db, actor, input, now);
  const bike = await receptionBike(db, actor, customer.id, input, now);
  const { number, pricingMode } = await allocateNewOrder(db, actor.branchId);
  const [order] = await db
    .insert(workOrders)
    .values({
      branchId: actor.branchId,
      number,
      pricingMode,
      customerId: customer.id,
      bikeId: bike.id,
      bookingId: input.bookingId,
      bookingPosition,
      status: "creado",
      requestedService: input.requestedService,
      createdBy: actor.id,
      assignedMechanicId: actor.role === "mechanic" ? actor.id : null,
      createdAt: now,
      updatedAt: now,
    })
    .onConflictDoNothing({ target: [workOrders.bookingId, workOrders.bookingPosition] })
    .returning();
  if (!order) throw new ReceptionError({ ok: false, code: "booking_taken" });
  // El retiro a domicilio se cobra una vez por reserva: en la orden de la primera bici.
  if (bookingPosition === 1 && pickupFeeClp > 0)
    await addPickupFeeItem(db, actor, order, pickupFeeClp, now);
  return order;
}
export async function addPickupFeeItem(
  db: AppDb,
  actor: { id: string; branchId: string },
  order: { id: string; pricingMode: string },
  feeClp: number,
  now: Date,
) {
  await db.insert(workOrderItems).values({
    branchId: actor.branchId,
    workOrderId: order.id,
    kind: "servicio",
    origin: "inicial",
    description: PICKUP_FEE_DESCRIPTION,
    quantity: 1,
    // La tarifa de retiro del taller es neta (+ IVA, como el catálogo): en régimen neto la orden
    // suma el IVA después; en régimen final la línea ya lleva el IVA.
    unitPriceClp: order.pricingMode === "neto" ? feeClp : grossOfNet(feeClp),
    createdBy: actor.id,
    createdAt: now,
    updatedAt: now,
  });
  await recomputeOrderTotals(db, order.id, now);
}
export async function startReception(
  db: AppDb,
  actor: SessionUser,
  input: unknown,
  now: Date,
): Promise<ReceptionResult> {
  if (!can(actor.role, "reception.perform")) return { ok: false, code: "forbidden" };
  const parsed = startReceptionSchema.safeParse(input);
  if (!parsed.success) return { ok: false, code: "validation_error" };
  try {
    return await db.transaction(async (tx) => {
      const order = await insertReceptionOrder(tx, actor, parsed.data, now);
      await recordStatusChange(
        tx,
        {
          branchId: actor.branchId,
          orderId: order.id,
          from: null,
          to: "creado",
          actorUserId: actor.id,
        },
        now,
      );
      await recordAudit(
        tx,
        {
          branchId: actor.branchId,
          actorUserId: actor.id,
          action: "order.created",
          entity: "work_order",
          entityId: order.id,
          details: { number: order.number },
        },
        now,
      );
      return { ok: true, orderId: order.id, number: order.number } as const;
    });
  } catch (error) {
    if (error instanceof ReceptionError) return error.result;
    throw error;
  }
}
export async function getOrderHeader(db: AppDb, actor: SessionUser, id: string) {
  const [header] = await db
    .select({ order: workOrders, customer: customers, bike: bikes })
    .from(workOrders)
    .innerJoin(
      customers,
      and(eq(customers.id, workOrders.customerId), eq(customers.branchId, actor.branchId)),
    )
    .innerJoin(bikes, and(eq(bikes.id, workOrders.bikeId), eq(bikes.branchId, actor.branchId)))
    .where(and(eq(workOrders.branchId, actor.branchId), eq(workOrders.id, id)))
    .limit(1);
  if (header) header.order.status = normalizeOrderStatus(header.order.status);
  return header ?? null;
}
export const taxDocSchema = z.strictObject({
  type: z.enum(TAX_DOC_TYPES, "Elige boleta o factura."),
  number: z
    .string()
    .trim()
    .min(1, "Escribe el folio.")
    .max(30, "El folio tiene hasta 30 caracteres."),
  date: z.iso.date("Elige una fecha válida."),
});
export async function updateTaxDocument(
  db: AppDb,
  actor: SessionUser,
  orderId: string,
  input: unknown,
  now: Date,
) {
  if (!can(actor.role, "tax_doc.edit")) return { ok: false, code: "forbidden" } as const;
  const parsed = taxDocSchema.safeParse(input);
  if (!parsed.success) return { ok: false, code: "validation_error" } as const;
  return db.transaction(async (tx) => {
    const [order] = await tx
      .select()
      .from(workOrders)
      .where(and(eq(workOrders.branchId, actor.branchId), eq(workOrders.id, orderId)))
      .for("update");
    if (!order || order.voidedAt) return { ok: false, code: "not_found" } as const;
    if (!canAccessOrder(actor, order)) return { ok: false, code: "forbidden" } as const;
    const { type, number, date } = parsed.data;
    await tx
      .update(workOrders)
      .set({ taxDocType: type, taxDocNumber: number, taxDocDate: date, updatedAt: now })
      .where(and(eq(workOrders.branchId, actor.branchId), eq(workOrders.id, orderId)));
    await recordAudit(
      tx,
      {
        branchId: actor.branchId,
        actorUserId: actor.id,
        action: "order.tax_document",
        entity: "work_order",
        entityId: orderId,
        details: { type, number, date },
      },
      now,
    );
    return { ok: true } as const;
  });
}
async function recordWarrantyOpening(
  db: AppDb,
  actor: SessionUser,
  orderId: string,
  originalNumber: number,
  now: Date,
) {
  const author = { branchId: actor.branchId, actorUserId: actor.id };
  await recordStatusChange(db, { ...author, orderId, from: null, to: "creado" }, now);
  await recordAudit(
    db,
    {
      ...author,
      action: "order.warranty_opened",
      entity: "work_order",
      entityId: orderId,
      details: { originalNumber },
    },
    now,
  );
}
export async function openWarrantyOrder(
  db: AppDb,
  actor: SessionUser,
  originalId: string,
  input: { reason: string },
  now: Date,
) {
  if (!can(actor.role, "warranty.open")) return { ok: false, code: "forbidden" } as const;
  const parsed = z.object({ reason: z.string().trim().min(3).max(300) }).safeParse(input);
  if (!parsed.success) return { ok: false, code: "validation_error" } as const;
  return db.transaction(async (tx) => {
    const [original] = await tx
      .select()
      .from(workOrders)
      .where(and(eq(workOrders.branchId, actor.branchId), eq(workOrders.id, originalId)))
      .for("update");
    if (!original || original.voidedAt) return { ok: false, code: "not_found" } as const;
    if (normalizeOrderStatus(original.status) !== "entregada")
      return { ok: false, code: "not_delivered" } as const;
    const { number, pricingMode } = await allocateNewOrder(tx, actor.branchId);
    const [order] = await tx
      .insert(workOrders)
      .values({
        branchId: actor.branchId,
        number,
        pricingMode,
        customerId: original.customerId,
        bikeId: original.bikeId,
        warrantyOfOrderId: originalId,
        status: "creado",
        requestedService: `Garantía de ${formatOrderNumber(original.number)}: ${parsed.data.reason}`,
        createdBy: actor.id,
        assignedMechanicId: actor.role === "mechanic" ? actor.id : null,
        createdAt: now,
        updatedAt: now,
      })
      .returning();
    if (!order) throw new Error("No se pudo crear la orden de garantía.");
    await recordWarrantyOpening(tx, actor, order.id, original.number, now);
    return { ok: true, orderId: order.id } as const;
  });
}
