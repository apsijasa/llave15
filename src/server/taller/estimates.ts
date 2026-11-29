import { and, asc, desc, eq, gte, isNull, lt, sql } from "drizzle-orm";
import { z } from "zod";
import { localToday } from "../../lib/time.ts";
import type { SessionUser } from "../auth/admin-auth.ts";
import { can } from "../auth/permissions.ts";
import type { AppDb } from "../db/client.ts";
import { estimateItems, estimates } from "../db/schema-estimates.ts";
import { customers } from "../db/schema-taller.ts";
import { branches } from "../db/schema.ts";
import { recordAudit } from "./audit.ts";
import type { AuditAction } from "./audit.ts";
import { customerFormSchema, insertCustomer } from "./customers.ts";
import {
  estimateDisplayStatus,
  estimateValidUntil,
  formatEstimateNumber,
} from "./estimate-rules.ts";
import { fetchPage } from "./paging.ts";
import { BIKE_TYPES, ESTIMATE_MAX_VALIDITY_DAYS, ESTIMATE_VALIDITY_DAYS } from "./rules.ts";

const optionalText = (max: number) =>
  z
    .string()
    .trim()
    .max(max)
    .nullable()
    .default(null)
    .transform((text) => text || null);
export const createEstimateSchema = z
  .strictObject({
    customerId: z.uuid().nullable().default(null),
    customer: customerFormSchema.optional(),
    bikeType: z.enum(BIKE_TYPES),
    bikeLabel: optionalText(120),
    notes: optionalText(1000),
    validityDays: z.coerce
      .number()
      .int()
      .min(1)
      .max(ESTIMATE_MAX_VALIDITY_DAYS)
      .default(ESTIMATE_VALIDITY_DAYS),
  })
  .refine((input) => Boolean(input.customerId) !== Boolean(input.customer), {
    path: ["customerId"],
    message: "Selecciona un cliente o ingresa uno nuevo.",
  });
type EstimateInput = z.infer<typeof createEstimateSchema>;
type CreationFailure =
  | { ok: false; code: "not_found" }
  | {
      ok: false;
      code: "duplicate";
      existing: { id: string; name: string } | null;
    };
class CreationError extends Error {
  result: CreationFailure;
  constructor(result: CreationFailure) {
    super(result.code);
    this.result = result;
  }
}
export function estimateScope(actor: SessionUser, id: string) {
  return and(eq(estimates.branchId, actor.branchId), eq(estimates.id, id));
}
export async function lockEstimate(db: AppDb, actor: SessionUser, id: string) {
  if (!can(actor.role, "estimates.manage") || !z.uuid().safeParse(id).success) return null;
  const [row] = await db.select().from(estimates).where(estimateScope(actor, id)).for("update");
  return row ?? null;
}
export function estimateCanEdit(row: typeof estimates.$inferSelect, now: Date) {
  return estimateDisplayStatus(row, localToday(now)) === "vigente";
}
export async function activeEstimateLines(db: AppDb, actor: SessionUser, id: string) {
  if (!can(actor.role, "estimates.manage")) return [];
  return db
    .select()
    .from(estimateItems)
    .where(
      and(
        eq(estimateItems.branchId, actor.branchId),
        eq(estimateItems.estimateId, id),
        isNull(estimateItems.voidedAt),
      ),
    )
    .orderBy(asc(estimateItems.createdAt), asc(estimateItems.id));
}
export async function auditEstimate(
  db: AppDb,
  actor: SessionUser,
  id: string,
  action: AuditAction,
  details: Record<string, unknown>,
  now: Date,
) {
  await recordAudit(
    db,
    {
      branchId: actor.branchId,
      actorUserId: actor.id,
      entity: "estimate",
      entityId: id,
      action,
      details,
    },
    now,
  );
}
async function estimateCustomer(db: AppDb, actor: SessionUser, input: EstimateInput, now: Date) {
  if (input.customerId) {
    const [customer] = await db
      .select({ id: customers.id })
      .from(customers)
      .where(and(eq(customers.branchId, actor.branchId), eq(customers.id, input.customerId)));
    if (!customer) throw new CreationError({ ok: false, code: "not_found" });
    return customer.id;
  }
  if (!input.customer) throw new CreationError({ ok: false, code: "not_found" });
  const result = await insertCustomer(db, actor.branchId, input.customer, now);
  if (!result.ok) throw new CreationError(result);
  return result.customer.id;
}
async function insertEstimate(db: AppDb, actor: SessionUser, input: EstimateInput, now: Date) {
  // La sucursal se bloquea antes del cliente para compartir el orden de locks de recepción.
  const [branch] = await db
    .select()
    .from(branches)
    .where(eq(branches.id, actor.branchId))
    .for("update");
  if (!branch) throw new CreationError({ ok: false, code: "not_found" });
  const customerId = await estimateCustomer(db, actor, input, now);
  const [allocated] = await db
    .update(branches)
    .set({ nextEstimateNumber: sql`${branches.nextEstimateNumber} + 1` })
    .where(eq(branches.id, actor.branchId))
    .returning({ number: sql<number>`${branches.nextEstimateNumber} - 1` });
  if (!allocated) throw new CreationError({ ok: false, code: "not_found" });
  const [row] = await db
    .insert(estimates)
    .values({
      branchId: actor.branchId,
      number: allocated.number,
      customerId,
      bikeType: input.bikeType,
      bikeLabel: input.bikeLabel,
      notes: input.notes,
      pricingMode: branch.newOrderPricingMode === "neto" ? "neto" : "final",
      validUntil: estimateValidUntil(localToday(now), input.validityDays),
      createdBy: actor.id,
      createdAt: now,
      updatedAt: now,
    })
    .returning();
  if (!row) throw new Error("No se pudo crear la cotización.");
  const number = formatEstimateNumber(row.number);
  await auditEstimate(db, actor, row.id, "estimate.created", { number }, now);
  return { ok: true, estimateId: row.id, number } as const;
}
export async function createEstimate(db: AppDb, actor: SessionUser, input: unknown, now: Date) {
  if (!can(actor.role, "estimates.manage")) return { ok: false, code: "forbidden" } as const;
  const parsed = createEstimateSchema.safeParse(input);
  if (!parsed.success) return { ok: false, code: "validation_error" } as const;
  try {
    return await db.transaction((tx) => insertEstimate(tx, actor, parsed.data, now));
  } catch (error) {
    if (error instanceof CreationError) return error.result;
    throw error;
  }
}
export async function getEstimate(db: AppDb, actor: SessionUser, id: string, now: Date) {
  if (!can(actor.role, "estimates.manage") || !z.uuid().safeParse(id).success) return null;
  const [row] = await db
    .select({
      estimate: estimates,
      customer: { id: customers.id, name: customers.name, email: customers.email },
    })
    .from(estimates)
    .innerJoin(
      customers,
      and(eq(customers.id, estimates.customerId), eq(customers.branchId, actor.branchId)),
    )
    .where(estimateScope(actor, id))
    .limit(1);
  if (!row) return null;
  return {
    ...row,
    lines: await activeEstimateLines(db, actor, id),
    displayStatus: estimateDisplayStatus(row.estimate, localToday(now)),
    canEdit: estimateCanEdit(row.estimate, now),
  };
}
const listSchema = z.object({
  status: z.enum(["vigente", "vencida", "convertida", "anulada", "todas"]).default("vigente"),
  page: z.number().int().min(1).max(100_000).default(1),
});
function listScope(actor: SessionUser, status: z.infer<typeof listSchema>["status"], now: Date) {
  const stored = status === "vencida" ? "vigente" : status;
  return and(
    eq(estimates.branchId, actor.branchId),
    stored === "todas" ? undefined : eq(estimates.status, stored),
    status === "vencida" ? lt(estimates.validUntil, localToday(now)) : undefined,
    status === "vigente" ? gte(estimates.validUntil, localToday(now)) : undefined,
  );
}
export async function listEstimates(db: AppDb, actor: SessionUser, input: unknown, now: Date) {
  if (!can(actor.role, "estimates.manage")) return null;
  const parsed = listSchema.safeParse(input);
  if (!parsed.success) return null;
  const scope = listScope(actor, parsed.data.status, now);
  return fetchPage(
    parsed.data.page,
    async () => {
      const [row] = await db
        .select({ n: sql<number>`count(*)`.mapWith(Number) })
        .from(estimates)
        .where(scope);
      return row?.n ?? 0;
    },
    async ({ limit, offset }) => {
      const rows = await db
        .select({
          id: estimates.id,
          number: estimates.number,
          customerName: customers.name,
          totalClp: estimates.totalClp,
          status: estimates.status,
          validUntil: estimates.validUntil,
          createdAt: estimates.createdAt,
        })
        .from(estimates)
        .innerJoin(
          customers,
          and(eq(customers.id, estimates.customerId), eq(customers.branchId, actor.branchId)),
        )
        .where(scope)
        .orderBy(desc(estimates.createdAt), desc(estimates.id))
        .limit(limit)
        .offset(offset);
      return rows.map((row) => ({
        ...row,
        number: formatEstimateNumber(row.number),
        displayStatus: estimateDisplayStatus(row, localToday(now)),
      }));
    },
  );
}
export async function updateEstimateNotes(
  db: AppDb,
  actor: SessionUser,
  id: string,
  input: unknown,
  now: Date,
) {
  if (!can(actor.role, "estimates.manage")) return { ok: false, code: "forbidden" } as const;
  const parsed = z.strictObject({ notes: optionalText(1000) }).safeParse(input);
  if (!parsed.success || !z.uuid().safeParse(id).success)
    return { ok: false, code: "validation_error" } as const;
  return db.transaction(async (tx) => {
    const row = await lockEstimate(tx, actor, id);
    if (!row) return { ok: false, code: "not_found" } as const;
    if (!estimateCanEdit(row, now)) return { ok: false, code: "not_editable" } as const;
    await tx
      .update(estimates)
      .set({ notes: parsed.data.notes, updatedAt: now })
      .where(estimateScope(actor, id));
    await auditEstimate(tx, actor, id, "estimate.updated", { fields: ["notes"] }, now);
    return { ok: true } as const;
  });
}
export async function voidEstimate(
  db: AppDb,
  actor: SessionUser,
  id: string,
  input: unknown,
  now: Date,
) {
  if (!can(actor.role, "estimates.manage")) return { ok: false, code: "forbidden" } as const;
  const parsed = z.strictObject({ reason: z.string().trim().min(3).max(300) }).safeParse(input);
  if (!parsed.success || !z.uuid().safeParse(id).success)
    return { ok: false, code: "validation_error" } as const;
  return db.transaction(async (tx) => {
    const row = await lockEstimate(tx, actor, id);
    if (!row) return { ok: false, code: "not_found" } as const;
    if (row.status !== "vigente") return { ok: false, code: "not_editable" } as const;
    await tx
      .update(estimates)
      .set({
        status: "anulada",
        voidedAt: now,
        voidedBy: actor.id,
        voidReason: parsed.data.reason,
        updatedAt: now,
      })
      .where(estimateScope(actor, id));
    await auditEstimate(tx, actor, id, "estimate.voided", {}, now);
    return { ok: true } as const;
  });
}
