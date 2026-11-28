import { readFileSync, readdirSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";

/**
 * PGlite es de una conexión: un deadlock no se puede reproducir en las pruebas. Esta guardia
 * fija en el código las dos reglas de orden de locks que los evitan.
 */
function sources(root: string): { path: string; source: string }[] {
  return readdirSync(root, { withFileTypes: true }).flatMap((entry) => {
    const path = join(root, entry.name);
    if (entry.isDirectory()) return sources(path);
    if (!entry.isFile() || !/^[^ ]+\.ts$/.test(entry.name)) return [];
    return [{ path, source: readFileSync(path, "utf8") }];
  });
}

/** Sentencias `select … from(branches) … .for("update")`, sin cruzar un `;`. */
const BRANCH_FOR_UPDATE = /\.from\(branches\)[^;]*?\.for\("update"\)/s;

describe("orden de locks", () => {
  it('la fila de la sucursal nunca se bloquea con for("update")', () => {
    const offenders = sources("src/server")
      .filter(({ source }) => BRANCH_FOR_UPDATE.test(source))
      .map(({ path }) => path);
    // `for update` choca con el `key share` que toma cada insert con `branch_id`.
    expect(offenders).toEqual([]);
  });

  it('el stock y la edición de usuarios bloquean con for("no key update")', () => {
    // Los inserts con `product_id` o con el usuario como autor toman `key share` de esas filas.
    const stock = readFileSync("src/server/taller/stock.ts", "utf8");
    const parts = readFileSync("src/server/taller/part-stock.ts", "utf8");
    const sale = readFileSync("src/server/taller/sales.ts", "utf8");
    const staff = readFileSync("src/server/taller/users.ts", "utf8");
    const productLock = /\.from\(products\)[^;]*?\.for\("update"\)/s;
    expect(productLock.test(stock)).toBe(false);
    expect(productLock.test(parts)).toBe(false);
    expect(sale).not.toContain('query.for("update")');
    expect(staff).not.toContain('.for("update")');
  });

  it("la devolución bloquea la orden o la venta antes que la sesión de caja", () => {
    const source = readFileSync("src/server/taller/refunds.ts", "utf8");
    const body = source.slice(source.indexOf("export async function registerRefund"));
    const target = body.indexOf("resolveTarget(tx");
    const cash = body.indexOf("requireOpenCashSession(tx");
    expect(target).toBeGreaterThan(-1);
    expect(cash).toBeGreaterThan(target);
  });

  it("la página de caja lee el estado sin transacción ni locks", () => {
    const page = readFileSync("src/pages/taller/caja/index.astro", "utf8");
    expect(page).not.toContain("requireOpenCashSession");
    expect(page).not.toContain("db.transaction");
  });
});
