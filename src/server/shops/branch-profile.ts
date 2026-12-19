import { eq } from "drizzle-orm";
import type { AppDb } from "../db/client.ts";
import { branchProfiles } from "../db/schema-branch-profiles.ts";
import type { shops } from "../db/schema-shops.ts";
import { branches } from "../db/schema.ts";
import { shops as shopsTable } from "../db/schema-shops.ts";

export type BranchProfileData = Pick<
  typeof branchProfiles.$inferSelect,
  | "email"
  | "notifyEmail"
  | "phone"
  | "phoneDisplay"
  | "streetAddress"
  | "addressShort"
  | "locality"
  | "region"
  | "mapsUrl"
  | "receptionHours"
  | "pickupHours"
  | "dailyCapacity"
  | "blockMinutes"
  | "minNoticeMinutes"
  | "horizonDays"
  | "pickupEnabled"
  | "pickupFeeClp"
  | "pickupComunas"
>;

export function branchProfileFromShop(shop: typeof shops.$inferSelect): BranchProfileData {
  return {
    email: shop.email,
    notifyEmail: shop.notifyEmail,
    phone: shop.phone,
    phoneDisplay: shop.phoneDisplay,
    streetAddress: shop.streetAddress,
    addressShort: shop.addressShort,
    locality: shop.locality,
    region: shop.region,
    mapsUrl: shop.mapsUrl,
    receptionHours: shop.receptionHours,
    pickupHours: shop.pickupHours,
    dailyCapacity: shop.dailyCapacity,
    blockMinutes: shop.blockMinutes,
    minNoticeMinutes: shop.minNoticeMinutes,
    horizonDays: shop.horizonDays,
    pickupEnabled: shop.pickupEnabled,
    pickupFeeClp: shop.pickupFeeClp,
    pickupComunas: [...shop.pickupComunas],
  };
}

export async function branchProfileForBranch(
  db: AppDb,
  branchId: string,
): Promise<BranchProfileData | null> {
  const [row] = await db
    .select({ profile: branchProfiles, shop: shopsTable })
    .from(branches)
    .innerJoin(shopsTable, eq(branches.shopId, shopsTable.id))
    .leftJoin(branchProfiles, eq(branchProfiles.branchId, branches.id))
    .where(eq(branches.id, branchId))
    .limit(1);
  if (!row) return null;
  return row.profile ?? branchProfileFromShop(row.shop);
}

export async function saveBranchProfile(
  db: AppDb,
  branchId: string,
  profile: BranchProfileData,
  now: Date,
): Promise<void> {
  await db
    .insert(branchProfiles)
    .values({ branchId, ...profile, createdAt: now, updatedAt: now })
    .onConflictDoUpdate({
      target: branchProfiles.branchId,
      set: { ...profile, updatedAt: now },
    });
}
