import { AsyncLocalStorage } from "node:async_hooks";

type Metrics = { queries: number; dbInit: boolean; pingMs?: number };
const requests = new AsyncLocalStorage<Metrics>();

export function measureRequest<T>(run: (metrics: Metrics) => T): T {
  const metrics = { queries: 0, dbInit: false };
  return requests.run(metrics, () => run(metrics));
}

// Drizzle entrega SQL y parámetros al logger. Solo contamos la llamada.
export const queryCounter = {
  logQuery() {
    const metrics = requests.getStore();
    if (metrics) metrics.queries++;
  },
};

export function markPoolInit() {
  const metrics = requests.getStore();
  if (metrics) metrics.dbInit = true;
}

export function recordPing(ms: number) {
  const metrics = requests.getStore();
  if (metrics) metrics.pingMs = Math.round(ms);
}
