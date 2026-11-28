/** Filas por página en las listas del taller. */
export const PAGE_SIZE = 50;

/** Nombre del parámetro de la URL que lleva el número de página. */
export const PAGE_PARAM = "pagina";

const MAX_PAGE = 100_000;

export interface PageWindow {
  limit: number;
  offset: number;
}

export interface PageInfo {
  /** Página vigente, ya ajustada al rango que existe. */
  page: number;
  pageCount: number;
  total: number;
  /** Posición de la primera y la última fila de la página; 0 si no hay filas. */
  from: number;
  to: number;
  prev: number | null;
  next: number | null;
}

/** Lee `?pagina=`; cualquier valor que no sea un entero positivo razonable vuelve a la primera. */
export function parsePage(raw: string | null | undefined): number {
  if (!raw || !/^\d{1,6}$/.test(raw)) return 1;
  const page = Number(raw);
  return page >= 1 && page <= MAX_PAGE ? page : 1;
}

export function pageWindow(page: number, size: number = PAGE_SIZE): PageWindow {
  return { limit: size, offset: (Math.max(1, page) - 1) * size };
}

/** Describe la página pedida; si queda fuera de rango, se ajusta a la última que existe. */
export function pageInfo(total: number, requested: number, size: number = PAGE_SIZE): PageInfo {
  const pageCount = Math.max(1, Math.ceil(total / size));
  const page = Math.min(Math.max(1, requested), pageCount);
  const from = total === 0 ? 0 : (page - 1) * size + 1;
  return {
    page,
    pageCount,
    total,
    from,
    to: Math.min(total, page * size),
    prev: page > 1 ? page - 1 : null,
    next: page < pageCount ? page + 1 : null,
  };
}

/** Enlace a una página conservando los filtros; la primera página no lleva el parámetro. */
export function pageHref(path: string, params: Record<string, string>, page: number): string {
  const query = new URLSearchParams(params);
  if (page > 1) query.set(PAGE_PARAM, String(page));
  const search = query.toString();
  return search ? `${path}?${search}` : path;
}
