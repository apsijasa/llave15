import { describe, expect, it } from "vitest";
import { PAGE_SIZE, pageHref, pageInfo, pageWindow, parsePage } from "../../src/lib/pagination.ts";

describe("parsePage", () => {
  it("acepta enteros positivos", () => {
    expect(parsePage("1")).toBe(1);
    expect(parsePage("37")).toBe(37);
  });

  it("vuelve a la primera página con cualquier otro valor", () => {
    for (const raw of [null, undefined, "", "0", "-2", "1.5", "abc", "2 ", "9999999"]) {
      expect(parsePage(raw)).toBe(1);
    }
  });
});

describe("pageWindow", () => {
  it("calcula el límite y el desplazamiento", () => {
    expect(pageWindow(1)).toEqual({ limit: PAGE_SIZE, offset: 0 });
    expect(pageWindow(3)).toEqual({ limit: PAGE_SIZE, offset: PAGE_SIZE * 2 });
    expect(pageWindow(2, 10)).toEqual({ limit: 10, offset: 10 });
    expect(pageWindow(0, 10)).toEqual({ limit: 10, offset: 0 });
  });
});

describe("pageInfo", () => {
  it("describe una lista vacía como una sola página sin filas", () => {
    expect(pageInfo(0, 1, 10)).toEqual({
      page: 1,
      pageCount: 1,
      total: 0,
      from: 0,
      to: 0,
      prev: null,
      next: null,
    });
  });

  it("describe una página intermedia", () => {
    expect(pageInfo(25, 2, 10)).toEqual({
      page: 2,
      pageCount: 3,
      total: 25,
      from: 11,
      to: 20,
      prev: 1,
      next: 3,
    });
  });

  it("corta la última página en el total", () => {
    expect(pageInfo(25, 3, 10)).toMatchObject({ from: 21, to: 25, prev: 2, next: null });
    expect(pageInfo(20, 2, 10)).toMatchObject({ pageCount: 2, from: 11, to: 20, next: null });
  });

  it("ajusta una página fuera de rango a la última", () => {
    expect(pageInfo(25, 9, 10)).toMatchObject({ page: 3, pageCount: 3, from: 21, to: 25 });
    expect(pageInfo(25, 0, 10)).toMatchObject({ page: 1, from: 1, to: 10 });
  });
});

describe("pageHref", () => {
  it("conserva los filtros y omite el parámetro en la primera página", () => {
    const filters = { desde: "2026-11-01", hasta: "2026-11-30" };
    expect(pageHref("/taller/ventas", filters, 1)).toBe(
      "/taller/ventas?desde=2026-11-01&hasta=2026-11-30",
    );
    expect(pageHref("/taller/ventas", filters, 3)).toBe(
      "/taller/ventas?desde=2026-11-01&hasta=2026-11-30&pagina=3",
    );
    expect(pageHref("/taller/ordenes", {}, 1)).toBe("/taller/ordenes");
    expect(pageHref("/taller/ordenes", {}, 2)).toBe("/taller/ordenes?pagina=2");
  });
});
