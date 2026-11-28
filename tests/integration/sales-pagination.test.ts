import { randomUUID } from "node:crypto";
import { beforeEach, expect, it } from "vitest";
import { PAGE_SIZE } from "../../src/lib/pagination.ts";
import type { SessionUser } from "../../src/server/auth/admin-auth.ts";
import { products } from "../../src/server/db/schema-inventory.ts";
import { branches, users } from "../../src/server/db/schema.ts";
import { createSale, listSales, listSalesPage } from "../../src/server/taller/sales.ts";
import { createTestDb } from "../helpers/pglite.ts";
import type { TestDb } from "../helpers/pglite.ts";

const NOW = new Date("2026-11-14T15:00:00Z");
const RANGE = { from: "2026-11-14", to: "2026-11-14" };
const EXTRA = 2;
let test: TestDb;
let reception: SessionUser;
let mechanic: SessionUser;
let outsider: SessionUser;

async function actor(branchId: string, role: SessionUser["role"]): Promise<SessionUser> {
  const user = {
    id: randomUUID(),
    branchId,
    role,
    name: role,
    email: `${randomUUID()}@example.test`,
  };
  await test.db.insert(users).values({ ...user, passwordHash: "hash" });
  return user;
}

/** Registra ventas con horas crecientes: la última creada es la primera de la lista. */
async function sell(user: SessionUser, quantity: number) {
  const [product] = await test.db
    .insert(products)
    .values({
      branchId: user.branchId,
      sku: randomUUID(),
      name: "Cadena",
      category: "repuesto",
      priceClp: 5000,
      costClp: 3000,
      stockQty: quantity,
      createdBy: user.id,
    })
    .returning();
  if (!product) throw new Error("Falta el producto.");
  const data = { items: [{ productId: product.id, quantity: 1 }], method: "transferencia" };
  for (let index = 0; index < quantity; index += 1) {
    const at = new Date(NOW.getTime() + index * 1000);
    expect(await createSale(test.db, user, data, at)).toMatchObject({ ok: true });
  }
}

beforeEach(async () => {
  test = await createTestDb();
  const [branch, other] = await test.db
    .insert(branches)
    .values([{ name: "Sucursal" }, { name: "Otra sucursal" }])
    .returning();
  if (!branch || !other) throw new Error("Faltan las sucursales de prueba.");
  reception = await actor(branch.id, "reception");
  mechanic = await actor(branch.id, "mechanic");
  outsider = await actor(other.id, "owner");
  await sell(reception, PAGE_SIZE + EXTRA);
  await sell(outsider, 1);
  return () => test.close();
});

it("pagina las ventas del período sin repetir ni saltarse filas y sin cruzar sucursales", async () => {
  const [first, second, all] = await Promise.all([
    listSalesPage(test.db, reception, RANGE, 1),
    listSalesPage(test.db, reception, RANGE, 2),
    listSales(test.db, reception, RANGE),
  ]);
  expect(all).toHaveLength(PAGE_SIZE + EXTRA);
  expect(first.rows).toHaveLength(PAGE_SIZE);
  expect(first.rows[0]?.number).toBe(`VM-000${PAGE_SIZE + EXTRA}`);
  expect(first.info).toMatchObject({ page: 1, pageCount: 2, total: PAGE_SIZE + EXTRA, next: 2 });
  expect(second.rows).toHaveLength(EXTRA);
  expect(second.info).toMatchObject({ page: 2, from: PAGE_SIZE + 1, prev: 1, next: null });
  expect([...first.rows, ...second.rows]).toEqual(all);
  expect(second.rows.every((sale) => sale.items.length === 1 && sale.payments.length === 1)).toBe(
    true,
  );
  expect((await listSalesPage(test.db, reception, RANGE, 9)).info.page).toBe(2);
  expect((await listSalesPage(test.db, outsider, RANGE, 1)).info.total).toBe(1);
});

it("sin permiso o con un rango inválido devuelve una página vacía", async () => {
  const empty = { rows: [], info: { total: 0, pageCount: 1 } };
  expect(await listSalesPage(test.db, mechanic, RANGE, 1)).toMatchObject(empty);
  expect(
    await listSalesPage(test.db, reception, { from: "2026-11-15", to: "2026-11-14" }, 1),
  ).toMatchObject(empty);
});
