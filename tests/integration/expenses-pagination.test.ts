import { randomUUID } from "node:crypto";
import { experimental_AstroContainer as AstroContainer } from "astro/container";
import { beforeEach, expect, it, vi } from "vitest";
import { PAGE_SIZE } from "../../src/lib/pagination.ts";
import { hashPassword, loginAdmin } from "../../src/server/auth/admin-auth.ts";
import type { SessionUser } from "../../src/server/auth/admin-auth.ts";
import type { AppDb } from "../../src/server/db/client.ts";
import { expenses } from "../../src/server/db/schema-cash.ts";
import { branches, users } from "../../src/server/db/schema.ts";
import { listExpenses, listExpensesPage } from "../../src/server/taller/expenses.ts";
import { createTestDb } from "../helpers/pglite.ts";
import type { TestDb } from "../helpers/pglite.ts";

const holder = vi.hoisted(() => ({ db: null as AppDb | null }));
vi.mock("../../src/server/db/client.ts", async (importOriginal) => ({
  ...(await importOriginal<typeof import("../../src/server/db/client.ts")>()),
  getDb: () => {
    if (!holder.db) throw new Error("Base de prueba no inicializada");
    return holder.db;
  },
}));
const { default: ExpensesPage } = await import("../../src/pages/taller/gastos/index.astro");

const NOW = new Date("2026-11-14T15:00:00Z");
const PASSWORD = "clave-gastos-paginados";
const SITE = "https://vectorbikes.cl";
const RANGE = { from: "2026-11-01", to: "2026-11-30" };
const EXTRA = 3;
const AMOUNT = 1000;
let test: TestDb;
let owner: SessionUser;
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
  await test.db.insert(users).values({ ...user, passwordHash: await hashPassword(PASSWORD) });
  return user;
}

/** Inserta gastos con horas crecientes: el último creado es el primero de la lista. */
async function seed(user: SessionUser, quantity: number, voidedIndexes: number[] = []) {
  const rows = Array.from({ length: quantity }, (_, index) => {
    const createdAt = new Date(NOW.getTime() + index * 1000);
    const voided = voidedIndexes.includes(index);
    return {
      branchId: user.branchId,
      category: "insumos",
      amountClp: AMOUNT,
      expenseDate: "2026-11-14",
      description: `Gasto ${String(index + 1).padStart(3, "0")}`,
      method: "transferencia",
      createdBy: user.id,
      createdAt,
      updatedAt: createdAt,
      ...(voided ? { voidedAt: createdAt, voidedBy: user.id, voidReason: "Duplicado" } : {}),
    };
  });
  await test.db.insert(expenses).values(rows);
}

beforeEach(async () => {
  test = await createTestDb();
  holder.db = test.db;
  const [branch, other] = await test.db
    .insert(branches)
    .values([{ name: "Sucursal" }, { name: "Otra sucursal" }])
    .returning();
  if (!branch || !other) throw new Error("Faltan las sucursales de prueba.");
  owner = await actor(branch.id, "owner");
  mechanic = await actor(branch.id, "mechanic");
  outsider = await actor(other.id, "owner");
  // Índice 0 = el más antiguo, que queda en la segunda página y está anulado.
  await seed(owner, PAGE_SIZE + EXTRA, [0]);
  await seed(outsider, 4);
  return async () => {
    holder.db = null;
    await test.close();
  };
});

it("trae la primera página con el total del período", async () => {
  const paged = await listExpensesPage(test.db, owner, RANGE, 1);
  expect(paged.rows).toHaveLength(PAGE_SIZE);
  expect(paged.rows[0]?.description).toBe(`Gasto ${String(PAGE_SIZE + EXTRA).padStart(3, "0")}`);
  expect(paged.info).toMatchObject({
    page: 1,
    pageCount: 2,
    total: PAGE_SIZE + EXTRA,
    from: 1,
    to: PAGE_SIZE,
    prev: null,
    next: 2,
  });
});

it("la segunda página trae el resto, sin repetir ni saltarse filas", async () => {
  const [first, second, all] = await Promise.all([
    listExpensesPage(test.db, owner, RANGE, 1),
    listExpensesPage(test.db, owner, RANGE, 2),
    listExpenses(test.db, owner, RANGE),
  ]);
  expect(second.rows).toHaveLength(EXTRA);
  expect(second.info).toMatchObject({ page: 2, from: PAGE_SIZE + 1, to: PAGE_SIZE + EXTRA });
  expect([...first.rows, ...second.rows].map((row) => row.id)).toEqual(all.map((row) => row.id));
});

it("suma los gastos vigentes de todo el período, no solo los de la página", async () => {
  const expected = (PAGE_SIZE + EXTRA - 1) * AMOUNT;
  expect((await listExpensesPage(test.db, owner, RANGE, 1)).activeTotalClp).toBe(expected);
  expect((await listExpensesPage(test.db, owner, RANGE, 2)).activeTotalClp).toBe(expected);
});

it("una página fuera de rango se ajusta a la última", async () => {
  const paged = await listExpensesPage(test.db, owner, RANGE, 40);
  expect(paged.info.page).toBe(2);
  expect(paged.rows).toHaveLength(EXTRA);
});

it("no cuenta ni muestra gastos de otra sucursal", async () => {
  const paged = await listExpensesPage(test.db, outsider, RANGE, 1);
  expect(paged.rows).toHaveLength(4);
  expect(paged.rows.every((row) => row.branchId === outsider.branchId)).toBe(true);
  expect(paged.info).toMatchObject({ total: 4, pageCount: 1 });
  expect(paged.activeTotalClp).toBe(4 * AMOUNT);
});

it("sin permiso o con un rango inválido devuelve una página vacía", async () => {
  const empty = { rows: [], activeTotalClp: 0 };
  expect(await listExpensesPage(test.db, mechanic, RANGE, 1)).toMatchObject(empty);
  expect(
    await listExpensesPage(test.db, owner, { from: "2025-01-01", to: "2026-11-30" }, 1),
  ).toMatchObject({ ...empty, info: { total: 0, pageCount: 1 } });
});

async function render(query: string) {
  const login = await loginAdmin(test.db, {
    email: owner.email,
    password: PASSWORD,
    ipHash: "a".repeat(64),
    now: NOW,
  });
  if (!login.ok) throw new Error(login.code);
  const request = new Request(`${SITE}/taller/gastos${query}`, {
    headers: { cookie: `vb_admin_session=${login.token}` },
  });
  const container = await AstroContainer.create({ astroConfig: { site: SITE } });
  vi.useFakeTimers({ toFake: ["Date"], now: NOW });
  const response = await container
    .renderToResponse(ExpensesPage, { request })
    .finally(() => vi.useRealTimers());
  return response.text();
}

it("la página muestra la navegación y conserva el rango en los enlaces", async () => {
  const html = await render("?desde=2026-11-01&hasta=2026-11-30");
  expect(html).toContain('aria-label="Páginas de gastos"');
  expect(html).toContain("Página 1 de 2");
  expect(html).toContain("/taller/gastos?desde=2026-11-01&amp;hasta=2026-11-30&amp;pagina=2");
  expect(html).not.toContain('rel="prev"');
  expect(html).toContain("Gasto 053");
  expect(html).not.toContain("Gasto 003");
});

it("la segunda página muestra el resto y el total vigente de todo el período", async () => {
  const html = await render("?desde=2026-11-01&hasta=2026-11-30&pagina=2");
  expect(html).toContain("Página 2 de 2");
  expect(html).toContain('rel="prev"');
  expect(html).not.toContain('rel="next"');
  expect(html).toContain("Gasto 003");
  expect(html).not.toContain("Gasto 053");
  expect(html).toContain("vigentes $52.000");
});
