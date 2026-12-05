import { eq } from "drizzle-orm";
import { getAgentEnv, getAiEnv } from "../../lib/env.ts";
import { errorMessage, log } from "../../lib/log.ts";
import type { AppDb } from "../db/client.ts";
import { agentPhones } from "../db/schema-agent.ts";
import { AiProviderError, providerFromEnv } from "../library/ai-provider.ts";
import { postText, splitForWhatsApp } from "../whatsapp/text.ts";
import type { TextSender } from "../whatsapp/text.ts";
import type { AgentRunner } from "../whatsapp/webhook.ts";
import { type AgentIdentity, phoneHash, resolveAgentUser } from "./auth-phone.ts";
import { pendingFor, proposeAction, resolvePending } from "./confirm.ts";
import { userTextForCode } from "./errors.ts";
import { type ClaimedMessage, claimNext, markFailed, markIgnored, recordReply } from "./inbox.ts";
import { runAgentTurn } from "./loop.ts";
import type { TurnDeps, TurnResult } from "./loop.ts";
import { agentModelFromEnv } from "./openai-client.ts";
import { AGENT_REPLY_WINDOW_HOURS, PROMPT_VERSION } from "./rules.ts";

/** Orquestador: reclama, resuelve la identidad y la confirmación, corre el turno, envía y registra. */

export type AgentDeps = TurnDeps & { sender: TextSender };
export type ProcessTotals = { answered: number; failed: number };

class SendError extends Error {
  readonly code = "send_failed";
}

async function phoneOf(db: AppDb, phoneId: string): Promise<string | null> {
  const [row] = await db
    .select({ phoneE164: agentPhones.phoneE164 })
    .from(agentPhones)
    .where(eq(agentPhones.id, phoneId));
  return row?.phoneE164 ?? null;
}

function windowClosed(claimed: ClaimedMessage, now: Date): boolean {
  const at = claimed.metaTimestamp ?? claimed.createdAt;
  return now.getTime() - at.getTime() > AGENT_REPLY_WINDOW_HOURS * 3_600_000;
}

/** Un `postText` por trozo, en orden; devuelve el `wamid` del primero. Fuera de toda transacción. */
async function send(deps: AgentDeps, to: string, body: string): Promise<string | null> {
  let first: string | null = null;
  try {
    for (const chunk of splitForWhatsApp(body)) {
      const wamid = await deps.sender(to, chunk);
      first ??= wamid;
    }
  } catch (error) {
    throw new SendError(errorMessage(error));
  }
  return first;
}

function codeOf(error: unknown): string {
  if (error instanceof AiProviderError || error instanceof SendError) return error.code;
  return "internal_error";
}

/** Primero la confirmación pendiente (sin modelo); si no la hay o no decide, el turno del modelo. */
async function decide(
  db: AppDb,
  identity: AgentIdentity,
  claimed: ClaimedMessage,
  deps: AgentDeps,
  now: Date,
): Promise<TurnResult> {
  const pending = await pendingFor(db, identity.phoneId, now);
  let prefix = "";
  if (pending) {
    const resolution = await resolvePending(db, identity, pending, claimed.body, now);
    if (resolution.handled) {
      return {
        reply: resolution.reply,
        tokensIn: 0,
        tokensOut: 0,
        steps: [{ tool: "confirm", args: { tool: pending.tool }, ms: 0, ok: true }],
        finish: "confirm",
        ms: 0,
      };
    }
    prefix = resolution.prefix;
  }
  const result = await runAgentTurn(db, identity, claimed, deps, now);
  const reply = result.proposal
    ? await proposeAction(db, identity, claimed.id, result.proposal, now)
    : result.reply;
  return { ...result, reply: `${prefix}${reply}` };
}

async function answer(
  db: AppDb,
  identity: AgentIdentity,
  claimed: ClaimedMessage,
  deps: AgentDeps,
  now: Date,
): Promise<void> {
  const result = await decide(db, identity, claimed, deps, now);
  const wamid = await send(deps, identity.phoneE164, result.reply);
  await recordReply(
    db,
    {
      id: claimed.id,
      phoneId: identity.phoneId,
      branchId: identity.user.branchId,
      userId: identity.user.id,
    },
    {
      body: result.reply,
      wamid,
      model: deps.model.model,
      promptVersion: PROMPT_VERSION,
      tokensIn: result.tokensIn,
      tokensOut: result.tokensOut,
      steps: result.steps,
    },
    now,
  );
  log.info("agent.turn", {
    messageId: claimed.id,
    phoneHash: phoneHash(identity.phoneE164),
    ms: result.ms,
    tokensIn: result.tokensIn,
    tokensOut: result.tokensOut,
    tools: result.steps.length,
    finish: result.finish,
  });
}

async function fail(
  db: AppDb,
  identity: AgentIdentity | null,
  claimed: ClaimedMessage,
  deps: AgentDeps,
  error: unknown,
  now: Date,
): Promise<void> {
  const code = codeOf(error);
  await markFailed(db, claimed.id, code, now);
  log.error("agent.turn_failed", {
    messageId: claimed.id,
    phoneHash: identity ? phoneHash(identity.phoneE164) : null,
    code,
    message: code === "internal_error" ? errorMessage(error) : undefined,
  });
  if (!identity || code === "send_failed") return;
  try {
    await deps.sender(identity.phoneE164, userTextForCode(code));
  } catch (sendError) {
    log.error("agent.fallback_failed", { messageId: claimed.id, message: errorMessage(sendError) });
  }
}

/** Procesa en orden lo `received` de un teléfono; cada mensaje termina `answered`, `failed` o `ignored`. */
export async function processInbound(
  db: AppDb,
  phoneId: string,
  deps: AgentDeps,
  now: Date,
): Promise<ProcessTotals> {
  const totals: ProcessTotals = { answered: 0, failed: 0 };
  const phoneE164 = await phoneOf(db, phoneId);
  let claimed = await claimNext(db, phoneId, now);
  while (claimed) {
    const identity = phoneE164 ? await resolveAgentUser(db, phoneE164, now) : null;
    if (!identity) await markIgnored(db, claimed.id, "unknown_sender", now);
    else if (windowClosed(claimed, now)) await markIgnored(db, claimed.id, "window_closed", now);
    else {
      try {
        await answer(db, identity, claimed, deps, now);
        totals.answered += 1;
      } catch (error) {
        await fail(db, identity, claimed, deps, error, now);
        totals.failed += 1;
      }
    }
    claimed = await claimNext(db, phoneId, now);
  }
  return totals;
}

export function agentDepsFromEnv(fetchImpl: typeof fetch = fetch): AgentDeps {
  return {
    model: agentModelFromEnv(getAgentEnv(), fetchImpl),
    library: providerFromEnv(getAiEnv(), fetchImpl),
    sender: (to, body) => postText(to, body, fetchImpl),
  };
}

export const agentRunner: AgentRunner = (db, phoneId, _deps, now) =>
  processInbound(db, phoneId, agentDepsFromEnv(), now);
