import { z } from "zod";
import { normalizePhone } from "../api/handlers.ts";
import { findCustomerByPhone } from "../taller/customers.ts";
import { formatOrderNumber, startReception, startReceptionSchema } from "../taller/orders.ts";
import { BIKE_TYPES } from "../taller/rules.ts";
import { int, nullable, str, strictObject } from "./tool-schema.ts";
import type { WriteTool } from "./tool-types.ts";

/** Iniciar una recepción desde WhatsApp (BG-D59): la orden queda en `creado`; firma y fotos, en la tablet. */

type ReceptionArgs = {
  cliente: { telefono: string; nombre: string | null; correo: string | null };
  bici: { marca: string; modelo: string; tipo: string; anio: number | null };
  servicio: string;
};
type ReceptionStored = { input: unknown; resumen: string };

const recibirBicicleta: WriteTool<ReceptionArgs, ReceptionStored> = {
  name: "recibir_bicicleta",
  kind: "write",
  description:
    "Propone iniciar la recepción de una bici: busca al cliente por teléfono (o lo crea con su nombre) y abre la orden en Creado. La firma y las fotos se completan en la tablet. La persona confirma después.",
  parameters: strictObject({
    cliente: strictObject({
      telefono: str("Celular del cliente"),
      nombre: nullable(str("Nombre del cliente; obligatorio si es nuevo")),
      correo: nullable(str("Correo del cliente; null si no se sabe")),
    }),
    bici: strictObject({
      marca: str("Marca"),
      modelo: str("Modelo"),
      tipo: str(`Tipo: ${BIKE_TYPES.join(", ")}`),
      anio: nullable(int("Año", 1980, 2100)),
    }),
    servicio: str("Servicio solicitado por el cliente"),
  }),
  input: z.object({
    cliente: z.object({
      telefono: z.string().trim().min(8).max(20),
      nombre: z.string().trim().min(2).max(120).nullable(),
      correo: z.string().trim().max(254).nullable(),
    }),
    bici: z.object({
      marca: z.string().trim().min(1).max(60),
      modelo: z.string().trim().min(1).max(80),
      tipo: z.string().trim().min(1).max(20),
      anio: z.number().int().min(1980).max(2100).nullable(),
    }),
    servicio: z.string().trim().min(1).max(2000),
  }),
  stored: z.object({ input: z.unknown(), resumen: z.string() }),
  async describe(ctx, args) {
    const phone = normalizePhone(args.cliente.telefono);
    if (!phone) return { ok: false, code: "validation_error", detail: "Teléfono inválido." };
    const tipo = args.bici.tipo.toLowerCase();
    if (!(BIKE_TYPES as readonly string[]).includes(tipo)) {
      return {
        ok: false,
        code: "validation_error",
        detail: `Tipo de bici: ${BIKE_TYPES.join(", ")}.`,
      };
    }
    const existing = await findCustomerByPhone(ctx.db, ctx.actor, phone);
    if (!existing && !args.cliente.nombre) {
      return { ok: false, code: "validation_error", detail: "Falta el nombre del cliente nuevo." };
    }
    const bike = {
      brand: args.bici.marca,
      model: args.bici.modelo,
      bikeType: tipo,
      year: args.bici.anio,
    };
    const input = existing
      ? { customerId: existing.id, bike, requestedService: args.servicio }
      : {
          customer: { name: args.cliente.nombre, phoneE164: phone, email: args.cliente.correo },
          bike,
          requestedService: args.servicio,
        };
    const parsed = startReceptionSchema.safeParse(input);
    if (!parsed.success) {
      return { ok: false, code: "validation_error", detail: parsed.error.issues[0]?.message };
    }
    const who = existing
      ? `${existing.name} (cliente existente)`
      : `${args.cliente.nombre} (cliente nuevo, ${phone})`;
    const resumen = `${args.bici.marca} ${args.bici.modelo} (${tipo}) de ${who}`;
    return {
      ok: true,
      summary: `Voy a recibir la ${resumen} para: «${args.servicio}». La orden queda en Creado; la firma y las fotos se completan en la tablet.`,
      stored: { input: parsed.data, resumen },
    };
  },
  async execute(ctx, stored) {
    const result = await startReception(ctx.db, ctx.actor, stored.input, ctx.now);
    if (!result.ok) return { ok: false, code: result.code };
    return {
      ok: true,
      text: `Orden ${formatOrderNumber(result.number)} creada. La firma y las fotos se completan en la tablet: /taller/ordenes/${result.orderId}/recepcion`,
    };
  },
};

export const RECEPTION_WRITE_TOOLS: readonly WriteTool<unknown, unknown>[] = [
  recibirBicicleta,
] as unknown as readonly WriteTool<unknown, unknown>[];
