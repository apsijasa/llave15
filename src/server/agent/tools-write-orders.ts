import { z } from "zod";
import { can } from "../auth/permissions.ts";
import { formatOrderNumber } from "../taller/orders.ts";
import { isManualTransition, STATUS_LABELS } from "../taller/rules.ts";
import type { OrderStatus } from "../taller/rules.ts";
import {
  assignMechanic,
  changeOrderStatus,
  listMechanics,
  orderDetail,
  updateOrderNotes,
} from "../taller/status.ts";
import { enumOf, nullable, str, strictObject } from "./tool-schema.ts";
import { localDayMonth, type ToolContext, type WriteTool } from "./tool-types.ts";
import { orderIdByNumber } from "./tools-read-orders.ts";

/** Escrituras sobre órdenes (BG-D59): cambiar estado, asignar mecánico y anotar. */

const AGENT_STATUSES = [
  "diagnostico",
  "en_progreso",
  "esperando_repuesto",
  "en_pausa",
  "cancelada",
] as const satisfies readonly OrderStatus[];
const NOTE_FIELDS = ["diagnosis", "observations", "notes"] as const;
const NOTE_LABELS: Record<(typeof NOTE_FIELDS)[number], string> = {
  diagnosis: "diagnóstico",
  observations: "observaciones",
  notes: "notas",
};
const MODES = ["agregar", "reemplazar"] as const;
const NOTE_MAX = 2000;

type OrderHeader = NonNullable<Awaited<ReturnType<typeof loadOrder>>>;

/** Orden accesible de la sucursal, con cliente y bici para el resumen; `null` si no existe. */
async function loadOrder(ctx: ToolContext, numero: string) {
  const id = await orderIdByNumber(ctx.db, ctx.actor, numero);
  if (!id) return null;
  const detail = await orderDetail(ctx.db, ctx.actor, id);
  if (!detail.ok) return null;
  return { id, status: detail.order.status as OrderStatus, detail };
}

function describeOrder(header: OrderHeader): string {
  const { customer, bike, order } = header.detail;
  return `${formatOrderNumber(order.number)} (${customer.name}, ${bike.brand} ${bike.model})`;
}

const normalize = (value: string) =>
  value.normalize("NFD").replace(/[̀-ͯ]/g, "").toLowerCase().trim();

type StatusArgs = { numero: string; estado: (typeof AGENT_STATUSES)[number]; nota: string | null };
type StatusStored = StatusArgs & { id: string };
const cambiarEstadoOrden: WriteTool<StatusArgs, StatusStored> = {
  name: "cambiar_estado_orden",
  kind: "write",
  description:
    "Propone cambiar el estado de una orden (diagnóstico, en progreso, esperando repuesto, en pausa o cancelada), con una nota opcional. La persona confirma después.",
  parameters: strictObject({
    numero: str("Número de la orden, como OT-00012 o 12"),
    estado: enumOf("Estado destino", AGENT_STATUSES),
    nota: nullable(str("Nota breve para el historial; null si no hay")),
  }),
  input: z.object({
    numero: z.string().trim().min(1).max(12),
    estado: z.enum(AGENT_STATUSES),
    nota: z.string().trim().max(NOTE_MAX).nullable(),
  }),
  stored: z.object({
    id: z.uuid(),
    numero: z.string(),
    estado: z.enum(AGENT_STATUSES),
    nota: z.string().nullable(),
  }),
  async describe(ctx, args) {
    const order = await loadOrder(ctx, args.numero);
    if (!order) return { ok: false, code: "not_found" };
    if (args.estado === "cancelada" && !can(ctx.actor.role, "orders.cancel"))
      return { ok: false, code: "forbidden" };
    if (!isManualTransition(order.status, args.estado)) {
      return {
        ok: false,
        code: "invalid_transition",
        detail: `La orden está en ${STATUS_LABELS[order.status]}.`,
      };
    }
    if (
      order.status === "creado" &&
      args.estado !== "cancelada" &&
      order.detail.order.receivedAt === null
    ) {
      return { ok: false, code: "reception_pending" };
    }
    const nota = args.nota ? `, con la nota: «${args.nota}»` : "";
    return {
      ok: true,
      summary: `Voy a pasar la orden ${describeOrder(order)} de ${STATUS_LABELS[order.status]} a ${STATUS_LABELS[args.estado]}${nota}.`,
      stored: { ...args, id: order.id },
    };
  },
  async execute(ctx, stored) {
    const result = await changeOrderStatus(
      ctx.db,
      ctx.actor,
      stored.id,
      stored.estado,
      stored.nota,
      ctx.now,
    );
    if (!result.ok) return { ok: false, code: result.code };
    return {
      ok: true,
      text: `Listo: la orden ${stored.numero} quedó en ${STATUS_LABELS[stored.estado]}.`,
    };
  },
};

type AssignArgs = { numero: string; mecanico: string | null };
type AssignStored = {
  id: string;
  numero: string;
  mecanicoId: string | null;
  mecanicoNombre: string | null;
};
const asignarMecanico: WriteTool<AssignArgs, AssignStored> = {
  name: "asignar_mecanico",
  kind: "write",
  description:
    "Propone asignar una orden a un mecánico por su nombre (o parte), o quitarlo con null. La persona confirma después.",
  parameters: strictObject({
    numero: str("Número de la orden"),
    mecanico: nullable(
      str("Nombre o parte del nombre del mecánico; null para quitar la asignación"),
    ),
  }),
  input: z.object({
    numero: z.string().trim().min(1).max(12),
    mecanico: z.string().trim().min(1).max(80).nullable(),
  }),
  stored: z.object({
    id: z.uuid(),
    numero: z.string(),
    mecanicoId: z.uuid().nullable(),
    mecanicoNombre: z.string().nullable(),
  }),
  async describe(ctx, args) {
    const order = await loadOrder(ctx, args.numero);
    if (!order) return { ok: false, code: "not_found" };
    const numero = formatOrderNumber(order.detail.order.number);
    if (args.mecanico === null) {
      return {
        ok: true,
        summary: `Voy a quitar el mecánico de la orden ${describeOrder(order)}.`,
        stored: { id: order.id, numero, mecanicoId: null, mecanicoNombre: null },
      };
    }
    const wanted = normalize(args.mecanico);
    const matches = (await listMechanics(ctx.db, ctx.actor)).filter((m) =>
      normalize(m.name).includes(wanted),
    );
    if (matches.length === 0)
      return { ok: false, code: "not_found", detail: "Ningún mecánico con ese nombre." };
    if (matches.length > 1) {
      return { ok: false, code: "ambiguous", detail: matches.map((m) => m.name).join(", ") };
    }
    const [mechanic] = matches;
    if (!mechanic) return { ok: false, code: "not_found" };
    return {
      ok: true,
      summary: `Voy a asignar la orden ${describeOrder(order)} a ${mechanic.name}.`,
      stored: { id: order.id, numero, mecanicoId: mechanic.id, mecanicoNombre: mechanic.name },
    };
  },
  async execute(ctx, stored) {
    const result = await assignMechanic(ctx.db, ctx.actor, stored.id, stored.mecanicoId, ctx.now);
    if (!result.ok) return { ok: false, code: result.code };
    const text = stored.mecanicoNombre
      ? `Listo: la orden ${stored.numero} quedó asignada a ${stored.mecanicoNombre}.`
      : `Listo: la orden ${stored.numero} quedó sin mecánico.`;
    return { ok: true, text };
  },
};

type NoteArgs = {
  numero: string;
  campo: (typeof NOTE_FIELDS)[number];
  texto: string;
  modo: (typeof MODES)[number];
};
type NoteStored = {
  id: string;
  numero: string;
  campo: (typeof NOTE_FIELDS)[number];
  valor: string;
};
const anotarOrden: WriteTool<NoteArgs, NoteStored> = {
  name: "anotar_orden",
  kind: "write",
  description:
    "Propone agregar texto (o reemplazarlo) en el diagnóstico, las observaciones o las notas de una orden. La persona confirma después.",
  parameters: strictObject({
    numero: str("Número de la orden"),
    campo: enumOf(
      "diagnosis = diagnóstico; observations = observaciones; notes = notas internas",
      NOTE_FIELDS,
    ),
    texto: str("Texto a anotar"),
    modo: enumOf("agregar = al final de lo que hay; reemplazar = borra lo anterior", MODES),
  }),
  input: z.object({
    numero: z.string().trim().min(1).max(12),
    campo: z.enum(NOTE_FIELDS),
    texto: z.string().trim().min(1).max(NOTE_MAX),
    modo: z.enum(MODES),
  }),
  stored: z.object({
    id: z.uuid(),
    numero: z.string(),
    campo: z.enum(NOTE_FIELDS),
    valor: z.string().max(NOTE_MAX),
  }),
  async describe(ctx, args) {
    const order = await loadOrder(ctx, args.numero);
    if (!order) return { ok: false, code: "not_found" };
    const current = order.detail.order[args.campo] ?? "";
    const line = `— ${localDayMonth(ctx.now)} vía WhatsApp: ${args.texto}`;
    const valor =
      args.modo === "agregar" && current
        ? `${current}\n${line}`
        : args.modo === "agregar"
          ? line
          : args.texto;
    if (valor.length > NOTE_MAX)
      return { ok: false, code: "validation_error", detail: "El texto supera el máximo." };
    const verb = args.modo === "agregar" ? "agregar a" : "reemplazar";
    const label = NOTE_LABELS[args.campo];
    return {
      ok: true,
      summary: `Voy a ${verb} ${args.modo === "agregar" ? `${label} de` : `${label} en`} la orden ${describeOrder(order)}: «${args.texto}».`,
      stored: {
        id: order.id,
        numero: formatOrderNumber(order.detail.order.number),
        campo: args.campo,
        valor,
      },
    };
  },
  async execute(ctx, stored) {
    const result = await updateOrderNotes(
      ctx.db,
      ctx.actor,
      stored.id,
      { [stored.campo]: stored.valor },
      ctx.now,
    );
    if (!result.ok) return { ok: false, code: result.code };
    return {
      ok: true,
      text: `Listo: anoté en ${NOTE_LABELS[stored.campo]} de la orden ${stored.numero}.`,
    };
  },
};

export const ORDER_WRITE_TOOLS: readonly WriteTool<unknown, unknown>[] = [
  cambiarEstadoOrden,
  asignarMecanico,
  anotarOrden,
] as unknown as readonly WriteTool<unknown, unknown>[];
