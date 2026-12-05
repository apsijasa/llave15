import { DateTime } from "luxon";
import { z } from "zod";
import { TIMEZONE, localToday } from "../../lib/time.ts";
import { agendaForDate } from "../admin/agenda.ts";
import type { SessionUser } from "../auth/admin-auth.ts";
import { can } from "../auth/permissions.ts";
import { MAX_BIKES_PER_BOOKING } from "../booking/rules.ts";
import type { BookingMode } from "../booking/rules.ts";
import { askAssistant } from "../library/assistant.ts";
import { cashStatus, dayPaymentsSummary } from "../taller/cash.ts";
import { adminDashboard } from "../taller/dashboard.ts";
import { freeBlocks, listUpcomingBookings } from "../taller/manual-booking.ts";
import { getProduct, listProducts } from "../taller/products.ts";
import { PAYMENT_METHOD_LABELS } from "../taller/rules.ts";
import { maskPhone } from "./auth-phone.ts";
import { bool, enumOf, int, nullable, str, strictObject } from "./tool-schema.ts";
import type { ReadTool } from "./tool-types.ts";

/** Herramientas de lectura sobre agenda, caja, inventario, panel y biblioteca. */

const DATE = z.string().regex(/^\d{4}-\d{2}-\d{2}$/, "Fecha aaaa-mm-dd");
const MODES = ["taller", "retiro"] as const satisfies readonly BookingMode[];

const localTime = (at: Date) => DateTime.fromJSDate(at).setZone(TIMEZONE).toFormat("HH:mm");

type BookingRow = Awaited<ReturnType<typeof agendaForDate>>[number];
function bookingSummary(actor: SessionUser, b: BookingRow) {
  return {
    codigo: b.code,
    fecha: b.serviceDate,
    hora: localTime(b.startsAt),
    modo: b.mode,
    bicis: b.bikeCount,
    estado: b.status,
    customerName: b.customerName,
    telefono: can(actor.role, "customers.manage") ? b.phoneE164 : maskPhone(b.phoneE164),
    bike: b.bike,
    description: b.description,
    comuna: b.comuna,
  };
}

const agenda: ReadTool<{ fecha: string }> = {
  name: "agenda",
  kind: "read",
  description: "Todas las reservas de un día, en cualquier estado, por hora de inicio.",
  parameters: strictObject({ fecha: str("Día en formato aaaa-mm-dd") }),
  input: z.object({ fecha: DATE }),
  async run({ db, actor }, { fecha }) {
    const rows = await agendaForDate(db, fecha, actor.branchId);
    return { fecha, reservas: rows.map((b) => bookingSummary(actor, b)) };
  },
};

const proximasReservas: ReadTool<{ dias: number }> = {
  name: "proximas_reservas",
  kind: "read",
  description: "Reservas confirmadas desde hoy, para los próximos días (1 a 14).",
  parameters: strictObject({ dias: int("Cuántos días desde hoy, 1 a 14", 1, 14) }),
  input: z.object({ dias: z.number().int().min(1).max(14) }),
  async run({ db, actor, now }, { dias }) {
    const rows = await listUpcomingBookings(db, localToday(now), dias, actor.branchId);
    return { desde: localToday(now), dias, reservas: rows.map((b) => bookingSummary(actor, b)) };
  },
};

const horasLibres: ReadTool<{ fecha: string; modo: BookingMode; bicis: number }> = {
  name: "horas_libres",
  kind: "read",
  description: "Horas de inicio libres para reservar en un día, según modo y cantidad de bicis.",
  parameters: strictObject({
    fecha: str("Día en formato aaaa-mm-dd"),
    modo: enumOf("taller = el cliente trae la bici; retiro = se retira a domicilio", MODES),
    bicis: int("Cantidad de bicicletas", 1, MAX_BIKES_PER_BOOKING),
  }),
  input: z.object({
    fecha: DATE,
    modo: z.enum(MODES),
    bicis: z.number().int().min(1).max(MAX_BIKES_PER_BOOKING),
  }),
  async run({ db, actor, now }, { fecha, modo, bicis }) {
    const blocks = await freeBlocks(db, fecha, modo, now, bicis, undefined, actor.branchId);
    return { fecha, modo, bicis, horas: blocks.map((block) => block.start) };
  },
};

const estadoCaja: ReadTool<Record<string, never>> = {
  name: "estado_caja",
  kind: "read",
  description: "Si la caja está abierta o cerrada y el resumen de pagos de hoy por medio de pago.",
  parameters: strictObject({}),
  input: z.object({}).strict(),
  async run({ db, actor, now }) {
    const status = await cashStatus(db, actor.branchId);
    const summary = await dayPaymentsSummary(db, actor, now);
    return {
      caja: status.mode,
      pagosHoy: Array.isArray(summary)
        ? summary.map((row) => ({
            medio: PAYMENT_METHOD_LABELS[row.method],
            montoClp: row.amountClp,
            cantidad: row.count,
          }))
        : { error: summary.code },
    };
  },
};

type ProductRow = Awaited<ReturnType<typeof listProducts>>[number];
function productSummary(p: ProductRow) {
  return {
    sku: p.sku,
    name: p.name,
    categoria: p.category,
    stock: p.stockQty,
    minimo: p.minStock,
    precioClp: p.forSale ? p.priceClp : null,
    usoInterno: !p.forSale,
    activo: p.isActive,
    ...("costClp" in p ? { costClp: p.costClp } : {}),
  };
}

const productos: ReadTool<{ q: string | null; soloBajos: boolean }> = {
  name: "productos",
  kind: "read",
  description:
    "Productos del inventario, con filtro de texto opcional y solo los bajo mínimo si se pide.",
  parameters: strictObject({
    q: nullable(str("Texto a buscar en SKU o nombre; null para todos")),
    soloBajos: bool("true para listar solo los productos con stock bajo el mínimo"),
  }),
  input: z.object({ q: z.string().trim().max(80).nullable(), soloBajos: z.boolean() }),
  async run({ db, actor }, { q, soloBajos }) {
    const rows = await listProducts(db, actor, { q: q ?? undefined, lowOnly: soloBajos });
    return { productos: rows.slice(0, 50).map(productSummary), total: rows.length };
  },
};

const producto: ReadTool<{ sku: string }> = {
  name: "producto",
  kind: "read",
  description: "Detalle de un producto por SKU exacto, con sus últimos movimientos de stock.",
  parameters: strictObject({ sku: str("SKU exacto del producto") }),
  input: z.object({ sku: z.string().trim().min(1).max(60) }),
  async run({ db, actor }, { sku }) {
    const match = (await listProducts(db, actor, { q: sku })).find(
      (p) => p.sku.toLowerCase() === sku.toLowerCase(),
    );
    const detail = match ? await getProduct(db, actor, match.id) : null;
    if (!detail) return { error: "not_found" };
    return {
      ...productSummary(detail),
      movimientos: detail.movements.slice(0, 10).map((m) => ({
        tipo: m.kind,
        cantidad: m.quantity,
        fecha: m.createdAt,
        autor: m.actorName,
        note: m.note,
        ...("unitCostClp" in m ? { unitCostClp: m.unitCostClp } : {}),
      })),
    };
  },
};

const panel: ReadTool<Record<string, never>> = {
  name: "panel",
  kind: "read",
  description:
    "Resumen del taller hoy: reservas, órdenes en taller, esperando aprobación o repuestos, listas para retirar, atrasadas y carga por mecánico.",
  parameters: strictObject({}),
  input: z.object({}).strict(),
  async run({ db, actor, now }) {
    const dashboard = await adminDashboard(db, actor, now);
    return dashboard ?? { error: "forbidden" };
  },
};

const consultaTecnica: ReadTool<{ pregunta: string }> = {
  name: "consulta_tecnica",
  kind: "read",
  description:
    "Pregunta técnica a la biblioteca del taller (torques, compatibilidades, procedimientos). Devuelve respuesta con fuentes.",
  parameters: strictObject({ pregunta: str("La pregunta técnica, completa") }),
  input: z.object({ pregunta: z.string().trim().min(3).max(2000) }),
  async run({ db, actor, now, deps }, { pregunta }) {
    const result = await askAssistant(
      db,
      actor,
      deps.library,
      { question: pregunta, scope: "biblioteca" },
      now,
    );
    if (!result.ok) return { error: result.code };
    return {
      answer: result.answer,
      confianza: result.confidence,
      estado: result.status,
      fuentes: result.citations.map((c) => c.ref),
      supuestos: result.assumptions,
      nextCheck: result.nextCheck,
    };
  },
};

export const SHOP_TOOLS: readonly ReadTool<unknown>[] = [
  agenda,
  proximasReservas,
  horasLibres,
  estadoCaja,
  productos,
  producto,
  panel,
  consultaTecnica,
] as readonly ReadTool<unknown>[];
