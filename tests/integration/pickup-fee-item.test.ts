import { randomUUID } from "node:crypto";
import { eq } from "drizzle-orm";
import { beforeEach, expect, it } from "vitest";
import type { SessionUser } from "../../src/server/auth/admin-auth.ts";
import { workOrderItems, workOrders } from "../../src/server/db/schema-orders.ts";
import {
  type Booking,
  bookingBikes,
  bookings,
  branches,
  users,
} from "../../src/server/db/schema.ts";
import { insertBike } from "../../src/server/taller/bikes.ts";
import { insertCustomer } from "../../src/server/taller/customers.ts";
import { startReception } from "../../src/server/taller/orders.ts";
import {
  backfillPickupFees,
  findOrdersMissingPickupFee,
} from "../../src/server/taller/pickup-fee-backfill.ts";
import { type TestDb, createTestDb } from "../helpers/pglite.ts";

const NOW = new Date("2026-10-07T15:00:00.000Z");

let test: TestDb;
let owner: SessionUser;
let customerId: string;
let bikeId: string;

async function reserva(bikeCount: number, mode = "retiro", pickupFeeClp = 15000): Promise<Booking> {
  const [row] = await test.db
    .insert(bookings)
    .values({
      code: randomUUID(),
      serviceDate: "2026-10-08",
      mode,
      pickupFeeClp,
      ...(mode === "retiro" ? { comuna: "Vitacura", address: "Av. Kennedy 1234" } : {}),
      bikeCount,
      startsAt: new Date("2026-10-08T15:00:00Z"),
      endsAt: new Date("2026-10-08T16:30:00Z"),
      customerName: "Patricia Cruzat",
      phoneE164: "+56912345678",
      email: null,
      bike: "Trek Marlin",
      description: "Mantención general",
      consentAt: NOW,
      cancelTokenHash: randomUUID(),
      createdAt: NOW,
      updatedAt: NOW,
    })
    .returning();
  if (!row) throw new Error("Falta la reserva de prueba.");
  const extra = [
    { position: 2, bike: "Oxford urbana", description: "Frenos" },
    { position: 3, bike: "Specialized Allez", description: "Cambio de cadena" },
  ].slice(0, bikeCount - 1);
  if (extra.length > 0) {
    await test.db
      .insert(bookingBikes)
      .values(
        extra.map((bike) => ({ ...bike, bookingId: row.id, createdAt: NOW, updatedAt: NOW })),
      );
  }
  return row;
}

function recibir(booking: Booking, requestedService = "Revisar frenos") {
  return startReception(
    test.db,
    owner,
    { customerId, bikeId, requestedService, bookingId: booking.id },
    NOW,
  );
}

beforeEach(async () => {
  test = await createTestDb();
  const [branch] = await test.db
    .insert(branches)
    .values({ name: "Vitacura", createdAt: NOW, updatedAt: NOW })
    .returning();
  if (!branch) throw new Error("Falta la sucursal.");
  const [user] = await test.db
    .insert(users)
    .values({
      branchId: branch.id,
      role: "owner",
      email: `${randomUUID()}@example.test`,
      name: "Dueña",
      passwordHash: "hash-de-prueba",
      createdAt: NOW,
      updatedAt: NOW,
    })
    .returning();
  if (!user) throw new Error("Falta el usuario.");
  owner = { id: user.id, branchId: branch.id, role: "owner", email: user.email, name: user.name };
  const customer = await insertCustomer(
    test.db,
    branch.id,
    {
      name: "Patricia Cruzat",
      phoneE164: "+56912345678",
      email: null,
      rut: null,
      discoveryChannel: null,
      notes: null,
    },
    NOW,
  );
  if (!customer.ok) throw new Error("Falta el cliente.");
  customerId = customer.customer.id;
  const bike = await insertBike(
    test.db,
    branch.id,
    customerId,
    { brand: "Trek", model: "Marlin 7", bikeType: "mtb" },
    NOW,
  );
  if (!bike.ok) throw new Error("Falta la bicicleta.");
  bikeId = bike.bike.id;
  return () => test.close();
});

async function lineasDe(orderId: string) {
  return test.db.select().from(workOrderItems).where(eq(workOrderItems.workOrderId, orderId));
}

it("una reserva con retiro a domicilio carga el recargo una sola vez", async () => {
  const booking = await reserva(2);
  const first = await recibir(booking);
  const second = await recibir(booking);
  if (!first.ok || !second.ok) throw new Error("Faltan las órdenes.");
  expect(await lineasDe(first.orderId)).toMatchObject([
    { kind: "servicio", description: "Retiro y devolución a domicilio", unitPriceClp: 17850 },
  ]);
  expect(await lineasDe(second.orderId)).toEqual([]);
  const [order] = await test.db.select().from(workOrders).where(eq(workOrders.id, first.orderId));
  // Régimen final: la tarifa neta de 15.000 se carga con IVA.
  expect(order?.totalClp).toBe(17850);
});

it("en régimen neto el recargo es la tarifa neta y la orden suma el IVA", async () => {
  await test.db
    .update(branches)
    .set({ newOrderPricingMode: "neto" })
    .where(eq(branches.id, owner.branchId));
  const booking = await reserva(1);
  const result = await recibir(booking);
  if (!result.ok) throw new Error("Falta la orden.");
  expect(await lineasDe(result.orderId)).toMatchObject([{ unitPriceClp: 15000 }]);
  const [order] = await test.db.select().from(workOrders).where(eq(workOrders.id, result.orderId));
  expect(order?.pricingMode).toBe("neto");
  expect(order?.totalClp).toBe(17850);
});

it("una reserva en el taller no agrega recargo", async () => {
  const booking = await reserva(1, "taller", 0);
  const result = await recibir(booking);
  if (!result.ok) throw new Error("Falta la orden.");
  expect(await lineasDe(result.orderId)).toEqual([]);
});

it("el relleno agrega el recargo a una orden abierta antigua, una sola vez", async () => {
  const booking = await reserva(1);
  const result = await recibir(booking);
  if (!result.ok) throw new Error("Falta la orden.");
  // Una orden creada antes del cambio: sin la línea y con el total en cero.
  await test.db.delete(workOrderItems).where(eq(workOrderItems.workOrderId, result.orderId));
  await test.db.update(workOrders).set({ totalClp: 0 }).where(eq(workOrders.id, result.orderId));
  expect(await findOrdersMissingPickupFee(test.db)).toHaveLength(1);
  expect(await backfillPickupFees(test.db, NOW)).toBe(1);
  expect(await lineasDe(result.orderId)).toMatchObject([{ unitPriceClp: 17850 }]);
  const [order] = await test.db.select().from(workOrders).where(eq(workOrders.id, result.orderId));
  expect(order?.totalClp).toBe(17850);
  expect(await backfillPickupFees(test.db, NOW)).toBe(0);
});

it("el relleno no toca órdenes cerradas", async () => {
  const booking = await reserva(1);
  const result = await recibir(booking);
  if (!result.ok) throw new Error("Falta la orden.");
  await test.db.delete(workOrderItems).where(eq(workOrderItems.workOrderId, result.orderId));
  await test.db
    .update(workOrders)
    .set({ status: "cancelada", totalClp: 0 })
    .where(eq(workOrders.id, result.orderId));
  expect(await backfillPickupFees(test.db, NOW)).toBe(0);
});
