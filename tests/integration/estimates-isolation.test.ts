import { beforeEach, expect, it, vi } from "vitest";
import { customers } from "../../src/server/db/schema-taller.ts";
import { estimates } from "../../src/server/db/schema-estimates.ts";
import { workOrders } from "../../src/server/db/schema-orders.ts";
import {
  createEstimate,
  getEstimate,
  listEstimates,
  updateEstimateNotes,
  voidEstimate,
} from "../../src/server/taller/estimates.ts";
import {
  addEstimatePart,
  addEstimateProduct,
  addEstimateService,
  voidEstimateItem,
} from "../../src/server/taller/estimate-items.ts";
import { sendEstimate } from "../../src/server/taller/estimate-send.ts";
import { estimateForOrder, prefillFromEstimate } from "../../src/server/taller/estimate-convert.ts";
import { startReception } from "../../src/server/taller/orders.ts";
import { createTestDb, type TestDb } from "../helpers/pglite.ts";
import { seedTwoShops } from "../helpers/two-shops.ts";
const NOW = new Date("2026-11-28T15:00:00Z");
let test: TestDb;
let shops: Awaited<ReturnType<typeof seedTwoShops>>;
let vectorCustomer: string;
let demoCustomer: string;
let estimateId: string;
beforeEach(async () => {
  test = await createTestDb();
  shops = await seedTwoShops(test.db);
  const rows = await test.db
    .insert(customers)
    .values(
      [shops.vector, shops.demo].map((shop) => ({
        branchId: shop.branch.id,
        name: "Cliente",
        phoneE164: "+56912345678",
      })),
    )
    .returning();
  vectorCustomer = required(rows[0]).id;
  demoCustomer = required(rows[1]).id;
  const created = await createEstimate(
    test.db,
    shops.vector.owner,
    { customerId: vectorCustomer, bikeType: "mtb" },
    NOW,
  );
  if (!created.ok) throw new Error(created.code);
  estimateId = created.estimateId;
  return () => test.close();
});
it("no lee, cambia ni envía cotizaciones ajenas y numera por sucursal", async () => {
  const actor = shops.demo.owner;
  expect(await getEstimate(test.db, actor, estimateId, NOW)).toBeNull();
  expect(await prefillFromEstimate(test.db, actor, estimateId, NOW)).toBeNull();
  expect((await listEstimates(test.db, actor, {}, NOW))?.rows).toHaveLength(0);
  expect(
    await updateEstimateNotes(test.db, actor, estimateId, { notes: "Ajena" }, NOW),
  ).toMatchObject({ code: "not_found" });
  expect(await voidEstimate(test.db, actor, estimateId, { reason: "Ajena" }, NOW)).toMatchObject({
    code: "not_found",
  });
  for (const fn of [addEstimatePart, addEstimateService, addEstimateProduct]) {
    const input = {
      description: "Piola",
      quantity: 1,
      unitPriceClp: 100,
      serviceId: estimateId,
      productId: estimateId,
    };
    const exact =
      fn === addEstimatePart
        ? { description: input.description, quantity: 1, unitPriceClp: 100 }
        : fn === addEstimateService
          ? { serviceId: estimateId, quantity: 1 }
          : { productId: estimateId, quantity: 1 };
    expect(await fn(test.db, actor, estimateId, exact, NOW)).toMatchObject({ code: "not_found" });
  }
  const added = await addEstimatePart(
    test.db,
    shops.vector.owner,
    estimateId,
    { description: "Piola", quantity: 1, unitPriceClp: 100 },
    NOW,
  );
  if (!added.ok) throw new Error(added.code);
  expect(await voidEstimateItem(test.db, actor, added.itemId, {}, NOW)).toMatchObject({
    code: "not_found",
  });
  const send = vi.fn();
  expect(
    await sendEstimate(test.db, actor, estimateId, NOW, { transport: { send } }),
  ).toMatchObject({ code: "not_found" });
  expect(send).not.toHaveBeenCalled();
});
it("numera por sucursal y rechaza el cliente del otro taller", async () => {
  const actor = shops.demo.owner;
  expect(
    await createEstimate(test.db, actor, { customerId: vectorCustomer, bikeType: "mtb" }, NOW),
  ).toMatchObject({ code: "not_found" });
  expect(
    await createEstimate(test.db, actor, { customerId: demoCustomer, bikeType: "mtb" }, NOW),
  ).toMatchObject({ number: "COT-00001" });
  expect(
    await createEstimate(
      test.db,
      shops.vector.owner,
      { customerId: vectorCustomer, bikeType: "mtb" },
      NOW,
    ),
  ).toMatchObject({ number: "COT-00002" });
});
it("no convierte la cotización ajena ni expone el vínculo de una orden ajena", async () => {
  const bike = { brand: "Marca", model: "Modelo", bikeType: "mtb" };
  expect(
    await startReception(
      test.db,
      shops.demo.owner,
      { estimateId, customerId: demoCustomer, bike, requestedService: "Cotización ajena" },
      NOW,
    ),
  ).toMatchObject({ code: "estimate_unavailable" });
  expect(await test.db.select().from(workOrders)).toHaveLength(0);
  const result = await startReception(
    test.db,
    shops.vector.owner,
    { estimateId, customerId: vectorCustomer, bike, requestedService: "Cotización" },
    NOW,
  );
  if (!result.ok) throw new Error(result.code);
  expect(await estimateForOrder(test.db, shops.demo.owner, result.orderId)).toBeNull();
  expect((await test.db.select().from(estimates))[0]?.status).toBe("convertida");
});

function required<T>(value: T | null | undefined): T {
  if (value == null) throw new Error("Falta un valor requerido en la prueba.");
  return value;
}
