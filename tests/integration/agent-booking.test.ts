import { beforeEach, describe, expect, it, vi } from "vitest";
import { handleAgentBooking } from "../../src/server/api/agent-booking.ts";
import type { AgentBookingDeps } from "../../src/server/api/agent-booking.ts";
import { agentBookingKeys } from "../../src/server/db/schema-agent.ts";
import { bookings } from "../../src/server/db/schema.ts";
import type { TestDb } from "../helpers/pglite.ts";
import { createTestDb } from "../helpers/pglite.ts";
import { seedTwoShops } from "../helpers/two-shops.ts";

const NOW = new Date("2026-09-15T15:00:00.000Z");
const SECRET = "agente-reservas-secret-de-prueba-0123456789";

function post(headers: Record<string, string> = {}, overrides: Record<string, unknown> = {}) {
  return new Request("https://llave15.cl/api/agente/reservas", {
    method: "POST",
    headers: { "content-type": "application/json", ...headers },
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
      ...overrides,
    }),
  });
}

const auth = { authorization: `Bearer ${SECRET}` };

describe("POST /api/agente/reservas", () => {
  let test: TestDb;
  let deps: AgentBookingDeps;
  let onCreated: ReturnType<typeof vi.fn<NonNullable<AgentBookingDeps["onCreated"]>>>;

  beforeEach(async () => {
    test = await createTestDb();
    await seedTwoShops(test.db);
    onCreated = vi.fn<NonNullable<AgentBookingDeps["onCreated"]>>(async () => {});
    deps = { db: test.db, now: NOW, secret: SECRET, shopSlug: "taller-demo", onCreated };
    return () => test.close();
  });

  it("sin clave o con otra no crea nada", async () => {
    const wrong: Record<string, string>[] = [
      {},
      { authorization: "Bearer otra-clave-otra-clave-otra-clave-123456" },
    ];
    for (const headers of wrong) {
      const response = await handleAgentBooking(post(headers), deps);
      expect(response.status).toBe(401);
      expect(await response.json()).toMatchObject({ code: "unauthorized" });
    }
    expect(await test.db.select().from(bookings)).toHaveLength(0);
    expect(onCreated).not.toHaveBeenCalled();
  });

  it("crea con origen whatsapp, sin Turnstile, y avisa una sola vez", async () => {
    const response = await handleAgentBooking(post(auth), deps);
    expect(response.status).toBe(201);
    expect(await response.json()).toMatchObject({
      service_date: "2026-09-16",
      start: "10:00",
      mode: "taller",
      fee: 0,
    });
    const rows = await test.db.select().from(bookings);
    expect(rows).toHaveLength(1);
    expect(rows[0]?.source).toBe("whatsapp");
    expect(onCreated).toHaveBeenCalledTimes(1);
  });

  it("la misma Idempotency-Key deja una sola reserva y un solo correo", async () => {
    const headers = { ...auth, "idempotency-key": "wamid-123" };
    const first = await handleAgentBooking(post(headers), deps);
    const second = await handleAgentBooking(post(headers), deps);
    expect(second.status).toBe(201);
    expect(await second.json()).toEqual(await first.json());
    expect(await test.db.select().from(bookings)).toHaveLength(1);
    expect(await test.db.select().from(agentBookingKeys)).toHaveLength(1);
    expect(onCreated).toHaveBeenCalledTimes(1);
  });

  it("hora ocupada da 409 y otro teléfono con reserva próxima da phone_limit", async () => {
    await handleAgentBooking(post(auth), deps);
    const busy = await handleAgentBooking(post(auth, { telefono: "+56 9 2222 2222" }), deps);
    expect(busy.status).toBe(409);
    expect(await busy.json()).toMatchObject({ code: "slot_unavailable" });
    const limit = await handleAgentBooking(post(auth, { start: "11:00" }), deps);
    expect(limit.status).toBe(409);
    expect(await limit.json()).toMatchObject({ code: "phone_limit" });
  });

  it("valida los datos con 422 y campos", async () => {
    const response = await handleAgentBooking(post(auth, { correo: "no-es-correo" }), deps);
    expect(response.status).toBe(422);
    expect(await response.json()).toMatchObject({
      code: "validation_error",
      fields: { correo: expect.any(String) },
    });
  });

  it("solo reserva en el taller configurado", async () => {
    const response = await handleAgentBooking(post(auth, { taller: "vector-bikes" }), deps);
    expect(response.status).toBe(404);
    expect(await test.db.select().from(bookings)).toHaveLength(0);
  });

  it("rechaza una sucursal antes de su fecha de apertura", async () => {
    const early = { ...deps, openings: "Ñuñoa:2026-09-20" };
    const response = await handleAgentBooking(post(auth), early);
    expect(response.status).toBe(422);
    expect(await response.json()).toMatchObject({ fields: { service_date: expect.any(String) } });
    expect(await test.db.select().from(bookings)).toHaveLength(0);
    const open = await handleAgentBooking(post(auth, { service_date: "2026-09-21" }), early);
    expect(open.status).toBe(201);
  });
});
