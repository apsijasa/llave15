import { afterEach, beforeEach, describe, expect, it } from "vitest";
import type { AppDb } from "../../src/server/db/client.ts";
import { branches } from "../../src/server/db/schema.ts";
import { services } from "../../src/server/db/schema-taller.ts";
import { eq } from "drizzle-orm";
import { createBranch, myBranches } from "../../src/server/shops/create-branch.ts";
import { createTestDb } from "../helpers/pglite.ts";
import { seedTwoShops } from "../helpers/two-shops.ts";

let db: AppDb;
let close: () => Promise<void>;
let shops: Awaited<ReturnType<typeof seedTwoShops>>;
const now = new Date("2026-12-14T12:00:00Z");

describe("alta de sucursal", () => {
  beforeEach(async () => {
    const test = await createTestDb();
    db = test.db;
    close = test.close;
    shops = await seedTwoShops(db);
    // La siembra usa el reloj real; `now` es fijo. Sin esto, desde esa fecha se invierte el orden.
    await db.update(branches).set({ createdAt: new Date("2026-01-01T12:00:00Z") });
  });
  afterEach(async () => {
    await close();
  });

  it("crea Santiago en el taller del dueño, copia el catálogo y no toca el otro taller", async () => {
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
