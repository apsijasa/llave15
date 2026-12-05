import { errorMessage, log } from "../../lib/log.ts";
import { type AgentDeps, agentDepsFromEnv } from "../agent/process.ts";
import { sweepAgent } from "../agent/sweeper.ts";
import type { AppDb } from "../db/client.ts";
import { jsonResponse } from "./handlers.ts";
import { taskGuard } from "./task-handlers.ts";

/** `POST /api/tareas/agente`: barredora del agente de WhatsApp (BG-D59), con el mismo guardia que las demás tareas. */
export async function handleAgentTask(
  request: Request,
  db: AppDb,
  now: Date,
  deps: { secret?: string; agent?: AgentDeps } = {},
): Promise<Response> {
  const rejected = taskGuard(request, "agent", deps.secret);
  if (rejected) return rejected;
  try {
    const totals = await sweepAgent(db, now, deps.agent ?? agentDepsFromEnv());
    return jsonResponse(200, { ok: true, ...totals });
  } catch (error) {
    log.error("tasks.agent_failed", { message: errorMessage(error) });
    return jsonResponse(500, { ok: false, error: "internal_error" });
  }
}
