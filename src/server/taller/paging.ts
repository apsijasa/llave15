import { pageInfo, pageWindow } from "../../lib/pagination.ts";
import type { PageInfo, PageWindow } from "../../lib/pagination.ts";

export interface Paged<T> {
  rows: T[];
  info: PageInfo;
}

/** Página sin filas, para los casos sin permiso o con filtros inválidos. */
export function emptyPage<T>(): Paged<T> {
  return { rows: [], info: pageInfo(0, 1) };
}

/**
 * Trae una página y el total en paralelo. Si la página pedida ya no existe (por ejemplo, tras
 * anular filas), vuelve a pedir la última que sí existe.
 */
export async function fetchPage<T>(
  page: number,
  count: () => Promise<number>,
  rows: (window: PageWindow) => Promise<T[]>,
  size?: number,
): Promise<Paged<T>> {
  const [total, requested] = await Promise.all([count(), rows(pageWindow(page, size))]);
  const info = pageInfo(total, page, size);
  if (info.page === Math.max(1, page)) return { rows: requested, info };
  return { rows: await rows(pageWindow(info.page, size)), info };
}
