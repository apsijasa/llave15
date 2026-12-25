import { expect, it } from "vitest";
import {
  markPoolInit,
  measureRequest,
  queryCounter,
  recordPing,
} from "../../src/lib/db-metrics.ts";

it("separa las consultas de peticiones simultáneas sin guardar parámetros", async () => {
  const results = await Promise.all(
    [true, false].map((first) =>
      measureRequest(async (metrics) => {
        queryCounter.logQuery();
        await Promise.resolve();
        if (first) {
          markPoolInit();
          queryCounter.logQuery();
          recordPing(31.8);
        }
        return metrics;
      }),
    ),
  );
  expect(results).toEqual([
    { queries: 2, dbInit: true, pingMs: 32 },
    { queries: 1, dbInit: false },
  ]);
});
