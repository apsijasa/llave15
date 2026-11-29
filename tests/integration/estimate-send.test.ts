import { beforeEach, expect, it, vi } from "vitest";
import { eq } from "drizzle-orm";
import { log } from "../../src/lib/log.ts";
import { estimates } from "../../src/server/db/schema-estimates.ts";
import { auditLog, customers } from "../../src/server/db/schema-taller.ts";
import { branches } from "../../src/server/db/schema.ts";
import { consoleOutbox } from "../../src/server/email/transport.ts";
import type { EmailMessage } from "../../src/server/email/transport.ts";
import { createEstimate } from "../../src/server/taller/estimates.ts";
import { addEstimatePart } from "../../src/server/taller/estimate-items.ts";
import { sendEstimate } from "../../src/server/taller/estimate-send.ts";
import { createTestDb, type TestDb } from "../helpers/pglite.ts";
import { seedTwoShops } from "../helpers/two-shops.ts";
const NOW = new Date("2026-11-28T15:00:00Z");
let test: TestDb;
let shops: Awaited<ReturnType<typeof seedTwoShops>>;
let customerId: string;
let estimateId: string;
const env = {
  EMAIL_TRANSPORT: "console" as const,
  EMAIL_FROM: "Sistema <sender@example.test>",
  EMAIL_REPLY_TO: "reply@example.test",
  SHOP_NOTIFY_EMAIL: "copy@example.test",
};
beforeEach(async () => {
  test = await createTestDb();
  shops = await seedTwoShops(test.db);
  const actor = shops.demo.owner;
  await test.db
    .update(branches)
    .set({ newOrderPricingMode: "neto" })
    .where(eq(branches.id, actor.branchId));
  const [customer] = await test.db
    .insert(customers)
    .values({
      branchId: actor.branchId,
      name: "Ana María Pérez",
      phoneE164: "+56912345678",
      email: "ana@example.test",
    })
    .returning();
  customerId = required(customer).id;
  const result = await createEstimate(
    test.db,
    actor,
    { customerId, bikeType: "gravel", bikeLabel: "Marca Modelo", notes: "Traer candado" },
    NOW,
  );
  if (!result.ok) throw new Error(result.code);
  estimateId = result.estimateId;
  consoleOutbox.length = 0;
  return async () => {
    vi.restoreAllMocks();
    await test.close();
  };
});
it("rechaza sin permiso, sin líneas, sin correo y vencida sin enviar", async () => {
  const actor = shops.demo.owner;
  const send = vi.fn();
  const deps = { env, transport: { send } };
  expect(await sendEstimate(test.db, shops.demo.mechanic, estimateId, NOW, deps)).toMatchObject({
    code: "forbidden",
  });
  expect(await sendEstimate(test.db, actor, estimateId, NOW, deps)).toMatchObject({
    code: "no_items",
  });
  await addEstimatePart(
    test.db,
    actor,
    estimateId,
    { description: "Cadena", quantity: 2, unitPriceClp: 1000 },
    NOW,
  );
  await test.db.update(customers).set({ email: null }).where(eq(customers.id, customerId));
  expect(await sendEstimate(test.db, actor, estimateId, NOW, deps)).toMatchObject({
    code: "no_email",
  });
  expect(
    await sendEstimate(test.db, actor, estimateId, new Date("2026-12-14T15:00:00Z"), deps),
  ).toMatchObject({ code: "not_editable" });
  expect(send).not.toHaveBeenCalled();
  expect((await test.db.select().from(estimates))[0]?.lastSentAt).toBeNull();
});
function expectEmailContents(messages: EmailMessage[]) {
  expect(messages).toHaveLength(2);
  expect(messages[0]?.subject).toBe(`Cotización COT-00001 · ${shops.demo.shop.name}`);
  expect(messages[0]?.text).toContain("Hola Ana,");
  for (const text of [
    shops.demo.shop.name,
    "Gravel",
    "Marca Modelo",
    "Neto",
    "IVA",
    "$2.380",
    "Válida hasta el 13 de diciembre de 2026",
    "Traer candado",
    "Gestionado con Llave 15",
  ])
    expect(messages[0]?.text).toContain(text);
  expect(messages[0]?.text).not.toMatch(/seguimiento|token/i);
  expect(messages[0]?.html).toContain("Cadena &lt;nueva&gt;");
  expect(messages[1]?.to).toBe(shops.demo.shop.notifyEmail);
  expect(messages[1]?.subject).toContain("Copia ·");
}
it("envía después del commit con marca, importes netos y copia al taller", async () => {
  const actor = shops.demo.owner;
  await addEstimatePart(
    test.db,
    actor,
    estimateId,
    { description: "Cadena <nueva>", quantity: 2, unitPriceClp: 1000 },
    NOW,
  );
  let inTransaction = false;
  const transaction = test.db.transaction.bind(test.db);
  vi.spyOn(test.db, "transaction").mockImplementation(async (callback) => {
    inTransaction = true;
    try {
      return await transaction(callback);
    } finally {
      inTransaction = false;
    }
  });
  const messages: EmailMessage[] = [];
  const send = async (message: EmailMessage) => {
    expect(inTransaction).toBe(false);
    expect((await test.db.select().from(estimates))[0]?.lastSentAt).toEqual(NOW);
    expect(
      (await test.db.select().from(auditLog)).some((row) => row.action === "estimate.sent"),
    ).toBe(true);
    messages.push(message);
  };
  expect(
    await sendEstimate(test.db, actor, estimateId, NOW, { env, transport: { send } }),
  ).toMatchObject({ ok: true, totalClp: 2380 });
  expectEmailContents(messages);
});
it("remitente y Reply-To salen del perfil, no del entorno heredado", async () => {
  await addEstimatePart(
    test.db,
    shops.demo.owner,
    estimateId,
    { description: "Piola", quantity: 1, unitPriceClp: 100 },
    NOW,
  );
  expect(await sendEstimate(test.db, shops.demo.owner, estimateId, NOW, { env })).toMatchObject({
    ok: true,
  });
  expect(consoleOutbox[0]?.from).toBe(`${shops.demo.shop.name} · Llave 15 <sender@example.test>`);
  expect(consoleOutbox[0]?.replyTo).toBe(shops.demo.shop.email);
});
it("fallo de transporte conserva auditoría y fecha sin registrar datos personales", async () => {
  await addEstimatePart(
    test.db,
    shops.demo.owner,
    estimateId,
    { description: "Piola", quantity: 1, unitPriceClp: 100 },
    NOW,
  );
  const error = vi.spyOn(log, "error").mockImplementation(() => {});
  const transport = {
    send: async () => {
      throw new Error("ana@example.test +56912345678");
    },
  };
  expect(
    await sendEstimate(test.db, shops.demo.owner, estimateId, NOW, { env, transport }),
  ).toMatchObject({ code: "send_failed" });
  expect((await test.db.select().from(estimates))[0]?.lastSentAt).toEqual(NOW);
  expect(
    (await test.db.select().from(auditLog)).find((row) => row.action === "estimate.sent")?.details,
  ).toEqual({ totalClp: 119, items: 1 });
  expect(JSON.stringify(error.mock.calls)).not.toMatch(/ana@example|56912345678/);
});

function required<T>(value: T | null | undefined): T {
  if (value == null) throw new Error("Falta un valor requerido en la prueba.");
  return value;
}
