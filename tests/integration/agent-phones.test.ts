import { eq } from "drizzle-orm";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import type { SessionUser } from "../../src/server/auth/admin-auth.ts";
import type { Role } from "../../src/server/auth/permissions.ts";
import {
  linkAgentPhone,
  listAgentPhones,
  maskPhone,
  phoneHash,
  resolveAgentUser,
  unlinkAgentPhone,
} from "../../src/server/agent/auth-phone.ts";
import { agentPhones } from "../../src/server/db/schema-agent.ts";
import { shops } from "../../src/server/db/schema-shops.ts";
import { auditLog } from "../../src/server/db/schema-taller.ts";
import { branches, users } from "../../src/server/db/schema.ts";
import { type TestDb, createBookingTestDb } from "../helpers/pglite.ts";
import { insertBranchForShop } from "../helpers/shops.ts";

const NOW = new Date("2026-12-05T15:00:00Z");
const PHONE = "+56912345678";

async function seedUser(db: TestDb["db"], branchId: string, role: Role, email: string) {
  const [row] = await db
    .insert(users)
    .values({ branchId, email, passwordHash: "x", name: `Persona ${role}`, role })
    .returning({ id: users.id, email: users.email, name: users.name });
  if (!row) throw new Error("Falta el usuario de prueba");
  return { ...row, role, branchId } satisfies SessionUser;
}

describe("teléfonos del agente de WhatsApp", () => {
  let test: TestDb;
  let branchId: string;
  let owner: SessionUser;
  let admin: SessionUser;
  let mechanic: SessionUser;
  let otherOwner: SessionUser;

  beforeEach(async () => {
    test = await createBookingTestDb();
    const [branch] = await test.db
      .select({ id: branches.id, shopId: branches.shopId })
      .from(branches);
    if (!branch) throw new Error("Falta la sucursal de prueba");
    branchId = branch.id;
    owner = await seedUser(test.db, branchId, "owner", "duena@example.cl");
    admin = await seedUser(test.db, branchId, "admin", "admin@example.cl");
    mechanic = await seedUser(test.db, branchId, "mechanic", "meca@example.cl");
    const other = await insertBranchForShop(test.db, branch.shopId, "Otra");
    otherOwner = await seedUser(test.db, other.id, "owner", "otra@example.cl");
  });
  afterEach(() => test.close());

  const link = (actor: SessionUser, userId: string, phone = "9 1234 5678", label = "Mi celular") =>
    linkAgentPhone(test.db, actor, { userId, phone, label }, NOW);

  it("el dueño enlaza su teléfono: fila normalizada y auditoría sin el número", async () => {
    const result = await link(owner, owner.id);
    expect(result).toMatchObject({ ok: true });
    const rows = await test.db.select().from(agentPhones);
    expect(rows).toHaveLength(1);
    expect(rows[0]).toMatchObject({
      phoneE164: PHONE,
      branchId,
      userId: owner.id,
      createdBy: owner.id,
      label: "Mi celular",
      isActive: true,
    });
    const [audit] = await test.db
      .select()
      .from(auditLog)
      .where(eq(auditLog.action, "agent.phone_linked"));
    expect(audit).toMatchObject({ branchId, actorUserId: owner.id, entity: "agent_phone" });
    expect(audit?.details).toEqual({ label: "Mi celular", userId: owner.id });
    expect(JSON.stringify(audit?.details)).not.toContain("1234");
  });

  it("administración no enlaza; teléfono inválido o usuario de otra sucursal tampoco", async () => {
    expect(await link(admin, admin.id)).toEqual({ ok: false, code: "forbidden" });
    expect(await link(owner, owner.id, "12345")).toEqual({ ok: false, code: "validation_error" });
    expect(await link(owner, otherOwner.id)).toEqual({ ok: false, code: "user_not_found" });
    expect(await link(owner, mechanic.id)).toEqual({ ok: false, code: "user_without_permission" });
    expect(await test.db.select().from(agentPhones)).toHaveLength(0);
  });

  it("el mismo número dos veces es phone_taken, incluso desde otra sucursal", async () => {
    expect(await link(owner, owner.id)).toMatchObject({ ok: true });
    expect(await link(owner, owner.id, "+56 9 1234 5678", "Otro")).toEqual({
      ok: false,
      code: "phone_taken",
    });
    expect(await link(otherOwner, otherOwner.id)).toEqual({ ok: false, code: "phone_taken" });
    expect(await test.db.select().from(agentPhones)).toHaveLength(1);
  });

  it("desenlazar desactiva y audita; otra sucursal o repetir es not_found", async () => {
    const linked = await link(owner, owner.id);
    if (!linked.ok) throw new Error("No se enlazó");
    expect(await unlinkAgentPhone(test.db, otherOwner, { id: linked.id }, NOW)).toEqual({
      ok: false,
      code: "not_found",
    });
    expect(await unlinkAgentPhone(test.db, admin, { id: linked.id }, NOW)).toEqual({
      ok: false,
      code: "forbidden",
    });
    expect(await unlinkAgentPhone(test.db, owner, { id: linked.id }, NOW)).toEqual({ ok: true });
    const [row] = await test.db.select().from(agentPhones);
    expect(row?.isActive).toBe(false);
    const audits = await test.db
      .select({ action: auditLog.action })
      .from(auditLog)
      .where(eq(auditLog.action, "agent.phone_unlinked"));
    expect(audits).toHaveLength(1);
    expect(await unlinkAgentPhone(test.db, owner, { id: linked.id }, NOW)).toEqual({
      ok: false,
      code: "not_found",
    });
    expect(await resolveAgentUser(test.db, PHONE, NOW)).toBeNull();
    // Volver a enlazar el mismo teléfono al mismo usuario reactiva la fila en vez de crear otra.
    const again = await link(owner, owner.id, PHONE, "De nuevo");
    expect(again).toEqual({ ok: true, id: linked.id });
    expect(await test.db.select().from(agentPhones)).toHaveLength(1);
    expect((await test.db.select().from(agentPhones))[0]).toMatchObject({
      isActive: true,
      label: "De nuevo",
    });
  });

  it("la lista enmascara el número y está vacía sin shop.manage", async () => {
    await link(owner, owner.id);
    const list = await listAgentPhones(test.db, owner);
    expect(list).toHaveLength(1);
    expect(list[0]).toMatchObject({
      userName: owner.name,
      userEmail: owner.email,
      phoneMasked: "+569•••• 5678",
      label: "Mi celular",
      isActive: true,
      lastSeenAt: null,
    });
    expect(JSON.stringify(list)).not.toContain("12345678");
    expect(maskPhone("+56987654321")).toBe("+569•••• 4321");
    expect(await listAgentPhones(test.db, admin)).toEqual([]);
    expect(await listAgentPhones(test.db, otherOwner)).toEqual([]);
  });

  it("resolveAgentUser devuelve el SessionUser del dueño; eslabones rotos dan null", async () => {
    await link(owner, owner.id);
    const identity = await resolveAgentUser(test.db, PHONE, NOW);
    expect(identity?.phoneE164).toBe(PHONE);
    expect(identity?.user).toEqual({
      id: owner.id,
      email: owner.email,
      name: owner.name,
      role: "owner",
      branchId,
      libraryCurator: false,
    });
    expect(await resolveAgentUser(test.db, "+56900000000", NOW)).toBeNull();

    await test.db.update(users).set({ isPlatformAdmin: true }).where(eq(users.id, owner.id));
    expect((await resolveAgentUser(test.db, PHONE, NOW))?.user).toMatchObject({
      libraryCurator: true,
      isPlatformAdmin: true,
    });

    await test.db.update(users).set({ isActive: false }).where(eq(users.id, owner.id));
    expect(await resolveAgentUser(test.db, PHONE, NOW)).toBeNull();
    await test.db.update(users).set({ isActive: true }).where(eq(users.id, owner.id));

    await test.db.update(shops).set({ status: "suspendido" });
    expect(await resolveAgentUser(test.db, PHONE, NOW)).toBeNull();
    await test.db.update(shops).set({ status: "activo" });

    // Un usuario sin `agent.use` al que le cambian el rol después de enlazar tampoco entra.
    await test.db.update(users).set({ role: "admin" }).where(eq(users.id, owner.id));
    expect(await resolveAgentUser(test.db, PHONE, NOW)).toBeNull();
  });

  it("phoneHash es estable, corto y no revela el número", () => {
    expect(phoneHash(PHONE)).toMatch(/^[0-9a-f]{12}$/);
    expect(phoneHash(PHONE)).toBe(phoneHash(PHONE));
    expect(phoneHash(PHONE)).not.toBe(phoneHash("+56912345679"));
  });
});
