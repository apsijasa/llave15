import { eq } from "drizzle-orm";
import type { SessionUser } from "../auth/admin-auth.ts";
import { hashPassword } from "../auth/admin-auth.ts";
import type { AppDb } from "../db/client.ts";
import { branchProfiles } from "../db/schema-branch-profiles.ts";
import { shops } from "../db/schema-shops.ts";
import { servicePrices, services } from "../db/schema-taller.ts";
import { branches, users } from "../db/schema.ts";
import { workOrders } from "../db/schema-orders.ts";
import { changeOrderStatus } from "../taller/status.ts";
import { addCatalogItem } from "../taller/items.ts";
import { startReception } from "../taller/orders.ts";
import { insertProduct } from "../taller/products.ts";
import type { BikeType, OrderStatus } from "../taller/rules.ts";
import { branchProfileFromShop } from "./branch-profile.ts";

type ShopRow = typeof shops.$inferInsert;
export type DemoOrder = {
  customer: { name: string; phone: string; email: string };
  bike: {
    brand: string;
    model: string;
    year: number;
    bikeType: BikeType;
    size: string;
    color: string;
  };
  requestedService: string;
  /** Nombres de servicios del catálogo demo. */
  items: string[];
  status: OrderStatus;
};
export type DemoData = {
  slug: string;
  codePrefix: string;
  owner: { email: string; password: string; name: string };
  profile: Omit<ShopRow, "slug" | "codePrefix" | "status" | "createdAt" | "updatedAt">;
  services: {
    name: string;
    description: string;
    estimatedMinutes: number;
    prices: Partial<Record<BikeType, number>>;
  }[];
  products: {
    sku: string;
    name: string;
    category: "repuesto" | "accesorio" | "insumo";
    costClp: number;
    priceClp: number;
    stockQty: number;
    minStock: number;
  }[];
  orders: DemoOrder[];
};
export type DemoSeedResult =
  | { ok: true; created: false }
  | { ok: true; created: true; orders: number; products: number; services: number };

/** Estados intermedios por los que pasa una orden hasta el estado pedido. */
const PATH: Partial<Record<OrderStatus, OrderStatus[]>> = {
  diagnostico: ["diagnostico"],
  en_progreso: ["diagnostico", "en_progreso"],
  esperando_repuesto: ["diagnostico", "esperando_repuesto"],
  en_pausa: ["en_progreso", "en_pausa"],
};

async function createShopRows(db: AppDb, data: DemoData, now: Date): Promise<SessionUser> {
  const passwordHash = await hashPassword(data.owner.password);
  return db.transaction(async (tx) => {
    const [shop] = await tx
      .insert(shops)
      .values({
        ...data.profile,
        slug: data.slug,
        codePrefix: data.codePrefix,
        status: "activo",
        createdAt: now,
        updatedAt: now,
      })
      .returning();
    if (!shop) throw new Error("No se pudo crear el taller demo.");
    const [branch] = await tx
      .insert(branches)
      .values({
        shopId: shop.id,
        name: shop.locality,
        newOrderPricingMode: "neto",
        createdAt: now,
        updatedAt: now,
      })
      .returning({ id: branches.id });
    if (!branch) throw new Error("No se pudo crear la sucursal demo.");
    await tx.insert(branchProfiles).values({
      branchId: branch.id,
      ...branchProfileFromShop(shop),
      createdAt: now,
      updatedAt: now,
    });
    const [owner] = await tx
      .insert(users)
      .values({
        branchId: branch.id,
        email: data.owner.email,
        passwordHash,
        name: data.owner.name,
        role: "owner",
        createdAt: now,
        updatedAt: now,
      })
      .returning({ id: users.id });
    if (!owner) throw new Error("No se pudo crear el dueño demo.");
    await insertCatalog(tx, branch.id, data, now);
    return {
      id: owner.id,
      email: data.owner.email,
      name: data.owner.name,
      role: "owner",
      branchId: branch.id,
    } satisfies SessionUser;
  });
}

async function insertCatalog(tx: AppDb, branchId: string, data: DemoData, now: Date) {
  for (const item of data.services) {
    const [row] = await tx
      .insert(services)
      .values({
        branchId,
        name: item.name,
        description: item.description,
        estimatedMinutes: item.estimatedMinutes,
        createdAt: now,
        updatedAt: now,
      })
      .returning({ id: services.id });
    if (!row) throw new Error("No se pudo crear un servicio demo.");
    const prices = Object.entries(item.prices).map(([bikeType, priceClp]) => ({
      branchId,
      serviceId: row.id,
      bikeType,
      priceClp,
      createdAt: now,
      updatedAt: now,
    }));
    if (prices.length > 0) await tx.insert(servicePrices).values(prices);
  }
}

async function seedProducts(db: AppDb, owner: SessionUser, data: DemoData, now: Date) {
  for (const product of data.products) {
    const result = await db.transaction((tx) =>
      insertProduct(
        tx,
        owner,
        {
          ...product,
          unit: "unidad",
          forSale: true,
          barcode: null,
          serialNumber: null,
          supplierId: null,
          isActive: true,
        },
        now,
      ),
    );
    if (!result.ok) throw new Error("No se pudo crear un producto demo.");
  }
}

async function seedOrder(
  db: AppDb,
  owner: SessionUser,
  order: DemoOrder,
  serviceIds: Map<string, string>,
  now: Date,
) {
  const started = await startReception(
    db,
    owner,
    {
      customer: {
        name: order.customer.name,
        phoneE164: order.customer.phone,
        email: order.customer.email,
        discoveryChannel: "instagram",
      },
      bike: order.bike,
      requestedService: order.requestedService,
    },
    now,
  );
  if (!started.ok) throw new Error(`No se pudo crear una orden demo (${started.code}).`);
  // La recepción firmada necesita fotos y firma reales; en la demo se da por recibida.
  await db.update(workOrders).set({ receivedAt: now }).where(eq(workOrders.id, started.orderId));
  for (const name of order.items) {
    const serviceId = serviceIds.get(name);
    if (!serviceId) throw new Error(`Servicio demo desconocido: ${name}`);
    const added = await addCatalogItem(db, owner, started.orderId, { serviceId }, now);
    if (!added.ok) throw new Error(`No se pudo agregar un servicio demo (${added.code}).`);
  }
  for (const to of PATH[order.status] ?? []) {
    const moved = await changeOrderStatus(db, owner, started.orderId, to, null, now);
    if (!moved.ok) throw new Error(`No se pudo mover una orden demo (${moved.code}).`);
  }
}

/**
 * Crea el taller demo (clientes potenciales) con datos ficticios: perfil, dueño, catálogo,
 * productos y algunas órdenes en distintos estados. Es idempotente: si el taller existe, no toca nada.
 */
export async function seedDemoShop(db: AppDb, data: DemoData, now: Date): Promise<DemoSeedResult> {
  const [existing] = await db.select({ id: shops.id }).from(shops).where(eq(shops.slug, data.slug));
  if (existing) return { ok: true, created: false };
  const owner = await createShopRows(db, data, now);
  await seedProducts(db, owner, data, now);
  const rows = await db
    .select({ id: services.id, name: services.name })
    .from(services)
    .where(eq(services.branchId, owner.branchId));
  const serviceIds = new Map(rows.map((row) => [row.name, row.id]));
  for (const order of data.orders) await seedOrder(db, owner, order, serviceIds, now);
  return {
    ok: true,
    created: true,
    orders: data.orders.length,
    products: data.products.length,
    services: data.services.length,
  };
}
