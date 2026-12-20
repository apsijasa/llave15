import { expect, test } from "@playwright/test";
import { login, SEED } from "./fixtures.ts";

test("Caja simula una venta pendiente y consulta la misma referencia", async ({ page }) => {
  await login(page, "owner", "/taller/caja");
  await page.getByRole("link", { name: "Probar SmartPOS" }).tap();
  await expect(page.getByText(/Simulación local/)).toBeVisible();
  await page.getByRole("button", { name: "Verificar simulador" }).tap();
  await expect(page.getByRole("status")).toContainText("Simulador disponible");
  await expect(page.getByRole("heading", { name: "Mis pruebas recientes" })).toHaveCount(0);
  await page.getByLabel("Monto de prueba (CLP)").fill("5200");
  await page.getByLabel("Respuesta simulada").selectOption("pending");
  await page.getByRole("button", { name: "Simular cobro" }).tap();
  await expect(page.getByRole("status")).toContainText("Respuesta pendiente");
  const reference = await page.getByText(/^[a-f0-9]{20}$/).innerText();
  await page.goto("/taller/caja/smartpos");
  const history = page.getByRole("region", { name: "Mis pruebas recientes" });
  await history.getByRole("link", { name: new RegExp(reference.slice(-6)) }).tap();
  await expect(page.getByText(reference)).toBeVisible();
  await page.reload();
  await page.getByRole("button", { name: "Consultar resultado" }).tap();
  await expect(page.getByRole("status")).toContainText("Prueba aprobada");
  await expect(page.getByText(reference)).toBeVisible();
  await expect(page.getByText("$5.200", { exact: true })).toBeVisible();
  await page.getByRole("link", { name: "Nueva prueba" }).tap();
  await expect(page.getByLabel("Monto de prueba (CLP)")).toHaveValue("");
});

test("El saldo de la orden se conserva tras una prueba", async ({ page }) => {
  await login(page, "owner", `/taller/ordenes/${SEED.orderListaId}/entrega`);
  const opening = page.waitForEvent("popup");
  await page.getByRole("link", { name: /Probar SmartPOS/ }).tap();
  const popup = await opening;
  await popup.getByRole("button", { name: "Verificar simulador" }).tap();
  await expect(popup.getByRole("status")).toContainText("Simulador disponible");
  await expect(popup.getByLabel("Monto de prueba (CLP)")).toHaveValue("25000");
  await popup.getByRole("button", { name: "Simular cobro" }).tap();
  await expect(popup.getByRole("status")).toContainText("Prueba aprobada");
  await popup.close();
  await page.reload();
  await expect(page.getByLabel("Monto", { exact: true })).toHaveValue("25000");
});

test("La vista previa de Getnet usa el total con IVA sin registrar la venta", async ({ page }) => {
  await login(page, "owner", "/taller/inventario/nuevo");
  await page.getByLabel("SKU", { exact: true }).fill("PRUEBA-C2C");
  await page.getByLabel("Nombre", { exact: true }).fill("Luz SmartPOS");
  await page.getByLabel("Categoría", { exact: true }).selectOption({ label: "Accesorio" });
  await page.getByLabel("Costo neto", { exact: true }).fill("2000");
  await page.getByLabel("Precio neto", { exact: true }).fill("4000");
  await page.getByLabel("Stock inicial", { exact: true }).fill("2");
  await page.getByRole("button", { name: "Crear producto", exact: true }).tap();
  await expect(page.getByRole("status")).toHaveText("Producto creado.");
  await page.goto("/taller/ventas/nueva");
  const product = page.getByLabel("Producto 1", { exact: true });
  await product.selectOption({ label: "PRUEBA-C2C · Luz SmartPOS · stock 2 · $4.000" });
  await page.getByLabel("POS", { exact: true }).tap();
  await page.getByLabel("Proveedor del POS", { exact: true }).selectOption("getnet");
  await page.getByRole("button", { name: "Calcular total" }).tap();
  const link = page.getByRole("link", { name: /Probar SmartPOS/ });
  await expect(link).toHaveAttribute("href", "/taller/caja/smartpos?monto=4760");
  await expect(product).toContainText("stock 2");
});

test("SmartPOS impide al mecánico acceder al historial de caja", async ({ page }) => {
  await login(page, "mechanic", "/taller");
  const response = await page.goto("/taller/caja/smartpos");
  expect(response?.status()).toBe(403);
  await expect(page.getByRole("button", { name: "Simular cobro" })).toHaveCount(0);
});
