import { experimental_AstroContainer as AstroContainer } from "astro/container";
import { beforeEach, expect, it, vi } from "vitest";
import type { AppDb } from "../../src/server/db/client.ts";
import type { SessionUser } from "../../src/server/auth/admin-auth.ts";
import { createTestDb, type TestDb } from "../helpers/pglite.ts";
import { seedTwoShops } from "../helpers/two-shops.ts";
const holder = vi.hoisted(() => ({ db: null as AppDb | null, actor: null as SessionUser | null }));
vi.mock("../../src/server/db/client.ts", () => ({ getDb: () => holder.db }));
vi.mock("../../src/server/auth/admin-auth.ts", async (original) => ({
  ...(await original<typeof import("../../src/server/auth/admin-auth.ts")>()),
  requireAdmin: async () => holder.actor,
}));
const NOW = new Date("2026-11-18T15:00:00Z");
const SITE = "https://vectorbikes.cl";
let test: TestDb;
beforeEach(async () => {
  test = await createTestDb();
  holder.db = test.db;
  holder.actor = (await seedTwoShops(test.db)).vector.owner;
  return async () => {
    holder.db = null;
    holder.actor = null;
    vi.useRealTimers();
    await test.close();
  };
});

const { default: Page } = await import("../../src/pages/taller/mi-taller.astro");
async function post(amount: string, origin = SITE) {
  const request = new Request(`${SITE}/taller/mi-taller`, {
    method: "POST",
    headers: { origin },
    body: new URLSearchParams({ accion: "meta", amount }),
  });
  const container = await AstroContainer.create({ astroConfig: { site: SITE } });
  vi.useFakeTimers({ toFake: ["Date"], now: NOW });
  return container.renderToResponse(Page, { request });
}
it("dueño guarda y redirige 303 con aviso", async () => {
  const response = await post("1.500.000");
  expect(response.status).toBe(303);
  expect(response.headers.get("location")).toBe("/taller/mi-taller?hecho=meta");
  const container = await AstroContainer.create({ astroConfig: { site: SITE } });
  const html = await container.renderToString(Page, {
    request: new Request(`${SITE}/taller/mi-taller?hecho=meta`),
  });
  expect(html).toContain("Meta guardada.");
  expect(html).toContain('value="1.500.000"');
  expect(html).toContain("Vigente desde noviembre 2026");
});
it("monto inválido devuelve 422, mensaje accesible y valor enviado", async () => {
  const response = await post("1,5");
  expect(response.status).toBe(422);
  const html = await response.text();
  expect(html).toContain("Escribe un monto en pesos, sin decimales.");
  expect(html).toContain('value="1,5"');
  expect(html).toContain('aria-invalid="true"');
});
it("origen ajeno devuelve 403", async () =>
  expect((await post("100", "https://ajeno.example")).status).toBe(403));
it("administración devuelve 403", async () => {
  holder.actor = { ...holder.actor!, role: "admin" };
  expect((await post("100")).status).toBe(403);
});
