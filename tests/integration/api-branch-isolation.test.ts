import { eq } from "drizzle-orm";
import { beforeEach, describe, expect, it, vi } from "vitest";
import type { HandlerContext } from "../../src/server/api/handlers.ts";
import { handleCreateBooking } from "../../src/server/api/handlers.ts";
import { bookings } from "../../src/server/db/schema.ts";
import type { TestDb } from "../helpers/pglite.ts";
import { createTestDb } from "../helpers/pglite.ts";
import { insertBranchForShop } from "../helpers/shops.ts";
import { seedTwoShops } from "../helpers/two-shops.ts";

const NOW = new Date("2026-09-15T15:00:00.000Z");

function post(overrides: Record<string, unknown>): Request {
  return new Request("https://llave15.cl/api/reservas", {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({
      taller: "taller-demo",
      mode: "taller",
      service_date: "2026-09-16",
      start: "10:00",
      nombre: "Javiera Rojas",
      telefono: "+56 9 1111 1111",
      correo: "javiera@ejemplo.cl",
      bicicleta: "Bici de ruta",
      descripcion: "Ajuste de frenos y cambios",
      consentimiento: true,
      turnstile_token: "token-de-prueba",
      ...overrides,
    }),
  });
}

describe("reserva en la sucursal elegida", () => {
  let test: TestDb;
  let seeded: Awaited<ReturnType<typeof seedTwoShops>>;
  let ctx: HandlerContext;

  beforeEach(async () => {
    test = await createTestDb();
    seeded = await seedTwoShops(test.db);
    ctx = {
      db: test.db,
      now: NOW,
      ip: "203.0.113.8",
      fetchFn: vi.fn<typeof fetch>(async () =>
        Response.json({ success: true, cdata: "taller-demo" }),
      ),
    };
    return () => test.close();
  });

  it("guarda la reserva en la segunda sucursal y rechaza una de otro taller", async () => {
    const second = await insertBranchForShop(test.db, seeded.demo.shop.id, "Santiago");
    const ok = await handleCreateBooking(post({ sucursal: second.id }), ctx);
    expect(ok.status).toBe(201);
    const rows = await test.db.select().from(bookings).where(eq(bookings.branchId, second.id));
    expect(rows).toHaveLength(1);
    const foreign = await handleCreateBooking(
      post({ sucursal: seeded.vector.branch.id, start: "11:00" }),
      ctx,
    );
    expect(foreign.status).toBe(404);
  });

  it("sin sucursal usa la más antigua aunque haya otra", async () => {
    await insertBranchForShop(test.db, seeded.demo.shop.id, "Santiago");
    expect((await handleCreateBooking(post({}), ctx)).status).toBe(201);
    const rows = await test.db
      .select()
      .from(bookings)
      .where(eq(bookings.branchId, seeded.demo.branch.id));
    expect(rows).toHaveLength(1);
  });
});
