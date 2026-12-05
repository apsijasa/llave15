import { DateTime } from "luxon";
import { localToday, TIMEZONE } from "../../lib/time.ts";
import type { AppDb } from "../db/client.ts";
import type { AiProvider } from "../library/ai-provider.ts";
import { profileForBranch } from "../shops/profile.ts";
import type { AgentIdentity } from "./auth-phone.ts";
import { userTextForCode } from "./errors.ts";
import { conversationWindow } from "./inbox.ts";
import type { AgentModel, ChatItem, ToolCall } from "./openai-client.ts";
import { buildSystemPrompt, roleLabelFor } from "./policy.ts";
import { type StepLog, stepForLog } from "./redact.ts";
import { AGENT_MAX_TOOL_ROUNDS, AGENT_TURN_BUDGET_MS } from "./rules.ts";
import type { ToolDef } from "./tool-schema.ts";
import { READ_TOOLS, runReadTool } from "./tools-read.ts";
import type { ToolRun } from "./tools-read.ts";

/** Bucle de herramientas sobre el modelo; nunca dentro de una transacción. */

export type TurnDeps = { model: AgentModel; library: AiProvider };
export type TurnInbound = { id: string; body: string; createdAt: Date };
export type TurnResult = {
  reply: string;
  tokensIn: number;
  tokensOut: number;
  steps: StepLog[];
  finish: string;
  ms: number;
};
export type TurnOptions = {
  hasPending?: boolean;
  /** Gancho de W-04: una herramienta que no es de lectura. `null` deja `tool_not_found`. */
  onOtherTool?: (call: ToolCall) => Promise<ToolRun | null>;
  extraTools?: readonly ToolDef<unknown>[];
};

async function systemPrompt(
  db: AppDb,
  identity: AgentIdentity,
  now: Date,
  options: TurnOptions,
): Promise<string> {
  const profile = await profileForBranch(db, identity.user.branchId);
  return buildSystemPrompt({
    shopName: profile?.name ?? "",
    userName: identity.user.name,
    roleLabel: roleLabelFor(identity.user.role),
    today: localToday(now),
    localTime: DateTime.fromJSDate(now).setZone(TIMEZONE).toFormat("HH:mm"),
    hasPending: options.hasPending ?? false,
    writesEnabled: (options.extraTools?.length ?? 0) > 0,
  });
}

async function initialItems(
  db: AppDb,
  identity: AgentIdentity,
  inbound: TurnInbound,
  now: Date,
  options: TurnOptions,
): Promise<ChatItem[]> {
  const [system, window] = await Promise.all([
    systemPrompt(db, identity, now, options),
    conversationWindow(db, identity.phoneId, now),
  ]);
  return [
    { role: "system", content: system },
    ...window
      .filter((message) => message.createdAt.getTime() < inbound.createdAt.getTime())
      .map(
        (message): ChatItem => ({
          role: message.direction === "in" ? "user" : "assistant",
          content: message.body,
        }),
      ),
    { role: "user", content: inbound.body },
  ];
}

async function dispatch(
  db: AppDb,
  identity: AgentIdentity,
  call: ToolCall,
  now: Date,
  deps: TurnDeps,
  options: TurnOptions,
): Promise<ToolRun> {
  if (READ_TOOLS.some((tool) => tool.name === call.name)) {
    return runReadTool(db, identity.user, call, now, { library: deps.library });
  }
  const other = options.onOtherTool ? await options.onOtherTool(call) : null;
  return (
    other ?? {
      output: JSON.stringify({ error: "tool_not_found" }),
      ok: false,
      code: "tool_not_found",
    }
  );
}

/**
 * Un turno: `[system, …ventana, user]`, hasta `AGENT_MAX_TOOL_ROUNDS` llamadas al modelo dentro de
 * `AGENT_TURN_BUDGET_MS`. Es el único lugar que lee el reloj real (`Date.now()`), y solo para medir
 * el presupuesto: la lógica del dominio sigue recibiendo `now`.
 */
export async function runAgentTurn(
  db: AppDb,
  identity: AgentIdentity,
  inbound: TurnInbound,
  deps: TurnDeps,
  now: Date,
  options: TurnOptions = {},
): Promise<TurnResult> {
  const started = Date.now();
  const deadline = started + AGENT_TURN_BUDGET_MS;
  const items = await initialItems(db, identity, inbound, now, options);
  const tools = [...READ_TOOLS, ...(options.extraTools ?? [])];
  const totals = { tokensIn: 0, tokensOut: 0 };
  const steps: StepLog[] = [];
  const done = (reply: string, finish: string): TurnResult => ({
    reply,
    ...totals,
    steps,
    finish,
    ms: Date.now() - started,
  });
  for (let round = 0; round < AGENT_MAX_TOOL_ROUNDS; round++) {
    const remaining = deadline - Date.now();
    if (remaining <= 0) break;
    const signal = AbortSignal.timeout(Math.max(1000, remaining));
    const step = await deps.model.step(items, tools, signal);
    totals.tokensIn += step.tokensIn;
    totals.tokensOut += step.tokensOut;
    if (step.finish === "stop") return done(step.text, "stop");
    if (step.finish === "length") {
      return done(`${step.text}\n\n${userTextForCode("length")}`.trim(), "length");
    }
    if (step.finish !== "tool_calls" || step.toolCalls.length === 0) {
      return done(step.text || userTextForCode("bad_shape"), step.finish);
    }
    for (const call of step.toolCalls) {
      const toolStarted = Date.now();
      const run = await dispatch(db, identity, call, now, deps, options);
      steps.push(
        stepForLog({
          tool: call.name,
          args: parseOrRaw(call.arguments),
          ms: Date.now() - toolStarted,
          ok: run.ok,
          ...(run.code ? { code: run.code } : {}),
        }),
      );
      items.push(
        { type: "function_call", callId: call.callId, name: call.name, arguments: call.arguments },
        { type: "function_call_output", callId: call.callId, output: run.output },
      );
    }
  }
  return done(userTextForCode("budget"), "budget");
}

function parseOrRaw(raw: string): unknown {
  try {
    return JSON.parse(raw);
  } catch {
    return raw;
  }
}
