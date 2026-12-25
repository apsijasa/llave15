import { eq } from "drizzle-orm";
import sharp from "sharp";
import type { SessionUser } from "../auth/admin-auth.ts";
import { can } from "../auth/permissions.ts";
import type { AppDb } from "../db/client.ts";
import { branchProfiles } from "../db/schema-branch-profiles.ts";
import { shops } from "../db/schema-shops.ts";
import { branches } from "../db/schema.ts";
import type { ObjectStorage } from "../storage/storage.ts";
import {
  type FieldErrors,
  branchProfileSchema,
  fieldErrors,
  shopIdentitySchema,
} from "./create-shop.ts";
import {
  branchProfileFromShop,
  branchProfileForBranch,
  saveBranchProfile,
  type BranchProfileData,
} from "./branch-profile.ts";

export const LOGO_MAX_BYTES = 2 * 1024 * 1024;
export const LOGO_SIZE_PX = 512;
const LOGO_TYPES = ["image/jpeg", "image/png"] as const;

export type MyShop = Omit<typeof shops.$inferSelect, keyof BranchProfileData> &
  BranchProfileData & { branchId: string; branchName: string };
export type UpdateResult =
  | { ok: true }
  | { ok: false; code: "forbidden" | "not_found" }
  | { ok: false; code: "validation_error"; fields: FieldErrors };
export type LogoResult =
  | { ok: true; key: string }
  | { ok: false; code: "forbidden" | "not_found" | "invalid_logo" };

async function shopIdOf(db: AppDb, branchId: string): Promise<string | null> {
  const [row] = await db
    .select({ shopId: branches.shopId })
    .from(branches)
    .where(eq(branches.id, branchId))
    .limit(1);
  return row?.shopId ?? null;
}

/** La fila del taller del dueño (BG-44); `null` sin `shop.manage`. */
export async function myShop(db: AppDb, actor: SessionUser): Promise<MyShop | null> {
  if (!can(actor.role, "shop.manage")) return null;
  const [row] = await db
    .select({ shop: shops, branchName: branches.name, profile: branchProfiles })
    .from(branches)
    .innerJoin(shops, eq(branches.shopId, shops.id))
    .leftJoin(branchProfiles, eq(branchProfiles.branchId, branches.id))
    .where(eq(branches.id, actor.branchId))
    .limit(1);
  if (!row) return null;
  return {
    ...row.shop,
    ...(row.profile ?? branchProfileFromShop(row.shop)),
    branchId: actor.branchId,
    branchName: row.branchName,
  };
}

/**
 * Guarda solo los datos operativos de la sucursal activa.
 */
export async function updateMyShop(
  db: AppDb,
  actor: SessionUser,
  raw: unknown,
  now: Date,
): Promise<UpdateResult> {
  if (!can(actor.role, "shop.manage")) return { ok: false, code: "forbidden" };
  const parsed = branchProfileSchema.safeParse(raw);
  if (!parsed.success) {
    return { ok: false, code: "validation_error", fields: fieldErrors(parsed.error) };
  }
  const branchExists = await branchProfileForBranch(db, actor.branchId);
  if (!branchExists) return { ok: false, code: "not_found" };
  await saveBranchProfile(db, actor.branchId, parsed.data, now);
  return { ok: true };
}

/** Identidad compartida del taller; esta edición no toca los datos operativos de una sucursal. */
export async function updateShopIdentity(
  db: AppDb,
  actor: SessionUser,
  raw: unknown,
  now: Date,
): Promise<UpdateResult> {
  if (!can(actor.role, "shop.manage")) return { ok: false, code: "forbidden" };
  const parsed = shopIdentitySchema.safeParse(raw);
  if (!parsed.success) {
    return { ok: false, code: "validation_error", fields: fieldErrors(parsed.error) };
  }
  const shopId = await shopIdOf(db, actor.branchId);
  if (!shopId) return { ok: false, code: "not_found" };
  await db
    .update(shops)
    .set({ ...parsed.data, updatedAt: now })
    .where(eq(shops.id, shopId));
  return { ok: true };
}

async function logoPng(bytes: Buffer): Promise<Buffer | null> {
  try {
    const metadata = await sharp(bytes).metadata();
    if (metadata.format !== "jpeg" && metadata.format !== "png") return null;
    return await sharp(bytes, { failOn: "error" })
      .rotate()
      .resize({ width: LOGO_SIZE_PX, height: LOGO_SIZE_PX, fit: "inside" })
      .png()
      .toBuffer();
  } catch {
    return null;
  }
}

/**
 * Logo del taller: JPG o PNG de hasta 2 MB → PNG de 512 px → almacenamiento
 * `shops/<id>/logo.png` → recién entonces `logo_key` (regla 12). Si la fila falla y antes no
 * había logo, se borra el objeto.
 */
export async function uploadMyShopLogo(
  db: AppDb,
  actor: SessionUser,
  file: { bytes: Buffer; type: string },
  storage: ObjectStorage,
  now: Date,
): Promise<LogoResult> {
  if (!can(actor.role, "shop.manage")) return { ok: false, code: "forbidden" };
  const allowed = (LOGO_TYPES as readonly string[]).includes(file.type);
  if (!allowed || file.bytes.length === 0 || file.bytes.length > LOGO_MAX_BYTES) {
    return { ok: false, code: "invalid_logo" };
  }
  const shop = await myShop(db, actor);
  if (!shop) return { ok: false, code: "not_found" };
  const png = await logoPng(file.bytes);
  if (!png) return { ok: false, code: "invalid_logo" };
  const key = `shops/${shop.id}/logo.png`;
  await storage.put(key, png, "image/png");
  try {
    await db.update(shops).set({ logoKey: key, updatedAt: now }).where(eq(shops.id, shop.id));
  } catch (error) {
    if (shop.logoKey === null) await storage.delete(key);
    throw error;
  }
  return { ok: true, key };
}
