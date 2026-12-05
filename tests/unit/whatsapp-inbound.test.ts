import { createHmac } from "node:crypto";
import { describe, expect, it } from "vitest";
import {
  challengeResponse,
  extractInbound,
  inboundSchema,
  verifySignature,
} from "../../src/server/whatsapp/inbound.ts";

const SECRET = "app-secret-de-prueba-0123456789";
const sign = (body: string, secret = SECRET) =>
  `sha256=${createHmac("sha256", secret).update(body, "utf8").digest("hex")}`;

function event(messages: unknown[], phoneNumberId = "111222333", statuses?: unknown[]) {
  return {
    object: "whatsapp_business_account",
    entry: [
      {
        id: "WABA",
        changes: [
          {
            field: "messages",
            value: {
              messaging_product: "whatsapp",
              metadata: { display_phone_number: "56222222222", phone_number_id: phoneNumberId },
              contacts: [{ profile: { name: "Andrés" }, wa_id: "56912345678" }],
              ...(messages.length > 0 ? { messages } : {}),
              ...(statuses ? { statuses } : {}),
            },
          },
        ],
      },
    ],
  };
}
const text = (body: string, id = "wamid.ABC", from = "56912345678") => ({
  from,
  id,
  timestamp: "1764800000",
  type: "text",
  text: { body },
});

describe("firma del webhook de Meta", () => {
  const body = JSON.stringify(event([text("hola")]));

  it("acepta la firma correcta sobre el cuerpo crudo", () => {
    expect(verifySignature(body, sign(body), SECRET)).toBe(true);
  });

  it("rechaza otro secreto, sin cabecera, otro prefijo, un hex más corto o basura", () => {
    expect(verifySignature(body, sign(body, "otro-secreto-0123456789abcd"), SECRET)).toBe(false);
    expect(verifySignature(body, null, SECRET)).toBe(false);
    expect(verifySignature(body, sign(body).replace("sha256=", "sha1="), SECRET)).toBe(false);
    expect(verifySignature(body, sign(body).slice(0, -2), SECRET)).toBe(false);
    expect(verifySignature(body, "sha256=zz", SECRET)).toBe(false);
    expect(verifySignature(`${body} `, sign(body), SECRET)).toBe(false);
  });
});

describe("reto de verificación", () => {
  const token = "token-de-verificacion-0123456789";
  const url = (params: Record<string, string>) =>
    new URL(`https://llave15.cl/api/whatsapp/webhook?${new URLSearchParams(params)}`);

  it("responde el reto en texto plano cuando el modo y el token coinciden", async () => {
    const response = challengeResponse(
      url({ "hub.mode": "subscribe", "hub.verify_token": token, "hub.challenge": "12345" }),
      token,
    );
    expect(response.status).toBe(200);
    expect(response.headers.get("content-type")).toContain("text/plain");
    expect(response.headers.get("cache-control")).toBe("no-store");
    expect(await response.text()).toBe("12345");
  });

  it("responde 403 con otro token, otro modo o sin reto", () => {
    expect(
      challengeResponse(
        url({ "hub.mode": "subscribe", "hub.verify_token": "otro", "hub.challenge": "1" }),
        token,
      ).status,
    ).toBe(403);
    expect(
      challengeResponse(
        url({ "hub.mode": "unsubscribe", "hub.verify_token": token, "hub.challenge": "1" }),
        token,
      ).status,
    ).toBe(403);
    expect(
      challengeResponse(url({ "hub.mode": "subscribe", "hub.verify_token": token }), token).status,
    ).toBe(403);
  });
});

describe("extracción de mensajes", () => {
  it("saca el texto con el teléfono normalizado y la fecha desde segundos", () => {
    const payload = inboundSchema.parse(event([text("hola")]));
    const result = extractInbound(payload, "111222333");
    expect(result).toEqual({
      texts: [
        {
          wamid: "wamid.ABC",
          fromE164: "+56912345678",
          body: "hola",
          metaTimestamp: new Date(1764800000 * 1000),
          phoneNumberId: "111222333",
        },
      ],
      nonText: 0,
      ignored: 0,
    });
  });

  it("ignora statuses, cuenta los no-texto y lo que va a otro número o a un teléfono inválido", () => {
    const onlyStatuses = inboundSchema.parse(
      event([], "111222333", [
        { id: "wamid.X", status: "delivered", timestamp: "1", recipient_id: "1" },
      ]),
    );
    expect(extractInbound(onlyStatuses, "111222333")).toEqual({
      texts: [],
      nonText: 0,
      ignored: 0,
    });

    const image = inboundSchema.parse(
      event([
        {
          from: "56912345678",
          id: "wamid.IMG",
          timestamp: "1764800000",
          type: "image",
          image: { id: "x" },
        },
      ]),
    );
    expect(extractInbound(image, "111222333")).toMatchObject({ texts: [], nonText: 1 });

    const other = inboundSchema.parse(event([text("hola")], "999"));
    expect(extractInbound(other, "111222333")).toEqual({ texts: [], nonText: 0, ignored: 1 });
    expect(extractInbound(other, undefined).texts).toHaveLength(1);

    const foreign = inboundSchema.parse(event([text("hi", "wamid.US", "15551234567")]));
    expect(extractInbound(foreign, "111222333")).toMatchObject({ texts: [], ignored: 1 });
  });

  it("rechaza eventos de otra forma", () => {
    expect(inboundSchema.safeParse({ object: "page", entry: [] }).success).toBe(false);
    expect(inboundSchema.safeParse({ object: "whatsapp_business_account" }).success).toBe(false);
  });
});
