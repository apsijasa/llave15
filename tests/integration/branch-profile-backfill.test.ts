import { eq } from "drizzle-orm";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { backfillMissingBranchProfiles } from "../../scripts/branch-profile-backfill.ts";
import type { AppDb } from "../../src/server/db/client.ts";
import { branchProfiles } from "../../src/server/db/schema-branch-profiles.ts";
import { branches } from "../../src/server/db/schema.ts";
import { profileForBranch } from "../../src/server/shops/profile.ts";
import { scopeForBranch } from "../../src/server/shops/scope.ts";
import { createTestDb } from "../helpers/pglite.ts";
import { seedTwoShops } from "../helpers/two-shops.ts";

const NOW = new Date("2026-12-19T12:00:00.000Z");
let db: AppDb;
let close: () => Promise<void>;
let seeded: Awaited<ReturnType<typeof seedTwoShops>>;

describe("backfill de perfiles por sucursal", () => {
  beforeEach(async () => {
    const test = await createTestDb();
    db = test.db;
    close = test.close;
    seeded = await seedTwoShops(db);
  });

  afterEach(async () => {
    await close();
  });

  it("restaura Vitacura y Santiago desde la configuración existente sin tocar perfiles ya guardados", async () => {
    await db.delete(branchProfiles).where(eq(branchProfiles.branchId, seeded.vector.branch.id));
    const [santiago] = await db
      .insert(branches)
      .values({ shopId: seeded.vector.shop.id, name: "Santiago" })
      .returning();
    if (!santiago) throw new Error("Falta la sucursal sintética.");

    expect(await backfillMissingBranchProfiles(db, NOW, false)).toEqual({
      ok: true,
      dryRun: true,
      pending: 2,
      inserted: 0,
    });
    expect(await backfillMissingBranchProfiles(db, NOW, true)).toEqual({
      ok: true,
      dryRun: false,
      pending: 2,
      inserted: 2,
    });

    const vitacuraProfile = await profileForBranch(db, seeded.vector.branch.id);
    const santiagoProfile = await profileForBranch(db, santiago.id);
    expect(vitacuraProfile).toMatchObject({
      streetAddress: "Avenida Kennedy 7666",
      addressShort: "Av. Kennedy 7666, Vitacura",
      locality: "Vitacura",
    });
    expect(santiagoProfile).toMatchObject({
      streetAddress: "Chiloé 1927",
      addressShort: "Chiloé 1927, Santiago",
      locality: "Santiago",
    });
    expect((await scopeForBranch(db, seeded.vector.branch.id))?.config).toMatchObject({
      pickupEnabled: true,
      pickupFeeClp: 15000,
      pickupComunas: ["Vitacura", "Las Condes"],
    });
    expect((await scopeForBranch(db, santiago.id))?.config).toMatchObject({
      pickupEnabled: false,
      pickupFeeClp: 0,
      pickupComunas: [],
    });

    await db
      .update(branchProfiles)
      .set({ addressShort: "Dirección nueva conservada" })
      .where(eq(branchProfiles.branchId, santiago.id));
    expect(await backfillMissingBranchProfiles(db, NOW, true)).toEqual({
      ok: true,
      dryRun: false,
      pending: 0,
      inserted: 0,
    });
    expect((await profileForBranch(db, santiago.id))?.addressShort).toBe(
      "Dirección nueva conservada",
    );
  });
});
