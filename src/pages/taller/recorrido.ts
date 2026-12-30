import type { APIRoute } from "astro";
import { z } from "zod";
import { isAllowedOrigin } from "../../server/api/handlers.ts";
import {
  loginRedirect,
  requireAdmin,
  safeNextPath,
  SESSION_COOKIE,
} from "../../server/auth/admin-auth.ts";
import { can, forbiddenResponse } from "../../server/auth/permissions.ts";
import { getDb } from "../../server/db/client.ts";
import { dismissTour } from "../../server/taller/tour.ts";

export const prerender = false;

const formSchema = z.object({ volver: z.string().max(512).optional() });

function redirect(location: string): Response {
  return new Response(null, { status: 303, headers: { location, "cache-control": "no-store" } });
}

export const POST: APIRoute = async ({ request, cookies }) => {
  const db = getDb();
  const now = new Date();
  const user = await requireAdmin(db, cookies.get(SESSION_COOKIE)?.value, now);
  if (!user) return redirect(loginRedirect("/taller"));
  if (!can(user.role, "orders.edit") || !isAllowedOrigin(request)) return forbiddenResponse();
  const parsed = formSchema.safeParse(Object.fromEntries(await request.formData()));
  await dismissTour(db, user.id, now);
  return redirect(safeNextPath(parsed.success ? parsed.data.volver : null) ?? "/taller");
};
