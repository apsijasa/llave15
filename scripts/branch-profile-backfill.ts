import { pathToFileURL } from "node:url";
import { eq } from "drizzle-orm";
import { drizzle } from "drizzle-orm/postgres-js";
import postgres from "postgres";
import { getDbEnv } from "../src/lib/env.ts";
import type { AppDb } from "../src/server/db/client.ts";
import { branchProfiles } from "../src/server/db/schema-branch-profiles.ts";
import { shops } from "../src/server/db/schema-shops.ts";
import { branches } from "../src/server/db/schema.ts";
import {
  branchProfileFromShop,
  type BranchProfileData,
} from "../src/server/shops/branch-profile.ts";
import { BRANCHES } from "../web/vector-bikes/src/content/site.ts";
import { VECTOR_BIKES_PROFILE } from "./vector-bikes-profile.ts";

type BranchRow = {
  branchId: string;
  branchName: string;
  shop: typeof shops.$inferSelect;
};

function vectorBranchProfile(row: BranchRow, base: BranchProfileData): BranchProfileData {
  if (row.shop.slug !== "vector-bikes") return base;
  const detail = BRANCHES.find((branch) => branch.name === row.branchName);
  if (!detail) return base;
  const location = {
    streetAddress: detail.streetAddress,
    addressShort:
      detail.name === "Vitacura"
        ? VECTOR_BIKES_PROFILE.addressShort
        : `${detail.streetAddress}, ${detail.comuna}`,
    locality: detail.comuna,
    region: "Región Metropolitana",
    mapsUrl: detail.mapsUrl,
    phone: detail.phone,
    phoneDisplay: detail.phoneDisplay,
  };
  if (detail.name === "Vitacura") {
    return {
      ...base,
      ...location,
      pickupEnabled: true,
      pickupFeeClp: 15000,
      pickupComunas: ["Vitacura", "Las Condes"],
    };
  }
  if (detail.name === "Santiago") {
    return {
      ...base,
      ...location,
      pickupEnabled: false,
      pickupFeeClp: 0,
      pickupComunas: [],
    };
  }
  return { ...base, ...location };
}

async function missingRows(db: AppDb): Promise<BranchRow[]> {
  const rows = await db
    .select({
      branchId: branches.id,
      branchName: branches.name,
      shop: shops,
      profile: branchProfiles,
    })
    .from(branches)
    .innerJoin(shops, eq(shops.id, branches.shopId))
    .leftJoin(branchProfiles, eq(branchProfiles.branchId, branches.id));
  return rows
    .filter((row) => !row.profile)
    .map((row) => ({
      branchId: row.branchId,
      branchName: row.branchName,
      shop: row.shop,
    }));
}

export async function backfillMissingBranchProfiles(
  db: AppDb,
  now: Date,
  apply: boolean,
): Promise<{ ok: true; dryRun: boolean; pending: number; inserted: number }> {
  const rows = await missingRows(db);
  if (!apply) return { ok: true, dryRun: true, pending: rows.length, inserted: 0 };
  const inserted = await db.transaction(async (tx) => {
    let count = 0;
    for (const row of rows) {
      const [saved] = await tx
        .insert(branchProfiles)
        .values({
          branchId: row.branchId,
          ...vectorBranchProfile(row, branchProfileFromShop(row.shop)),
          createdAt: now,
          updatedAt: now,
        })
        .onConflictDoNothing({ target: branchProfiles.branchId })
        .returning({ branchId: branchProfiles.branchId });
      if (saved) count += 1;
    }
    return count;
  });
  return { ok: true, dryRun: false, pending: rows.length, inserted };
}

function applyRequested(args: string[]): boolean | null {
  if (args.length === 0 || (args.length === 1 && args[0] === "--dry-run")) return false;
  if (args.length === 1 && args[0] === "--apply") return true;
  return null;
}

async function main(args: string[]): Promise<number> {
  const apply = applyRequested(args);
  if (apply === null) {
    console.error("Uso: pnpm branch-profiles:backfill [--dry-run|--apply]");
    return 2;
  }
  let client: ReturnType<typeof postgres> | undefined;
  try {
    client = postgres(getDbEnv().DATABASE_URL, { max: 1, connect_timeout: 5 });
    const result = await backfillMissingBranchProfiles(
      drizzle({ client }) as AppDb,
      new Date(),
      apply,
    );
    console.log(JSON.stringify(result));
    return 0;
  } catch {
    console.error("No se pudo completar la preparación de perfiles por sucursal.");
    return 1;
  } finally {
    await client?.end({ timeout: 1 }).catch(() => undefined);
  }
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  process.exitCode = await main(process.argv.slice(2));
}
