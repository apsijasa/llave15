import type { z } from "zod";
import type { SessionUser } from "../auth/admin-auth.ts";
import { can } from "../auth/permissions.ts";
import type { AppDb } from "../db/client.ts";
import type { AiProvider } from "../library/ai-provider.ts";
import type { ToolCall } from "./openai-client.ts";
import { omitCostKeys, truncateJson, wrapTextFields } from "./redact.ts";
import type { ReadTool, ToolContext } from "./tool-types.ts";
import { ORDER_TOOLS, orderIdByNumber } from "./tools-read-orders.ts";
import { SHOP_TOOLS } from "./tools-read-shop.ts";

export { orderIdByNumber };
export type { ReadTool, ToolContext };

/** Todas las herramientas de solo lectura, en el orden en que las ve el modelo. */
export const READ_TOOLS: readonly ReadTool<unknown>[] = [...ORDER_TOOLS, ...SHOP_TOOLS];

export type ToolRun = { output: string; ok: boolean; code?: string };

function issuesOf(error: z.ZodError): string[] {
  return error.issues.slice(0, 5).map((issue) => `${issue.path.join(".")}: ${issue.message}`);
}

function parseArguments(raw: string): unknown {
  try {
    return JSON.parse(raw === "" ? "{}" : raw);
  } catch {
    return undefined;
  }
}

function errorOf(result: unknown): string | undefined {
  if (result !== null && typeof result === "object" && "error" in result) {
    const code = (result as { error: unknown }).error;
    return typeof code === "string" ? code : "internal_error";
  }
  return undefined;
}

/** Prepara un resultado para el modelo: sin costos si no corresponde, texto ajeno envuelto, acotado. */
export function presentResult(actor: SessionUser, result: unknown): string {
  const visible = can(actor.role, "costs.view") ? result : omitCostKeys(result);
  return truncateJson(wrapTextFields(visible));
}

/**
 * Ejecuta una herramienta de lectura pedida por el modelo. Herramienta desconocida o argumentos
 * inválidos vuelven al modelo como `{ error }` sin ejecutar nada.
 */
export async function runReadTool(
  db: AppDb,
  actor: SessionUser,
  call: ToolCall,
  now: Date,
  deps: { library: AiProvider },
): Promise<ToolRun> {
  const tool = READ_TOOLS.find((candidate) => candidate.name === call.name);
  if (!tool) {
    return {
      output: JSON.stringify({ error: "tool_not_found" }),
      ok: false,
      code: "tool_not_found",
    };
  }
  const raw = parseArguments(call.arguments);
  const parsed = tool.input.safeParse(raw);
  if (!parsed.success) {
    return {
      output: JSON.stringify({ error: "validation_error", detalle: issuesOf(parsed.error) }),
      ok: false,
      code: "validation_error",
    };
  }
  const ctx: ToolContext = { db, actor, now, deps };
  const result = await tool.run(ctx, parsed.data);
  const code = errorOf(result);
  return { output: presentResult(actor, result), ok: code === undefined, code };
}
