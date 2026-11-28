import { describe, expect, it, vi } from "vitest";
import type { PageWindow } from "../../src/lib/pagination.ts";
import { emptyPage, fetchPage } from "../../src/server/taller/paging.ts";

const ITEMS = [1, 2, 3, 4, 5];
const slice = vi.fn(async ({ limit, offset }: PageWindow) => ITEMS.slice(offset, offset + limit));
const total = async () => ITEMS.length;

describe("fetchPage", () => {
  it("devuelve la página pedida con su descripción", async () => {
    slice.mockClear();
    const paged = await fetchPage(2, total, slice, 2);
    expect(paged.rows).toEqual([3, 4]);
    expect(paged.info).toMatchObject({ page: 2, pageCount: 3, total: 5, prev: 1, next: 3 });
    expect(slice).toHaveBeenCalledTimes(1);
  });

  it("vuelve a pedir la última página cuando la pedida ya no existe", async () => {
    slice.mockClear();
    const paged = await fetchPage(9, total, slice, 2);
    expect(paged.rows).toEqual([5]);
    expect(paged.info).toMatchObject({ page: 3, from: 5, to: 5, next: null });
    expect(slice).toHaveBeenCalledTimes(2);
  });

  it("trata una página menor que uno como la primera sin consultar dos veces", async () => {
    slice.mockClear();
    const paged = await fetchPage(0, total, slice, 2);
    expect(paged.rows).toEqual([1, 2]);
    expect(paged.info.page).toBe(1);
    expect(slice).toHaveBeenCalledTimes(1);
  });

  it("una lista vacía es una sola página sin filas", async () => {
    const paged = await fetchPage(
      1,
      async () => 0,
      async () => [],
      2,
    );
    expect(paged).toEqual({ rows: [], info: emptyPage().info });
    expect(paged.info).toMatchObject({ page: 1, pageCount: 1, total: 0 });
  });
});
