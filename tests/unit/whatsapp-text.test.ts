import { afterEach, describe, expect, it, vi } from "vitest";
import { postText, splitForWhatsApp } from "../../src/server/whatsapp/text.ts";

function enable() {
  vi.stubEnv("WHATSAPP_ENABLED", "true");
  vi.stubEnv("WHATSAPP_ACCESS_TOKEN", "token-de-prueba");
  vi.stubEnv("WHATSAPP_PHONE_NUMBER_ID", "111222333");
  vi.stubEnv("WHATSAPP_GRAPH_VERSION", "v23.0");
}

describe("texto saliente por la Cloud API", () => {
  afterEach(() => vi.unstubAllEnvs());

  it("manda un mensaje de texto al número sin + y devuelve el wamid", async () => {
    enable();
    const fetchImpl = vi.fn(
      async () =>
        new Response(JSON.stringify({ messages: [{ id: "wamid.OUT" }] }), { status: 200 }),
    );
    const id = await postText("+56912345678", "Hola", fetchImpl as unknown as typeof fetch);
    expect(id).toBe("wamid.OUT");
    const [url, init] = fetchImpl.mock.calls[0] as unknown as [string, RequestInit];
    expect(url).toBe("https://graph.facebook.com/v23.0/111222333/messages");
    expect(new Headers(init.headers).get("authorization")).toBe("Bearer token-de-prueba");
    expect(JSON.parse(String(init.body))).toEqual({
      messaging_product: "whatsapp",
      recipient_type: "individual",
      to: "56912345678",
      type: "text",
      text: { preview_url: false, body: "Hola" },
    });
  });

  it("deshabilitado no llama a la red", async () => {
    vi.stubEnv("WHATSAPP_ENABLED", "false");
    const fetchImpl = vi.fn();
    await expect(
      postText("+56912345678", "Hola", fetchImpl as unknown as typeof fetch),
    ).rejects.toThrow("whatsapp_disabled");
    expect(fetchImpl).not.toHaveBeenCalled();
  });

  it("un error de Meta se reporta solo con el estado, nunca con el cuerpo", async () => {
    enable();
    const fetchImpl = vi.fn(
      async () =>
        new Response(JSON.stringify({ error: { message: "secreto-del-cuerpo" } }), { status: 500 }),
    );
    const error = await postText(
      "+56912345678",
      "Hola",
      fetchImpl as unknown as typeof fetch,
    ).catch((e: unknown) => e as Error);
    expect(error).toBeInstanceOf(Error);
    expect((error as Error).message).toBe("whatsapp_http_500");
    expect((error as Error).message).not.toContain("secreto-del-cuerpo");
    const noId = vi.fn(async () => new Response(JSON.stringify({ messages: [] }), { status: 200 }));
    await expect(postText("+56912345678", "Hola", noId as unknown as typeof fetch)).rejects.toThrow(
      "whatsapp_no_message_id",
    );
  });
});

describe("corte de textos largos", () => {
  it("devuelve el cuerpo tal cual si cabe y nada si está vacío", () => {
    expect(splitForWhatsApp("Hola")).toEqual(["Hola"]);
    expect(splitForWhatsApp("   ")).toEqual([]);
    expect(splitForWhatsApp("")).toEqual([]);
  });

  it("corta por párrafo respetando el máximo", () => {
    const a = "a".repeat(30);
    const b = "b".repeat(30);
    const c = "c".repeat(30);
    const chunks = splitForWhatsApp(`${a}\n\n${b}\n\n${c}`, 65);
    expect(chunks).toEqual([`${a}\n\n${b}`, c]);
    for (const chunk of chunks) expect(chunk.length).toBeLessThanOrEqual(65);
  });

  it("un párrafo más largo que el máximo se parte por frase sin perder texto", () => {
    const paragraph = "Primera frase. Segunda frase algo más larga. Tercera frase final.";
    const chunks = splitForWhatsApp(paragraph, 30);
    expect(chunks.length).toBeGreaterThan(1);
    for (const chunk of chunks) expect(chunk.length).toBeLessThanOrEqual(30);
    expect(chunks.join(" ").replace(/\s+/g, " ")).toBe(paragraph);
  });
});
