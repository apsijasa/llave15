import { expect, test } from "@playwright/test";
import { login } from "./fixtures.ts";

test("el menú deja Operación fija y abre un solo grupo a la vez", async ({ page }) => {
  await login(page, "owner");
  await page.getByRole("button", { name: "Menú", exact: true }).tap();
  const menu = page.getByRole("navigation", { name: "Taller", exact: true });
  const orders = menu.getByRole("link", { name: "Órdenes", exact: true });
  const customers = menu.getByRole("link", { name: "Clientes", exact: true });
  const library = menu.getByRole("link", { name: "Biblioteca", exact: true });

  await expect(orders).toBeVisible();
  await expect(customers).toBeHidden();
  await expect(library).toBeHidden();

  await menu.getByText("Gestión", { exact: true }).tap();
  await expect(customers).toBeVisible();

  await menu.getByText("Conocimiento", { exact: true }).tap();
  await expect(library).toBeVisible();
  await expect(customers).toBeHidden();
  await expect(orders).toBeVisible();
});
