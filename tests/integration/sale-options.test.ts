import { expect, it } from "vitest";
import { products } from "../../src/server/db/schema-inventory.ts";
import { branches, users } from "../../src/server/db/schema.ts";
import { saleOptions } from "../../src/server/taller/sale-options.ts";
import { createTestDb } from "../helpers/pglite.ts";

it("filtra por sucursal y disponibilidad antes del límite sin enviar costos al selector", async () => {
  const test = await createTestDb();
  const db = test.db;
  try {
    const [local, other] = await db
      .insert(branches)
      .values([{ name: "Principal" }, { name: "Otra" }])
      .returning();
    if (!local || !other) throw new Error();
    const [user] = await db
      .insert(users)
      .values({
        role: "owner",
        name: "Prueba",
        email: "test@example.test",
        passwordHash: "test",
        branchId: local.id,
      })
      .returning();
    if (!user) throw new Error();
    const product = {
      branchId: local.id,
      createdBy: user.id,
      sku: "OK",
      name: "Z disponible",
      stockQty: 1,
      category: "accesorio" as const,
      priceClp: 1000,
      costClp: 500,
    };
    await db.insert(products).values([
      ...Array.from({ length: 300 }, (_, i) => ({
        ...product,
        sku: String(i),
        name: "Agotado",
        stockQty: 0,
      })),
      { ...product, sku: "off", isActive: false },
      { ...product, sku: "internal", forSale: false, priceClp: 0 },
      { ...product, branchId: other.id },
      product,
    ]);
    const options = await saleOptions(db, { ...user, role: "owner" });
    expect(options).toEqual([
      { id: expect.any(String), name: product.name, sku: "OK", stockQty: 1, priceClp: 1000 },
    ]);
  } finally {
    await test.close();
  }
});
