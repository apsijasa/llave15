import { and, eq, sql } from "drizzle-orm";
import { z } from "zod";
import type { SessionUser } from "../auth/admin-auth.ts";
import { applyAdminAction } from "../admin/agenda.ts";
import { MAX_BIKES_PER_BOOKING } from "../booking/rules.ts";
import type { BookingMode } from "../booking/rules.ts";
import { rescheduleBooking } from "../booking/reschedule-booking.ts";
import type { AppDb } from "../db/client.ts";
import { bookings } from "../db/schema.ts";
import { scopeForBranch } from "../shops/scope.ts";
import {
  createManualBooking,
  freeBlocks,
  manualBookingSchemaFor,
} from "../taller/manual-booking.ts";
import { enumOf, int, nullable, str, strictObject } from "./tool-schema.ts";
import { humanDate, localTime, type ToolContext, type WriteTool } from "./tool-types.ts";

/** Escrituras sobre reservas (BG-D62): crear, cancelar y reprogramar, siempre por el dominio. */

const MODES = ["taller", "retiro"] as const satisfies readonly BookingMode[];
const DATE = z.string().regex(/^\d{4}-\d{2}-\d{2}$/, "Fecha aaaa-mm-dd");
const TIME = z.string().regex(/^(?:[01]\d|2[0-3]):[0-5]\d$/, "Hora HH:mm");

/** Código de reserva → fila de la sucursal del actor, o `null`. Único traductor propio del agente. */
export async function bookingIdByCode(db: AppDb, actor: SessionUser, code: string) {
  const [row] = await db
    .select({
      id: bookings.id,
      code: bookings.code,
      mode: bookings.mode,
      bikeCount: bookings.bikeCount,
      status: bookings.status,
      serviceDate: bookings.serviceDate,
      startsAt: bookings.startsAt,
      customerName: bookings.customerName,
    })
    .from(bookings)
    .where(
      and(
        eq(bookings.branchId, actor.branchId),
        eq(sql`upper(${bookings.code})`, code.trim().toUpperCase()),
      ),
    )
    .limit(1);
  return row ?? null;
}

async function hourIsFree(
  ctx: ToolContext,
  fecha: string,
  modo: BookingMode,
  hora: string,
  bicis: number,
  excludeId?: string,
): Promise<boolean> {
  const blocks = await freeBlocks(
    ctx.db,
    fecha,
    modo,
    ctx.now,
    bicis,
    excludeId,
    ctx.actor.branchId,
  );
  return blocks.some((block) => block.start === hora);
}

type CreateArgs = {
  fecha: string;
  hora: string;
  nombre: string;
  telefono: string;
  bicicleta: string;
  descripcion: string;
  modo: BookingMode;
  comuna: string | null;
  direccion: string | null;
  bicis: number;
};
type CreateStored = Record<string, unknown>;
const crearReserva: WriteTool<CreateArgs, CreateStored> = {
  name: "crear_reserva",
  kind: "write",
  description:
    "Propone una reserva nueva para un cliente en una hora libre. Para retiro a domicilio hacen falta comuna y dirección. La persona confirma después.",
  parameters: strictObject({
    fecha: str("Día en formato aaaa-mm-dd"),
    hora: str("Hora de inicio HH:mm (bloques de media hora)"),
    nombre: str("Nombre del cliente"),
    telefono: str("Celular del cliente"),
    bicicleta: str("Marca y tipo de bici"),
    descripcion: str("Qué necesita la bici"),
    modo: enumOf("taller = el cliente la trae; retiro = se retira a domicilio", MODES),
    comuna: nullable(str("Comuna de retiro; null en modo taller")),
    direccion: nullable(str("Dirección de retiro; null en modo taller")),
    bicis: int("Cantidad de bicicletas", 1, MAX_BIKES_PER_BOOKING),
  }),
  input: z.object({
    fecha: DATE,
    hora: TIME,
    nombre: z.string().trim().min(2).max(80),
    telefono: z.string().trim().min(8).max(20),
    bicicleta: z.string().trim().min(2).max(120),
    descripcion: z.string().trim().min(5).max(1000),
    modo: z.enum(MODES),
    comuna: z.string().trim().max(60).nullable(),
    direccion: z.string().trim().max(200).nullable(),
    bicis: z.number().int().min(1).max(MAX_BIKES_PER_BOOKING),
  }),
  stored: z.record(z.string(), z.unknown()),
  async describe(ctx, args) {
    const scope = await scopeForBranch(ctx.db, ctx.actor.branchId);
    if (!scope) return { ok: false, code: "forbidden" };
    const form: CreateStored = {
      mode: args.modo,
      service_date: args.fecha,
      start: args.hora,
      nombre: args.nombre,
      telefono: args.telefono,
      bicicleta: args.bicicleta,
      descripcion: args.descripcion,
      bicis: args.bicis,
      comuna: args.comuna,
      direccion: args.direccion,
      source: "whatsapp",
      consentimiento: true,
    };
    const parsed = manualBookingSchemaFor(scope.config).safeParse(form);
    if (!parsed.success) {
      return { ok: false, code: "validation_error", detail: parsed.error.issues[0]?.message };
    }
    if (!(await hourIsFree(ctx, args.fecha, args.modo, args.hora, args.bicis))) {
      return { ok: false, code: "slot_unavailable" };
    }
    const where =
      args.modo === "retiro" ? ` con retiro en ${args.direccion}, ${args.comuna}` : " en el taller";
    const count = args.bicis > 1 ? `${args.bicis} bicis` : "1 bici";
    return {
      ok: true,
      summary: `Voy a reservar para ${args.nombre} (${args.telefono}) el ${humanDate(args.fecha)} a las ${args.hora}${where}, ${count}: ${args.bicicleta}, «${args.descripcion}».`,
      stored: form,
    };
  },
  async execute(ctx, stored) {
    const result = await createManualBooking(ctx.db, ctx.actor, stored, ctx.now);
    if (!result.ok) return { ok: false, code: result.code };
    const { booking } = result;
    return {
      ok: true,
      text: `Reserva ${booking.code} creada para el ${humanDate(booking.serviceDate)} a las ${localTime(booking.startsAt)}.`,
    };
  },
};

type CodeArgs = { codigo: string };
type CancelStored = { id: string; codigo: string };
const cancelarReserva: WriteTool<CodeArgs, CancelStored> = {
  name: "cancelar_reserva",
  kind: "write",
  description:
    "Propone cancelar una reserva confirmada por su código. La persona confirma después.",
  parameters: strictObject({ codigo: str("Código de la reserva") }),
  input: z.object({ codigo: z.string().trim().min(3).max(20) }),
  stored: z.object({ id: z.uuid(), codigo: z.string() }),
  async describe(ctx, args) {
    const booking = await bookingIdByCode(ctx.db, ctx.actor, args.codigo);
    if (!booking) return { ok: false, code: "not_found" };
    if (booking.status !== "confirmed") return { ok: false, code: "invalid_transition" };
    return {
      ok: true,
      summary: `Voy a cancelar la reserva ${booking.code} de ${booking.customerName} (${humanDate(booking.serviceDate)} a las ${localTime(booking.startsAt)}).`,
      stored: { id: booking.id, codigo: booking.code },
    };
  },
  async execute(ctx, stored) {
    const result = await applyAdminAction(
      ctx.db,
      stored.id,
      "cancelar",
      ctx.now,
      ctx.actor,
      ctx.actor.branchId,
    );
    if (!result.ok) return { ok: false, code: result.code };
    return { ok: true, text: `Listo: la reserva ${stored.codigo} quedó cancelada.` };
  },
};

type RescheduleArgs = { codigo: string; fecha: string; hora: string };
type RescheduleStored = RescheduleArgs & { id: string };
const reprogramarReserva: WriteTool<RescheduleArgs, RescheduleStored> = {
  name: "reprogramar_reserva",
  kind: "write",
  description: "Propone mover una reserva a otra fecha y hora libres. La persona confirma después.",
  parameters: strictObject({
    codigo: str("Código de la reserva"),
    fecha: str("Nuevo día aaaa-mm-dd"),
    hora: str("Nueva hora HH:mm"),
  }),
  input: z.object({ codigo: z.string().trim().min(3).max(20), fecha: DATE, hora: TIME }),
  stored: z.object({ id: z.uuid(), codigo: z.string(), fecha: DATE, hora: TIME }),
  async describe(ctx, args) {
    const booking = await bookingIdByCode(ctx.db, ctx.actor, args.codigo);
    if (!booking) return { ok: false, code: "not_found" };
    if (booking.status !== "confirmed") return { ok: false, code: "invalid_transition" };
    const mode = booking.mode as BookingMode;
    if (!(await hourIsFree(ctx, args.fecha, mode, args.hora, booking.bikeCount, booking.id))) {
      return { ok: false, code: "slot_unavailable" };
    }
    return {
      ok: true,
      summary: `Voy a mover la reserva ${booking.code} de ${booking.customerName} del ${humanDate(booking.serviceDate)} a las ${localTime(booking.startsAt)} al ${humanDate(args.fecha)} a las ${args.hora}.`,
      stored: { ...args, codigo: booking.code, id: booking.id },
    };
  },
  async execute(ctx, stored) {
    const result = await rescheduleBooking(
      ctx.db,
      ctx.actor,
      { bookingId: stored.id, serviceDate: stored.fecha, start: stored.hora },
      ctx.now,
    );
    if (!result.ok) return { ok: false, code: result.code };
    return {
      ok: true,
      text: `Listo: la reserva ${stored.codigo} quedó para el ${humanDate(stored.fecha)} a las ${stored.hora}.`,
    };
  },
};

export const BOOKING_WRITE_TOOLS: readonly WriteTool<unknown, unknown>[] = [
  crearReserva,
  cancelarReserva,
  reprogramarReserva,
] as unknown as readonly WriteTool<unknown, unknown>[];
