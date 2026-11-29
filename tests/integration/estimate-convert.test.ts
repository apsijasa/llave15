import { beforeEach, expect, it } from "vitest";
import { eq } from "drizzle-orm";
import { estimates } from "../../src/server/db/schema-estimates.ts";
import { products, stockMovements } from "../../src/server/db/schema-inventory.ts";
import { workOrderItems, workOrders } from "../../src/server/db/schema-orders.ts";
import {
  auditLog,
  bikes,
  customers,
  servicePrices,
  services,
} from "../../src/server/db/schema-taller.ts";
import { branches } from "../../src/server/db/schema.ts";
import { createEstimate, getEstimate } from "../../src/server/taller/estimates.ts";
import {
  addEstimatePart,
  addEstimateProduct,
  addEstimateService,
  voidEstimateItem,
} from "../../src/server/taller/estimate-items.ts";
import { estimateForOrder, prefillFromEstimate } from "../../src/server/taller/estimate-convert.ts";
import { estimateTotals } from "../../src/server/taller/estimate-rules.ts";
import { startReception, startReceptionSchema } from "../../src/server/taller/orders.ts";
import { createTestDb, type TestDb } from "../helpers/pglite.ts";
import { seedTwoShops } from "../helpers/two-shops.ts";
const NOW = new Date("2026-11-28T15:00:00Z");
let test: TestDb;
let shops: Awaited<ReturnType<typeof seedTwoShops>>;
let customerId: string;
let estimateId: string;
let productId: string;
let serviceId: string;
beforeEach(async () => {
  test = await createTestDb();
  shops = await seedTwoShops(test.db);
  const actor = shops.vector.owner;
  const [customer] = await test.db
    .insert(customers)
    .values({ branchId: actor.branchId, name: "Ana Pérez", phoneE164: "+56912345678" })
    .returning();
  customerId = required(customer).id;
  const result = await createEstimate(test.db, actor, { customerId, bikeType: "gravel" }, NOW);
  if (!result.ok) throw new Error(result.code);
  estimateId = result.estimateId;
  const [service] = await test.db
    .insert(services)
    .values({ branchId: actor.branchId, name: "Mantención", estimatedMinutes: 30 })
    .returning();
  serviceId = required(service).id;
  await test.db
    .insert(servicePrices)
    .values({ branchId: actor.branchId, serviceId, bikeType: "gravel", priceClp: 5000 });
  await addEstimateService(test.db, actor, estimateId, { serviceId, quantity: 2 }, NOW);
  const [product] = await test.db
    .insert(products)
    .values({
      branchId: actor.branchId,
      createdBy: actor.id,
      sku: "A",
      name: "Cadena",
      category: "repuesto",
      priceClp: 1000,
      costClp: 500,
      stockQty: 2,
    })
    .returning();
  productId = required(product).id;
  await addEstimateProduct(test.db, actor, estimateId, { productId, quantity: 2 }, NOW);
  await addEstimatePart(
    test.db,
    actor,
    estimateId,
    { description: "Piola libre", quantity: 1, unitPriceClp: 100 },
    NOW,
  );
  return () => test.close();
});
function input() {
  return {
    estimateId,
    customerId,
    bike: { brand: "Marca", model: "Modelo", bikeType: "mtb" },
    requestedService: "Según cotización",
  };
}
async function expectCopiedLines() {
  const lines = await test.db.select().from(workOrderItems);
  expect(lines).toHaveLength(3);
  expect(lines).toEqual(
    expect.arrayContaining([
      expect.objectContaining({
        kind: "servicio",
        origin: "inicial",
        serviceId,
        unitPriceClp: 5000,
        quantity: 2,
        estimatedMinutes: 30,
      }),
      expect.objectContaining({
        productId,
        description: "Cadena",
        unitPriceClp: 1190,
        unitCostClp: 600,
      }),
      expect.objectContaining({ description: "Piola libre", productId: null }),
    ]),
  );
}
it("convierte una sola vez, conserva precios, congela costo actual y descuenta stock", async () => {
  const actor = shops.vector.owner;
  await test.db
    .update(products)
    .set({ priceClp: 9999, costClp: 600, name: "Nombre nuevo" })
    .where(eq(products.id, productId));
  await test.db
    .update(servicePrices)
    .set({ priceClp: 99000 })
    .where(eq(servicePrices.serviceId, serviceId));
  const result = await startReception(test.db, actor, input(), NOW);
  if (!result.ok) throw new Error(result.code);
  await expectCopiedLines();
  expect((await test.db.select().from(products))[0]?.stockQty).toBe(0);
  expect((await test.db.select().from(stockMovements))[0]).toMatchObject({
    kind: "consumo_orden",
    quantity: -2,
    referenceKind: "work_order_item",
  });
  expect((await test.db.select().from(estimates))[0]).toMatchObject({
    status: "convertida",
    workOrderId: result.orderId,
    convertedAt: NOW,
  });
  expect((await test.db.select().from(workOrders))[0]).toMatchObject({
    totalClp: 12480,
    estimatedMinutes: 60,
  });
  expect(await estimateForOrder(test.db, actor, result.orderId)).toEqual({
    id: estimateId,
    number: "COT-00001",
  });
  expect(await startReception(test.db, actor, input(), NOW)).toMatchObject({
    code: "estimate_unavailable",
  });
  expect(await test.db.select().from(workOrders)).toHaveLength(1);
  expect(
    (await test.db.select().from(auditLog)).find((row) => row.action === "estimate.converted")
      ?.details,
  ).toEqual({ workOrderId: result.orderId, number: "COT-00001" });
  expect(await prefillFromEstimate(test.db, actor, estimateId, NOW)).toBeNull();
});
it("prefill solo usa líneas vigentes y exige cliente existente al recibir", async () => {
  const actor = shops.vector.owner;
  const detail = required(await getEstimate(test.db, actor, estimateId, NOW));
  const part = required(detail.lines.find((line) => line.description === "Piola libre"));
  await voidEstimateItem(test.db, actor, part.id, {}, NOW);
  const prefill = await prefillFromEstimate(test.db, actor, estimateId, NOW);
  expect(prefill).toEqual({
    estimateId,
    number: "COT-00001",
    customerId,
    bikeType: "gravel",
    requestedService: expect.any(String),
  });
  expect(prefill?.requestedService.split(", ").sort()).toEqual(["Cadena", "Mantención"]);
  expect(await prefillFromEstimate(test.db, shops.vector.mechanic, estimateId, NOW)).toBeNull();
  expect(
    startReceptionSchema.safeParse({
      ...input(),
      customerId: null,
      customer: { name: "Otra", phoneE164: "+56911112222" },
    }).success,
  ).toBe(false);
  expect(
    startReceptionSchema.safeParse({
      ...input(),
      customer: { name: "Otra", phoneE164: "+56911112222" },
    }).success,
  ).toBe(false);
});
async function expectRollback(code: string, now = NOW, changedInput = input()) {
  const before = (await test.db.select().from(customers)).length;
  expect(await startReception(test.db, shops.vector.owner, changedInput, now)).toMatchObject({
    ok: false,
    code,
  });
  expect(await test.db.select().from(workOrders)).toHaveLength(0);
  expect(await test.db.select().from(workOrderItems)).toHaveLength(0);
  expect(await test.db.select().from(stockMovements)).toHaveLength(0);
  expect(await test.db.select().from(bikes)).toHaveLength(0);
  expect(await test.db.select().from(customers)).toHaveLength(before);
  expect((await test.db.select().from(estimates))[0]?.status).toBe("vigente");
  expect(
    (await test.db.select().from(branches)).find((row) => row.id === shops.vector.owner.branchId)
      ?.nextOrderNumber,
  ).toBe(1);
}
it("vencida revierte toda la recepción", async () => {
  await expectRollback("estimate_unavailable", new Date("2026-12-14T15:00:00Z"));
});
it("otro cliente revierte toda la recepción", async () => {
  const [customer] = await test.db
    .insert(customers)
    .values({ branchId: shops.vector.branch.id, name: "Otra clienta", phoneE164: "+56911112222" })
    .returning();
  await expectRollback("estimate_unavailable", NOW, {
    ...input(),
    customerId: required(customer).id,
  });
});
it("régimen cambiado revierte toda la recepción", async () => {
  await test.db
    .update(branches)
    .set({ newOrderPricingMode: "neto" })
    .where(eq(branches.id, shops.vector.branch.id));
  await expectRollback("pricing_mode_changed");
});
it("stock insuficiente revierte también las líneas ya copiadas", async () => {
  await addEstimateProduct(
    test.db,
    shops.vector.owner,
    estimateId,
    { productId, quantity: 1 },
    NOW,
  );
  await expectRollback("out_of_stock");
  expect((await test.db.select().from(products))[0]?.stockQty).toBe(2);
});
it.each([{ isActive: false }, { forSale: false }])(
  "producto no disponible revierte %j",
  async (values) => {
    await test.db.update(products).set(values).where(eq(products.id, productId));
    await expectRollback("product_unavailable");
  },
);
it("mecánico no convierte aunque pueda recibir sin cotización", async () => {
  expect(await startReception(test.db, shops.vector.mechanic, input(), NOW)).toMatchObject({
    code: "forbidden",
  });
  expect(await test.db.select().from(workOrders)).toHaveLength(0);
  expect(await estimateForOrder(test.db, shops.vector.mechanic, estimateId)).toBeNull();
});

it.each(["final", "neto"] as const)(
  "totales %s coinciden con recomputeOrderTotals de la orden",
  async (mode) => {
    const actor = shops.vector.owner;
    await test.db
      .update(branches)
      .set({ newOrderPricingMode: mode })
      .where(eq(branches.id, actor.branchId));
    const created = await createEstimate(test.db, actor, { customerId, bikeType: "gravel" }, NOW);
    if (!created.ok) throw new Error(created.code);
    const id = created.estimateId;
    await addEstimateService(test.db, actor, id, { serviceId, quantity: 2 }, NOW);
    await addEstimateProduct(test.db, actor, id, { productId, quantity: 2 }, NOW);
    await addEstimatePart(
      test.db,
      actor,
      id,
      { description: "Piola", quantity: 3, unitPriceClp: 101 },
      NOW,
    );
    const detail = await getEstimate(test.db, actor, id, NOW);
    if (!detail) throw new Error("Falta la cotización.");
    const totals = estimateTotals(detail.lines, mode);
    expect(detail.estimate).toMatchObject(totals);
    const result = await startReception(test.db, actor, { ...input(), estimateId: id }, NOW);
    if (!result.ok) throw new Error(result.code);
    const [order] = await test.db
      .select()
      .from(workOrders)
      .where(eq(workOrders.id, result.orderId));
    expect(order).toMatchObject({ ...totals, pricingMode: mode });
    expect(
      (await test.db.select().from(workOrderItems)).map((line) => line.unitPriceClp).sort(),
    ).toEqual(detail.lines.map((line) => line.unitPriceClp).sort());
  },
);

function required<T>(value: T | null | undefined): T {
  if (value == null) throw new Error("Falta un valor requerido en la prueba.");
  return value;
}
