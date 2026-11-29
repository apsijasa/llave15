import { defineMiddleware } from "astro:middleware";
import { contentionKind, contentionResponse } from "./lib/db-contention.ts";
import { compressResponse } from "./lib/http-compression.ts";
import { log } from "./lib/log.ts";

/**
 * El servidor standalone no comprime: el HTML, el JSON y los CSV salen con gzip desde acá.
 * Una espera de lock agotada, un deadlock o un tiempo límite de la base se responden como
 * "ocupado, reintenta" en vez de un 500.
 */
export const onRequest = defineMiddleware(async (context, next) => {
  try {
    const response = await next();
    return compressResponse(context.request, response);
  } catch (error) {
    const kind = contentionKind(error);
    if (!kind) throw error;
    // El patrón de la ruta, nunca la ruta: `/aprobacion/[token]` lleva el token en la URL.
    const fields = { kind, method: context.request.method, route: context.routePattern };
    // Un tiempo límite de consulta también puede ser una consulta lenta de verdad: va como error.
    if (kind === "statement_timeout") log.error("db.contention", fields);
    else log.warn("db.contention", fields);
    return contentionResponse(context.request, kind);
  }
});
