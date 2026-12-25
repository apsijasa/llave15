import { afterEach, beforeEach, describe, expect, it } from "vitest";
import type { AppDb } from "../../src/server/db/client.ts";
import { eq } from "drizzle-orm";
import { branchProfiles } from "../../src/server/db/schema-branch-profiles.ts";
import { services } from "../../src/server/db/schema-taller.ts";
import { branches } from "../../src/server/db/schema.ts";
import { createBranch, myBranches } from "../../src/server/shops/create-branch.ts";
import { createTestDb } from "../helpers/pglite.ts";
import { seedTwoShops } from "../helpers/two-shops.ts";

let db: AppDb;
let close: () => Promise<void>;
let shops: Awaited<ReturnType<typeof seedTwoShops>>;
let now: Date;

describe("alta de sucursal", () => {
  beforeEach(async () => {
    const test = await createTestDb();
    db = test.db;
    close = test.close;
    shops = await seedTwoShops(db);
    // La sucursal nueva siempre se crea después de la inicial, independiente del día del test.
    now = new Date(shops.vector.branch.createdAt.getTime() + 1000);
  });
  afterEach(async () => {
    await close();
  });

  it("crea Santiago en el taller del dueño, copia el catálogo y no toca el otro taller", async () => {
    await db
      .update(branchProfiles)
      .set({
        pickupEnabled: true,
        pickupFeeClp: 15000,
        pickupComunas: ["Vitacura", "Las Condes"],
      })
      .where(eq(branchProfiles.branchId, shops.vector.branch.id));
    await db
      .update(branches)
      .set({ cashControlEnabled: true, newOrderPricingMode: "final" })
      .where(eq(branches.id, shops.vector.branch.id));
    const demoProfile = await db
      .select()
      .from(branchProfiles)
      .where(eq(branchProfiles.branchId, shops.demo.branch.id));
    await db.insert(services).values({
      branchId: shops.vector.branch.id,
      name: "Mantención general",
      description: "x",
      estimatedMinutes: 60,
    });
    const result = await createBranch(db, shops.vector.owner, { name: "Santiago" }, now);
    expect(result.ok).toBe(true);
    if (!result.ok) return;
    const copied = await db.select().from(services).where(eq(services.branchId, result.branchId));
    expect(copied.map((s) => s.name)).toEqual(["Mantención general"]);
    const [newProfile] = await db
      .select()
      .from(branchProfiles)
      .where(eq(branchProfiles.branchId, result.branchId));
    expect(newProfile).toMatchObject({
      pickupEnabled: true,
      pickupFeeClp: 15000,
      pickupComunas: ["Vitacura", "Las Condes"],
    });
    const [sourceBranch] = await db
      .select()
      .from(branches)
      .where(eq(branches.id, shops.vector.branch.id));
    const [newBranch] = await db.select().from(branches).where(eq(branches.id, result.branchId));
    expect(sourceBranch).toMatchObject({ cashControlEnabled: true, newOrderPricingMode: "final" });
    expect(newBranch).toMatchObject({ cashControlEnabled: false, newOrderPricingMode: "final" });
    expect(
      await db
        .select()
        .from(branchProfiles)
        .where(eq(branchProfiles.branchId, shops.demo.branch.id)),
    ).toEqual(demoProfile);
    expect((await myBranches(db, shops.vector.owner)).map((b) => b.name)).toEqual([
      "Vitacura",
      "Santiago",
    ]);
    expect((await myBranches(db, shops.demo.owner)).map((b) => b.name)).toEqual(["Ñuñoa"]);
  });

  it("rechaza al mecánico y los nombres repetidos", async () => {
    expect(await createBranch(db, shops.vector.mechanic, { name: "Santiago" }, now)).toEqual({
      ok: false,
      code: "forbidden",
    });
    const dup = await createBranch(db, shops.vector.owner, { name: "vitacura" }, now);
    expect(dup).toMatchObject({ ok: false, code: "validation_error" });
  });
});
