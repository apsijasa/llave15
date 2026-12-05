import { and, eq, isNull, lt } from "drizzle-orm";
import type { AppDb } from "../db/client.ts";
import { agentMessages, agentPendingActions } from "../db/schema-agent.ts";
import { type AgentDeps, type ProcessHooks, processInbound } from "./process.ts";
import { AGENT_PROCESSING_STALE_MINUTES, AGENT_RETENTION_DAYS } from "./rules.ts";

/** Barredora de `/api/tareas/agente`: retoma, expira y purga. Nunca borra filas. */

export type SweepTotals = {
  requeued: number;
  answered: number;
  failed: number;
  expired: number;
  purged: number;
};

const MINUTE_MS = 60_000;
const RECEIVED_GRACE_MS = 60_000;

async function requeueStale(db: AppDb, now: Date): Promise<number> {
  const stale = new Date(now.getTime() - AGENT_PROCESSING_STALE_MINUTES * MINUTE_MS);
  const rows = await db
    .update(agentMessages)
    .set({ status: "received", claimedAt: null, updatedAt: now })
    .where(and(eq(agentMessages.status, "processing"), lt(agentMessages.claimedAt, stale)))
    .returning({ id: agentMessages.id });
  return rows.length;
}

/** Teléfonos con algo `received` desde hace más de un minuto; el `branch_id` viaja para la prueba de aislamiento. */
async function phonesWithBacklog(db: AppDb, now: Date) {
  const rows = await db
    .selectDistinct({ phoneId: agentMessages.phoneId, branchId: agentMessages.branchId })
    .from(agentMessages)
    .where(
      and(
        eq(agentMessages.status, "received"),
        eq(agentMessages.direction, "in"),
        lt(agentMessages.createdAt, new Date(now.getTime() - RECEIVED_GRACE_MS)),
      ),
    );
  return rows;
}

async function expirePending(db: AppDb, now: Date): Promise<number> {
  const rows = await db
    .update(agentPendingActions)
    .set({ status: "expired", resolvedAt: now, updatedAt: now })
    .where(and(eq(agentPendingActions.status, "pending"), lt(agentPendingActions.expiresAt, now)))
    .returning({ id: agentPendingActions.id });
  return rows.length;
}

async function purgeOld(db: AppDb, now: Date): Promise<number> {
  const cutoff = new Date(now.getTime() - AGENT_RETENTION_DAYS * 24 * 60 * MINUTE_MS);
  const rows = await db
    .update(agentMessages)
    .set({ body: "", purgedAt: now, updatedAt: now })
    .where(and(lt(agentMessages.createdAt, cutoff), isNull(agentMessages.purgedAt)))
    .returning({ id: agentMessages.id });
  return rows.length;
}

export async function sweepAgent(
  db: AppDb,
  now: Date,
  deps: AgentDeps,
  hooks: ProcessHooks = {},
): Promise<SweepTotals> {
  const totals: SweepTotals = { requeued: 0, answered: 0, failed: 0, expired: 0, purged: 0 };
  totals.requeued = await requeueStale(db, now);
  for (const { phoneId } of await phonesWithBacklog(db, now)) {
    const processed = await processInbound(db, phoneId, deps, now, hooks);
    totals.answered += processed.answered;
    totals.failed += processed.failed;
  }
  totals.expired = await expirePending(db, now);
  totals.purged = await purgeOld(db, now);
  return totals;
}
