import { createHash } from "node:crypto";
import { and, eq } from "drizzle-orm";
import { getAgentBookingEnv } from "../../lib/env.ts";
import { errorMessage, log } from "../../lib/log.ts";
import { createBooking } from "../booking/create-booking.ts";
import type { AppDb } from "../db/client.ts";
import { agentBookingKeys } from "../db/schema-agent.ts";
import type { Booking } from "../db/schema.ts";
import { bookings, branches } from "../db/schema.ts";
import type { BookingScope } from "../shops/scope.ts";
import { scopeBySlug } from "../shops/scope.ts";
import {
  bookingSchemaFor,
  errorResponse,
  fieldsOf,
  jsonResponse,
  localHhmm,
  normalizePhone,
} from "./handlers.ts";
import { isAuthorizedTask } from "./task-handlers.ts";

export type AgentBookingDeps = {
  db: AppDb;
  now: Date;
  secret?: string;
  /** Slug del único taller que el agente puede reservar. */
  shopSlug?: string;
  /** `Nombre:AAAA-MM-DD,…`: la sucursal no recibe reservas del agente antes de esa fecha. */
  openings?: string;
  onCreated?: (booking: Booking, cancelToken: string) => Promise<void>;
};

const INVALID = "Revisa los datos de la reserva.";

function bookingBody(booking: Booking) {
  return {
    code: booking.code,
    service_date: booking.serviceDate,
    start: localHhmm(booking.startsAt),
    end: localHhmm(booking.endsAt),
    mode: booking.mode,
    fee: booking.pickupFeeClp,
  };
}

/** Fecha de apertura de una sucursal según `Nombre:AAAA-MM-DD,…`; sin entrada, abierta. */
export function openingOf(openings: string | undefined, branchName: string): string | null {
  for (const entry of (openings ?? "").split(",")) {
    const [name, date] = entry.split(":").map((part) => part.trim());
    if (name?.toLowerCase() === branchName.toLowerCase() && date) return date;
  }
  return null;
}

function resolveEnv(deps: AgentBookingDeps) {
  if (deps.secret !== undefined && deps.shopSlug !== undefined) {
    return { secret: deps.secret, shopSlug: deps.shopSlug, openings: deps.openings };
  }
  try {
    const env = getAgentBookingEnv();
    return {
      secret: env.AGENTE_RESERVAS_SECRET,
      shopSlug: env.AGENTE_RESERVAS_TALLER,
      openings: env.AGENTE_RESERVAS_DESDE,
    };
  } catch {
    log.error("agente_reservas.not_configured", {});
    return null;
  }
}

async function existingBooking(db: AppDb, scope: BookingScope, keyHash: string) {
  const [row] = await db
    .select({ booking: bookings })
    .from(agentBookingKeys)
    .innerJoin(bookings, eq(bookings.id, agentBookingKeys.bookingId))
    .where(
      and(eq(agentBookingKeys.branchId, scope.branchId), eq(agentBookingKeys.keyHash, keyHash)),
    )
    .limit(1);
  return row?.booking ?? null;
}

async function branchOpening(db: AppDb, scope: BookingScope, openings: string | undefined) {
  const [row] = await db
    .select({ name: branches.name })
    .from(branches)
    .where(eq(branches.id, scope.branchId));
  return row ? openingOf(openings, row.name) : null;
}

/** POST /api/agente/reservas: reserva creada por el agente de WhatsApp del taller. */
export async function handleAgentBooking(
  request: Request,
  deps: AgentBookingDeps,
): Promise<Response> {
  const env = resolveEnv(deps);
  if (!env || !isAuthorizedTask(request.headers.get("authorization"), env.secret)) {
    log.warn("agente_reservas.unauthorized", {});
    return errorResponse(401, "unauthorized", "No autorizado.");
  }
  try {
    const raw: unknown = await request.json().catch(() => undefined);
    const body = typeof raw === "object" && raw !== null ? { taller: env.shopSlug, ...raw } : raw;
    const slug = (body as { taller?: unknown } | undefined)?.taller;
    const scope =
      slug === env.shopSlug
        ? await scopeBySlug(deps.db, env.shopSlug, (body as { sucursal?: string }).sucursal)
        : null;
    if (!scope) return errorResponse(404, "shop_not_found", "No encontramos ese taller.");

    const parsed = bookingSchemaFor(scope.config).safeParse(body);
    if (!parsed.success) {
      return errorResponse(422, "validation_error", INVALID, fieldsOf(parsed.error));
    }
    const data = parsed.data;
    const opening = await branchOpening(deps.db, scope, env.openings);
    if (opening !== null && data.service_date < opening) {
      return errorResponse(422, "validation_error", INVALID, {
        service_date: `Esta sucursal recibe reservas desde el ${opening}.`,
      });
    }
    const key = request.headers.get("idempotency-key")?.trim();
    const keyHash = key ? createHash("sha256").update(key).digest("hex") : null;
    if (keyHash) {
      const repeated = await existingBooking(deps.db, scope, keyHash);
      if (repeated) return jsonResponse(201, bookingBody(repeated));
    }
    return await create(deps, scope, data, keyHash);
  } catch (error) {
    log.error("agente_reservas.internal_error", { message: errorMessage(error) });
    return errorResponse(500, "internal_error", "Algo falló de nuestro lado.");
  }
}

async function create(
  deps: AgentBookingDeps,
  scope: BookingScope,
  data: ReturnType<ReturnType<typeof bookingSchemaFor>["parse"]>,
  keyHash: string | null,
): Promise<Response> {
  const result = await createBooking(
    deps.db,
    {
      mode: data.mode,
      serviceDate: data.service_date,
      start: data.start,
      customerName: data.nombre,
      phoneE164: normalizePhone(data.telefono) ?? data.telefono,
      email: data.correo.toLowerCase(),
      bike: data.bicicleta,
      description: data.descripcion,
      comuna: data.comuna ?? null,
      address: data.direccion ?? null,
      ipHash: null,
      whatsappConsent: data.whatsapp_consentimiento,
      source: "whatsapp",
    },
    deps.now,
    scope,
  );
  if (!result.ok) {
    const message =
      result.code === "phone_limit"
        ? "Ese teléfono ya tiene una reserva próxima."
        : "El bloque ya no está disponible";
    return errorResponse(409, result.code, message);
  }
  if (keyHash) {
    await deps.db
      .insert(agentBookingKeys)
      .values({ branchId: scope.branchId, keyHash, bookingId: result.booking.id })
      .onConflictDoNothing();
  }
  try {
    await deps.onCreated?.(result.booking, result.cancelToken);
  } catch (error) {
    log.error("email.failed", { code: result.booking.code, message: errorMessage(error) });
  }
  return jsonResponse(201, bookingBody(result.booking));
}
