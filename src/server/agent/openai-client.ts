import { z } from "zod";
import type { AgentEnv } from "../../lib/env.ts";
import { AiProviderError } from "../library/ai-provider.ts";
import { AGENT_MODEL_TIMEOUT_MS } from "./rules.ts";
import { type ToolDef, toOpenAiTools } from "./tool-schema.ts";

/** Un elemento de la conversación tal como lo recibe el bucle; los `system` van a `instructions`. */
export type ChatItem =
  | { role: "system" | "user" | "assistant"; content: string }
  | { type: "function_call"; callId: string; name: string; arguments: string }
  | { type: "function_call_output"; callId: string; output: string };
export type ToolCall = { callId: string; name: string; arguments: string };
export type ModelStep = {
  text: string;
  toolCalls: ToolCall[];
  finish: "stop" | "tool_calls" | "length" | "other";
  tokensIn: number;
  tokensOut: number;
};
export type AgentModel = {
  name: "none" | "openai";
  model: string;
  step(
    items: ChatItem[],
    tools: readonly ToolDef<unknown>[],
    signal: AbortSignal,
  ): Promise<ModelStep>;
};

export const OPENAI_URL = "https://api.openai.com/v1/responses";
const MAX_OUTPUT_TOKENS = 1200;

const messageItemSchema = z
  .object({
    type: z.literal("message"),
    content: z.array(z.object({ type: z.string(), text: z.string().optional() }).loose()),
  })
  .loose();
const functionCallItemSchema = z
  .object({
    type: z.literal("function_call"),
    call_id: z.string(),
    name: z.string(),
    arguments: z.string(),
  })
  .loose();
const responseSchema = z
  .object({
    status: z.string().optional(),
    incomplete_details: z.object({ reason: z.string().optional() }).loose().nullable().optional(),
    output: z.array(z.object({ type: z.string() }).loose()),
    usage: z
      .object({ input_tokens: z.number().optional(), output_tokens: z.number().optional() })
      .loose()
      .optional(),
  })
  .loose();
type ParsedResponse = z.infer<typeof responseSchema>;

function splitItems(items: ChatItem[]): { instructions: string; input: unknown[] } {
  const instructions: string[] = [];
  const input: unknown[] = [];
  for (const item of items) {
    if ("role" in item) {
      if (item.role === "system") instructions.push(item.content);
      else input.push({ role: item.role, content: item.content });
    } else if (item.type === "function_call") {
      input.push({
        type: "function_call",
        call_id: item.callId,
        name: item.name,
        arguments: item.arguments,
      });
    } else {
      input.push({ type: "function_call_output", call_id: item.callId, output: item.output });
    }
  }
  return { instructions: instructions.join("\n\n"), input };
}

function finishOf(response: ParsedResponse, toolCalls: ToolCall[]): ModelStep["finish"] {
  if (toolCalls.length > 0) return "tool_calls";
  if (response.status === "incomplete")
    return response.incomplete_details?.reason === "max_output_tokens" ? "length" : "other";
  return response.status === "completed" ? "stop" : "other";
}

function toStep(raw: unknown): ModelStep {
  const parsed = responseSchema.safeParse(raw);
  if (!parsed.success) throw new AiProviderError("bad_shape");
  const texts: string[] = [];
  const toolCalls: ToolCall[] = [];
  for (const item of parsed.data.output) {
    if (item.type === "message") {
      const message = messageItemSchema.safeParse(item);
      if (!message.success) throw new AiProviderError("bad_shape");
      for (const block of message.data.content)
        if (block.type === "output_text" && block.text) texts.push(block.text);
    } else if (item.type === "function_call") {
      const call = functionCallItemSchema.safeParse(item);
      if (!call.success) throw new AiProviderError("bad_shape");
      toolCalls.push({
        callId: call.data.call_id,
        name: call.data.name,
        arguments: call.data.arguments,
      });
    }
  }
  return {
    text: texts.join("\n").trim(),
    toolCalls,
    finish: finishOf(parsed.data, toolCalls),
    tokensIn: parsed.data.usage?.input_tokens ?? 0,
    tokensOut: parsed.data.usage?.output_tokens ?? 0,
  };
}

function codeForStatus(status: number): string {
  if (status === 429) return "http_429";
  if (status >= 500) return "http_5xx";
  return "http_4xx";
}

function isAbort(error: unknown): boolean {
  return error instanceof Error && (error.name === "AbortError" || error.name === "TimeoutError");
}

/** Responses API de OpenAI por `fetch`; sin SDK. Los errores nunca llevan la clave ni el cuerpo. */
export function createOpenAiModel(env: AgentEnv, fetchImpl: typeof fetch = fetch): AgentModel {
  if (!env.openaiApiKey) throw new AiProviderError("not_configured");
  const apiKey = env.openaiApiKey;
  return {
    name: "openai",
    model: env.model,
    async step(items, tools, signal) {
      const { instructions, input } = splitItems(items);
      let response: Response;
      try {
        response = await fetchImpl(OPENAI_URL, {
          method: "POST",
          headers: { authorization: `Bearer ${apiKey}`, "content-type": "application/json" },
          body: JSON.stringify({
            model: env.model,
            instructions,
            input,
            tools: toOpenAiTools(tools),
            tool_choice: "auto",
            parallel_tool_calls: false,
            max_output_tokens: MAX_OUTPUT_TOKENS,
            store: false,
          }),
          signal: AbortSignal.any([signal, AbortSignal.timeout(AGENT_MODEL_TIMEOUT_MS)]),
        });
      } catch (error) {
        throw new AiProviderError(isAbort(error) ? "timeout" : "network");
      }
      if (!response.ok) throw new AiProviderError(codeForStatus(response.status));
      let raw: unknown;
      try {
        raw = await response.json();
      } catch {
        throw new AiProviderError("bad_json");
      }
      return toStep(raw);
    },
  };
}

/** Sin proveedor: cualquier turno falla con `not_configured` y el orquestador responde el respaldo. */
export const noneModel: AgentModel = {
  name: "none",
  model: "",
  async step() {
    throw new AiProviderError("not_configured");
  },
};

export function agentModelFromEnv(env: AgentEnv, fetchImpl: typeof fetch = fetch): AgentModel {
  if (env.provider === "openai" && env.openaiApiKey) return createOpenAiModel(env, fetchImpl);
  return noneModel;
}
