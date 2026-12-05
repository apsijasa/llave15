import { createHmac, timingSafeEqual } from "node:crypto";
import { z } from "zod";
import { normalizePhone } from "../api/handlers.ts";

/** Funciones puras del webhook de Meta: firma, reto de verificación y extracción de textos. */

const SIGNATURE_PREFIX = "sha256=";

/** `X-Hub-Signature-256` = `sha256=` + HMAC-SHA256 hex del cuerpo crudo con el App Secret. */
export function verifySignature(
  rawBody: string,
  header: string | null,
  appSecret: string,
): boolean {
  if (!header || !header.startsWith(SIGNATURE_PREFIX)) return false;
  const supplied = header.slice(SIGNATURE_PREFIX.length);
  if (!/^[0-9a-f]+$/i.test(supplied)) return false;
  const expected = createHmac("sha256", appSecret).update(rawBody, "utf8").digest("hex");
  const a = Buffer.from(supplied, "hex");
  const b = Buffer.from(expected, "hex");
  return a.length === b.length && timingSafeEqual(a, b);
}

/** Reto de suscripción: 200 con `hub.challenge` solo si el modo y el token coinciden; si no, 403. */
export function challengeResponse(url: URL, verifyToken: string): Response {
  const mode = url.searchParams.get("hub.mode");
  const token = url.searchParams.get("hub.verify_token");
  const challenge = url.searchParams.get("hub.challenge");
  const headers = { "cache-control": "no-store", "content-type": "text/plain; charset=utf-8" };
  if (mode !== "subscribe" || token === null || challenge === null) {
    return new Response("", { status: 403, headers });
  }
  const a = Buffer.from(token);
  const b = Buffer.from(verifyToken);
  if (a.length !== b.length || !timingSafeEqual(a, b)) {
    return new Response("", { status: 403, headers });
  }
  return new Response(challenge, { status: 200, headers });
}

const messageSchema = z
  .object({
    from: z.string(),
    id: z.string(),
    timestamp: z.string(),
    type: z.string(),
    text: z.object({ body: z.string() }).loose().optional(),
  })
  .loose();
const valueSchema = z
  .object({
    messaging_product: z.string().optional(),
    metadata: z.object({ phone_number_id: z.string() }).loose(),
    messages: z.array(messageSchema).optional(),
    statuses: z.array(z.object({}).loose()).optional(),
  })
  .loose();
export const inboundSchema = z
  .object({
    object: z.literal("whatsapp_business_account"),
    entry: z.array(
      z
        .object({
          changes: z.array(z.object({ field: z.string().optional(), value: valueSchema }).loose()),
        })
        .loose(),
    ),
  })
  .loose();
export type InboundPayload = z.infer<typeof inboundSchema>;

export type InboundText = {
  wamid: string;
  fromE164: string;
  body: string;
  metaTimestamp: Date;
  phoneNumberId: string;
};
export type ExtractedInbound = { texts: InboundText[]; nonText: number; ignored: number };

/**
 * Saca los mensajes de texto dirigidos a nuestro número. Con `phoneNumberId` indefinido se aceptan
 * todos; `statuses` (entregado, leído) se ignoran sin contar.
 */
export function extractInbound(
  payload: InboundPayload,
  phoneNumberId: string | undefined,
): ExtractedInbound {
  const result: ExtractedInbound = { texts: [], nonText: 0, ignored: 0 };
  for (const entry of payload.entry) {
    for (const change of entry.changes) {
      const value = change.value;
      const messages = value.messages ?? [];
      if (phoneNumberId !== undefined && value.metadata.phone_number_id !== phoneNumberId) {
        result.ignored += messages.length;
        continue;
      }
      for (const message of messages) collect(message, value.metadata.phone_number_id, result);
    }
  }
  return result;
}

function collect(
  message: z.infer<typeof messageSchema>,
  phoneNumberId: string,
  result: ExtractedInbound,
): void {
  if (message.type !== "text" || !message.text) {
    result.nonText += 1;
    return;
  }
  const fromE164 = normalizePhone(`+${message.from.replace(/\D/g, "")}`);
  const seconds = Number(message.timestamp);
  if (fromE164 === null || !Number.isFinite(seconds)) {
    result.ignored += 1;
    return;
  }
  result.texts.push({
    wamid: message.id,
    fromE164,
    body: message.text.body,
    metaTimestamp: new Date(seconds * 1000),
    phoneNumberId,
  });
}
