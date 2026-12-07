import { EnvError, getWhatsAppInboundEnv, getWhatsAppSendEnv } from "../../lib/env.ts";
import { errorMessage, log } from "../../lib/log.ts";
import { ingestInbound } from "../agent/inbox.ts";
import { agentRunner } from "../agent/process.ts";
import { jsonResponse } from "../api/handlers.ts";
import type { AppDb } from "../db/client.ts";
import { challengeResponse, extractInbound, inboundSchema, verifySignature } from "./inbound.ts";

/**
 * Webhook de Meta para el agente del personal (BG-D62). Servidor a servidor: la firma es la
 * defensa, no hay `isAllowedOrigin`. Todo evento firmado y bien formado recibe 200, aunque el
 * agente falle, para que Meta no reintente lo que ya se ingresó.
 */

export type AgentRunner = (
  db: AppDb,
  phoneId: string,
  deps: WebhookDeps,
  now: Date,
) => Promise<{ answered: number; failed: number }>;

export type WebhookSecrets = { appSecret: string; verifyToken: string };
export type WebhookDeps = {
  secrets?: WebhookSecrets;
  phoneNumberId?: string;
  runner: AgentRunner;
};

/** Ingresa sin responder; sirve a las pruebas del webhook. En producción corre `agentRunner`. */
export const noopRunner: AgentRunner = async () => ({ answered: 0, failed: 0 });

export function defaultWebhookDeps(): WebhookDeps {
  return { runner: agentRunner };
}

const NO_STORE = { "cache-control": "no-store" };

function secretsOf(deps: Pick<WebhookDeps, "secrets">): WebhookSecrets | null {
  if (deps.secrets) return deps.secrets;
  try {
    return getWhatsAppInboundEnv();
  } catch (error) {
    if (error instanceof EnvError) return null;
    throw error;
  }
}

function phoneNumberIdOf(deps: WebhookDeps): string | undefined {
  if (deps.phoneNumberId !== undefined) return deps.phoneNumberId;
  try {
    const env = getWhatsAppSendEnv();
    return env.enabled ? env.phoneNumberId : undefined;
  } catch (error) {
    if (error instanceof EnvError) return undefined;
    throw error;
  }
}

const notConfigured = () => jsonResponse(503, { ok: false, code: "not_configured" }, NO_STORE);

/** `GET`: reto de suscripción de Meta. */
export function handleWebhookVerify(
  request: Request,
  deps: Pick<WebhookDeps, "secrets">,
): Response {
  if (request.method !== "GET") {
    return jsonResponse(405, { ok: false, code: "method_not_allowed" }, NO_STORE);
  }
  const secrets = secretsOf(deps);
  if (!secrets) return notConfigured();
  return challengeResponse(new URL(request.url), secrets.verifyToken);
}

type Tally = { received: number; duplicates: number; ignored: number; answered: number };

async function runFor(db: AppDb, phoneIds: Set<string>, deps: WebhookDeps, now: Date) {
  let answered = 0;
  for (const phoneId of phoneIds) {
    try {
      answered += (await deps.runner(db, phoneId, deps, now)).answered;
    } catch (error) {
      const code = (error as { code?: unknown }).code;
      log.error("agent.runner_failed", {
        code: typeof code === "string" ? code : "runner_error",
        message: errorMessage(error),
      });
    }
  }
  return answered;
}

/** `POST`: método → cuerpo crudo → secretos → firma → JSON → forma → ingreso → runner → 200. */
export async function handleWebhookEvent(
  request: Request,
  db: AppDb,
  now: Date,
  deps: WebhookDeps,
): Promise<Response> {
  if (request.method !== "POST") {
    return jsonResponse(405, { ok: false, code: "method_not_allowed" }, NO_STORE);
  }
  const rawBody = await request.text();
  const secrets = secretsOf(deps);
  if (!secrets) return notConfigured();
  if (!verifySignature(rawBody, request.headers.get("x-hub-signature-256"), secrets.appSecret)) {
    log.warn("agent.bad_signature");
    return jsonResponse(401, { ok: false, code: "unauthorized" }, NO_STORE);
  }
  let json: unknown;
  try {
    json = JSON.parse(rawBody);
  } catch {
    return jsonResponse(400, { ok: false, code: "bad_json" }, NO_STORE);
  }
  const parsed = inboundSchema.safeParse(json);
  if (!parsed.success) return jsonResponse(200, { ok: true, ignored: true }, NO_STORE);
  const extracted = extractInbound(parsed.data, phoneNumberIdOf(deps));
  const tally: Tally = {
    received: 0,
    duplicates: 0,
    ignored: extracted.ignored + extracted.nonText,
    answered: 0,
  };
  const phoneIds = new Set<string>();
  for (const text of extracted.texts) {
    const result = await ingestInbound(db, text, now);
    if (result.kind === "stored") {
      tally.received += 1;
      phoneIds.add(result.identity.phoneId);
    } else if (result.kind === "duplicate") tally.duplicates += 1;
    else tally.ignored += 1;
  }
  tally.answered = await runFor(db, phoneIds, deps, now);
  return jsonResponse(200, { ok: true, ...tally }, NO_STORE);
}
