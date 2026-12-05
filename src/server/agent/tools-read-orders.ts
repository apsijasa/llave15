import { and, eq, isNull } from "drizzle-orm";
import { z } from "zod";
import { normalizePhone } from "../api/handlers.ts";
import type { SessionUser } from "../auth/admin-auth.ts";
import { can } from "../auth/permissions.ts";
import type { AppDb } from "../db/client.ts";
import { workOrders } from "../db/schema-orders.ts";
import { findCustomerByPhone } from "../taller/customers.ts";
import { listItems } from "../taller/items.ts";
import { formatOrderNumber } from "../taller/orders.ts";
import { statusLabel } from "../taller/rules.ts";
import { searchTaller } from "../taller/search.ts";
import {
  canAccessOrder,
  listMechanics,
  listOrdersPage,
  orderDetail,
  orderScopeSchema,
} from "../taller/status.ts";
import { maskPhone } from "./auth-phone.ts";
import { enumOf, int, str, strictObject } from "./tool-schema.ts";
import type { ReadTool, ToolContext } from "./tool-types.ts";

/** Herramientas de lectura sobre clientes y órdenes; cada una llama al dominio con el actor real. */

const ORDER_NUMBER = /^\s*(?:ot-?)?0*(\d{1,6})\s*$/i;

/** `OT-00012`, `ot12` o `12` → id de la orden de la sucursal, si el actor puede verla. */
export async function orderIdByNumber(
  db: AppDb,
  actor: SessionUser,
  numero: string,
): Promise<string | null> {
  const match = ORDER_NUMBER.exec(numero);
  if (!match) return null;
  const [order] = await db
    .select({
      id: workOrders.id,
      status: workOrders.status,
      assignedMechanicId: workOrders.assignedMechanicId,
    })
    .from(workOrders)
    .where(
      and(
        eq(workOrders.branchId, actor.branchId),
        eq(workOrders.number, Number(match[1])),
        isNull(workOrders.voidedAt),
      ),
    )
    .limit(1);
  if (!order || !canAccessOrder(actor, order)) return null;
  return order.id;
}

function contact(actor: SessionUser, row: { phoneE164?: string | null; email?: string | null }) {
  if (can(actor.role, "customers.manage")) return { telefono: row.phoneE164, correo: row.email };
  return { telefono: row.phoneE164 ? maskPhone(row.phoneE164) : null };
}

const buscar: ReadTool<{ q: string }> = {
  name: "buscar",
  kind: "read",
  description:
    "Busca clientes por nombre, teléfono o RUT, o una orden por su número (OT-00012). Devuelve coincidencias resumidas.",
  parameters: strictObject({ q: str("Texto a buscar: nombre, teléfono, RUT o número de orden") }),
  input: z.object({ q: z.string().trim().min(1).max(80) }),
  async run({ db, actor }, { q }) {
    const result = await searchTaller(db, actor, q);
    return {
      clientes: result.customers.map((c) => ({ name: c.name, ...contact(actor, c) })),
      ordenes: result.orders.map((o) => ({
        numero: o.label,
        estado: o.status,
        estadoEtiqueta: statusLabel(o.status),
      })),
    };
  },
};

const clientePorTelefono: ReadTool<{ telefono: string }> = {
  name: "cliente_por_telefono",
  kind: "read",
  description: "Busca un cliente por su teléfono celular chileno y devuelve su ficha resumida.",
  parameters: strictObject({ telefono: str("Teléfono del cliente, con o sin +56") }),
  input: z.object({ telefono: z.string().min(8).max(20) }),
  async run({ db, actor }, { telefono }) {
    const e164 = normalizePhone(telefono);
    if (!e164) return { error: "validation_error" };
    const customer = await findCustomerByPhone(db, actor, e164);
    if (!customer) return { error: "not_found" };
    return {
      name: customer.name,
      ...contact(actor, customer),
      ...(can(actor.role, "customers.manage") ? { rut: customer.rut } : {}),
      notes: customer.notes,
      clienteDesde: customer.createdAt,
    };
  },
};

async function orderSummary(ctx: ToolContext, id: string) {
  const detail = await orderDetail(ctx.db, ctx.actor, id);
  if (!detail.ok) return { error: detail.code };
  const { order, bike, customer, history } = detail;
  const items = await listItems(ctx.db, ctx.actor, id);
  return {
    numero: formatOrderNumber(order.number),
    estado: order.status,
    estadoEtiqueta: statusLabel(order.status),
    cliente: { name: customer.name, ...contact(ctx.actor, customer) },
    bici: { brand: bike.brand, model: bike.model, tipo: bike.bikeType, anio: bike.year },
    mecanico: detail.mechanicName,
    requestedService: order.requestedService,
    diagnosis: order.diagnosis,
    observations: order.observations,
    notes: order.notes,
    lineas: items.map((item) => ({
      tipo: item.kind,
      description: item.description,
      cantidad: item.quantity,
      precioUnitarioClp: item.unitPriceClp,
      ...("unitCostClp" in item ? { unitCostClp: item.unitCostClp } : {}),
    })),
    regimen: order.pricingMode,
    totalClp: order.totalClp,
    pagadoClp: order.paidClp,
    entregaEstimada: order.estimatedDeliveryDate,
    recibidaEl: order.receivedAt,
    entregadaEl: order.deliveredAt,
    garantiaDe: detail.warrantyOfNumber ? formatOrderNumber(detail.warrantyOfNumber) : null,
    historial: history.map((h) => ({
      estado: h.history.toStatus,
      fecha: h.history.createdAt,
      autor: h.authorName,
      note: h.history.note,
    })),
  };
}

const detalleOrden: ReadTool<{ numero: string }> = {
  name: "detalle_orden",
  kind: "read",
  description:
    "Detalle completo de una orden de trabajo por su número: estado, cliente, bici, mecánico, líneas, totales e historial.",
  parameters: strictObject({ numero: str("Número de la orden, como OT-00012 o 12") }),
  input: z.object({
    numero: z
      .union([z.string(), z.number().int()])
      .transform(String)
      .pipe(z.string().trim().min(1).max(12)),
  }),
  async run(ctx, { numero }) {
    const id = await orderIdByNumber(ctx.db, ctx.actor, numero);
    if (!id) return { error: "not_found" };
    return orderSummary(ctx, id);
  },
};

const SCOPES = ["open", "all", "mine"] as const;
const listarOrdenes: ReadTool<{ alcance: (typeof SCOPES)[number]; pagina: number }> = {
  name: "listar_ordenes",
  kind: "read",
  description:
    "Lista las órdenes del taller: open = abiertas, all = todas, mine = asignadas a quien pregunta. De a una página.",
  parameters: strictObject({
    alcance: enumOf("Qué órdenes listar", SCOPES),
    pagina: int("Página, desde 1", 1, 500),
  }),
  input: z.object({ alcance: z.enum(SCOPES), pagina: z.number().int().min(1).max(500) }),
  async run({ db, actor }, { alcance, pagina }) {
    const scope = orderScopeSchema.parse({ scope: alcance }).scope;
    const page = await listOrdersPage(db, actor, { scope }, pagina);
    return {
      pagina: page.info,
      ordenes: page.rows.map((row) => ({
        numero: formatOrderNumber(row.order.number),
        estado: row.order.status,
        estadoEtiqueta: statusLabel(row.order.status),
        customerName: row.customerName,
        bike: `${row.bikeBrand} ${row.bikeModel}`.trim(),
        entregaEstimada: row.order.estimatedDeliveryDate,
        totalClp: row.order.totalClp,
      })),
    };
  },
};

const mecanicos: ReadTool<Record<string, never>> = {
  name: "mecanicos",
  kind: "read",
  description: "Mecánicos activos del taller, con su nombre.",
  parameters: strictObject({}),
  input: z.object({}).strict(),
  async run({ db, actor }) {
    const rows = await listMechanics(db, actor);
    return { mecanicos: rows.map((m) => ({ name: m.name, idCorto: m.id.slice(0, 8) })) };
  },
};

export const ORDER_TOOLS: readonly ReadTool<unknown>[] = [
  buscar,
  clientePorTelefono,
  detalleOrden,
  listarOrdenes,
  mecanicos,
] as readonly ReadTool<unknown>[];
