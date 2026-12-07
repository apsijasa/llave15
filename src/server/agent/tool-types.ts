import { DateTime } from "luxon";
import type { z } from "zod";
import { TIMEZONE } from "../../lib/time.ts";
import type { SessionUser } from "../auth/admin-auth.ts";
import type { AppDb } from "../db/client.ts";
import type { AiProvider } from "../library/ai-provider.ts";
import type { ToolDef } from "./tool-schema.ts";

/** Lo que recibe cada herramienta: la base, el actor real, el reloj y los proveedores inyectados. */
export type ToolContext = {
  db: AppDb;
  actor: SessionUser;
  now: Date;
  deps: { library: AiProvider };
};

/** Una herramienta de lectura: definición para el modelo más la función que llama al dominio. */
export type ReadTool<T> = ToolDef<T> & {
  kind: "read";
  run(ctx: ToolContext, args: T): Promise<unknown>;
};

export type Described<S> =
  | { ok: true; summary: string; stored: S }
  | { ok: false; code: string; detail?: string };
export type Executed = { ok: true; text: string } | { ok: false; code: string };

/**
 * Una herramienta de escritura (BG-D62): `describe` valida sin escribir y arma el resumen que la
 * persona confirma; `stored` es lo que se guarda en `agent_pending_actions` y `execute` lo aplica
 * llamando a la función del dominio con el actor real.
 */
export type WriteTool<T, S = T> = ToolDef<T> & {
  kind: "write";
  stored: z.ZodType<S>;
  describe(ctx: ToolContext, args: T): Promise<Described<S>>;
  execute(ctx: ToolContext, stored: S): Promise<Executed>;
};

/** `dd-mm` en la zona del taller, para las anotaciones y los resúmenes. */
export function localDayMonth(now: Date): string {
  return DateTime.fromJSDate(now).setZone(TIMEZONE).toFormat("dd-MM");
}

/** `aaaa-mm-dd` → `dd-mm-aaaa`; una hora `HH:mm` se deja tal cual. */
export function humanDate(isoDate: string): string {
  const [y, m, d] = isoDate.split("-");
  return y && m && d ? `${d}-${m}-${y}` : isoDate;
}

export function localTime(at: Date): string {
  return DateTime.fromJSDate(at).setZone(TIMEZONE).toFormat("HH:mm");
}
