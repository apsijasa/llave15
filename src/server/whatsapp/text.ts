import { getWhatsAppSendEnv } from "../../lib/env.ts";
import { WHATSAPP_TEXT_MAX_CHARS } from "../agent/rules.ts";

/** Envía un texto libre y devuelve el `wamid` que asigna Meta. */
export type TextSender = (toE164: string, body: string) => Promise<string>;

const messageIdOf = (payload: unknown): string | undefined =>
  (payload as { messages?: { id?: string }[] } | null)?.messages?.[0]?.id;

/**
 * Mensaje de texto de la Cloud API (fuera de plantillas; solo sirve dentro de la ventana de 24 h
 * que abre el mensaje del personal). Nunca registra el cuerpo de la respuesta de Meta.
 */
export async function postText(
  toE164: string,
  body: string,
  fetchImpl: typeof fetch = fetch,
): Promise<string> {
  const env = getWhatsAppSendEnv();
  if (!env.enabled) throw new Error("whatsapp_disabled");
  const url = `https://graph.facebook.com/${env.graphVersion}/${env.phoneNumberId}/messages`;
  const response = await fetchImpl(url, {
    method: "POST",
    headers: {
      authorization: `Bearer ${env.accessToken}`,
      "content-type": "application/json",
    },
    body: JSON.stringify({
      messaging_product: "whatsapp",
      recipient_type: "individual",
      to: toE164.replace(/^\+/, ""),
      type: "text",
      text: { preview_url: false, body },
    }),
    signal: AbortSignal.timeout(15_000),
  });
  if (!response.ok) throw new Error(`whatsapp_http_${response.status}`);
  const id = messageIdOf(await response.json().catch(() => null));
  if (!id) throw new Error("whatsapp_no_message_id");
  return id;
}

/** Párrafo, línea y frase, en ese orden; el último recurso es cortar por caracteres. */
const LEVELS: ReadonlyArray<{ separator: RegExp; joiner: string }> = [
  { separator: /\n{2,}/, joiner: "\n\n" },
  { separator: /\n/, joiner: "\n" },
  { separator: /(?<=[.!?])\s+/, joiner: " " },
];

function hardSlice(text: string, max: number): string[] {
  const pieces: string[] = [];
  for (let i = 0; i < text.length; i += max) pieces.push(text.slice(i, i + max));
  return pieces;
}

function splitAtLevel(text: string, max: number, level: number): string[] {
  if (text.length <= max) return [text];
  const current = LEVELS[level];
  if (!current) return hardSlice(text, max);
  const chunks: string[] = [];
  let buffer = "";
  for (const part of text.split(current.separator)) {
    const pieces = part.length <= max ? [part] : splitAtLevel(part, max, level + 1);
    for (const piece of pieces) {
      const candidate = buffer ? `${buffer}${current.joiner}${piece}` : piece;
      if (candidate.length <= max) {
        buffer = candidate;
      } else {
        if (buffer) chunks.push(buffer);
        buffer = piece;
      }
    }
  }
  if (buffer) chunks.push(buffer);
  return chunks;
}

/** Corta un cuerpo largo por párrafo, luego por línea y al final por frase. Vacío → `[]`. */
export function splitForWhatsApp(body: string, max = WHATSAPP_TEXT_MAX_CHARS): string[] {
  const trimmed = body.trim();
  if (!trimmed) return [];
  return splitAtLevel(trimmed, max, 0).filter((chunk) => chunk.length > 0);
}
