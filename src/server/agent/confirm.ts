import { and, eq } from "drizzle-orm";
import type { AppDb } from "../db/client.ts";
import { agentPendingActions } from "../db/schema-agent.ts";
import { recordAudit } from "../taller/audit.ts";
import type { AgentIdentity } from "./auth-phone.ts";
import { userTextForCode } from "./errors.ts";
import { AGENT_PENDING_MINUTES, CANCEL_PATTERN, CONFIRM_PATTERN } from "./rules.ts";
import { executeWriteAction } from "./tools-write.ts";
import type { WriteProposal } from "./tools-write.ts";

/** Confirmación de escrituras (BG-D62): el servidor decide con `CONFIRM_PATTERN`, nunca el modelo. */

export const CONFIRM_SUFFIX = "¿Confirmo? Responde SÍ.";
export const CANCELLED_TEXT = "Listo, no hice nada.";
export const SUPERSEDED_PREFIX = "Dejé sin hacer la acción anterior.\n\n";
export const EXPIRED_PREFIX = "La acción anterior venció.\n\n";

export type PendingAction = {
  id: string;
  tool: string;
  args: unknown;
  summary: string;
  expiresAt: Date;
  expired: boolean;
};
export type Resolution = { handled: true; reply: string } | { handled: false; prefix: string };

const openOf = (phoneId: string) =>
  and(eq(agentPendingActions.phoneId, phoneId), eq(agentPendingActions.status, "pending"));

/** La pendiente del teléfono; si venció, la marca `expired` y lo dice. */
export async function pendingFor(
  db: AppDb,
  phoneId: string,
  now: Date,
): Promise<PendingAction | null> {
  const [row] = await db
    .select({
      id: agentPendingActions.id,
      tool: agentPendingActions.tool,
      args: agentPendingActions.args,
      summary: agentPendingActions.summary,
      expiresAt: agentPendingActions.expiresAt,
    })
    .from(agentPendingActions)
    .where(openOf(phoneId))
    .limit(1);
  if (!row) return null;
  const expired = row.expiresAt.getTime() < now.getTime();
  if (expired) await resolve(db, row.id, "expired", "expired", now);
  return { ...row, expired };
}

async function resolve(db: AppDb, id: string, status: string, resultCode: string, now: Date) {
  await db
    .update(agentPendingActions)
    .set({ status, resultCode, resolvedAt: now, updatedAt: now })
    .where(and(eq(agentPendingActions.id, id), eq(agentPendingActions.status, "pending")));
}

/** Reemplaza la pendiente anterior y guarda la nueva; devuelve el texto que pide confirmación. */
export async function proposeAction(
  db: AppDb,
  identity: AgentIdentity,
  inboundId: string,
  proposal: WriteProposal,
  now: Date,
): Promise<string> {
  await db.transaction(async (tx) => {
    await tx
      .update(agentPendingActions)
      .set({ status: "cancelled", resultCode: "replaced", resolvedAt: now, updatedAt: now })
      .where(openOf(identity.phoneId));
    await tx.insert(agentPendingActions).values({
      branchId: identity.user.branchId,
      phoneId: identity.phoneId,
      userId: identity.user.id,
      messageId: inboundId,
      tool: proposal.tool,
      args: proposal.args,
      summary: proposal.summary,
      expiresAt: new Date(now.getTime() + AGENT_PENDING_MINUTES * 60_000),
    });
  });
  return `${proposal.summary}\n\n${CONFIRM_SUFFIX}`;
}

async function confirm(
  db: AppDb,
  identity: AgentIdentity,
  pending: PendingAction,
  now: Date,
): Promise<string> {
  const result = await executeWriteAction(
    db,
    identity.user,
    { tool: pending.tool, args: pending.args, summary: pending.summary },
    now,
  );
  const resultCode = result.ok ? "ok" : result.code;
  await db.transaction(async (tx) => {
    await resolve(tx, pending.id, result.ok ? "confirmed" : "failed", resultCode, now);
    await recordAudit(
      tx,
      {
        branchId: identity.user.branchId,
        actorUserId: identity.user.id,
        action: "agent.action_confirmed",
        entity: "agent_pending_action",
        entityId: pending.id,
        details: { tool: pending.tool, pendingId: pending.id, resultCode },
      },
      now,
    );
  });
  return result.ok ? result.text : userTextForCode(result.code);
}

/**
 * Decide el mensaje que llega con una pendiente abierta: "sí" ejecuta, "no" cancela, cualquier
 * otro texto la deja sin hacer y sigue al modelo con un prefijo. Una vencida solo avisa.
 */
export async function resolvePending(
  db: AppDb,
  identity: AgentIdentity,
  pending: PendingAction,
  text: string,
  now: Date,
): Promise<Resolution> {
  if (pending.expired) return { handled: false, prefix: EXPIRED_PREFIX };
  if (CONFIRM_PATTERN.test(text)) {
    return { handled: true, reply: await confirm(db, identity, pending, now) };
  }
  if (CANCEL_PATTERN.test(text)) {
    await resolve(db, pending.id, "cancelled", "cancelled", now);
    return { handled: true, reply: CANCELLED_TEXT };
  }
  await resolve(db, pending.id, "cancelled", "superseded", now);
  return { handled: false, prefix: SUPERSEDED_PREFIX };
}
