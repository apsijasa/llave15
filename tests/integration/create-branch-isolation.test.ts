import { afterEach, beforeEach, describe, expect, it } from "vitest";
import type { AppDb } from "../../src/server/db/client.ts";
import { services } from "../../src/server/db/schema-taller.ts";
import { eq } from "drizzle-orm";
import { createBranch, myBranches } from "../../src/server/shops/create-branch.ts";
import { createTestDb } from "../helpers/pglite.ts";
import { seedTwoShops } from "../helpers/two-shops.ts";

let db: AppDb;
let close: () => Promise<void>;
let shops: Awaited<ReturnType<typeof seedTwoShops>>;
// Las sucursales sembradas toman la hora real de la base (defaultNow): la nueva debe quedar
// después de ellas cualquier día que corra la prueba.
const now = new Date(Date.now() + 60_000);

describe("alta de sucursal", () => {
  beforeEach(async () => {
    const test = await createTestDb();
    db = test.db;
    close = test.close;
    shops = await seedTwoShops(db);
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
