import { randomUUID } from "node:crypto";
import { beforeEach, expect, it } from "vitest";
import type { SessionUser } from "../../src/server/auth/admin-auth.ts";
import { bikes, customers } from "../../src/server/db/schema-taller.ts";
import { branches } from "../../src/server/db/schema.ts";
import {
  receptionSearchSchema,
  searchReceptionCustomers,
} from "../../src/server/taller/reception-search.ts";
import { createTestDb } from "../helpers/pglite.ts";
import type { TestDb } from "../helpers/pglite.ts";

let test: TestDb;
let owner: SessionUser;
let other: SessionUser;

async function actor(name: string, role: SessionUser["role"] = "mechanic"): Promise<SessionUser> {
  const [branch] = await test.db.insert(branches).values({ name }).returning();
  if (!branch) throw new Error("Falta la sucursal de prueba");
  return { id: randomUUID(), branchId: branch.id, role, name: "Usuario", email: "t@ejemplo.cl" };
}

async function seed(
  branchId: string,
  name: string,
  changes: Partial<typeof customers.$inferInsert> = {},
) {
  const [customer] = await test.db
    .insert(customers)
    .values({ branchId, name, phoneE164: "+56911112222", ...changes })
    .returning();
  if (!customer) throw new Error("Falta el cliente de prueba");
  return customer;
}

beforeEach(async () => {
  test = await createTestDb();
  owner = await actor("Sucursal uno");
  other = await actor("Otra sucursal");
  return () => test.close();
});

it("busca por nombre y devuelve el teléfono formateado y sus bicis", async () => {
  const customer = await seed(owner.branchId, "Patricia Cruzat", { rut: "12345678-5" });
  await test.db.insert(bikes).values([
    {
      branchId: owner.branchId,
      customerId: customer.id,
      brand: "Trek",
      model: "Marlin",
      bikeType: "mtb",
    },
    {
      branchId: owner.branchId,
      customerId: customer.id,
      brand: "Oxford",
      model: "Ruta 1",
      bikeType: "ruta",
    },
  ]);
  await seed(owner.branchId, "Otro cliente", { phoneE164: "+56933334444" });

  const hits = await searchReceptionCustomers(test.db, owner, "cruz");

  expect(hits).toHaveLength(1);
  expect(hits[0]?.id).toBe(customer.id);
  expect(hits[0]?.name).toBe("Patricia Cruzat");
  expect(hits[0]?.phone).toBe("+56 9 1111 2222");
  expect(
    hits[0]?.bikes.map((bike) => `${bike.brand} ${bike.model} · ${bike.typeLabel}`).sort(),
  ).toEqual(["Oxford Ruta 1 · Ruta", "Trek Marlin · MTB"]);
});

it.each(["9 1111 2222", "+56911112222", "12.345.678-5", "123456785"])(
  "busca por teléfono o RUT normalizado: %s",
  async (q) => {
    const customer = await seed(owner.branchId, "Cliente buscado", { rut: "12345678-5" });
    await seed(owner.branchId, "Otro", { phoneE164: "+56933334444" });
    const hits = await searchReceptionCustomers(test.db, owner, q);
    expect(hits.map((hit) => hit.id)).toEqual([customer.id]);
  },
);

it("no devuelve clientes ni bicis de otra sucursal", async () => {
  const ajeno = await seed(other.branchId, "Patricia Ajena");
  await test.db.insert(bikes).values({
    branchId: other.branchId,
    customerId: ajeno.id,
    brand: "Giant",
    model: "Talon",
    bikeType: "mtb",
  });
  expect(await searchReceptionCustomers(test.db, owner, "Patricia")).toEqual([]);
});

it("devuelve como máximo 8 clientes", async () => {
  for (let i = 0; i < 10; i++)
    await seed(owner.branchId, `Cliente ${i}`, { phoneE164: `+5698888000${i}` });
  expect(await searchReceptionCustomers(test.db, owner, "Cliente")).toHaveLength(8);
});

it("el esquema exige al menos 3 caracteres", () => {
  expect(receptionSearchSchema.safeParse("ab").success).toBe(false);
  expect(receptionSearchSchema.safeParse("  ab  ").success).toBe(false);
  expect(receptionSearchSchema.safeParse("abc").success).toBe(true);
  expect(receptionSearchSchema.safeParse("a".repeat(81)).success).toBe(false);
});
