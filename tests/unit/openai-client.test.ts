import { describe, expect, it, vi } from "vitest";
import { z } from "zod";
import {
  agentModelFromEnv,
  createOpenAiModel,
  noneModel,
  OPENAI_URL,
} from "../../src/server/agent/openai-client.ts";
import type { ChatItem } from "../../src/server/agent/openai-client.ts";
import { str, strictObject } from "../../src/server/agent/tool-schema.ts";
import type { ToolDef } from "../../src/server/agent/tool-schema.ts";
import { AiProviderError } from "../../src/server/library/ai-provider.ts";

const KEY = "sk-secreta-0123456789abcdefghij";
const ENV = { provider: "openai" as const, openaiApiKey: KEY, model: "gpt-5-mini" };
const TOOLS: ToolDef<unknown>[] = [
  {
    name: "buscar",
    description: "Busca",
    kind: "read",
    parameters: strictObject({ q: str("Texto") }),
    input: z.object({ q: z.string() }),
  },
];
const ITEMS: ChatItem[] = [
  { role: "system", content: "Política" },
  { role: "user", content: "hola" },
  { role: "assistant", content: "¿En qué te ayudo?" },
  { type: "function_call", callId: "call_1", name: "buscar", arguments: '{"q":"ana"}' },
  { type: "function_call_output", callId: "call_1", output: '{"customers":[]}' },
  { role: "user", content: "busca a Juan" },
];

function reply(body: unknown, status = 200) {
  return vi.fn(async () =>
    typeof body === "string"
      ? new Response(body, { status })
      : new Response(JSON.stringify(body), { status }),
  );
}
const signal = () => new AbortController().signal;

describe("cliente de la Responses API", () => {
  it("arma la petición con instructions, input sin system, herramientas estrictas y store:false", async () => {
    const fetchImpl = reply({
      status: "completed",
      output: [
        { type: "message", role: "assistant", content: [{ type: "output_text", text: "Listo" }] },
      ],
      usage: { input_tokens: 12, output_tokens: 3 },
    });
    const model = createOpenAiModel(ENV, fetchImpl as unknown as typeof fetch);
    const step = await model.step(ITEMS, TOOLS, signal());
    expect(fetchImpl).toHaveBeenCalledTimes(1);
    const [url, init] = fetchImpl.mock.calls[0] as unknown as [string, RequestInit];
    expect(url).toBe(OPENAI_URL);
    expect(new Headers(init.headers).get("authorization")).toBe(`Bearer ${KEY}`);
    const body = JSON.parse(String(init.body));
    expect(body).toMatchObject({
      model: "gpt-5-mini",
      instructions: "Política",
      tool_choice: "auto",
      parallel_tool_calls: false,
      max_output_tokens: 1200,
      store: false,
    });
    expect(body.input).toEqual([
      { role: "user", content: "hola" },
      { role: "assistant", content: "¿En qué te ayudo?" },
      { type: "function_call", call_id: "call_1", name: "buscar", arguments: '{"q":"ana"}' },
      { type: "function_call_output", call_id: "call_1", output: '{"customers":[]}' },
      { role: "user", content: "busca a Juan" },
    ]);
    expect(body.tools).toEqual([
      {
        type: "function",
        name: "buscar",
        description: "Busca",
        parameters: TOOLS[0]?.parameters,
        strict: true,
      },
    ]);
    expect(step).toEqual({
      text: "Listo",
      toolCalls: [],
      finish: "stop",
      tokensIn: 12,
      tokensOut: 3,
    });
  });

  it("parsea function_call, ignora items desconocidos y suma los tokens", async () => {
    const fetchImpl = reply({
      status: "completed",
      output: [
        { type: "reasoning", summary: [] },
        { type: "function_call", call_id: "call_9", name: "buscar", arguments: '{"q":"juan"}' },
      ],
      usage: { input_tokens: 40, output_tokens: 9 },
    });
    const model = createOpenAiModel(ENV, fetchImpl as unknown as typeof fetch);
    const step = await model.step(ITEMS, TOOLS, signal());
    expect(step.finish).toBe("tool_calls");
    expect(step.toolCalls).toEqual([
      { callId: "call_9", name: "buscar", arguments: '{"q":"juan"}' },
    ]);
    expect(step.text).toBe("");
    expect(step.tokensIn).toBe(40);
    expect(step.tokensOut).toBe(9);
  });

  it("una respuesta incompleta por tokens termina en length", async () => {
    const fetchImpl = reply({
      status: "incomplete",
      incomplete_details: { reason: "max_output_tokens" },
      output: [{ type: "message", content: [{ type: "output_text", text: "Parte" }] }],
    });
    const model = createOpenAiModel(ENV, fetchImpl as unknown as typeof fetch);
    const step = await model.step(ITEMS, TOOLS, signal());
    expect(step).toMatchObject({ finish: "length", text: "Parte", tokensIn: 0, tokensOut: 0 });
  });

  it("traduce los fallos a AiProviderError sin exponer la clave", async () => {
    const cases: Array<[ReturnType<typeof reply>, string]> = [
      [reply({ error: { message: "rate" } }, 429), "http_429"],
      [reply({ error: { message: "boom" } }, 500), "http_5xx"],
      [reply({ error: { message: "bad" } }, 400), "http_4xx"],
      [reply("no soy json"), "bad_json"],
      [reply({ status: "completed" }), "bad_shape"],
    ];
    for (const [fetchImpl, code] of cases) {
      const model = createOpenAiModel(ENV, fetchImpl as unknown as typeof fetch);
      const error = await model.step(ITEMS, TOOLS, signal()).catch((e: unknown) => e);
      expect(error).toBeInstanceOf(AiProviderError);
      expect((error as AiProviderError).code).toBe(code);
      expect((error as Error).message).not.toContain(KEY);
    }
    const network = vi.fn(async () => {
      throw new TypeError("fetch failed");
    });
    const model = createOpenAiModel(ENV, network as unknown as typeof fetch);
    await expect(model.step(ITEMS, TOOLS, signal())).rejects.toMatchObject({ code: "network" });
    const aborted = vi.fn(async () => {
      throw Object.assign(new Error("aborted"), { name: "AbortError" });
    });
    const slow = createOpenAiModel(ENV, aborted as unknown as typeof fetch);
    await expect(slow.step(ITEMS, TOOLS, signal())).rejects.toMatchObject({ code: "timeout" });
  });

  it("sin proveedor, noneModel falla con not_configured y agentModelFromEnv lo elige", async () => {
    await expect(noneModel.step(ITEMS, TOOLS, signal())).rejects.toMatchObject({
      code: "not_configured",
    });
    expect(
      agentModelFromEnv({ provider: "none", openaiApiKey: undefined, model: "gpt-5-mini" }),
    ).toBe(noneModel);
    expect(agentModelFromEnv(ENV, reply({}) as unknown as typeof fetch).name).toBe("openai");
    expect(() => createOpenAiModel({ ...ENV, openaiApiKey: undefined })).toThrow(AiProviderError);
  });
});
