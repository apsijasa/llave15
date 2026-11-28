import { randomUUID } from "node:crypto";
import { beforeEach, expect, it } from "vitest";
import { eq } from "drizzle-orm";
import type { SessionUser } from "../../src/server/auth/admin-auth.ts";
import { ROLES } from "../../src/server/auth/permissions.ts";
import { incomeGoals } from "../../src/server/db/schema-goals.ts";
import { payments } from "../../src/server/db/schema-payments.ts";
import { sales } from "../../src/server/db/schema-sales.ts";
import { shops } from "../../src/server/db/schema-shops.ts";
import { auditLog } from "../../src/server/db/schema-taller.ts";
import { branches, users } from "../../src/server/db/schema.ts";
import {
  incomeGoalProgress,
  myIncomeGoal,
  setIncomeGoal,
} from "../../src/server/taller/income-goals.ts";
import { financeIndicators } from "../../src/server/taller/indicators-finance.ts";
import { createTestDb, type TestDb } from "../helpers/pglite.ts";
const NOW = new Date("2026-11-18T15:00:00Z");
let test: TestDb;
let actors: Record<SessionUser["role"], SessionUser>;
let saleId: string;
beforeEach(async () => {
  test = await createTestDb();
  const [shop] = await test.db.select().from(shops);
  const [branch] = await test.db
    .insert(branches)
    .values({ name: "Sucursal", shopId: shop!.id })
    .returning();
  actors = {} as typeof actors;
  for (const role of ROLES) {
    const actor = {
      id: randomUUID(),
      branchId: branch!.id,
      role,
      name: role,
      email: `${role}@example.test`,
    };
    await test.db.insert(users).values({ ...actor, passwordHash: "hash" });
    actors[role] = actor;
  }
  const [sale] = await test.db
    .insert(sales)
    .values({
      branchId: branch!.id,
      number: 1,
      subtotalClp: 0,
      vatClp: 0,
      totalClp: 0,
      createdBy: actors.owner.id,
    })
    .returning();
  saleId = sale!.id;
  return () => test.close();
});
async function pay(amountClp: number, receivedAt = NOW, voided = false) {
  await test.db.insert(payments).values({
    branchId: actors.owner.branchId,
    saleId,
    kind: "final",
    method: "transferencia",
    amountClp,
    receivedAt,
    receivedBy: actors.owner.id,
    voidedAt: voided ? NOW : null,
    voidedBy: voided ? actors.owner.id : null,
  });
}
it.each(["admin", "reception", "mechanic"] as const)(
  "%s no fija ni lee la configuración",
  async (role) => {
    expect(await setIncomeGoal(test.db, actors[role], { amount: "500000" }, NOW)).toEqual({
      ok: false,
      code: "forbidden",
    });
    expect(await myIncomeGoal(test.db, actors[role], NOW)).toBeNull();
    expect(await test.db.select().from(incomeGoals)).toEqual([]);
  },
);
it("upsert del mes local conserva id, creación y auditoría sin datos personales", async () => {
  expect(await setIncomeGoal(test.db, actors.owner, { amount: "1.500.000" }, NOW)).toEqual({
    ok: true,
  });
  const [first] = await test.db.select().from(incomeGoals);
  expect(first).toMatchObject({
    month: "2026-11-01",
    amountClp: 1500000,
    createdAt: NOW,
    updatedBy: actors.owner.id,
  });
  const later = new Date("2026-11-19T15:00:00Z");
  await setIncomeGoal(test.db, actors.owner, { amount: "2000000" }, later);
  expect(await test.db.select().from(incomeGoals)).toEqual([
    expect.objectContaining({
      id: first!.id,
      createdAt: NOW,
      updatedAt: later,
      amountClp: 2000000,
    }),
  ]);
  const audit = await test.db
    .select()
    .from(auditLog)
    .where(eq(auditLog.action, "income_goal.saved"));
  expect(audit).toHaveLength(2);
  expect(audit[0]).toMatchObject({
    entity: "income_goal",
    entityId: first!.id,
    details: { month: "2026-11-01", amountClp: 1500000 },
  });
});
it("valida el monto sin escribir", async () => {
  expect(await setIncomeGoal(test.db, actors.owner, { amount: "1,5" }, NOW)).toEqual({
    ok: false,
    code: "validation_error",
    fields: { amount: "Escribe un monto en pesos, sin decimales." },
  });
  expect(await test.db.select().from(incomeGoals)).toEqual([]);
});
it("hereda septiembre, no reescribe el pasado y cero desactiva", async () => {
  await setIncomeGoal(test.db, actors.owner, { amount: "100" }, new Date("2026-09-18T15:00:00Z"));
  expect(await myIncomeGoal(test.db, actors.owner, NOW)).toEqual({
    amountClp: 100,
    sinceMonth: "2026-09-01",
  });
  expect(await incomeGoalProgress(test.db, actors.owner, NOW)).toMatchObject({
    goalClp: 100,
    status: "bajo_ritmo",
  });
  await setIncomeGoal(test.db, actors.owner, { amount: "0" }, NOW);
  expect(await incomeGoalProgress(test.db, actors.owner, NOW)).toMatchObject({
    goalClp: null,
    status: "sin_meta",
  });
  expect(
    (await test.db.select().from(incomeGoals)).find((r) => r.month === "2026-09-01")?.amountClp,
  ).toBe(100);
});
it("ingresos coinciden con finanzas: límites locales, anulados y pagos de mañana", async () => {
  await pay(11900);
  await pay(100, new Date("2026-11-01T03:00:00Z"));
  await pay(500, new Date("2026-11-01T02:59:59Z"));
  await pay(500, NOW, true);
  await pay(500, new Date("2026-11-19T03:00:00Z"));
  const progress = await incomeGoalProgress(test.db, actors.owner, NOW);
  const finance = await financeIndicators(
    test.db,
    actors.owner,
    { from: "2026-11-01", to: "2026-11-18" },
    NOW,
  );
  expect(progress?.incomeClp).toBe(12000);
  expect(progress?.incomeClp).toBe(finance?.income.grossClp);
});
it("omite progreso a recepción y mecánico y lo entrega a administración", async () => {
  for (const role of ["reception", "mechanic"] as const)
    expect(await incomeGoalProgress(test.db, actors[role], NOW)).toBeNull();
  expect(await incomeGoalProgress(test.db, actors.admin, NOW)).toMatchObject({
    month: "2026-11-01",
    today: "2026-11-18",
    status: "sin_meta",
  });
});
it("historial de los seis meses completos con meta vigente de cada mes", async () => {
  await setIncomeGoal(test.db, actors.owner, { amount: "100" }, new Date("2026-04-18T15:00:00Z"));
  await pay(150, new Date("2026-10-18T15:00:00Z"));
  await setIncomeGoal(test.db, actors.owner, { amount: "200" }, NOW);
  const history = (await incomeGoalProgress(test.db, actors.owner, NOW))!.history;
  expect(history.map((r) => r.month)).toEqual([
    "2026-10-01",
    "2026-09-01",
    "2026-08-01",
    "2026-07-01",
    "2026-06-01",
    "2026-05-01",
  ]);
  expect(history[0]).toEqual({
    month: "2026-10-01",
    goalClp: 100,
    incomeClp: 150,
    progressPct: 150,
  });
  expect(history[5]).toMatchObject({ goalClp: 100, incomeClp: 0, progressPct: 0 });
});
it("usa el horario del taller y el mes de Santiago al cruzar medianoche", async () => {
  const [branch] = await test.db
    .select()
    .from(branches)
    .where(eq(branches.id, actors.owner.branchId));
  await test.db
    .update(shops)
    .set({ receptionHours: { "1": { open: "09:00", close: "18:00" } } })
    .where(eq(shops.id, branch!.shopId));
  expect(await incomeGoalProgress(test.db, actors.owner, NOW)).toMatchObject({
    days: { total: 5, elapsed: 3, remaining: 2 },
  });
  await setIncomeGoal(test.db, actors.owner, { amount: "50" }, new Date("2026-12-01T02:30:00Z"));
  expect(await myIncomeGoal(test.db, actors.owner, NOW)).toMatchObject({
    sinceMonth: "2026-11-01",
  });
});
