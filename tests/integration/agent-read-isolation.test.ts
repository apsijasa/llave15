import { expect, it, vi } from "vitest";
import { runReadTool } from "../../src/server/agent/tools-read.ts";
import type { SessionUser } from "../../src/server/auth/admin-auth.ts";
import { noneProvider } from "../../src/server/library/ai-provider.ts";
import type { ToolCall } from "../../src/server/agent/openai-client.ts";
import { seedOrder } from "../helpers/agent.ts";
import { createTestDb } from "../helpers/pglite.ts";
import { seedTwoShops } from "../helpers/two-shops.ts";

const NOW = new Date("2026-12-05T15:00:00Z");
const call = (name: string, args: unknown): ToolCall => ({
  callId: `call_${name}`,
  name,
  arguments: JSON.stringify(args),
});

it("las lecturas del agente no cruzan de taller: órdenes, clientes, búsqueda y listados", async () => {
  vi.spyOn(console, "log").mockImplementation(() => {});
  const test = await createTestDb();
  try {
    const { vector, demo } = await seedTwoShops(test.db);
    const run = (actor: SessionUser, c: ToolCall) =>
      runReadTool(test.db, actor, c, NOW, { library: noneProvider });
    const orderA = await seedOrder(test.db, vector.owner, NOW, {
      customerName: "Cliente De Vector",
      phoneE164: "+56911111111",
    });
    const orderB = await seedOrder(test.db, demo.owner, NOW, {
      customerName: "Cliente De Demo",
      phoneE164: "+56922222222",
    });
    // Ambas órdenes son la número 1 de su sucursal: el número solo resuelve dentro del taller.
    expect(orderA.number).toBe(orderB.number);

    const detailA = await run(
      vector.owner,
      call("detalle_orden", { numero: String(orderA.number) }),
    );
    expect(detailA.ok).toBe(true);
    expect(detailA.output).toContain("Cliente De Vector");
    expect(detailA.output).not.toContain("Demo");
    const detailB = await run(demo.owner, call("detalle_orden", { numero: String(orderA.number) }));
    expect(detailB.output).toContain("Cliente De Demo");
    expect(detailB.output).not.toContain("Vector");

    const byPhone = await run(
      demo.owner,
      call("cliente_por_telefono", { telefono: "+56911111111" }),
    );
    expect(byPhone).toMatchObject({ ok: false, code: "not_found" });

    const search = await run(demo.owner, call("buscar", { q: "Vector" }));
    expect(search.ok).toBe(true);
    expect(search.output).not.toContain("Cliente De Vector");

    const list = await run(demo.owner, call("listar_ordenes", { alcance: "open", pagina: 1 }));
    expect(list.output).toContain("Cliente De Demo");
    expect(list.output).not.toContain("Cliente De Vector");

    const mechanics = await run(demo.owner, call("mecanicos", {}));
    expect(JSON.parse(mechanics.output).mecanicos).toHaveLength(1);

    const products = await run(demo.owner, call("productos", { q: null, soloBajos: false }));
    expect(JSON.parse(products.output).total).toBe(0);
  } finally {
    await test.close();
  }
});
