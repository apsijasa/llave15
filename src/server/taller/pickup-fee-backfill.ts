import { and, eq, isNull, notExists, sql } from "drizzle-orm";
import type { AppDb } from "../db/client.ts";
import { workOrderItems, workOrders } from "../db/schema-orders.ts";
import { bookings } from "../db/schema.ts";
import { recordAudit } from "./audit.ts";
import { addPickupFeeItem, PICKUP_FEE_DESCRIPTION } from "./orders.ts";

/** Estados donde ya no se puede agregar una línea (saldo cero o cierre). */
const CLOSED = ["pagado", "entregada", "cancelada"];

export type PickupFeeCandidate = {
  orderId: string;
  branchId: string;
  createdBy: string;
  pricingMode: string;
  feeClp: number;
};

/**
 * Órdenes abiertas de la primera bici de una reserva con retiro a domicilio que aún no tienen la
 * línea del recargo (ni siquiera anulada: una línea anulada es una decisión del taller).
 */
export async function findOrdersMissingPickupFee(db: AppDb): Promise<PickupFeeCandidate[]> {
  return db
    .select({
      orderId: workOrders.id,
      branchId: workOrders.branchId,
      createdBy: workOrders.createdBy,
      pricingMode: workOrders.pricingMode,
      feeClp: bookings.pickupFeeClp,
    })
    .from(workOrders)
    .innerJoin(
      bookings,
      and(eq(bookings.id, workOrders.bookingId), eq(bookings.branchId, workOrders.branchId)),
    )
    .where(
      and(
        eq(workOrders.bookingPosition, 1),
        eq(bookings.mode, "retiro"),
        sql`${bookings.pickupFeeClp} > 0`,
        isNull(workOrders.voidedAt),
        sql`${workOrders.status} not in (${sql.join(
          CLOSED.map((status) => sql`${status}`),
          sql`, `,
        )})`,
        notExists(
          db
            .select({ one: sql`1` })
            .from(workOrderItems)
            .where(
              and(
                eq(workOrderItems.workOrderId, workOrders.id),
                eq(workOrderItems.description, PICKUP_FEE_DESCRIPTION),
              ),
            ),
        ),
      ),
    );
}

/** Agrega la línea a cada candidata, una transacción por orden. Devuelve cuántas tocó. */
export async function backfillPickupFees(db: AppDb, now: Date): Promise<number> {
  let done = 0;
  for (const candidate of await findOrdersMissingPickupFee(db)) {
    const touched = await db.transaction(async (tx) => {
      // Con la orden bloqueada se vuelve a mirar: otro proceso pudo cerrarla o agregar la línea.
      const [locked] = await tx
        .select({ id: workOrders.id })
        .from(workOrders)
        .where(
          and(
            eq(workOrders.id, candidate.orderId),
            eq(workOrders.branchId, candidate.branchId),
            isNull(workOrders.voidedAt),
            sql`${workOrders.status} not in ('pagado', 'entregada', 'cancelada')`,
          ),
        )
        .for("update");
      if (!locked) return false;
      const [existing] = await tx
        .select({ id: workOrderItems.id })
        .from(workOrderItems)
        .where(
          and(
            eq(workOrderItems.workOrderId, candidate.orderId),
            eq(workOrderItems.description, PICKUP_FEE_DESCRIPTION),
          ),
        )
        .limit(1);
      if (existing) return false;
      const actor = { id: candidate.createdBy, branchId: candidate.branchId };
      await addPickupFeeItem(
        tx,
        actor,
        { id: candidate.orderId, pricingMode: candidate.pricingMode },
        candidate.feeClp,
        now,
      );
      await recordAudit(
        tx,
        {
          branchId: candidate.branchId,
          actorUserId: candidate.createdBy,
          action: "item.added",
          entity: "work_order",
          entityId: candidate.orderId,
          details: { kind: "servicio", description: PICKUP_FEE_DESCRIPTION, backfill: true },
        },
        now,
      );
      return true;
    });
    if (touched) done += 1;
  }
  return done;
}
