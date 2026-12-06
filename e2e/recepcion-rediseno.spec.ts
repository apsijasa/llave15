import { expect, test } from "@playwright/test";
import { login, SEED } from "./fixtures.ts";

// Tablet de 768px de ancho (FX-10): el paso 1 se usa así en el mesón.
test.use({ viewport: { width: 768, height: 1024 } });

test("Busca en vivo un cliente existente, elige su bici registrada y llega al checklist", async ({
  page,
}) => {
  await login(page, "owner");
  await page.goto("/taller/recepcion/nueva");
  await page.getByRole("button", { name: "Ya es cliente", exact: true }).tap();
  const search = page.getByLabel("Buscar por nombre, teléfono o RUT", { exact: true });
  await expect(search).toBeFocused();
  await search.fill("Cliente Taller");
  const hit = page.getByRole("list").getByRole("link", { name: "Cliente Taller E2E", exact: true });
  await expect(hit).toBeVisible();
  // La lista llegó sin recargar: la URL no trae la búsqueda.
  expect(new URL(page.url()).searchParams.get("q")).toBeNull();
  await hit.tap();
  await expect(page).toHaveURL(new RegExp(`\\?cliente=${SEED.customerId}$`));
  await expect(page.getByRole("link", { name: "Cambiar", exact: true })).toBeVisible();
  await page
    .getByRole("group", { name: "¿Qué bicicleta trae?", exact: true })
    .getByRole("radio", { name: /Specialized Rockhopper/ })
    .tap();
  await expect(page.getByLabel("Marca", { exact: true })).toBeHidden();
  await page.getByLabel("Servicio solicitado", { exact: true }).fill("Revisión de frenos");
  await page.getByRole("button", { name: "Continuar al checklist", exact: true }).tap();
  await expect(page).toHaveURL(/\/taller\/ordenes\/[0-9a-f-]{36}\/recepcion$/);
  await expect(page.getByRole("heading", { name: /OT-\d{5}/, level: 1 })).toBeVisible();
});

test("Registra un cliente nuevo solo con el teclado", async ({ page }) => {
  await login(page, "mechanic");
  await page.goto("/taller/recepcion/nueva");
  await page.getByRole("button", { name: "Cliente nuevo", exact: true }).focus();
  await page.keyboard.press("Enter");
  await expect(page.getByLabel("Nombre", { exact: true })).toBeFocused();
  await page.keyboard.type("Teclado Recepción");
  await page.keyboard.press("Tab");
  await expect(page.getByLabel("Teléfono", { exact: true })).toBeFocused();
  await page.keyboard.type("9 7171 2323");
  await page.keyboard.press("Tab");
  await expect(page.getByLabel("Correo", { exact: true })).toBeFocused();
  await page.keyboard.press("Tab");
  await expect(page.getByLabel("RUT", { exact: true })).toBeFocused();
  await page.keyboard.press("Tab");
  await expect(page.getByLabel("Marca", { exact: true })).toBeFocused();
  await page.keyboard.type("Scott");
  await page.keyboard.press("Tab");
  await page.keyboard.type("Scale 970");
  await page.keyboard.press("Tab");
  await expect(page.getByRole("radio", { name: "MTB", exact: true })).toBeFocused();
  await page.keyboard.press("Space");
  await expect(page.getByRole("radio", { name: "MTB", exact: true })).toBeChecked();
  await page.keyboard.press("Tab");
  await page.keyboard.press("Tab");
  await expect(page.getByLabel("Servicio solicitado", { exact: true })).toBeFocused();
  await page.keyboard.type("Mantención general");
  await page.keyboard.press("Tab");
  await page.keyboard.press("Tab");
  await expect(
    page.getByRole("button", { name: "Continuar al checklist", exact: true }),
  ).toBeFocused();
  await page.keyboard.press("Enter");
  await expect(page).toHaveURL(/\/taller\/ordenes\/[0-9a-f-]{36}\/recepcion$/);
  await expect(page.getByText("Teclado Recepción", { exact: true })).toBeVisible();
});

test("Continuar con el formulario vacío lleva el foco al primer campo con error", async ({
  page,
}) => {
  await login(page, "mechanic");
  await page.goto("/taller/recepcion/nueva");
  await page.getByRole("button", { name: "Cliente nuevo", exact: true }).tap();
  await page.getByRole("button", { name: "Continuar al checklist", exact: true }).tap();
  const name = page.getByLabel("Nombre", { exact: true });
  await expect(name).toBeFocused();
  await expect(name).toHaveAttribute("aria-invalid", "true");
  await expect(page.getByText("Ingresa el nombre del cliente.", { exact: true })).toBeVisible();
  await expect(page.getByLabel("Marca", { exact: true })).toHaveAttribute("aria-invalid", "true");
  // No se envió: la URL solo refleja el modo elegido.
  await expect(page).toHaveURL(/\/taller\/recepcion\/nueva\?modo=nuevo$/);
});
