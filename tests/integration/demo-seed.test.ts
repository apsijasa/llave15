import { eq } from "drizzle-orm";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { DEMO_DATA } from "../../scripts/demo-data.ts";
import { verifyPassword } from "../../src/server/auth/admin-auth.ts";
import type { AppDb } from "../../src/server/db/client.ts";
import { shops } from "../../src/server/db/schema-shops.ts";
import { customers, services } from "../../src/server/db/schema-taller.ts";
import { workOrders } from "../../src/server/db/schema-orders.ts";
import { branches, users } from "../../src/server/db/schema.ts";
import { seedDemoShop } from "../../src/server/shops/demo-seed.ts";
import { createTestDb } from "../helpers/pglite.ts";
import { insertBranchForShop } from "../helpers/shops.ts";

const NOW = new Date("2026-12-27T15:00:00.000Z");
let db: AppDb;
let close: () => Promise<void> | void;

beforeEach(async () => {
  const test = await createTestDb();
  db = test.db;
  close = test.close;
});

afterEach(() => close());

describe("taller demo", () => {
  it("crea un taller aparte con la cuenta demo y datos ficticios, y se puede repetir", async () => {
    const [vector] = await db.select().from(shops);
    const other = {
      vector: { branch: await insertBranchForShop(db, vector?.id ?? "", "Vitacura") },
    };
    const first = await seedDemoShop(db, DEMO_DATA, NOW);
    expect(first).toMatchObject({ ok: true, created: true, orders: 5 });
    expect(await seedDemoShop(db, DEMO_DATA, NOW)).toEqual({ ok: true, created: false });

    const [shop] = await db.select().from(shops).where(eq(shops.slug, DEMO_DATA.slug));
    const [branch] = await db
      .select()
      .from(branches)
      .where(eq(branches.shopId, shop?.id ?? ""));
    const [owner] = await db.select().from(users).where(eq(users.email, "demo@llave15.cl"));
    expect(owner).toMatchObject({ role: "owner", isPlatformAdmin: false, branchId: branch?.id });
    expect(await verifyPassword("prueba123", owner?.passwordHash ?? "")).toBe(true);

    const orders = await db
      .select()
      .from(workOrders)
      .where(eq(workOrders.branchId, owner?.branchId ?? ""));
    expect(orders.map((order) => order.status).sort()).toEqual([
      "creado",
      "diagnostico",
      "en_pausa",
      "en_progreso",
      "esperando_repuesto",
    ]);
    const demoCustomers = await db
      .select()
      .from(customers)
      .where(eq(customers.branchId, owner?.branchId ?? ""));
    expect(demoCustomers).toHaveLength(5);
    expect(demoCustomers.every((customer) => customer.email?.endsWith("@example.com"))).toBe(true);
    // Nada del taller demo aparece en otro taller.
    const vectorOrders = await db
      .select()
      .from(workOrders)
      .where(eq(workOrders.branchId, other.vector.branch.id));
    expect(vectorOrders).toHaveLength(0);
    const vectorServices = await db
      .select()
      .from(services)
      .where(eq(services.branchId, other.vector.branch.id));
    expect(vectorServices.map((s) => s.name)).not.toContain("Servicio full 2");
  });
});
