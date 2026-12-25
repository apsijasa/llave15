import { expect, test } from "@playwright/test";
import { login } from "./fixtures.ts";

// Pantalla de escritorio (BG-D62, W-05): el mismo proyecto táctil con un viewport de notebook.
test.use({ viewport: { width: 1280, height: 800 } });

test("El dueño enlaza y quita un teléfono desde el menú Asistente", async ({ page }) => {
  await login(page, "owner");
  await page.getByRole("navigation", { name: "Taller", exact: true }).getByText("Gestión").tap();
  await page.getByRole("link", { name: "Asistente de WhatsApp" }).tap();
  await expect(page).toHaveURL(/\/taller\/asistente$/);
  await expect(
    page.getByRole("heading", { name: "Asistente de WhatsApp", level: 1 }),
  ).toBeVisible();
  await expect(page.getByText("Aún no hay teléfonos enlazados.")).toBeVisible();

  await page.getByRole("combobox", { name: "Usuario" }).selectOption({ label: "Dueño E2E" });
  await page.getByRole("textbox", { name: "Teléfono" }).fill("+56 9 1234 5678");
  await page.getByRole("textbox", { name: "Etiqueta" }).fill("Prueba");
  await page.getByRole("button", { name: "Enlazar" }).tap();
  await expect(page.getByRole("status")).toHaveText("Teléfono enlazado.");
  const row = page.getByRole("row", { name: /Prueba/ });
  await expect(row).toContainText("+569•••• 5678");
  await expect(row).not.toContainText("+56912345678");

  await row.getByRole("button", { name: "Quitar" }).tap();
  await expect(page.getByRole("status")).toHaveText("Teléfono quitado.");
  // La fila no se borra: queda inactiva y sin el botón de quitar.
  await expect(page.getByRole("row", { name: /Prueba/ })).toContainText("Inactivo");
  await expect(page.getByRole("button", { name: "Quitar" })).toHaveCount(0);

  const overflow = await page.evaluate(
    () => document.documentElement.scrollWidth > document.documentElement.clientWidth,
  );
  expect(overflow).toBe(false);
});

test("El mecánico no ve la entrada y recibe 403 al ir directo", async ({ page }) => {
  await login(page, "mechanic");
  await expect(page.getByRole("link", { name: "Asistente de WhatsApp" })).toHaveCount(0);
  expect((await page.goto("/taller/asistente"))?.status()).toBe(403);
});
