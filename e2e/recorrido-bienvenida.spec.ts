import { expect, test } from "@playwright/test";
import type { Page } from "@playwright/test";
import { login } from "./fixtures.ts";

const PASSWORD = "e2e-clave-recorrido-0001";

/** El dueño crea una cuenta nueva desde «Usuarios» y sale. */
async function createAdmin(page: Page, email: string): Promise<void> {
  await login(page, "owner", "/taller/usuarios");
  const form = page.locator("section").filter({ hasText: "Crear usuario" }).first();
  await form.getByLabel("Nombre").fill("Persona Nueva");
  await form.getByLabel("Correo").fill(email);
  await form.getByLabel(/^Clave/).fill(PASSWORD);
  await page.locator("#create-role").selectOption("admin");
  await form.getByRole("button", { name: "Crear usuario" }).tap();
  await expect(page.getByRole("status")).toBeVisible();
  await page.context().clearCookies();
}

async function firstLogin(page: Page, email: string): Promise<void> {
  await page.goto("/admin/login");
  await page.getByLabel("Correo").fill(email);
  await page.getByLabel("Clave").fill(PASSWORD);
  await page.getByRole("button", { name: "Ingresar" }).tap();
  await page.waitForURL((url) => url.pathname === "/taller");
}

const tour = (page: Page) =>
  page.getByRole("complementary", { name: /./ }).filter({ hasText: "Recorrido guiado" });

test("Una cuenta nueva recorre todas sus ventanas y el recorrido no vuelve", async ({ page }) => {
  await createAdmin(page, "recorrido@e2e.vectorbikes.cl");
  await firstLogin(page, "recorrido@e2e.vectorbikes.cl");
  await expect(tour(page)).toContainText("Soy Quince");
  const total = Number(/de (\d+)/.exec(await tour(page).innerText())?.[1]);
  expect(total).toBeGreaterThan(10);
  for (let step = 2; step <= total; step += 1) {
    await tour(page).getByRole("link", { name: "Continuar" }).tap();
    await expect(page).toHaveURL(new RegExp(`recorrido=${step}$`));
    await expect(tour(page)).toContainText(`paso ${step} de ${total}`);
    await expect(page.getByRole("heading", { level: 1 })).toBeVisible();
  }
  await tour(page).getByRole("button", { name: "Terminar" }).tap();
  await expect(page).toHaveURL(/\/taller$/);
  await expect(tour(page)).toHaveCount(0);
  await page.reload();
  await expect(tour(page)).toHaveCount(0);
});

test("«Omitir» termina el recorrido, y se puede volver a ver desde Inicio", async ({ page }) => {
  await createAdmin(page, "omite@e2e.vectorbikes.cl");
  await firstLogin(page, "omite@e2e.vectorbikes.cl");
  await tour(page).getByRole("link", { name: "Continuar" }).tap();
  await tour(page).getByRole("button", { name: "Omitir" }).tap();
  await expect(page).toHaveURL(/\/taller$/);
  await expect(tour(page)).toHaveCount(0);
  await page.getByRole("link", { name: "Ver el recorrido guiado" }).tap();
  await expect(tour(page)).toContainText("paso 1 de");
});

test("Una cuenta que ya existía no ve el recorrido al entrar", async ({ page }) => {
  await login(page, "owner");
  await expect(tour(page)).toHaveCount(0);
});
