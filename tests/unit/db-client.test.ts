import { describe, expect, it } from "vitest";
import { createDbClient, isPooledUrl } from "../../src/server/db/client.ts";

describe("isPooledUrl", () => {
  it("detecta el host de un pooler en modo transacción", () => {
    expect(isPooledUrl("postgres://u:p@ep-algo-123-pooler.us-east-2.aws.neon.tech/db")).toBe(true);
  });

  it("trata como directa cualquier otra URL, incluso inválida", () => {
    expect(isPooledUrl("postgres://u:p@ep-algo-123.us-east-2.aws.neon.tech/db")).toBe(false);
    expect(isPooledUrl("postgres://postgres:postgres@127.0.0.1:5432/pooler")).toBe(false);
    expect(isPooledUrl("no es una url")).toBe(false);
  });
});

describe("conexiones de la aplicación", () => {
  it.each(["localhost", "local-pooler"])(
    "omite el catálogo y conserva text[] en %s",
    async (host) => {
      const client = createDbClient(`postgres://postgres@${host}/test`);
      try {
        expect(client.options.fetch_types).toBe(false);
        const parse = client.options.parsers[1009];
        expect(parse?.("{}")).toEqual([]);
        expect(parse?.(String.raw`{"Ñuñoa","A, B","C\"D","E\\F","","NULL"}`)).toEqual([
          "Ñuñoa",
          "A, B",
          'C"D',
          "E\\F",
          "",
          "NULL",
        ]);
        expect(client.options.connection.statement_timeout).toBe(
          host === "localhost" ? 30000 : undefined,
        );
      } finally {
        await client.end();
      }
    },
  );
});
