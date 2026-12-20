import { and, asc, eq } from "drizzle-orm";
import type { BookingConfig } from "../booking/config.ts";
import { bookingConfigFromBranch } from "../booking/config.ts";
import type { AppDb } from "../db/client.ts";
import { branchProfiles } from "../db/schema-branch-profiles.ts";
import { shops } from "../db/schema-shops.ts";
import { branches } from "../db/schema.ts";
import { branchProfileFromShop } from "./branch-profile.ts";
import { slugSchema } from "./slugs.ts";

export type BookingScope = {
  shopId: string;
  slug: string;
  branchId: string;
  config: BookingConfig;
};

export class ShopScopeError extends Error {
  readonly code: "ambiguous" | "missing";

  constructor(code: "ambiguous" | "missing") {
    super(
      code === "ambiguous"
        ? "Hay más de un taller o sucursal. Indica el alcance del taller."
        : "Falta el taller o su sucursal para resolver el alcance.",
    );
    this.name = "ShopScopeError";
    this.code = code;
  }
}

export async function scopeForBranch(db: AppDb, branchId: string): Promise<BookingScope | null> {
  const [row] = await db
    .select({ shop: shops, branchId: branches.id, profile: branchProfiles })
    .from(branches)
    .innerJoin(shops, eq(branches.shopId, shops.id))
    .leftJoin(branchProfiles, eq(branchProfiles.branchId, branches.id))
    .where(eq(branches.id, branchId))
    .limit(1);
  if (!row) return null;
  return {
    shopId: row.shop.id,
    slug: row.shop.slug,
    branchId: row.branchId,
    config: bookingConfigFromBranch(
      row.profile ?? branchProfileFromShop(row.shop),
      row.shop.codePrefix,
    ),
  };
}

/**
 * Alcance público de un taller. Con varias sucursales, `branchId` elige una (debe ser del taller);
 * sin él se usa la sucursal más antigua, así la reserva de la primera sucursal no cambia.
 */
export async function scopeBySlug(
  db: AppDb,
  slug: string,
  branchId?: string,
): Promise<BookingScope | null> {
  const parsed = slugSchema.safeParse(slug);
  if (!parsed.success) return null;
  const rows = await db
    .select({ shop: shops, branchId: branches.id, profile: branchProfiles })
    .from(shops)
    .innerJoin(branches, eq(branches.shopId, shops.id))
    .leftJoin(branchProfiles, eq(branchProfiles.branchId, branches.id))
    .where(
      and(
        eq(shops.slug, parsed.data),
        eq(shops.status, "activo"),
        branchId ? eq(branches.id, branchId) : undefined,
      ),
    )
    .orderBy(asc(branches.createdAt), asc(branches.id))
    .limit(1);
  const row = rows[0];
  if (!row) return null;
  return {
    shopId: row.shop.id,
    slug: row.shop.slug,
    branchId: row.branchId,
    config: bookingConfigFromBranch(
      row.profile ?? branchProfileFromShop(row.shop),
      row.shop.codePrefix,
    ),
  };
}

export async function singleShopScope(db: AppDb): Promise<BookingScope> {
  const rows = await db.select().from(shops).limit(2);
  if (rows.length > 1) throw new ShopScopeError("ambiguous");
  const shop = rows[0];
  if (!shop) throw new ShopScopeError("missing");
  const shopBranches = await db
    .select({ id: branches.id })
    .from(branches)
    .where(eq(branches.shopId, shop.id))
    .limit(2);
  if (shopBranches.length > 1) throw new ShopScopeError("ambiguous");
  const branch = shopBranches[0];
  if (!branch) throw new ShopScopeError("missing");
  const scope = await scopeForBranch(db, branch.id);
  if (!scope) throw new ShopScopeError("missing");
  return scope;
}

/** Un alcance por cada taller `activo` con su sucursal, en orden de `slug` (BG-36). */
export async function activeShopScopes(db: AppDb): Promise<BookingScope[]> {
  const rows = await db
    .select({ shop: shops, branchId: branches.id, profile: branchProfiles })
    .from(shops)
    .innerJoin(branches, eq(branches.shopId, shops.id))
    .leftJoin(branchProfiles, eq(branchProfiles.branchId, branches.id))
    .where(eq(shops.status, "activo"))
    .orderBy(asc(shops.slug), asc(branches.id));
  return rows.map((row) => ({
    shopId: row.shop.id,
    slug: row.shop.slug,
    branchId: row.branchId,
    config: bookingConfigFromBranch(
      row.profile ?? branchProfileFromShop(row.shop),
      row.shop.codePrefix,
    ),
  }));
}

/**
 * Alcances que recorre una tarea diaria. Con un único taller en la base, una sola pasada sin
 * alcance, igual que antes de BG-36 (o ninguna si está suspendido); con varios, cada activo.
 */
export async function taskScopes(db: AppDb): Promise<(BookingScope | undefined)[]> {
  const rows = await db.select({ status: shops.status }).from(shops).limit(2);
  const [only] = rows;
  if (rows.length === 1 && only) {
    if (only.status !== "activo") return [];
    const branchRows = await db
      .select({ id: branches.id })
      .from(branches)
      .innerJoin(shops, eq(branches.shopId, shops.id))
      .where(eq(shops.status, "activo"))
      .limit(2);
    return branchRows.length === 1 ? [undefined] : activeShopScopes(db);
  }
  return activeShopScopes(db);
}

/** Sucursales de un taller, de la más antigua a la más nueva (página pública de reservas). */
export async function branchesOfShop(
  db: AppDb,
  shopId: string,
): Promise<{ id: string; name: string }[]> {
  return db
    .select({ id: branches.id, name: branches.name })
    .from(branches)
    .where(eq(branches.shopId, shopId))
    .orderBy(asc(branches.createdAt), asc(branches.id));
}

/** Igual que `branchesOfShop` pero por `slug`; vacío si el taller no existe o no está activo. */
export async function branchesOfShopBySlug(
  db: AppDb,
  slug: string,
): Promise<{ id: string; name: string }[]> {
  const first = await scopeBySlug(db, slug);
  return first ? branchesOfShop(db, first.shopId) : [];
}
