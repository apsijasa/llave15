import { eq } from "drizzle-orm";
import { z } from "zod";
import { hashCancelToken } from "../booking/tokens.ts";
import type { AppDb } from "../db/client.ts";
import { workOrderApprovals } from "../db/schema-orders.ts";
import { orderTrackingTokens, serviceReports } from "../db/schema-reports.ts";
import { branchProfiles } from "../db/schema-branch-profiles.ts";
import type { WeekHours } from "../db/schema-shops.ts";
import { shops } from "../db/schema-shops.ts";
import { bookings, branches } from "../db/schema.ts";
import type { ObjectStorage } from "../storage/storage.ts";
import { hashShareToken } from "../taller/share-tokens.ts";
import { branchProfileFromShop, type BranchProfileData } from "./branch-profile.ts";

/** Lo que ve el cliente del taller: nombre, contacto, dirección, horarios y logo (BG-17). */
export type ShopProfile = {
  shopId: string;
  slug: string;
  name: string;
  email: string;
  notifyEmail: string;
  phone: string;
  phoneDisplay: string;
  streetAddress: string;
  addressShort: string;
  locality: string;
  region: string;
  mapsUrl: string | null;
  instagramUrl: string | null;
  instagramHandle: string | null;
  /** Sitio propio del taller; el logo de sus páginas públicas enlaza ahí. */
  websiteUrl: string | null;
  logoKey: string | null;
  logoPath: string | null;
  certifications: string[];
  receptionHours: WeekHours;
  pickupHours: WeekHours;
};

/** Identidad compartida para páginas que todavía no tienen una sucursal elegida. */
export type ShopIdentityProfile = Pick<
  ShopProfile,
  | "shopId"
  | "slug"
  | "name"
  | "instagramUrl"
  | "instagramHandle"
  | "websiteUrl"
  | "logoKey"
  | "logoPath"
  | "certifications"
> & { addressShort: null; email: null };

export type ShareTokenKind = "seguimiento" | "informe" | "aprobacion";

type ShopRow = typeof shops.$inferSelect;

/** `@` + el último segmento de la URL de Instagram, o `null` si no hay. */
function instagramHandleOf(url: string | null): string | null {
  if (!url) return null;
  const segment = url
    .replace(/[?#].*$/, "")
    .replace(/\/+$/, "")
    .split("/")
    .at(-1);
  return segment ? `@${segment}` : null;
}

export function profileFromShop(
  row: ShopRow,
  branchProfile: BranchProfileData = branchProfileFromShop(row),
): ShopProfile {
  return {
    shopId: row.id,
    slug: row.slug,
    name: row.name,
    email: branchProfile.email,
    notifyEmail: branchProfile.notifyEmail,
    phone: branchProfile.phone,
    phoneDisplay: branchProfile.phoneDisplay,
    streetAddress: branchProfile.streetAddress,
    addressShort: branchProfile.addressShort,
    locality: branchProfile.locality,
    region: branchProfile.region,
    mapsUrl: branchProfile.mapsUrl,
    instagramUrl: row.instagramUrl,
    instagramHandle: instagramHandleOf(row.instagramUrl),
    websiteUrl: row.websiteUrl,
    logoKey: row.logoKey,
    logoPath: row.logoKey ? `/${row.slug}/logo` : null,
    certifications: [...row.certifications],
    receptionHours: branchProfile.receptionHours,
    pickupHours: branchProfile.pickupHours,
  };
}

function identityFromShop(row: ShopRow): ShopIdentityProfile {
  return {
    shopId: row.id,
    slug: row.slug,
    name: row.name,
    addressShort: null,
    email: null,
    instagramUrl: row.instagramUrl,
    instagramHandle: instagramHandleOf(row.instagramUrl),
    websiteUrl: row.websiteUrl,
    logoKey: row.logoKey,
    logoPath: row.logoKey ? `/${row.slug}/logo` : null,
    certifications: [...row.certifications],
  };
}

export async function profileForBranch(db: AppDb, branchId: string): Promise<ShopProfile | null> {
  const [row] = await db
    .select({ shop: shops, profile: branchProfiles })
    .from(branches)
    .innerJoin(shops, eq(branches.shopId, shops.id))
    .leftJoin(branchProfiles, eq(branchProfiles.branchId, branches.id))
    .where(eq(branches.id, branchId))
    .limit(1);
  return row
    ? profileFromShop(row.shop, row.profile ?? branchProfileFromShop(row.shop))
    : null;
}

const slugSchema = z.string().regex(/^[a-z0-9]+(-[a-z0-9]+)*$/);

export async function profileBySlug(db: AppDb, slug: string): Promise<ShopProfile | null> {
  if (!slugSchema.safeParse(slug).success) return null;
  const [row] = await db.select().from(shops).where(eq(shops.slug, slug)).limit(1);
  if (!row) return null;
  const branchRows = await db
    .select({ id: branches.id })
    .from(branches)
    .where(eq(branches.shopId, row.id))
    .limit(2);
  if (branchRows.length > 1) return null;
  return branchRows[0] ? profileForBranch(db, branchRows[0].id) : profileFromShop(row);
}

export async function shopIdentityBySlug(
  db: AppDb,
  slug: string,
): Promise<ShopIdentityProfile | null> {
  if (!slugSchema.safeParse(slug).success) return null;
  const [row] = await db.select().from(shops).where(eq(shops.slug, slug)).limit(1);
  return row ? identityFromShop(row) : null;
}

/** El taller de la reserva a la que pertenece el token de cancelación. */
export async function profileForCancelToken(db: AppDb, token: string): Promise<ShopProfile | null> {
  const [row] = await db
    .select({ branchId: bookings.branchId })
    .from(bookings)
    .where(eq(bookings.cancelTokenHash, hashCancelToken(token)))
    .limit(1);
  return row ? profileForBranch(db, row.branchId) : null;
}

async function branchForShareToken(
  db: AppDb,
  kind: ShareTokenKind,
  hash: string,
): Promise<string | null> {
  if (kind === "seguimiento") {
    const [row] = await db
      .select({ branchId: orderTrackingTokens.branchId })
      .from(orderTrackingTokens)
      .where(eq(orderTrackingTokens.tokenHash, hash))
      .limit(1);
    return row?.branchId ?? null;
  }
  if (kind === "informe") {
    const [row] = await db
      .select({ branchId: serviceReports.branchId })
      .from(serviceReports)
      .where(eq(serviceReports.shareTokenHash, hash))
      .limit(1);
    return row?.branchId ?? null;
  }
  const [row] = await db
    .select({ branchId: workOrderApprovals.branchId })
    .from(workOrderApprovals)
    .where(eq(workOrderApprovals.tokenHash, hash))
    .limit(1);
  return row?.branchId ?? null;
}

/** El taller de la orden a la que pertenece un enlace de seguimiento, informe o aprobación. */
export async function profileForShareToken(
  db: AppDb,
  kind: ShareTokenKind,
  token: string,
): Promise<ShopProfile | null> {
  const branchId = await branchForShareToken(db, kind, hashShareToken(token));
  return branchId ? profileForBranch(db, branchId) : null;
}

const NOT_FOUND = () =>
  new Response("Logo no encontrado.", { status: 404, headers: { "cache-control": "no-store" } });

/** `GET /<slug>/logo`: el logo público del taller, o 404 sin taller o sin logo. */
export async function handleLogoRequest(
  db: AppDb,
  storage: ObjectStorage,
  slug: string,
): Promise<Response> {
  const profile = await shopIdentityBySlug(db, slug);
  if (!profile?.logoKey) return NOT_FOUND();
  const body = await storage.get(profile.logoKey);
  if (!body) return NOT_FOUND();
  return new Response(new Uint8Array(body), {
    status: 200,
    headers: {
      "content-type": profile.logoKey.endsWith(".jpg") ? "image/jpeg" : "image/png",
      "cache-control": "public, max-age=86400",
    },
  });
}
