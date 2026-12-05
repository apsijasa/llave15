import { redactDetails } from "../taller/audit.ts";
import { TOOL_RESULT_MAX_CHARS } from "./rules.ts";

/** Funciones puras: lo que vuelve al modelo va escapado, sin costos y acotado. */

function escapeData(text: string): string {
  return text.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;");
}

/** Texto escrito por clientes o personal: delimitado y escapado, nunca una instrucción. */
export function wrapData(text: string): string {
  return `<dato>${escapeData(text)}</dato>`;
}

export const COST_KEYS: ReadonlySet<string> = new Set([
  "costClp",
  "unitCostClp",
  "feeClp",
  "netClp",
  "avgCostClp",
  "marginClp",
]);

/** Campos de texto libre que se envuelven con `wrapData` antes de pasar al modelo. */
export const TEXT_KEYS: ReadonlySet<string> = new Set([
  "notes",
  "note",
  "diagnosis",
  "observations",
  "requestedService",
  "description",
  "name",
  "customerName",
  "label",
  "bike",
  "brand",
  "model",
  "address",
  "comuna",
  "answer",
  "nextCheck",
]);

function mapValues(value: unknown, visit: (key: string, inner: unknown) => unknown): unknown {
  if (Array.isArray(value)) return value.map((item) => mapValues(item, visit));
  if (value === null || typeof value !== "object" || value instanceof Date) return value;
  const output: Record<string, unknown> = {};
  for (const [key, inner] of Object.entries(value)) {
    const visited = visit(key, inner);
    if (visited !== undefined) output[key] = mapValues(visited, visit);
  }
  return output;
}

/** Quita toda clave de costo, a cualquier profundidad; el resto queda igual. */
export function omitCostKeys<T>(value: T): T {
  const visit = (key: string, inner: unknown) => (COST_KEYS.has(key) ? undefined : inner);
  return mapValues(value, visit) as T;
}

/** Envuelve con `wrapData` las cadenas de los campos de texto libre, a cualquier profundidad. */
export function wrapTextFields<T>(value: T): T {
  const visit = (key: string, inner: unknown) =>
    TEXT_KEYS.has(key) && typeof inner === "string" && inner.length > 0 ? wrapData(inner) : inner;
  return mapValues(value, visit) as T;
}

type Found = { parent: Record<string, unknown> | unknown[]; key: string | number; size: number };

/** El arreglo más pesado (en JSON) de toda la estructura, para recortarlo primero. */
function heaviestArray(value: unknown, found: Found | null = null): Found | null {
  if (value === null || typeof value !== "object") return found;
  const entries: [string | number, unknown][] = Array.isArray(value)
    ? value.map((item, index) => [index, item])
    : Object.entries(value);
  let best = found;
  for (const [key, inner] of entries) {
    if (Array.isArray(inner) && inner.length > 1) {
      const size = JSON.stringify(inner).length;
      if (!best || size > best.size) {
        best = { parent: value as Record<string, unknown> | unknown[], key, size };
      }
    }
    best = heaviestArray(inner, best);
  }
  return best;
}

function halve(found: Found): void {
  const array = (found.parent as Record<string | number, unknown>)[found.key] as unknown[];
  array.splice(Math.max(1, Math.floor(array.length / 2)));
}

/**
 * JSON compacto de a lo más `max` caracteres: recorta los arreglos más pesados a la mitad hasta
 * que cabe y marca `_truncado: true`. Si aun así no cabe, devuelve el texto cortado con la marca.
 */
export function truncateJson(value: unknown, max = TOOL_RESULT_MAX_CHARS): string {
  let json = JSON.stringify(value) ?? "null";
  if (json.length <= max) return json;
  const root: { data: unknown } = JSON.parse(JSON.stringify({ data: value }));
  for (let attempt = 0; attempt < 64; attempt++) {
    const found = heaviestArray(root.data);
    if (!found) break;
    halve(found);
    const marked = Array.isArray(root.data)
      ? { items: root.data, _truncado: true }
      : { ...(root.data as Record<string, unknown>), _truncado: true };
    json = JSON.stringify(marked);
    if (json.length <= max) return json;
  }
  const tail = JSON.stringify({ _truncado: true, texto: "" });
  return JSON.stringify({ _truncado: true, texto: json.slice(0, Math.max(0, max - tail.length)) });
}

export type StepLog = { tool: string; args: unknown; ms: number; ok: boolean; code?: string };

/** Lo que se guarda en `agent_messages.steps`: los argumentos pasan por `redactDetails`. */
export function stepForLog(step: StepLog): StepLog {
  return { ...step, args: redactDetails(step.args) };
}
