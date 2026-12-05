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
