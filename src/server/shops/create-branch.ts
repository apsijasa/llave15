import { and, asc, eq, sql } from "drizzle-orm";
import { z } from "zod";
import type { AppDb } from "../db/client.ts";
import { branchProfiles } from "../db/schema-branch-profiles.ts";
import { shops } from "../db/schema-shops.ts";
import { branches } from "../db/schema.ts";
import type { SessionUser } from "../auth/admin-auth.ts";
import { can } from "../auth/permissions.ts";
import { branchProfileFromShop } from "./branch-profile.ts";
import { copyCatalog } from "./catalog-copy.ts";

const createBranchSchema = z.object({
  name: z.string().trim().min(2, "Escribe el nombre.").max(60, "Máximo 60 caracteres."),
});

export type CreateBranchResult =
  | { ok: true; branchId: string }
  | { ok: false; code: "forbidden" }
  | { ok: false; code: "validation_error"; message: string };

/**
 * Alta de una sucursal del taller del dueño: hereda el régimen de precios y la caja de la primera
 * sucursal, parte con su propio inventario, caja y numeración, y copia el catálogo de servicios.
 */
export async function createBranch(
  db: AppDb,
  actor: SessionUser,
  raw: unknown,
  now: Date,
): Promise<CreateBranchResult> {
  if (!can(actor.role, "shop.manage")) return { ok: false, code: "forbidden" };
  const parsed = createBranchSchema.safeParse(raw);
  if (!parsed.success) {
    return {
      ok: false,
      code: "validation_error",
      message: parsed.error.issues[0]?.message ?? "Revisa el nombre.",
    };
  }
  const { name } = parsed.data;
  const [mine] = await db
    .select({ shopId: branches.shopId })
    .from(branches)
    .where(eq(branches.id, actor.branchId));
  if (!mine) return { ok: false, code: "forbidden" };
  const [first] = await db
    .select()
    .from(branches)
    .where(eq(branches.shopId, mine.shopId))
    .orderBy(asc(branches.createdAt), asc(branches.id))
    .limit(1);
  if (!first) return { ok: false, code: "forbidden" };
  const [dup] = await db
    .select({ id: branches.id })
    .from(branches)
    .where(and(eq(branches.shopId, mine.shopId), sql`lower(${branches.name}) = lower(${name})`));
  if (dup)
    return {
      ok: false,
      code: "validation_error",
      message: "Ya existe una sucursal con ese nombre.",
    };
  const branchId = await db.transaction(async (tx) => {
    const [source] = await tx
      .select({ shop: shops, profile: branchProfiles })
      .from(branches)
      .innerJoin(shops, eq(branches.shopId, shops.id))
      .leftJoin(branchProfiles, eq(branchProfiles.branchId, branches.id))
      .where(eq(branches.id, first.id))
      .limit(1);
    if (!source) throw new Error("No se encontró la configuración de origen.");
    const settings = source.profile ?? branchProfileFromShop(source.shop);
    const [branch] = await tx
      .insert(branches)
      .values({
        shopId: mine.shopId,
        name,
        newOrderPricingMode: first.newOrderPricingMode,
        createdAt: now,
        updatedAt: now,
      })
      .returning({ id: branches.id });
    if (!branch) throw new Error("No se pudo crear la sucursal.");
    await tx.insert(branchProfiles).values({
      ...settings,
      // Después de `settings`: el perfil copiado trae el `branchId` de la sucursal de origen.
      branchId: branch.id,
      createdAt: now,
      updatedAt: now,
    });
    await copyCatalog(tx, first.id, branch.id, now);
    return branch.id;
  });
  return { ok: true, branchId };
}

export async function myBranches(db: AppDb, actor: SessionUser) {
  const shopId = db
    .select({ shopId: branches.shopId })
    .from(branches)
    .where(eq(branches.id, actor.branchId));
  return db
    .select({ id: branches.id, name: branches.name })
    .from(branches)
    .where(eq(branches.shopId, shopId))
    .orderBy(asc(branches.createdAt), asc(branches.id));
}
