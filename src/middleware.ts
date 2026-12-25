import { measureRequest } from "./lib/db-metrics.ts";
import { defineMiddleware } from "astro:middleware";
import { contentionKind, contentionResponse } from "./lib/db-contention.ts";
import { compressResponse } from "./lib/http-compression.ts";
import { log } from "./lib/log.ts";
import { SLOW_REQUEST_MS, serverTimingValue } from "./lib/request-timing.ts";

let firstRequest = true;
let lastPingLog = -Infinity;

/**
 * El servidor standalone no comprime: el HTML, el JSON y los CSV salen con gzip desde acá.
 * Una espera de lock agotada, un deadlock o un tiempo límite de la base se responden como
 * "ocupado, reintenta" en vez de un 500.
 */
export const onRequest = defineMiddleware((context, next) =>
  measureRequest(async (metrics) => {
    const started = performance.now();
    const isFirst = firstRequest;
    firstRequest = false;
    try {
      const response = await next();
      const elapsed = performance.now() - started;
      const samplePing = metrics.pingMs !== undefined && started - lastPingLog >= 60000;
      if (
        elapsed > SLOW_REQUEST_MS ||
        isFirst ||
        metrics.dbInit ||
        samplePing ||
        response.status === 503
      ) {
        if (metrics.pingMs !== undefined) lastPingLog = started;
        log.info("req.timing", {
          route: context.routePattern,
          method: context.request.method,
          ms: Math.round(elapsed),
          coldstart: isFirst,
          ...metrics,
          status: response.status,
        });
      }
      const compressed = compressResponse(context.request, response);
      if (compressed.headers.get("content-type")?.startsWith("text/html")) {
        try {
          compressed.headers.set("server-timing", serverTimingValue(elapsed, isFirst));
        } catch {
          // Cabeceras inmutables (respuesta de un fetch): se omite la medición.
        }
      }
      return compressed;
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
  }),
);
