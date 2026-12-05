import { experimental_AstroContainer as AstroContainer } from "astro/container";
import { eq } from "drizzle-orm";
import { beforeEach, expect, it, vi } from "vitest";
import type { SessionUser } from "../../src/server/auth/admin-auth.ts";
import type { AppDb } from "../../src/server/db/client.ts";
import { agentMessages, agentPhones } from "../../src/server/db/schema-agent.ts";
import { createTestDb, type TestDb } from "../helpers/pglite.ts";
import { seedTwoShops } from "../helpers/two-shops.ts";

const holder = vi.hoisted(() => ({ db: null as AppDb | null, actor: null as SessionUser | null }));
vi.mock("../../src/server/db/client.ts", () => ({ getDb: () => holder.db }));
vi.mock("../../src/server/auth/admin-auth.ts", async (original) => ({
  ...(await original<typeof import("../../src/server/auth/admin-auth.ts")>()),
  requireAdmin: async () => holder.actor,
}));
vi.mock("../../src/server/agent/channel-status.ts", () => ({
  agentChannelStatus: () => ({ provider: false, sending: false, webhook: false }),
}));

const SITE = "https://vectorbikes.cl";
const PATH = `${SITE}/taller/asistente`;
let test: TestDb;
let owner: SessionUser;
beforeEach(async () => {
  test = await createTestDb();
  holder.db = test.db;
  owner = (await seedTwoShops(test.db)).vector.owner;
  holder.actor = owner;
  return async () => {
    holder.db = null;
    holder.actor = null;
    await test.close();
  };
});

const { default: Page } = await import("../../src/pages/taller/asistente.astro");
const container = () => AstroContainer.create({ astroConfig: { site: SITE } });
async function get(query = "") {
  const response = await (await container()).renderToResponse(Page, {
    request: new Request(`${PATH}${query}`),
  });
  return { response, html: await response.text() };
}
async function post(body: Record<string, string>, origin = SITE) {
  return (await container()).renderToResponse(Page, {
    request: new Request(PATH, {
      method: "POST",
      headers: { origin },
      body: new URLSearchParams(body),
    }),
  });
}

it("el dueño ve la página, el canal sin configurar y los vacíos", async () => {
  const { response, html } = await get();
  expect(response.status).toBe(200);
  expect(response.headers.get("cache-control")).toBe("no-store");
  expect(html).toContain("Asistente de WhatsApp");
  expect(html).toContain("Canal");
  expect(html).toContain("Teléfonos enlazados");
  expect(html.match(/>No</g)).toHaveLength(3);
  expect(html).toContain("Aún no hay teléfonos enlazados.");
  expect(html).toContain("Todavía no hay mensajes.");
  expect(html).not.toMatch(/OPENAI|WHATSAPP_/);
});

it.each(["admin", "mechanic", "reception"] as const)(
  "%s recibe 403 en GET y POST",
  async (role) => {
    holder.actor = { ...owner, role };
    expect((await get()).response.status).toBe(403);
    expect(
      (await post({ accion: "enlazar", userId: owner.id, phone: "+56912345678" })).status,
    ).toBe(403);
    expect(await test.db.select().from(agentPhones)).toHaveLength(0);
  },
);

it("enlaza, rechaza inválidos y repetidos, exige origen propio y quita", async () => {
  const linked = await post({
    accion: "enlazar",
    userId: owner.id,
    phone: "+56 9 1234 5678",
    label: "Mi celular",
  });
  expect(linked.status).toBe(303);
  expect(linked.headers.get("location")).toBe("/taller/asistente?hecho=enlazar");
  const [row] = await test.db.select().from(agentPhones);
  expect(row).toMatchObject({ phoneE164: "+56912345678", label: "Mi celular", isActive: true });

  const invalid = await post({ accion: "enlazar", userId: owner.id, phone: "123" });
  expect(invalid.status).toBe(422);
  expect(await invalid.text()).toContain("Escribe un teléfono válido con código de país.");

  const repeated = await post({ accion: "enlazar", userId: owner.id, phone: "+56912345678" });
  expect(repeated.status).toBe(422);
  expect(await repeated.text()).toContain("Ese teléfono ya está enlazado.");

  const foreign = await post(
    { accion: "enlazar", userId: owner.id, phone: "+56987654321" },
    "https://ajeno.example",
  );
  expect(foreign.status).toBe(403);
  expect(await test.db.select().from(agentPhones)).toHaveLength(1);

  const { html } = await get("?hecho=enlazar");
  expect(html).toContain("Teléfono enlazado.");
  expect(html).toContain("+569•••• 5678");
  expect(html).not.toContain("+56912345678");

  const removed = await post({ accion: "quitar", id: row?.id ?? "" });
  expect(removed.status).toBe(303);
  expect(removed.headers.get("location")).toBe("/taller/asistente?hecho=quitar");
  const [after] = await test.db
    .select()
    .from(agentPhones)
    .where(eq(agentPhones.id, row?.id ?? ""));
  expect(after?.isActive).toBe(false);
  expect((await get("?hecho=quitar")).html).toContain("Teléfono quitado.");
});

it("muestra los últimos mensajes con el cuerpo redactado y el purgado marcado", async () => {
  await post({ accion: "enlazar", userId: owner.id, phone: "+56912345678" });
  const [phone] = await test.db.select().from(agentPhones);
  if (!phone) throw new Error("Falta el teléfono");
  const base = { branchId: owner.branchId, phoneId: phone.id, userId: owner.id };
  await test.db.insert(agentMessages).values([
    {
      ...base,
      direction: "in",
      wamid: "w.1",
      body: "llama a Ana al +56998887777",
      status: "answered",
      createdAt: new Date("2026-12-05T15:00:00Z"),
    },
    {
      ...base,
      direction: "out",
      body: "Listo",
      status: "sent",
      tokensIn: 120,
      tokensOut: 30,
      createdAt: new Date("2026-12-05T15:00:01Z"),
    },
    {
      ...base,
      direction: "in",
      wamid: "w.0",
      body: "",
      status: "answered",
      purgedAt: new Date("2026-12-05T16:00:00Z"),
      createdAt: new Date("2026-10-01T15:00:00Z"),
    },
  ]);
  const { html } = await get();
  expect(html).toContain("Últimos mensajes");
  expect(html).toContain("Entrada");
  expect(html).toContain("Respuesta");
  expect(html).not.toContain("56998887777");
  expect(html).toContain("[redactado]");
  expect(html).toContain("(texto borrado por retención)");
  expect(html).toContain("120");
});
