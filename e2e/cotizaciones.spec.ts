import { expect, test } from "@playwright/test";
import type { Page } from "@playwright/test";
import { login, SEED } from "./fixtures.ts";

test.beforeEach(async ({ page }) => {
  const email = `cotizaciones-${Date.now()}@e2e.example.test`;
  const password = "e2e-cotizaciones-recepcion-0001";
  await login(page, "owner", "/taller/usuarios");
  await page.getByLabel("Nombre", { exact: true }).fill("Recepción Cotizaciones E2E");
  await page.getByLabel("Correo", { exact: true }).fill(email);
  await page.getByRole("combobox", { name: "Rol", exact: true }).first().selectOption("reception");
  await page.getByLabel("Clave inicial", { exact: true }).fill(password);
  await page.getByRole("button", { name: "Crear usuario", exact: true }).tap();
  await expect(page.getByRole("status")).toHaveText("Usuario creado.");
  await page.getByRole("button", { name: "Menú", exact: true }).tap();
  await page.getByRole("button", { name: "Salir", exact: true }).tap();
  await page.goto("/admin/login?next=/taller/cotizaciones");
  await page.getByLabel("Correo", { exact: true }).fill(email);
  await page.getByLabel("Clave", { exact: true }).fill(password);
  await page.getByRole("button", { name: "Ingresar", exact: true }).tap();
  await page.waitForURL("**/taller/cotizaciones");
});

async function expectFits(page: Page) {
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)).toBe(
    true,
  );
}
async function createQuote(page: Page) {
  await page.getByRole("link", { name: "Nueva cotización", exact: true }).tap();
  await page.getByLabel("Nombre, teléfono o RUT", { exact: true }).fill("Cliente Taller E2E");
  await page.getByRole("button", { name: "Buscar cliente", exact: true }).tap();
  await page.getByRole("link", { name: "Cliente Taller E2E", exact: true }).tap();
  await page.getByLabel("Tipo de bicicleta", { exact: true }).selectOption("mtb");
  await page.getByRole("button", { name: "Crear cotización", exact: true }).tap();
  await expect(page).toHaveURL(/\/taller\/cotizaciones\/[\da-f-]{36}$/);
  const detailUrl = page.url();
  await page
    .getByLabel("Servicio del catálogo", { exact: true })
    .selectOption(SEED.serviceMantencionId);
  await page.getByRole("button", { name: "Agregar servicio", exact: true }).tap();
  await expect(page.getByRole("status")).toHaveText("Línea agregada.");
  const row = page
    .getByRole("table", { name: "Líneas de la cotización", exact: true })
    .locator("tbody tr")
    .first();
  const description = await row.locator("td").nth(0).innerText();
  const price = await row.locator("td").nth(2).innerText();
  await expect(page.locator("dl.data").last()).toContainText(price);
  return { detailUrl, description, price };
}

test("cotización y recepción conservan el precio en tablet", async ({ page }) => {
  await page.setViewportSize({ width: 820, height: 1180 });
  await expectFits(page);
  const { detailUrl, description, price } = await createQuote(page);
  await expectFits(page);
  await page.getByRole("link", { name: "Imprimir", exact: true }).tap();
  await expect(page.getByRole("heading", { level: 1 })).toHaveText(/COT-\d{5}/);
  await expectFits(page);
  await page.goto(detailUrl);
  await page.getByRole("link", { name: "Recibir bicicleta", exact: true }).tap();
  await expect(page.getByRole("status")).toContainText(
    "sus líneas pasan a la orden con los mismos precios",
  );
  await page.getByLabel("Bicicleta nueva", { exact: true }).tap();
  await page.getByLabel("Marca", { exact: true }).fill("Marca cotizada");
  await page.getByLabel("Modelo", { exact: true }).fill("Modelo cotizado");
  await page.getByRole("button", { name: "Crear orden", exact: true }).tap();
  await expect(page).toHaveURL(/\/taller\/ordenes\/[\da-f-]{36}\/recepcion$/);
  const orderPath = new URL(page.url()).pathname.replace(/\/recepcion$/, "");
  await page.goto(orderPath);
  await expect(page.getByRole("link", { name: /Desde la cotización COT-/ })).toBeVisible();
  await page.goto(`${orderPath}/lineas`);
  const quoted = page.getByRole("row").filter({ hasText: description });
  await expect(quoted).toContainText(price);
});
