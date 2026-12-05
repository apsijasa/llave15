import { createHash } from "node:crypto";
import { and, asc, eq } from "drizzle-orm";
import { z } from "zod";
import { normalizePhone } from "../api/handlers.ts";
import type { SessionUser } from "../auth/admin-auth.ts";
import { can } from "../auth/permissions.ts";
import type { Role } from "../auth/permissions.ts";
import type { AppDb } from "../db/client.ts";
import { agentPhones } from "../db/schema-agent.ts";
import { shops } from "../db/schema-shops.ts";
import { branches, users } from "../db/schema.ts";
import { recordAudit } from "../taller/audit.ts";

/** Quién escribe por WhatsApp: el teléfono enlazado y el `SessionUser` real que carga el servidor. */
export type AgentIdentity = { phoneId: string; phoneE164: string; user: SessionUser };

/** Para logs: nunca el número, solo doce hex de su sha256. */
export function phoneHash(phoneE164: string): string {
  return createHash("sha256").update(phoneE164).digest("hex").slice(0, 12);
}

/**
 * Mismos eslabones que `requireAdmin`: teléfono activo → usuario activo → sucursal → taller `activo`,
 * y además `agent.use`. Cualquier eslabón roto devuelve `null`; aquí no se escribe nada.
 */
export async function resolveAgentUser(
  db: AppDb,
  phoneE164: string,
  _now: Date,
): Promise<AgentIdentity | null> {
  const [row] = await db
    .select({
      phoneId: agentPhones.id,
      id: users.id,
      email: users.email,
      name: users.name,
      role: users.role,
      branchId: users.branchId,
      libraryCurator: users.libraryCurator,
      isPlatformAdmin: users.isPlatformAdmin,
    })
    .from(agentPhones)
    .innerJoin(users, eq(users.id, agentPhones.userId))
    .innerJoin(branches, eq(branches.id, users.branchId))
    .innerJoin(shops, eq(shops.id, branches.shopId))
    .where(
      and(
        eq(agentPhones.phoneE164, phoneE164),
        eq(agentPhones.isActive, true),
        eq(users.isActive, true),
        eq(shops.status, "activo"),
      ),
    )
    .limit(1);
  if (!row) return null;
  const role = row.role as Role;
  if (!can(role, "agent.use")) return null;
  const { phoneId, isPlatformAdmin, ...base } = row;
  const user: SessionUser = isPlatformAdmin
    ? { ...base, role, libraryCurator: true, isPlatformAdmin: true }
    : { ...base, role };
  return { phoneId, phoneE164, user };
}

export const phoneLinkSchema = z.object({
  userId: z.uuid(),
  phone: z.string().min(8).max(20),
  label: z.string().trim().max(60).default(""),
});
const phoneIdSchema = z.object({ id: z.uuid() });

export type LinkResult =
  | { ok: true; id: string }
  | {
      ok: false;
      code:
        | "forbidden"
        | "validation_error"
        | "user_not_found"
        | "user_without_permission"
        | "phone_taken";
    };

async function targetUser(tx: AppDb, actor: SessionUser, userId: string) {
  const [user] = await tx
    .select({ id: users.id, role: users.role })
    .from(users)
    .where(and(eq(users.id, userId), eq(users.branchId, actor.branchId), eq(users.isActive, true)));
  return user;
}

async function upsertPhone(
  tx: AppDb,
  actor: SessionUser,
  userId: string,
  phoneE164: string,
  label: string,
  now: Date,
): Promise<string | null> {
  const [existing] = await tx
    .select({
      id: agentPhones.id,
      userId: agentPhones.userId,
      branchId: agentPhones.branchId,
      isActive: agentPhones.isActive,
    })
    .from(agentPhones)
    .where(eq(agentPhones.phoneE164, phoneE164));
  if (existing) {
    const reusable =
      !existing.isActive && existing.userId === userId && existing.branchId === actor.branchId;
    if (!reusable) return null;
    await tx
      .update(agentPhones)
      .set({ isActive: true, label, createdBy: actor.id, updatedAt: now })
      .where(eq(agentPhones.id, existing.id));
    return existing.id;
  }
  const [created] = await tx
    .insert(agentPhones)
    .values({
      branchId: actor.branchId,
      userId,
      phoneE164,
      label,
      createdBy: actor.id,
      createdAt: now,
      updatedAt: now,
    })
    .onConflictDoNothing({ target: agentPhones.phoneE164 })
    .returning({ id: agentPhones.id });
  return created?.id ?? null;
}

/** Solo `shop.manage`; el usuario debe ser de la sucursal, estar activo y tener `agent.use`. */
export async function linkAgentPhone(
  db: AppDb,
  actor: SessionUser,
  input: unknown,
  now: Date,
): Promise<LinkResult> {
  if (!can(actor.role, "shop.manage")) return { ok: false, code: "forbidden" };
  const parsed = phoneLinkSchema.safeParse(input);
  if (!parsed.success) return { ok: false, code: "validation_error" };
  const phoneE164 = normalizePhone(parsed.data.phone);
  if (phoneE164 === null) return { ok: false, code: "validation_error" };
  const { userId, label } = parsed.data;
  return db.transaction(async (tx): Promise<LinkResult> => {
    const user = await targetUser(tx, actor, userId);
    if (!user) return { ok: false, code: "user_not_found" };
    if (!can(user.role as Role, "agent.use")) return { ok: false, code: "user_without_permission" };
    const id = await upsertPhone(tx, actor, userId, phoneE164, label, now);
    if (id === null) return { ok: false, code: "phone_taken" };
    await recordAudit(
      tx,
      {
        branchId: actor.branchId,
        actorUserId: actor.id,
        action: "agent.phone_linked",
        entity: "agent_phone",
        entityId: id,
        details: { label, userId },
      },
      now,
    );
    return { ok: true, id };
  });
}

export type UnlinkResult =
  | { ok: true }
  | { ok: false; code: "forbidden" | "validation_error" | "not_found" };

/** Desactiva el teléfono (nunca lo borra); solo de la sucursal del actor. */
export async function unlinkAgentPhone(
  db: AppDb,
  actor: SessionUser,
  input: unknown,
  now: Date,
): Promise<UnlinkResult> {
  if (!can(actor.role, "shop.manage")) return { ok: false, code: "forbidden" };
  const parsed = phoneIdSchema.safeParse(input);
  if (!parsed.success) return { ok: false, code: "validation_error" };
  return db.transaction(async (tx): Promise<UnlinkResult> => {
    const [row] = await tx
      .update(agentPhones)
      .set({ isActive: false, updatedAt: now })
      .where(
        and(
          eq(agentPhones.id, parsed.data.id),
          eq(agentPhones.branchId, actor.branchId),
          eq(agentPhones.isActive, true),
        ),
      )
      .returning({ id: agentPhones.id, userId: agentPhones.userId });
    if (!row) return { ok: false, code: "not_found" };
    await recordAudit(
      tx,
      {
        branchId: actor.branchId,
        actorUserId: actor.id,
        action: "agent.phone_unlinked",
        entity: "agent_phone",
        entityId: row.id,
        details: { userId: row.userId },
      },
      now,
    );
    return { ok: true };
  });
}

export type AgentPhoneRow = {
  id: string;
  userName: string;
  userEmail: string;
  phoneMasked: string;
  label: string;
  isActive: boolean;
  lastSeenAt: Date | null;
};

/** `+569•••• 5678`: prefijo de cuatro y últimos cuatro dígitos. */
export function maskPhone(phoneE164: string): string {
  return `${phoneE164.slice(0, 4)}•••• ${phoneE164.slice(-4)}`;
}

/** Solo de la sucursal del actor; sin `shop.manage`, lista vacía. */
export async function listAgentPhones(db: AppDb, actor: SessionUser): Promise<AgentPhoneRow[]> {
  if (!can(actor.role, "shop.manage")) return [];
  const rows = await db
    .select({
      id: agentPhones.id,
      userName: users.name,
      userEmail: users.email,
      phoneE164: agentPhones.phoneE164,
      label: agentPhones.label,
      isActive: agentPhones.isActive,
      lastSeenAt: agentPhones.lastSeenAt,
    })
    .from(agentPhones)
    .innerJoin(users, eq(users.id, agentPhones.userId))
    .where(eq(agentPhones.branchId, actor.branchId))
    .orderBy(asc(agentPhones.createdAt));
  return rows.map(({ phoneE164, ...row }) => ({ ...row, phoneMasked: maskPhone(phoneE164) }));
}
