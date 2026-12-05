import { and, asc, desc, eq, gt, gte, inArray, isNull, sql } from "drizzle-orm";
import { log } from "../../lib/log.ts";
import { TIMEZONE, localToday } from "../../lib/time.ts";
import type { AppDb } from "../db/client.ts";
import type { SessionUser } from "../auth/admin-auth.ts";
import { can } from "../auth/permissions.ts";
import { agentMessages, agentPhones } from "../db/schema-agent.ts";
import { users } from "../db/schema.ts";
import { redactDetails } from "../taller/audit.ts";
import type { InboundText } from "../whatsapp/inbound.ts";
import { type AgentIdentity, phoneHash, resolveAgentUser } from "./auth-phone.ts";
import {
  AGENT_DAILY_QUOTA_PER_BRANCH,
  AGENT_PER_PHONE_PER_10MIN,
  AGENT_PROCESSING_STALE_MINUTES,
  AGENT_WINDOW_HOURS,
  AGENT_WINDOW_MESSAGES,
} from "./rules.ts";

/** Ledger de entradas y salidas del agente; todo el estado vive en Postgres (Autoscale). */

export type IngestResult =
  | { kind: "stored"; messageId: string; identity: AgentIdentity }
  | { kind: "duplicate" }
  | { kind: "unknown_sender" }
  | { kind: "rate_limited"; identity: AgentIdentity }
  | { kind: "quota"; identity: AgentIdentity };

const MINUTE_MS = 60_000;
const count = sql<number>`count(*)`.mapWith(Number);

async function limitFor(
  db: AppDb,
  identity: AgentIdentity,
  now: Date,
): Promise<"rate_limited" | "quota" | null> {
  const [recent] = await db
    .select({ count })
    .from(agentMessages)
    .where(
      and(
        eq(agentMessages.phoneId, identity.phoneId),
        eq(agentMessages.direction, "in"),
        gte(agentMessages.createdAt, new Date(now.getTime() - 10 * MINUTE_MS)),
      ),
    );
  if ((recent?.count ?? 0) >= AGENT_PER_PHONE_PER_10MIN) return "rate_limited";
  const [day] = await db
    .select({ count })
    .from(agentMessages)
    .where(
      and(
        eq(agentMessages.branchId, identity.user.branchId),
        eq(agentMessages.direction, "in"),
        sql`(${agentMessages.createdAt} at time zone ${TIMEZONE})::date = ${localToday(now)}::date`,
      ),
    );
  return (day?.count ?? 0) >= AGENT_DAILY_QUOTA_PER_BRANCH ? "quota" : null;
}

/**
 * Guarda el texto una sola vez (`wamid` único); un desconocido no deja fila. Sobre la cuota la fila
 * queda `ignored` con su `error_code`, para auditoría, y no se responde.
 */
export async function ingestInbound(
  db: AppDb,
  text: InboundText,
  now: Date,
): Promise<IngestResult> {
  const identity = await resolveAgentUser(db, text.fromE164, now);
  if (!identity) {
    log.warn("agent.unknown_sender", { phoneHash: phoneHash(text.fromE164) });
    return { kind: "unknown_sender" };
  }
  const limit = await limitFor(db, identity, now);
  const [row] = await db
    .insert(agentMessages)
    .values({
      branchId: identity.user.branchId,
      phoneId: identity.phoneId,
      userId: identity.user.id,
      direction: "in",
      wamid: text.wamid,
      body: text.body,
      status: limit ? "ignored" : "received",
      errorCode: limit,
      metaTimestamp: text.metaTimestamp,
      createdAt: now,
      updatedAt: now,
    })
    .onConflictDoNothing({ target: agentMessages.wamid, where: sql`wamid is not null` })
    .returning({ id: agentMessages.id });
  if (!row) return { kind: "duplicate" };
  if (limit) return { kind: limit, identity };
  await db
    .update(agentPhones)
    .set({ lastSeenAt: now, updatedAt: now })
    .where(eq(agentPhones.id, identity.phoneId));
  return { kind: "stored", messageId: row.id, identity };
}

export type ClaimedMessage = {
  id: string;
  body: string;
  createdAt: Date;
  metaTimestamp: Date | null;
};

/**
 * Reclama el `received` más antiguo del teléfono y lo deja `processing`, salvo que otro del mismo
 * teléfono siga `processing` desde hace menos de `AGENT_PROCESSING_STALE_MINUTES`.
 */
export async function claimNext(
  db: AppDb,
  phoneId: string,
  now: Date,
): Promise<ClaimedMessage | null> {
  return db.transaction(async (tx) => {
    const stale = new Date(now.getTime() - AGENT_PROCESSING_STALE_MINUTES * MINUTE_MS);
    const [busy] = await tx
      .select({ id: agentMessages.id })
      .from(agentMessages)
      .where(
        and(
          eq(agentMessages.phoneId, phoneId),
          eq(agentMessages.status, "processing"),
          gt(agentMessages.claimedAt, stale),
        ),
      )
      .limit(1);
    if (busy) return null;
    const [next] = await tx
      .select({ id: agentMessages.id })
      .from(agentMessages)
      .where(and(eq(agentMessages.phoneId, phoneId), eq(agentMessages.status, "received")))
      .orderBy(asc(agentMessages.createdAt))
      .limit(1)
      .for("update", { skipLocked: true });
    if (!next) return null;
    const [claimed] = await tx
      .update(agentMessages)
      .set({ status: "processing", claimedAt: now, updatedAt: now })
      .where(eq(agentMessages.id, next.id))
      .returning({
        id: agentMessages.id,
        body: agentMessages.body,
        createdAt: agentMessages.createdAt,
        metaTimestamp: agentMessages.metaTimestamp,
      });
    return claimed ?? null;
  });
}

export type WindowMessage = { direction: "in" | "out"; body: string; createdAt: Date };

/** Últimos intercambios ya respondidos, sin purgados ni viejos, en orden cronológico (a igual instante, la entrada antes que su salida). */
export async function conversationWindow(
  db: AppDb,
  phoneId: string,
  now: Date,
): Promise<WindowMessage[]> {
  const since = new Date(now.getTime() - AGENT_WINDOW_HOURS * 60 * MINUTE_MS);
  const rows = await db
    .select({
      direction: agentMessages.direction,
      body: agentMessages.body,
      createdAt: agentMessages.createdAt,
    })
    .from(agentMessages)
    .where(
      and(
        eq(agentMessages.phoneId, phoneId),
        inArray(agentMessages.status, ["answered", "sent"]),
        isNull(agentMessages.purgedAt),
        gte(agentMessages.createdAt, since),
      ),
    )
    .orderBy(desc(agentMessages.createdAt), desc(agentMessages.direction))
    .limit(AGENT_WINDOW_MESSAGES);
  return rows.reverse().map((row) => ({ ...row, direction: row.direction as "in" | "out" }));
}

export type InboundRef = { id: string; phoneId: string; branchId: string; userId: string };
export type ReplyRecord = {
  body: string;
  wamid: string | null;
  model: string;
  promptVersion: string;
  tokensIn: number;
  tokensOut: number;
  steps: unknown[];
};

/** Inserta la fila `out` (`sent`) y pasa la `in` a `answered`, en una transacción. Devuelve el id. */
export async function recordReply(
  db: AppDb,
  inbound: InboundRef,
  reply: ReplyRecord,
  now: Date,
): Promise<string> {
  return db.transaction(async (tx) => {
    const [out] = await tx
      .insert(agentMessages)
      .values({
        branchId: inbound.branchId,
        phoneId: inbound.phoneId,
        userId: inbound.userId,
        direction: "out",
        wamid: reply.wamid,
        body: reply.body,
        status: "sent",
        replyToId: inbound.id,
        model: reply.model,
        promptVersion: reply.promptVersion,
        tokensIn: reply.tokensIn,
        tokensOut: reply.tokensOut,
        steps: reply.steps,
        createdAt: now,
        updatedAt: now,
      })
      .returning({ id: agentMessages.id });
    if (!out) throw new Error("No se guardó la respuesta del agente");
    await tx
      .update(agentMessages)
      .set({ status: "answered", answeredAt: now, updatedAt: now })
      .where(eq(agentMessages.id, inbound.id));
    return out.id;
  });
}

async function setStatus(
  db: AppDb,
  id: string,
  status: "failed" | "ignored",
  code: string,
  now: Date,
): Promise<void> {
  await db
    .update(agentMessages)
    .set({ status, errorCode: code, updatedAt: now })
    .where(eq(agentMessages.id, id));
}

export function markFailed(db: AppDb, id: string, code: string, now: Date): Promise<void> {
  return setStatus(db, id, "failed", code, now);
}

export function markIgnored(db: AppDb, id: string, code: string, now: Date): Promise<void> {
  return setStatus(db, id, "ignored", code, now);
}

export type RecentAgentMessage = {
  id: string;
  createdAt: Date;
  direction: string;
  status: string;
  userName: string | null;
  tokensIn: number;
  tokensOut: number;
  /** Ya pasado por `redactDetails` y recortado; purgado → aviso de retención. */
  body: string;
  errorCode: string | null;
};

const BODY_MAX = 160;
export const PURGED_BODY_TEXT = "(texto borrado por retención)";

function presentBody(body: string, purgedAt: Date | null): string {
  if (purgedAt) return PURGED_BODY_TEXT;
  const redacted = String(redactDetails(body));
  return redacted.length > BODY_MAX ? `${redacted.slice(0, BODY_MAX)}…` : redacted;
}

/** Los últimos mensajes de la sucursal para `/taller/asistente`; `[]` sin `shop.manage`. */
export async function recentAgentMessages(
  db: AppDb,
  actor: SessionUser,
  limit = 20,
): Promise<RecentAgentMessage[]> {
  if (!can(actor.role, "shop.manage")) return [];
  const rows = await db
    .select({
      id: agentMessages.id,
      createdAt: agentMessages.createdAt,
      direction: agentMessages.direction,
      status: agentMessages.status,
      userName: users.name,
      tokensIn: agentMessages.tokensIn,
      tokensOut: agentMessages.tokensOut,
      body: agentMessages.body,
      purgedAt: agentMessages.purgedAt,
      errorCode: agentMessages.errorCode,
    })
    .from(agentMessages)
    .leftJoin(users, eq(users.id, agentMessages.userId))
    .where(eq(agentMessages.branchId, actor.branchId))
    .orderBy(desc(agentMessages.createdAt), desc(agentMessages.direction))
    .limit(limit);
  return rows.map(({ purgedAt, body, ...row }) => ({ ...row, body: presentBody(body, purgedAt) }));
}
