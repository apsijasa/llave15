import { createHash } from "node:crypto";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { requireAdmin, switchActiveBranch } from "../../src/server/auth/admin-auth.ts";
import type { AppDb } from "../../src/server/db/client.ts";
import { adminSessions } from "../../src/server/db/schema.ts";
import { createBranch } from "../../src/server/shops/create-branch.ts";
import { createTestDb } from "../helpers/pglite.ts";
import { seedTwoShops } from "../helpers/two-shops.ts";

const now = new Date("2026-12-14T12:00:00Z");
const TOKEN = "t".repeat(43);
let db: AppDb;
let close: () => Promise<void>;
let shops: Awaited<ReturnType<typeof seedTwoShops>>;

async function openSession(userId: string, token: string) {
  const tokenHash = createHash("sha256").update(token).digest("hex");
  await db
    .insert(adminSessions)
    .values({ userId, tokenHash, expiresAt: new Date("2026-12-20T00:00:00Z") });
}

describe("sucursal activa del dueño", () => {
  beforeEach(async () => {
    const test = await createTestDb();
    db = test.db;
    close = test.close;
    shops = await seedTwoShops(db);
  });
  afterEach(async () => {
    await close();
  });

  it("el dueño cambia a Santiago, vuelve a Vitacura y no cruza a otro taller", async () => {
    const created = await createBranch(db, shops.vector.owner, { name: "Santiago" }, now);
    if (!created.ok) throw new Error("alta");
    await openSession(shops.vector.owner.id, TOKEN);
    const owner = await requireAdmin(db, TOKEN, now);
    expect(owner?.branchId).toBe(shops.vector.branch.id);
    if (!owner) return;
    expect(await switchActiveBranch(db, owner, TOKEN, created.branchId, now)).toBe(true);
    expect((await requireAdmin(db, TOKEN, now))?.branchId).toBe(created.branchId);
    expect(await switchActiveBranch(db, owner, TOKEN, shops.demo.branch.id, now)).toBe(false);
    expect((await requireAdmin(db, TOKEN, now))?.branchId).toBe(created.branchId);
  });

  it("el mecánico no puede cambiar de sucursal", async () => {
    const created = await createBranch(db, shops.vector.owner, { name: "Santiago" }, now);
    if (!created.ok) throw new Error("alta");
    const token = "m".repeat(43);
    await openSession(shops.vector.mechanic.id, token);
    const mechanic = await requireAdmin(db, token, now);
    if (!mechanic) throw new Error("sesión");
    expect(await switchActiveBranch(db, mechanic, token, created.branchId, now)).toBe(false);
    expect((await requireAdmin(db, token, now))?.branchId).toBe(shops.vector.branch.id);
  });
});
