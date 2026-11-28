import { expect, it } from "vitest";
import { payments } from "../../src/server/db/schema-payments.ts";
import { sales } from "../../src/server/db/schema-sales.ts";
import {
  incomeGoalProgress,
  myIncomeGoal,
  setIncomeGoal,
} from "../../src/server/taller/income-goals.ts";
import { createTestDb } from "../helpers/pglite.ts";
import type { TestDb } from "../helpers/pglite.ts";
import { seedTwoShops } from "../helpers/two-shops.ts";
async function seedPayments(test: TestDb, branchId: string, ownerId: string, now: Date) {
  const [sale] = await test.db
    .insert(sales)
    .values({
      branchId: branchId,
      number: 1,
      subtotalClp: 0,
      vatClp: 0,
      totalClp: 0,
      createdBy: ownerId,
    })
    .returning();
  for (const receivedAt of [now, new Date("2026-10-18T15:00:00Z")])
    await test.db.insert(payments).values({
      branchId: branchId,
      saleId: sale!.id,
      amountClp: 12000,
      kind: "final",
      method: "transferencia",
      receivedAt,
      receivedBy: ownerId,
    });
}

it("aísla metas, pagos e historial entre dos talleres", async () => {
  const test = await createTestDb();
  try {
    const { vector, demo } = await seedTwoShops(test.db);
    const now = new Date("2026-11-18T15:00:00Z");
    await setIncomeGoal(
      test.db,
      vector.owner,
      { amount: "100000" },
      new Date("2026-09-18T15:00:00Z"),
    );
    await seedPayments(test, vector.branch.id, vector.owner.id, now);
    expect(await myIncomeGoal(test.db, demo.owner, now)).toEqual({
      amountClp: null,
      sinceMonth: null,
    });
    expect(await incomeGoalProgress(test.db, demo.owner, now)).toMatchObject({
      goalClp: null,
      incomeClp: 0,
      history: [],
    });
    await setIncomeGoal(test.db, demo.owner, { amount: "200000" }, now);
    expect(await incomeGoalProgress(test.db, vector.owner, now)).toMatchObject({
      goalClp: 100000,
      incomeClp: 12000,
      history: [
        expect.objectContaining({ month: "2026-10-01", incomeClp: 12000 }),
        expect.anything(),
      ],
    });
  } finally {
    await test.close();
  }
});
