import { afterAll, afterEach, beforeAll, expect, it, vi } from "vitest";
import { runCheckout, signCheckout, startCheckout } from "../../src/server/getnet/checkout.ts";
import { findTest, recentTests, saveResult, testScope } from "../../src/server/getnet/history.ts";
import { smartPosTests } from "../../src/server/db/schema-getnet.ts";
import { createTestDb, type TestDb } from "../helpers/pglite.ts";
import { seedTwoShops } from "../helpers/two-shops.ts";

let testDb: TestDb;
let shops: Awaited<ReturnType<typeof seedTwoShops>>;
let user: typeof shops.vector.owner;
const now = new Date("2026-12-16T17:00:00Z");
beforeAll(async () => {
  testDb = await createTestDb();
  shops = await seedTwoShops(testDb.db);
  user = shops.vector.owner;
});
afterAll(async () => {
  await testDb.close();
});
afterEach(() => {
  vi.unstubAllGlobals();
  vi.unstubAllEnvs();
});
it.each(["approved", "declined", "pending", "offline"] as const)(
  "simula %s sin red",
  async (scenario) => {
    const request = vi.fn();
    vi.stubGlobal("fetch", request);
    const token = signCheckout(startCheckout(now), user);
    const result = await runCheckout(
      testDb.db,
      user,
      { token, action: "send", amount: 5200, scenario },
      now,
    );
    expect(result).toMatchObject({ status: scenario, amount: 5200 });
    if (!result) throw new Error();
    const signed = signCheckout(result, user);
    expect(
      await runCheckout(testDb.db, user, { token: signed, action: "send", amount: 5200 }, now),
    ).toBeNull();
    const lookup = await runCheckout(testDb.db, user, { token: signed, action: "lookup" }, now);
    if (scenario === "pending")
      expect(lookup).toMatchObject({ status: "approved", amount: 5200, ticket: result.ticket });
    else expect(lookup).toBeNull();
    expect(request).not.toHaveBeenCalled();
  },
);

function scopeFor(actor: typeof user = user) {
  const scope = testScope(actor);
  if (!scope) throw new Error("Sin perfil");
  return scope;
}
function activateUat() {
  vi.stubEnv("GETNET_UAT_WEB_BRANCH_ID", user.branchId);
  vi.stubEnv("GETNET_UAT_CLIENT_ID", "demo");
  vi.stubEnv("GETNET_UAT_CLIENT_SECRET", "test-only");
  vi.stubEnv("GETNET_UAT_TERMINAL", "80005000");
  vi.stubEnv("GETNET_UAT_BRANCH", "12983");
  vi.stubEnv("GETNET_UAT_SERIAL", "TEST123");
}
it("aísla intentos entre usuarios, sucursales, dispositivos y ambientes, con plazo de 24 horas", async () => {
  const { db } = testDb;
  const state = startCheckout(now);
  const input = {
    token: signCheckout(state, user),
    action: "send",
    amount: 5200,
    scenario: "pending",
  } as const;
  await runCheckout(db, user, input, now);
  const scope = scopeFor();
  expect(await recentTests(db, scope, now)).toContainEqual(
    expect.objectContaining({ ticket: state.ticket, amount: 5200, status: "pending" }),
  );
  for (const other of [
    { ...scope, userId: shops.vector.mechanic.id },
    { ...scope, branchId: shops.demo.branch.id },
    scopeFor(shops.demo.owner),
  ]) {
    expect(await findTest(db, other, state.ticket, now)).toBeNull();
    expect(await recentTests(db, other, now)).toHaveLength(0);
  }
  expect(await findTest(db, scope, state.ticket, new Date(state.expires))).toBeNull();
  activateUat();
  expect(await findTest(db, scopeFor(), state.ticket, now)).toBeNull();
  expect(await runCheckout(db, user, input, now)).toBeNull();
});

it("reserva antes de enviar, evita el reenvío y recupera una respuesta perdida por consulta", async () => {
  activateUat();
  const { db } = testDb;
  const state = startCheckout(now);
  const scope = scopeFor();
  const input = { token: signCheckout(state, user), action: "send", amount: 5200 } as const;
  const terminal = { idTerminal: "80005000", idSucursal: 12983, serialNumber: "TEST123" };
  let sends = 0;
  let wasReserved = false;
  const ok = (data: unknown) => Response.json({ code: 1, errorCode: 0, status: "OK", data });
  const request = vi.fn<typeof fetch>(async (url) => {
    const path = new URL(String(url)).pathname;
    if (path === "/api/postxs/auth") return ok({ token: "fake" });
    if (path === "/api/posdata") return ok([terminal]);
    if (path === "/api/postxs/poll")
      return ok({ response: { functionCode: 106, responseCode: 0, connected: true } });
    if (path === "/api/postxs/sale") {
      sends++;
      wasReserved = (await findTest(db, scope, state.ticket, now))?.status === "unknown";
      throw new Error("Conexión interrumpida");
    }
    if (path === "/api/postxs")
      return ok({
        functionCode: 100,
        responseCode: 0,
        terminalId: terminal.idTerminal,
        ticket: state.ticket,
        amount: 5200,
        authorizationCode: "FAKE",
        operationId: 10,
      });
    throw new Error("Ruta inesperada");
  });
  vi.stubGlobal("fetch", request);
  await Promise.all([runCheckout(db, user, input, now), runCheckout(db, user, input, now)]);
  expect(wasReserved).toBe(true);
  expect(sends).toBe(1);
  expect(request).toHaveBeenCalledTimes(4);
  expect(await runCheckout(db, user, { ...input, amount: 9000 }, now)).toBeNull();
  const saved = await findTest(db, scope, state.ticket, now);
  if (!saved) throw new Error("Falta el intento");
  expect(saved.status).toBe("unknown");
  const lookup = { token: signCheckout(saved, user), action: "lookup" } as const;
  vi.stubEnv("GETNET_UAT_SERIAL", "OTHER");
  expect(await findTest(db, scopeFor(), state.ticket, now)).toBeNull();
  expect(await runCheckout(db, user, lookup, now)).toBeNull();
  vi.stubEnv("GETNET_UAT_SERIAL", "TEST123");
  expect(await runCheckout(db, user, lookup, now)).toMatchObject({
    status: "approved",
    amount: 5200,
  });
  expect(await saveResult(db, scope, state.ticket, "pending", now)).toMatchObject({
    status: "approved",
  });
  expect(await runCheckout(db, user, input, now)).toMatchObject({ status: "approved" });
  expect(await runCheckout(db, user, lookup, now)).toMatchObject({ status: "approved" });
  expect(sends).toBe(1);
  expect(request).toHaveBeenCalledTimes(7);
  expect(JSON.stringify(await db.select().from(smartPosTests))).not.toMatch(
    /FAKE|test-only|TEST123/,
  );
});
