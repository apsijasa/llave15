import type { APIRoute } from "astro";
import { requireAdmin, SESSION_COOKIE } from "../../../server/auth/admin-auth.ts";
import { can } from "../../../server/auth/permissions.ts";
import { getDb } from "../../../server/db/client.ts";
import {
  receptionSearchSchema,
  searchReceptionCustomers,
} from "../../../server/taller/reception-search.ts";

export const prerender = false;

function json(body: unknown, status: number): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { "content-type": "application/json; charset=utf-8", "cache-control": "no-store" },
  });
}

/** Búsqueda en vivo del paso 1 de la recepción (BG-D61): solo clientes de la sucursal. */
export const GET: APIRoute = async ({ cookies, url }) => {
  const db = getDb();
  const user = await requireAdmin(db, cookies.get(SESSION_COOKIE)?.value, new Date());
  if (!user)
    return json({ error: "Inicia sesión para buscar clientes.", code: "unauthorized" }, 401);
  if (!can(user.role, "reception.perform"))
    return json({ error: "No tienes permiso para buscar clientes.", code: "forbidden" }, 403);
  const query = receptionSearchSchema.safeParse(url.searchParams.get("q") ?? "");
  if (!query.success)
    return json({ error: "Escribe al menos 3 caracteres.", code: "validation_error" }, 422);
  return json({ customers: await searchReceptionCustomers(db, user, query.data) }, 200);
};
