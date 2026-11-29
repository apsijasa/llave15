import { beforeEach, expect, it } from "vitest";
import { eq } from "drizzle-orm";
import { estimateItems, estimates } from "../../src/server/db/schema-estimates.ts";
import { products, stockMovements } from "../../src/server/db/schema-inventory.ts";
import {
  auditLog,
  bikes,
  customers,
  servicePrices,
  services,
} from "../../src/server/db/schema-taller.ts";
import { branches } from "../../src/server/db/schema.ts";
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
import { createTestDb, type TestDb } from "../helpers/pglite.ts";
import { seedTwoShops } from "../helpers/two-shops.ts";

const NOW = new Date("2026-11-28T15:00:00Z");
const EXPIRED = new Date("2026-12-14T15:00:00Z");
let test: TestDb;
let shops: Awaited<ReturnType<typeof seedTwoShops>>;
let customerId: string;
let estimateId: string;
beforeEach(async () => {
  test = await createTestDb();
  shops = await seedTwoShops(test.db);
  const [customer] = await test.db
    .insert(customers)
    .values({
      branchId: shops.vector.branch.id,
      name: "Ana Pérez",
      phoneE164: "+56912345678",
      email: "ana@example.test",
    })
    .returning();
  customerId = required(customer).id;
  const result = await createEstimate(
    test.db,
    shops.vector.owner,
    { customerId, bikeType: "gravel" },
    NOW,
  );
  if (!result.ok) throw new Error(result.code);
  estimateId = result.estimateId;
  return () => test.close();
});
it("usa cliente existente o nuevo, detecta duplicados y numera sin crear bici", async () => {
  const actor = shops.vector.owner;
  const input = {
    customer: { name: "Otra clienta", phoneE164: "+56987654321" },
    bikeType: "ruta",
    bikeLabel: " ",
  };
  expect(await createEstimate(test.db, actor, input, NOW)).toMatchObject({
    ok: true,
    number: "COT-00002",
  });
  expect(await createEstimate(test.db, actor, input, NOW)).toMatchObject({
    ok: false,
    code: "duplicate",
    existing: { name: "Otra clienta" },
  });
  expect(await createEstimate(test.db, actor, { ...input, customerId }, NOW)).toMatchObject({
    code: "validation_error",
  });
  expect(await createEstimate(test.db, actor, { customerId, bikeType: "mtb" }, NOW)).toMatchObject({
    number: "COT-00003",
  });
  expect(await test.db.select().from(bikes)).toHaveLength(0);
  expect((await test.db.select().from(estimates))[1]).toMatchObject({
    bikeLabel: null,
    validUntil: "2026-12-13",
    pricingMode: "final",
  });
});
it("mecánico no lee ni escribe", async () => {
  const actor = shops.vector.mechanic;
  const calls = [
    createEstimate(test.db, actor, {}, NOW),
    updateEstimateNotes(test.db, actor, estimateId, { notes: "hola" }, NOW),
    voidEstimate(test.db, actor, estimateId, { reason: "error" }, NOW),
    addEstimatePart(test.db, actor, estimateId, {}, NOW),
    addEstimateProduct(test.db, actor, estimateId, {}, NOW),
    addEstimateService(test.db, actor, estimateId, {}, NOW),
    voidEstimateItem(test.db, actor, estimateId, {}, NOW),
  ];
  for (const result of await Promise.all(calls))
    expect(result).toEqual({ ok: false, code: "forbidden" });
  expect(await getEstimate(test.db, actor, estimateId, NOW)).toBeNull();
  expect(await listEstimates(test.db, actor, {}, NOW)).toBeNull();
  expect(await test.db.select().from(auditLog)).toHaveLength(1);
});
async function seedProduct() {
  const actor = shops.vector.owner;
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
      stockQty: 0,
    })
    .returning();
  if (!product) throw new Error("Falta el producto.");
  return product;
}
async function seedPricedService() {
  const actor = shops.vector.owner;
  const [service] = await test.db
    .insert(services)
    .values({ branchId: actor.branchId, name: "Mantención", estimatedMinutes: 30 })
    .returning();
  if (!service) throw new Error("Falta el servicio.");
  expect(
    await addEstimateService(test.db, actor, estimateId, { serviceId: service.id }, NOW),
  ).toMatchObject({ code: "no_price" });
  await test.db.insert(servicePrices).values({
    branchId: actor.branchId,
    serviceId: service.id,
    bikeType: "gravel",
    priceClp: 12345,
  });
  return service;
}
it("congela precio por bici, exige precio y cotiza productos sin mover stock", async () => {
  const actor = shops.vector.owner;
  const service = await seedPricedService();
  expect(
    await addEstimateService(
      test.db,
      actor,
      estimateId,
      { serviceId: service.id, quantity: 2 },
      NOW,
    ),
  ).toMatchObject({ ok: true });
  const product = await seedProduct();
  expect(
    await addEstimateProduct(
      test.db,
      actor,
      estimateId,
      { productId: product.id, quantity: 2 },
      NOW,
    ),
  ).toMatchObject({ ok: true });
  await test.db.update(products).set({ forSale: false }).where(eq(products.id, product.id));
  expect(
    await addEstimateProduct(
      test.db,
      actor,
      estimateId,
      { productId: product.id, quantity: 1 },
      NOW,
    ),
  ).toMatchObject({ code: "not_found" });
  const detail = await getEstimate(test.db, actor, estimateId, NOW);
  expect(detail?.lines).toEqual(
    expect.arrayContaining([
      expect.objectContaining({ unitPriceClp: 12345, estimatedMinutes: 30 }),
      expect.objectContaining({ unitPriceClp: 1190 }),
    ]),
  );
  expect(detail?.estimate.totalClp).toBe(27070);
  expect((await test.db.select().from(products))[0]?.stockQty).toBe(0);
  expect(await test.db.select().from(stockMovements)).toHaveLength(0);
});
async function expectEditAudit() {
  const actions = (await test.db.select().from(auditLog)).map((row) => row.action);
  expect(actions).toEqual(
    expect.arrayContaining([
      "estimate.created",
      "estimate.item_added",
      "estimate.item_voided",
      "estimate.updated",
      "estimate.voided",
    ]),
  );
  expect(JSON.stringify(await test.db.select().from(auditLog))).not.toContain("Llamar al llegar");
}
it("neto, repuesto libre, anulación lógica y auditoría de cada edición", async () => {
  const actor = shops.vector.owner;
  await test.db
    .update(branches)
    .set({ newOrderPricingMode: "neto" })
    .where(eq(branches.id, actor.branchId));
  const created = await createEstimate(test.db, actor, { customerId, bikeType: "mtb" }, NOW);
  if (!created.ok) throw new Error(created.code);
  const id = created.estimateId;
  const added = await addEstimatePart(
    test.db,
    actor,
    id,
    { description: "Piola libre", quantity: 3, unitPriceClp: 101 },
    NOW,
  );
  if (!added.ok) throw new Error(added.code);
  expect((await getEstimate(test.db, actor, id, NOW))?.estimate).toMatchObject({
    subtotalClp: 303,
    vatClp: 58,
    totalClp: 361,
  });
  expect(
    await updateEstimateNotes(test.db, actor, id, { notes: "Llamar al llegar" }, NOW),
  ).toMatchObject({ ok: true });
  expect(await voidEstimateItem(test.db, actor, added.itemId, {}, NOW)).toMatchObject({ ok: true });
  expect((await test.db.select().from(estimateItems))[0]).toMatchObject({
    voidedAt: NOW,
    voidedBy: actor.id,
  });
  expect((await getEstimate(test.db, actor, id, NOW))?.estimate.totalClp).toBe(0);
  expect(await voidEstimate(test.db, actor, id, { reason: "Cliente desistió" }, NOW)).toMatchObject(
    { ok: true },
  );
  expect(
    await addEstimatePart(
      test.db,
      actor,
      id,
      { description: "Piola", quantity: 1, unitPriceClp: 100 },
      NOW,
    ),
  ).toMatchObject({ code: "not_editable" });
  await expectEditAudit();
});
it("vencida no admite cambios ni líneas pero permite anular con motivo", async () => {
  const actor = shops.vector.owner;
  const input = { description: "Piola", quantity: 1, unitPriceClp: 100 };
  expect(await addEstimatePart(test.db, actor, estimateId, input, EXPIRED)).toMatchObject({
    code: "not_editable",
  });
  expect(
    await updateEstimateNotes(test.db, actor, estimateId, { notes: "hola" }, EXPIRED),
  ).toMatchObject({ code: "not_editable" });
  expect((await getEstimate(test.db, actor, estimateId, EXPIRED))?.displayStatus).toBe("vencida");
  expect((await getEstimate(test.db, actor, estimateId, EXPIRED))?.canEdit).toBe(false);
  expect(await voidEstimate(test.db, actor, estimateId, { reason: "" }, EXPIRED)).toMatchObject({
    code: "validation_error",
  });
  expect(
    await voidEstimate(test.db, actor, estimateId, { reason: "Ya venció" }, EXPIRED),
  ).toMatchObject({ ok: true });
  expect(
    await voidEstimate(test.db, actor, estimateId, { reason: "Repetida" }, EXPIRED),
  ).toMatchObject({ code: "not_editable" });
});
it("lista con filtros y paginación, ordenando por creación", async () => {
  const actor = shops.vector.owner;
  await createEstimate(
    test.db,
    actor,
    { customerId, bikeType: "mtb", validityDays: 1 },
    new Date("2026-11-01T15:00:00Z"),
  );
  await createEstimate(
    test.db,
    actor,
    { customerId, bikeType: "mtb" },
    new Date("2026-11-29T15:00:00Z"),
  );
  const page = await listEstimates(test.db, actor, { status: "todas", page: 999 }, NOW);
  expect(page?.info).toMatchObject({ total: 3, page: 1 });
  expect(page?.rows.map((row) => row.number)).toEqual(["COT-00003", "COT-00001", "COT-00002"]);
  expect((await listEstimates(test.db, actor, { status: "vencida" }, NOW))?.rows).toHaveLength(1);
  expect((await listEstimates(test.db, actor, { status: "vigente" }, NOW))?.rows).toHaveLength(2);
});

it("omite costos con líneas de servicio, producto y repuesto para todos los roles", async () => {
  const actor = shops.vector.owner;
  const product = await seedProduct();
  const service = await seedPricedService();
  await addEstimateService(test.db, actor, estimateId, { serviceId: service.id }, NOW);
  await addEstimateProduct(test.db, actor, estimateId, { productId: product.id, quantity: 1 }, NOW);
  await addEstimatePart(
    test.db,
    actor,
    estimateId,
    { description: "Piola", quantity: 1, unitPriceClp: 100 },
    NOW,
  );
  for (const role of ["owner", "admin", "reception", "mechanic"] as const) {
    const viewer = { ...shops.vector.owner, role };
    const json = JSON.stringify([
      await getEstimate(test.db, viewer, estimateId, NOW),
      await listEstimates(test.db, viewer, {}, NOW),
    ]);
    expect(json).not.toMatch(/costClp|unitCostClp|cost_clp|unit_cost_clp/);
  }
  expect((await getEstimate(test.db, actor, estimateId, NOW))?.lines).toHaveLength(3);
});
it("producto neto conserva precio neto, régimen y stock", async () => {
  const actor = shops.vector.owner;
  await test.db
    .update(branches)
    .set({ newOrderPricingMode: "neto" })
    .where(eq(branches.id, actor.branchId));
  const created = await createEstimate(test.db, actor, { customerId, bikeType: "mtb" }, NOW);
  if (!created.ok) throw new Error(created.code);
  const product = await seedProduct();
  expect(
    await addEstimateProduct(
      test.db,
      actor,
      created.estimateId,
      { productId: product.id, quantity: 2 },
      NOW,
    ),
  ).toMatchObject({ ok: true });
  await test.db
    .update(branches)
    .set({ newOrderPricingMode: "final" })
    .where(eq(branches.id, actor.branchId));
  const detail = await getEstimate(test.db, actor, created.estimateId, NOW);
  expect(detail?.estimate).toMatchObject({
    pricingMode: "neto",
    subtotalClp: 2000,
    vatClp: 380,
    totalClp: 2380,
  });
  expect(detail?.lines[0]?.unitPriceClp).toBe(1000);
  expect((await test.db.select().from(products))[0]?.stockQty).toBe(0);
});

function required<T>(value: T | null | undefined): T {
  if (value == null) throw new Error("Falta un valor requerido en la prueba.");
  return value;
}
