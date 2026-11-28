import { expect, test } from "@playwright/test";
import { login } from "./fixtures.ts";
test("el dueño fija su meta y la ve en el panel sin desborde en tablet", async ({ page }) => {
  await page.setViewportSize({ width: 820, height: 1180 });
  await login(page, "owner", "/taller/mi-taller");
  await page.getByLabel("Meta mensual de ingreso (CLP)").fill("1.500.000");
  await page.getByRole("button", { name: "Guardar meta", exact: true }).tap();
  await expect(page.getByRole("status")).toHaveText("Meta guardada.");
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)).toBe(
    true,
  );
  await page.goto("/taller/indicadores");
  await expect(
    page.getByRole("heading", { level: 2, name: "Cómo va el mes", exact: true }),
  ).toBeVisible();
  await expect(page.getByRole("region", { name: "Cómo va el mes" })).toContainText("$1.500.000");
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)).toBe(
    true,
  );
});
