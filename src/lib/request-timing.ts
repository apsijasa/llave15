/** Sobre este tiempo, una petición se registra como lenta (solo el patrón de la ruta, nunca la URL). */
export const SLOW_REQUEST_MS = 1500;

/** `Server-Timing` visible en las herramientas del navegador: `total` y si la instancia recién arrancó. */
export function serverTimingValue(totalMs: number, firstRequest: boolean): string {
  const total = `total;dur=${totalMs.toFixed(1)}`;
  return firstRequest ? `${total}, coldstart;desc="primera petición de la instancia"` : total;
}
