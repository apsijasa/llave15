import type { SessionUser } from "../auth/admin-auth.ts";
import type { AppDb } from "../db/client.ts";
import { noneProvider } from "../library/ai-provider.ts";
import type { ToolDef } from "./tool-schema.ts";
import type { ToolContext, WriteTool } from "./tool-types.ts";
import { BOOKING_WRITE_TOOLS, bookingIdByCode } from "./tools-write-bookings.ts";
import { ORDER_WRITE_TOOLS } from "./tools-write-orders.ts";
import { RECEPTION_WRITE_TOOLS } from "./tools-write-reception.ts";

export { bookingIdByCode };

/** Las siete escrituras de la etapa 1 (BG-D59), en el orden en que las ve el modelo. */
export const WRITE_TOOLS: readonly WriteTool<unknown, unknown>[] = [
  ...ORDER_WRITE_TOOLS,
  ...BOOKING_WRITE_TOOLS,
  ...RECEPTION_WRITE_TOOLS,
];
export const WRITE_TOOL_DEFS: readonly ToolDef<unknown>[] = WRITE_TOOLS;

/** Lo que se guarda en `agent_pending_actions`: la herramienta, sus datos ya resueltos y el resumen. */
export type WriteProposal = { tool: string; args: unknown; summary: string };
export type DescribeResult =
  | { ok: true; proposal: WriteProposal }
  | { ok: false; code: string; detail?: string };
export type ExecuteResult = { ok: true; text: string } | { ok: false; code: string };

export function isWriteTool(name: string): boolean {
  return WRITE_TOOLS.some((tool) => tool.name === name);
}

function contextFor(db: AppDb, actor: SessionUser, now: Date): ToolContext {
  return { db, actor, now, deps: { library: noneProvider } };
}

/** Valida sin escribir y arma el resumen; `{ ok: false }` vuelve al modelo como `{ error }`. */
export async function describeWriteAction(
  db: AppDb,
  actor: SessionUser,
  name: string,
  rawArgs: string,
  now: Date,
): Promise<DescribeResult> {
  const tool = WRITE_TOOLS.find((candidate) => candidate.name === name);
  if (!tool) return { ok: false, code: "tool_not_found" };
  let raw: unknown;
  try {
    raw = JSON.parse(rawArgs === "" ? "{}" : rawArgs);
  } catch {
    return { ok: false, code: "validation_error", detail: "Argumentos ilegibles." };
  }
  const parsed = tool.input.safeParse(raw);
  if (!parsed.success) {
    const issue = parsed.error.issues[0];
    return {
      ok: false,
      code: "validation_error",
      detail: issue ? `${issue.path.join(".")}: ${issue.message}` : undefined,
    };
  }
  const described = await tool.describe(contextFor(db, actor, now), parsed.data);
  if (!described.ok) return described;
  return { ok: true, proposal: { tool: name, args: described.stored, summary: described.summary } };
}

/** Aplica una propuesta confirmada llamando a la función del dominio con el actor real. */
export async function executeWriteAction(
  db: AppDb,
  actor: SessionUser,
  proposal: WriteProposal,
  now: Date,
): Promise<ExecuteResult> {
  const tool = WRITE_TOOLS.find((candidate) => candidate.name === proposal.tool);
  if (!tool) return { ok: false, code: "tool_not_found" };
  const stored = tool.stored.safeParse(proposal.args);
  if (!stored.success) return { ok: false, code: "validation_error" };
  return tool.execute(contextFor(db, actor, now), stored.data);
}
