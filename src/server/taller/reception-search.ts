import { and, asc, eq, inArray } from "drizzle-orm";
import { z } from "zod";
import { formatMobile } from "../../lib/phone.ts";
import type { SessionUser } from "../auth/admin-auth.ts";
import { can } from "../auth/permissions.ts";
import type { AppDb } from "../db/client.ts";
import { bikes, customers } from "../db/schema-taller.ts";
import { BIKE_TYPE_LABELS } from "./rules.ts";
import { searchFilter } from "./search.ts";

/** Búsqueda en vivo del paso 1 de la recepción (BG-D61). */
export const receptionSearchSchema = z.string().trim().min(3).max(80);

const MAX_HITS = 8;

export type ReceptionBikeHit = {
  id: string;
  brand: string;
  model: string;
  bikeType: string;
  typeLabel: string;
};
export type ReceptionCustomerHit = {
  id: string;
  name: string;
  phone: string;
  bikes: ReceptionBikeHit[];
};

function typeLabel(bikeType: string): string {
  return BIKE_TYPE_LABELS[bikeType as keyof typeof BIKE_TYPE_LABELS] ?? bikeType;
}

async function bikesOf(db: AppDb, actor: SessionUser, customerIds: string[]) {
  if (customerIds.length === 0) return [];
  return db
    .select({
      id: bikes.id,
      customerId: bikes.customerId,
      brand: bikes.brand,
      model: bikes.model,
      bikeType: bikes.bikeType,
    })
    .from(bikes)
    .where(and(eq(bikes.branchId, actor.branchId), inArray(bikes.customerId, customerIds)))
    .orderBy(asc(bikes.createdAt), asc(bikes.id));
}

export async function searchReceptionCustomers(
  db: AppDb,
  actor: SessionUser,
  q: string,
): Promise<ReceptionCustomerHit[]> {
  if (!can(actor.role, "reception.perform")) return [];
  const parsed = receptionSearchSchema.safeParse(q);
  if (!parsed.success) return [];
  const matches = await db
    .select({ id: customers.id, name: customers.name, phoneE164: customers.phoneE164 })
    .from(customers)
    .where(and(eq(customers.branchId, actor.branchId), searchFilter(parsed.data)))
    .orderBy(asc(customers.name), asc(customers.id))
    .limit(MAX_HITS);
  const owned = await bikesOf(
    db,
    actor,
    matches.map((match) => match.id),
  );
  return matches.map((match) => ({
    id: match.id,
    name: match.name,
    phone: formatMobile(match.phoneE164),
    bikes: owned
      .filter((bike) => bike.customerId === match.id)
      .map(({ customerId: _owner, ...bike }) => ({ ...bike, typeLabel: typeLabel(bike.bikeType) })),
  }));
}
