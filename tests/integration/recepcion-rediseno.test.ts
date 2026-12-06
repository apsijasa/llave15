import { randomUUID } from "node:crypto";
import type { APIContext } from "astro";
import { experimental_AstroContainer as AstroContainer } from "astro/container";
import { eq } from "drizzle-orm";
import { beforeEach, describe, expect, it, vi } from "vitest";
import type { SessionUser } from "../../src/server/auth/admin-auth.ts";
import type { AppDb } from "../../src/server/db/client.ts";
import { workOrders } from "../../src/server/db/schema-orders.ts";
import { bikes, customers } from "../../src/server/db/schema-taller.ts";
import { branches, users } from "../../src/server/db/schema.ts";
import { type TestDb, createTestDb } from "../helpers/pglite.ts";

const holder = vi.hoisted(() => ({ db: null as AppDb | null, actor: null as SessionUser | null }));
vi.mock("../../src/server/db/client.ts", async (importOriginal) => ({
  ...(await importOriginal<typeof import("../../src/server/db/client.ts")>()),
  getDb: () => {
    if (!holder.db) throw new Error("Base de prueba no inicializada");
    return holder.db;
  },
}));
vi.mock("../../src/server/auth/admin-auth.ts", async (importOriginal) => ({
  ...(await importOriginal<typeof import("../../src/server/auth/admin-auth.ts")>()),
  requireAdmin: async () => holder.actor,
}));
const { default: Nueva } = await import("../../src/pages/taller/recepcion/nueva.astro");
const { GET: buscarClientes } = await import("../../src/pages/taller/recepcion/clientes.ts");

const SITE = "https://vectorbikes.cl";
const NOW = new Date("2026-10-23T15:00:00.000Z");

let test: TestDb;
let db: AppDb;
let actor: SessionUser;
let customerId: string;

async function render(data?: Record<string, string>, search = "") {
  const request = new Request(`${SITE}/taller/recepcion/nueva${search}`, {
    method: data ? "POST" : "GET",
    headers: data ? { origin: SITE, "content-type": "application/x-www-form-urlencoded" } : {},
    body: data ? new URLSearchParams(data) : undefined,
  });
  const container = await AstroContainer.create({ astroConfig: { site: SITE } });
  return container.renderToResponse(Nueva, { request });
}

function inputTag(html: string, id: string): string {
  return new RegExp(`<input[^>]*\\bid="${id}"[^>]*>`).exec(html)?.[0] ?? "";
}

function search(q: string) {
  const url = new URL(`${SITE}/taller/recepcion/clientes?q=${encodeURIComponent(q)}`);
  const context = {
    request: new Request(url),
    url,
    cookies: { get: () => undefined },
  } as unknown as APIContext;
  return buscarClientes(context) as Promise<Response>;
}

beforeEach(async () => {
  vi.useFakeTimers({ toFake: ["Date"], now: NOW });
  test = await createTestDb();
  db = test.db;
  holder.db = db;
  const [branch] = await db.insert(branches).values({ name: "Sucursal" }).returning();
  if (!branch) throw new Error("Falta la sucursal.");
  const [user] = await db
    .insert(users)
    .values({
      branchId: branch.id,
      role: "mechanic",
      name: "Mecánico",
      email: `${randomUUID()}@ejemplo.cl`,
      passwordHash: "hash-de-prueba",
    })
    .returning();
  if (!user) throw new Error("Falta el usuario.");
  actor = {
    id: user.id,
    branchId: branch.id,
    role: "mechanic",
    name: user.name,
    email: user.email,
  };
  holder.actor = actor;
  const [customer] = await db
    .insert(customers)
    .values({ branchId: branch.id, name: "Patricia Cruzat", phoneE164: "+56911112222" })
    .returning();
  customerId = customer?.id ?? "";
  await db
    .insert(bikes)
    .values({ branchId: branch.id, customerId, brand: "Trek", model: "Marlin", bikeType: "mtb" });
  return async () => {
    holder.actor = null;
    holder.db = null;
    vi.useRealTimers();
    await test.close();
  };
});

describe("paso 1 rediseñado", () => {
  it("deja el h2 «Bicicleta» fuera de la grilla y el botón dice «Continuar al checklist»", async () => {
    const html = await (await render()).text();
    const heading = html.search(/<h2[^>]*>Bicicleta<\/h2>/);
    expect(heading).toBeGreaterThan(-1);
    const before = html.slice(0, heading);
    const lastFields = before.lastIndexOf('class="fields');
    if (lastFields > -1) {
      const between = before.slice(lastFields);
      const opens = between.match(/<div\b/g)?.length ?? 0;
      const closes = between.match(/<\/div>/g)?.length ?? 0;
      expect(closes).toBeGreaterThanOrEqual(opens);
    }
    expect(html).toMatch(/<button[^>]*type="submit"[^>]*>\s*Continuar al checklist\s*<\/button>/);
    expect(html).not.toContain("Crear orden");
    expect(html).toContain("Paso 1 de 4 · Cliente y bicicleta");
    expect(html).toMatch(/name="modo" value="existente" aria-pressed="(true|false)"/);
    expect(html).toMatch(/name="modo" value="nuevo" aria-pressed="(true|false)"/);
  });

  it("con ?modo=nuevo&desde=<teléfono> precarga el teléfono", async () => {
    const html = await (await render(undefined, "?modo=nuevo&desde=+56911112222")).text();
    expect(inputTag(html, "phoneE164")).toContain('value="+56 9 1111 2222"');
    expect(inputTag(html, "name")).not.toMatch(/value="[^"]/);
  });

  it("con ?modo=nuevo&desde=<RUT> precarga el RUT", async () => {
    const html = await (await render(undefined, "?modo=nuevo&desde=12.345.678-5")).text();
    expect(inputTag(html, "rut")).toContain('value="12.345.678-5"');
  });

  it("con ?modo=nuevo&desde=<texto> precarga el nombre", async () => {
    const html = await (await render(undefined, "?modo=nuevo&desde=Juan%20P%C3%A9rez")).text();
    expect(inputTag(html, "name")).toContain('value="Juan Pérez"');
  });

  it("con el cliente elegido muestra «Cambiar» y «Otra bicicleta»", async () => {
    const html = await (await render(undefined, `?cliente=${customerId}`)).text();
    expect(html).toContain("Patricia Cruzat");
    expect(html).toContain("+56 9 1111 2222");
    expect(html).toMatch(/<a[^>]*href="\/taller\/recepcion\/nueva"[^>]*>\s*Cambiar\s*<\/a>/);
    expect(html).toContain("Otra bicicleta");
    expect(html).toContain("¿Qué bicicleta trae?");
  });

  it("sin JavaScript la búsqueda por ?q= lista el cliente con un enlace a ?cliente=", async () => {
    const html = await (await render(undefined, "?q=Patricia")).text();
    expect(html).toContain(`href="/taller/recepcion/nueva?cliente=${customerId}"`);
    const empty = await (await render(undefined, "?q=Nadie%20Existe")).text();
    expect(empty).toContain("No encontramos a ese cliente");
    expect(empty).toContain('href="/taller/recepcion/nueva?modo=nuevo&amp;desde=Nadie%20Existe"');
  });

  it("guarda color, talla, año, número de serie y kilometraje de la bici nueva", async () => {
    const response = await render({
      name: "Martín Nuevo",
      phoneE164: "9 4444 7777",
      brand: "Giant",
      model: "Talon 2",
      bikeType: "mtb",
      color: "Rojo",
      size: "M",
      year: "2022",
      serialNumber: "WTU123",
      kmNoted: "1500",
      requestedService: "Mantención general",
    });
    expect(response.status).toBe(303);
    const [order] = await db.select().from(workOrders);
    const [bike] = await db
      .select()
      .from(bikes)
      .where(eq(bikes.id, order?.bikeId ?? ""));
    expect(bike).toMatchObject({
      brand: "Giant",
      color: "Rojo",
      size: "M",
      year: 2022,
      serialNumber: "WTU123",
      kmNoted: 1500,
    });
  });

  it("con un error de los datos opcionales abre el bloque y lo marca", async () => {
    const response = await render({
      name: "Martín Nuevo",
      phoneE164: "9 4444 7777",
      brand: "Giant",
      model: "Talon 2",
      bikeType: "mtb",
      year: "1800",
      requestedService: "Mantención general",
    });
    expect(response.status).toBe(422);
    const html = await response.text();
    expect(html).toMatch(/<details[^>]*open/);
    expect(inputTag(html, "year")).toContain('aria-invalid="true"');
  });
});

describe("búsqueda en vivo /taller/recepcion/clientes", () => {
  it("sin sesión responde 401", async () => {
    holder.actor = null;
    expect((await search("Patricia")).status).toBe(401);
  });

  it("con menos de 3 caracteres responde 422", async () => {
    expect((await search("ab")).status).toBe(422);
  });

  it("devuelve los clientes de la sucursal con sus bicis, sin caché", async () => {
    const response = await search("Patricia");
    expect(response.status).toBe(200);
    expect(response.headers.get("cache-control")).toBe("no-store");
    const body = (await response.json()) as { customers: { id: string; bikes: unknown[] }[] };
    expect(body.customers.map((hit) => hit.id)).toEqual([customerId]);
    expect(body.customers[0]?.bikes).toHaveLength(1);
  });
});
