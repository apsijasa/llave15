import { experimental_AstroContainer as AstroContainer } from "astro/container";
import { beforeEach, expect, it, vi } from "vitest";
import { eq } from "drizzle-orm";
import type { AppDb } from "../../src/server/db/client.ts";
import type { SessionUser } from "../../src/server/auth/admin-auth.ts";
import { customers, servicePrices, services } from "../../src/server/db/schema-taller.ts";
import { estimates } from "../../src/server/db/schema-estimates.ts";
import { createEstimate } from "../../src/server/taller/estimates.ts";
import { addEstimatePart } from "../../src/server/taller/estimate-items.ts";
import { createTestDb, type TestDb } from "../helpers/pglite.ts";
import { seedTwoShops } from "../helpers/two-shops.ts";
const holder = vi.hoisted(() => ({ db: null as AppDb | null, actor: null as SessionUser | null }));
vi.mock("../../src/server/db/client.ts", () => ({ getDb: () => holder.db }));
vi.mock("../../src/server/auth/admin-auth.ts", async (original) => ({
  ...(await original<typeof import("../../src/server/auth/admin-auth.ts")>()),
  requireAdmin: async () => holder.actor,
}));
const NOW = new Date("2026-11-28T15:00:00Z");
const SITE = "https://vectorbikes.cl";
let test: TestDb;
let actor: SessionUser;
let customerId: string;
let estimateId: string;
let serviceId: string;
let shopName: string;
function required<T>(value: T | null | undefined): T {
  if (value == null) throw new Error("Falta un valor de prueba.");
  return value;
}
beforeEach(async () => {
  test = await createTestDb();
  holder.db = test.db;
  const shops = await seedTwoShops(test.db);
  actor = { ...shops.demo.owner, role: "reception" };
  holder.actor = actor;
  shopName = shops.demo.shop.name;
  const [customer] = await test.db
    .insert(customers)
    .values({
      branchId: actor.branchId,
      name: "Ana Cotización",
      phoneE164: "+56912345678",
      email: "ana@example.test",
    })
    .returning();
  customerId = required(customer).id;
  const created = await createEstimate(test.db, actor, { customerId, bikeType: "gravel" }, NOW);
  if (!created.ok) throw new Error(created.code);
  estimateId = created.estimateId;
  const [service] = await test.db
    .insert(services)
    .values({
      branchId: actor.branchId,
      name: "Ajuste cotizado",
      estimatedMinutes: 30,
    })
    .returning();
  serviceId = required(service).id;
  await test.db
    .insert(servicePrices)
    .values({ branchId: actor.branchId, serviceId, bikeType: "gravel", priceClp: 12345 });
  vi.useFakeTimers({ toFake: ["Date"], now: NOW });
  return async () => {
    holder.db = null;
    holder.actor = null;
    vi.useRealTimers();
    await test.close();
  };
});
async function render(
  kind: "list" | "new" | "detail" | "print" | "reception",
  options: { body?: Record<string, string>; origin?: string | null; query?: string } = {},
) {
  const pages = {
    list: () => import("../../src/pages/taller/cotizaciones/index.astro"),
    new: () => import("../../src/pages/taller/cotizaciones/nueva.astro"),
    detail: () => import("../../src/pages/taller/cotizaciones/[id].astro"),
    print: () => import("../../src/pages/taller/cotizaciones/[id]/imprimir.astro"),
    reception: () => import("../../src/pages/taller/recepcion/nueva.astro"),
  };
  const paths = {
    list: "/taller/cotizaciones",
    new: "/taller/cotizaciones/nueva",
    detail: `/taller/cotizaciones/${estimateId}`,
    print: `/taller/cotizaciones/${estimateId}/imprimir`,
    reception: "/taller/recepcion/nueva",
  };
  const { default: Page } = await pages[kind]();
  const request = new Request(
    SITE + paths[kind] + (options.query ?? ""),
    options.body
      ? {
          method: "POST",
          headers: options.origin === null ? {} : { origin: options.origin ?? SITE },
          body: new URLSearchParams(options.body),
        }
      : undefined,
  );
  const container = await AstroContainer.create({ astroConfig: { site: SITE } });
  return container.renderToResponse(Page, { request, params: { id: estimateId } });
}
it.each(["list", "new", "detail", "print"] as const)(
  "recepción entra a %s con cabeceras privadas",
  async (page) => {
    const response = await render(page);
    expect(response.status).toBe(200);
    expect(response.headers.get("cache-control")).toBe("no-store");
    expect(response.headers.get("referrer-policy")).toBe("same-origin");
    expect(await response.text()).toContain('name="robots" content="noindex"');
  },
);
it.each(["list", "new", "detail", "print"] as const)(
  "mecánico no entra a %s ni hace POST",
  async (page) => {
    holder.actor = { ...actor, role: "mechanic" };
    expect((await render(page)).status).toBe(403);
    expect((await render(page, { body: { accion: "notas", notes: "No" } })).status).toBe(403);
  },
);
it("crea por POST y redirige al detalle", async () => {
  const response = await render("new", {
    body: {
      customerId,
      bikeType: "gravel",
      bikeLabel: "Marca Modelo",
      validityDays: "15",
      notes: "Traer candado",
    },
  });
  expect(response.status).toBe(303);
  expect(response.headers.get("location")).toMatch(/^\/taller\/cotizaciones\/[\da-f-]{36}$/);
});
it("agrega servicio, conserva total y avisa", async () => {
  const response = await render("detail", {
    body: { accion: "servicio", serviceId, quantity: "2" },
  });
  expect(response.status).toBe(303);
  expect(response.headers.get("location")).toBe(
    `/taller/cotizaciones/${estimateId}?hecho=servicio`,
  );
  const html = await (await render("detail", { query: "?hecho=servicio" })).text();
  expect(html).toContain("Línea agregada.");
  expect(html).toContain("Ajuste cotizado");
  expect(html).toContain("$24.690");
});
it("vencida no ofrece agregar ni recibir y sigue la recepción normal", async () => {
  await test.db
    .update(estimates)
    .set({ validUntil: "2026-11-27" })
    .where(eq(estimates.id, estimateId));
  const html = await (await render("detail")).text();
  expect(html).toContain("Vencida");
  expect(html).not.toContain('value="servicio"');
  expect(html).not.toContain('value="producto"');
  expect(html).not.toContain('value="repuesto"');
  expect(html).not.toContain("Recibir bicicleta");
  const reception = await (
    await render("reception", { query: `?cotizacion=${estimateId}` })
  ).text();
  expect(reception).toContain("La cotización ya no está vigente.");
  expect(reception).not.toContain(`name="estimateId" value="${estimateId}"`);
});
it.each([null, "https://ajeno.example"])("rechaza origen %s", async (origin) => {
  for (const page of ["new", "detail"] as const)
    expect((await render(page, { body: { accion: "enviar" }, origin })).status).toBe(403);
});
it("imprimible muestra perfil, líneas y notas sin menú", async () => {
  await addEstimatePart(
    test.db,
    actor,
    estimateId,
    { description: "Piola", quantity: 2, unitPriceClp: 1000 },
    NOW,
  );
  const html = await (await render("print")).text();
  expect(html).toContain(shopName);
  expect(html).toContain("Ana Cotización");
  expect(html).toContain("Piola");
  expect(html).toContain("$2.000");
  expect(html).toContain("Gestionado con Llave 15");
  expect(html).not.toContain('aria-label="Taller"');
});
it("recepción fija cliente, tipo y servicio desde la cotización", async () => {
  await addEstimatePart(
    test.db,
    actor,
    estimateId,
    { description: "Piola", quantity: 1, unitPriceClp: 1000 },
    NOW,
  );
  const html = await (await render("reception", { query: `?cotizacion=${estimateId}` })).text();
  expect(html).toContain(
    "Desde la cotización COT-00001: sus líneas pasan a la orden con los mismos precios.",
  );
  expect(html).toContain(`name="estimateId" value="${estimateId}"`);
  expect(html).toContain(`name="customerId" value="${customerId}"`);
  expect(html).toMatch(/name="bikeType" value="gravel"[^>]*checked/);
  expect(html).toMatch(/name="requestedService"[^>]*>Piola<\/textarea>/);
});
it("valida creación y mantiene valores y errores accesibles", async () => {
  const response = await render("new", {
    body: { customerId, bikeType: "gravel", validityDays: "91", notes: "Nota" },
  });
  expect(response.status).toBe(422);
  const html = await response.text();
  expect(html).toContain('aria-invalid="true"');
  expect(html).toContain('value="91"');
  expect(html).toContain("Nota");
});
it("rechaza filtro desconocido", async () =>
  expect((await render("list", { query: "?estado=otro" })).status).toBe(422));
it("crea cliente nuevo y ofrece la ficha ante un duplicado", async () => {
  const body = {
    name: "Nuevo cliente",
    phoneE164: "+56988887777",
    email: "",
    rut: "",
    bikeType: "mtb",
    validityDays: "15",
  };
  expect((await render("new", { body })).status).toBe(303);
  const response = await render("new", { body });
  expect(response.status).toBe(422);
  const html = await response.text();
  expect(html).toContain("Ya existe: Nuevo cliente");
  expect(html).toContain("Usar ficha existente");
});
it("servicio sin precio y envío sin líneas muestran errores en español", async () => {
  await test.db.delete(servicePrices).where(eq(servicePrices.serviceId, serviceId));
  const response = await render("detail", {
    body: { accion: "servicio", serviceId, quantity: "1" },
  });
  expect(response.status).toBe(422);
  expect(await response.text()).toContain("Ese servicio no tiene precio para este tipo de bici.");
  const send = await render("detail", { body: { accion: "enviar" } });
  expect(send.status).toBe(422);
  expect(await send.text()).toContain("Agrega al menos una línea antes de enviar.");
});
it("sin correo deshabilita envío y el POST también lo rechaza", async () => {
  await test.db.update(customers).set({ email: null }).where(eq(customers.id, customerId));
  await addEstimatePart(
    test.db,
    actor,
    estimateId,
    { description: "Piola", quantity: 1, unitPriceClp: 1000 },
    NOW,
  );
  const html = await (await render("detail")).text();
  expect(html).toMatch(/<button[^>]*disabled[^>]*>Enviar por correo<\/button>/);
  expect(html).toContain("El cliente no tiene correo");
  const response = await render("detail", { body: { accion: "enviar" } });
  expect(response.status).toBe(422);
  expect(await response.text()).toContain("El cliente no tiene correo");
});
it("agrega repuesto, guarda notas, quita línea y anula con motivo", async () => {
  const added = await render("detail", {
    body: { accion: "repuesto", description: "Piola cotizada", quantity: "2", unitPriceClp: "500" },
  });
  expect(added.status).toBe(303);
  let html = await (await render("detail")).text();
  expect(html).toContain("Piola cotizada");
  expect(html).toContain("$1.000");
  const match = html.match(/name="itemId" value="([\da-f-]+)"/);
  const itemId = required(match?.[1]);
  expect(
    (await render("detail", { body: { accion: "notas", notes: "Traer candado" } })).status,
  ).toBe(303);
  expect(await (await render("print")).text()).toContain("Traer candado");
  expect((await render("detail", { body: { accion: "quitar", itemId } })).status).toBe(303);
  html = await (await render("detail")).text();
  expect(html).not.toContain("Piola cotizada");
  expect(html).toContain("$0");
  expect(
    (await render("detail", { body: { accion: "anular", reason: "Cliente desistió" } })).status,
  ).toBe(303);
  html = await (await render("detail")).text();
  expect(html).toContain("Anulada");
  expect(html).not.toContain("Recibir bicicleta");
});
it("la recepción por POST convierte y el detalle enlaza la orden", async () => {
  await addEstimatePart(
    test.db,
    actor,
    estimateId,
    { description: "Piola", quantity: 1, unitPriceClp: 1000 },
    NOW,
  );
  const response = await render("reception", {
    query: `?cotizacion=${estimateId}`,
    body: {
      estimateId,
      customerId,
      brand: "Marca",
      model: "Modelo",
      bikeType: "gravel",
      requestedService: "Piola",
    },
  });
  expect(response.status).toBe(303);
  expect(response.headers.get("location")).toMatch(/^\/taller\/ordenes\/[\da-f-]{36}\/recepcion$/);
  const html = await (await render("detail")).text();
  expect(html).toContain("Convertida en la orden N.º OT-00001");
  expect(html).not.toContain("Recibir bicicleta");
});
it("el listado filtra y conserva el estado en los enlaces de paginación", async () => {
  const body = Array.from({ length: 51 }, (_, index) => ({
    branchId: actor.branchId,
    number: index + 2,
    customerId,
    bikeType: "mtb" as const,
    pricingMode: "final" as const,
    validUntil: "2026-12-13",
    createdBy: actor.id,
  }));
  await test.db.insert(estimates).values(body);
  const html = await (await render("list", { query: "?estado=todas" })).text();
  expect(html).toContain("Páginas de cotizaciones");
  const nextHref = required(html.match(/rel="next" href="([^"]+)"/)?.[1]);
  const nextUrl = new URL(nextHref.replaceAll("&amp;", "&"), SITE);
  expect(nextUrl.searchParams.get("estado")).toBe("todas");
  expect(nextUrl.searchParams.get("pagina")).toBe("2");
  const expired = await (await render("list", { query: "?estado=vencida" })).text();
  expect(expired).toContain("No hay cotizaciones con este filtro.");
});
