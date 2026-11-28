import { experimental_AstroContainer as AstroContainer } from "astro/container";
import { beforeEach, expect, it, vi } from "vitest";
import type { AppDb } from "../../src/server/db/client.ts";
import type { SessionUser } from "../../src/server/auth/admin-auth.ts";
import { createTestDb, type TestDb } from "../helpers/pglite.ts";
import { seedTwoShops } from "../helpers/two-shops.ts";
import { setIncomeGoal } from "../../src/server/taller/income-goals.ts";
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

const { default: Page } = await import("../../src/pages/taller/indicadores.astro");
async function render() {
  const container = await AstroContainer.create({ astroConfig: { site: SITE } });
  vi.useFakeTimers({ toFake: ["Date"], now: NOW });
  return container.renderToString(Page, {
    request: new Request(`${SITE}/taller/indicadores?desde=2026-09-01&hasta=2026-09-30`),
  });
}
it("muestra meta del mes actual y SVG accesible sin código cliente", async () => {
  await setIncomeGoal(test.db, holder.actor!, { amount: "1500000" }, NOW);
  const html = await render();
  expect(html).toMatch(/<h2[^>]*>Cómo va el mes<\/h2>/);
  expect(html).toContain("Proyección al cierre");
  expect(html).toContain("$1.500.000");
  expect(html).toMatch(
    /<svg[^>]*role="img"[^>]*aria-label="Avance 0 % de la meta; ritmo esperado a hoy \d+ %"/,
  );
  expect(html).toContain("Al 18 de noviembre");
  expect(html).not.toContain("<script");
  expect(html.indexOf("Cómo va el mes")).toBeGreaterThan(html.indexOf("El taller en una mirada"));
  expect(html.indexOf("Cómo va el mes")).toBeLessThan(html.indexOf("Cómo se movió el dinero"));
});
it.each(["owner", "admin"] as const)("sin meta: enlace solo para dueño (%s)", async (role) => {
  holder.actor = { ...holder.actor!, role };
  const html = await render();
  expect(html).toContain("Aún no hay meta para este mes.");
  if (role === "owner") expect(html).toContain('href="/taller/mi-taller#meta"');
  else expect(html).not.toContain("Fijar meta en Mi taller");
});
