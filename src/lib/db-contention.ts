/**
 * Errores de Postgres que significan "la base estaba ocupada", no "algo está roto": la
 * transacción que falló se revirtió completa.
 */
const CONTENTION_CODES = {
  "40P01": "deadlock",
  "55P03": "lock_timeout",
  "57014": "statement_timeout",
} as const;

export type ContentionKind = (typeof CONTENTION_CODES)[keyof typeof CONTENTION_CODES];

const RETRY_AFTER_SECONDS = 2;
const BUSY_MESSAGE = "El sistema está ocupado. Espera unos segundos y vuelve a intentarlo.";

/** Drizzle envuelve el error del driver en `cause`: se recorre la cadena completa. */
export function contentionKind(error: unknown): ContentionKind | null {
  const seen = new Set<unknown>();
  let current: unknown = error;
  while (current && typeof current === "object" && !seen.has(current)) {
    seen.add(current);
    const code = (current as { code?: unknown }).code;
    if (typeof code === "string" && code in CONTENTION_CODES) {
      return CONTENTION_CODES[code as keyof typeof CONTENTION_CODES];
    }
    current = (current as { cause?: unknown }).cause;
  }
  return null;
}

function wantsJson(request: Request): boolean {
  const { pathname } = new URL(request.url);
  if (pathname.startsWith("/api/")) return true;
  return (request.headers.get("accept") ?? "").includes("application/json");
}

function escapeHtml(value: string): string {
  return value.replace(/[&<>"']/g, (char) => `&#${char.charCodeAt(0)};`);
}

function busyPage(backPath: string): string {
  return [
    '<!doctype html><html lang="es-CL"><head><meta charset="utf-8">',
    '<meta name="viewport" content="width=device-width, initial-scale=1">',
    '<meta name="robots" content="noindex"><title>Sistema ocupado</title></head>',
    '<body style="font-family:system-ui,Arial,sans-serif;max-width:32rem;margin:15vh auto;padding:0 1.5rem;line-height:1.5">',
    `<h1>Sistema ocupado</h1><p role="alert">${BUSY_MESSAGE}</p>`,
    "<p>Vuelve, revisa si el cambio quedó guardado y repite la operación si hace falta.</p>",
    `<p><a href="${escapeHtml(backPath.replace(/^\/+/, "/"))}">Volver</a></p></body></html>`,
  ].join("");
}

/**
 * 409 cuando otro usuario tenía tomado lo mismo (deadlock o espera de lock agotada) y 503
 * cuando la consulta superó su tiempo límite. Nunca un 500: no es un error del programa.
 */
export function contentionResponse(request: Request, kind: ContentionKind): Response {
  const status = kind === "statement_timeout" ? 503 : 409;
  const common = { "cache-control": "no-store", "retry-after": String(RETRY_AFTER_SECONDS) };
  if (wantsJson(request)) {
    return new Response(JSON.stringify({ error: BUSY_MESSAGE, code: "busy" }), {
      status,
      headers: { ...common, "content-type": "application/json; charset=utf-8" },
    });
  }
  return new Response(busyPage(new URL(request.url).pathname), {
    status,
    headers: { ...common, "content-type": "text/html; charset=utf-8" },
  });
}
