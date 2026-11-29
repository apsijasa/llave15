import { experimental_AstroContainer as AstroContainer } from "astro/container";
import { beforeEach, expect, it, vi } from "vitest";
import type { AppDb } from "../../src/server/db/client.ts";
import type { SessionUser } from "../../src/server/auth/admin-auth.ts";
import { createEstimate } from "../../src/server/taller/estimates.ts";
import { createTestDb, type TestDb } from "../helpers/pglite.ts";
import { seedTwoShops } from "../helpers/two-shops.ts";
const holder = vi.hoisted(() => ({ db: null as AppDb | null, actor: null as SessionUser | null }));
vi.mock("../../src/server/db/client.ts", () => ({ getDb: () => holder.db }));
vi.mock("../../src/server/auth/admin-auth.ts", async (original) => ({
  ...(await original<typeof import("../../src/server/auth/admin-auth.ts")>()),
  requireAdmin: async () => holder.actor,
}));
const NOW = new Date("2026-11-28T15:00:00Z");
let test: TestDb;
let estimateId: string;
beforeEach(async () => {
  test = await createTestDb();
  holder.db = test.db;
  const shops = await seedTwoShops(test.db);
  holder.actor = shops.demo.owner;
  const created = await createEstimate(
    test.db,
    shops.vector.owner,
    {
      customer: { name: "Cliente ajeno", phoneE164: "+56912345678" },
      bikeType: "gravel",
    },
    NOW,
  );
  if (!created.ok) throw new Error(created.code);
  estimateId = created.estimateId;
  vi.useFakeTimers({ toFake: ["Date"], now: NOW });
  return async () => {
    holder.db = null;
    holder.actor = null;
    vi.useRealTimers();
    await test.close();
  };
});
it.each(["detail", "print", "reception"] as const)(
  "%s oculta la cotización del otro taller",
  async (kind) => {
    const pages = {
      detail: () => import("../../src/pages/taller/cotizaciones/[id].astro"),
      print: () => import("../../src/pages/taller/cotizaciones/[id]/imprimir.astro"),
      reception: () => import("../../src/pages/taller/recepcion/nueva.astro"),
    };
    const { default: Page } = await pages[kind]();
    const path =
      kind === "reception"
        ? `/taller/recepcion/nueva?cotizacion=${estimateId}`
        : `/taller/cotizaciones/${estimateId}${kind === "print" ? "/imprimir" : ""}`;
    const container = await AstroContainer.create();
    const response = await container.renderToResponse(Page, {
      request: new Request(`https://example.test${path}`),
      params: { id: estimateId },
    });
    expect(response.status).toBe(404);
    expect(await response.text()).not.toContain("Cliente ajeno");
  },
);
