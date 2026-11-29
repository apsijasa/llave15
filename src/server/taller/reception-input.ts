import { z } from "zod";
import { bikeFormSchema } from "./bikes.ts";
import { customerFormSchema } from "./customers.ts";

export const startReceptionSchema = z
  .object({
    estimateId: z.uuid().nullable().default(null),
    bookingId: z.uuid({ error: "Selecciona una reserva válida." }).nullable().default(null),
    customerId: z.uuid({ error: "Selecciona un cliente válido." }).nullable().default(null),
    customer: customerFormSchema.optional(),
    bikeId: z.uuid({ error: "Selecciona una bicicleta válida." }).nullable().default(null),
    bike: bikeFormSchema.optional(),
    requestedService: z
      .string({ error: "Ingresa el servicio solicitado." })
      .trim()
      .min(1, "Ingresa el servicio solicitado.")
      .max(2000, "El servicio solicitado no puede superar los 2000 caracteres."),
  })
  .refine((input) => Boolean(input.customerId) !== Boolean(input.customer), {
    path: ["customerId"],
    message: "Selecciona un cliente o ingresa uno nuevo.",
  })
  .refine((input) => !input.estimateId || Boolean(input.customerId), {
    path: ["customerId"],
    message: "Selecciona el cliente de la cotización.",
  })
  .refine((input) => !input.estimateId || input.customer === undefined, {
    path: ["customer"],
    message: "Usa la ficha del cliente de la cotización.",
  })
  .refine((input) => Boolean(input.bikeId) !== Boolean(input.bike), {
    path: ["bikeId"],
    message: "Selecciona una bicicleta o ingresa una nueva.",
  });
export type ReceptionInput = z.infer<typeof startReceptionSchema>;
export type ReceptionFailure =
  | {
      ok: false;
      code:
        | "forbidden"
        | "booking_taken"
        | "not_found"
        | "validation_error"
        | "estimate_unavailable"
        | "pricing_mode_changed"
        | "product_unavailable"
        | "out_of_stock";
    }
  | { ok: false; code: "duplicate"; existing: { id: string; name: string } | null };
export type ReceptionResult = { ok: true; orderId: string; number: number } | ReceptionFailure;
export class ReceptionError extends Error {
  result: ReceptionFailure;
  constructor(result: ReceptionFailure) {
    super("No se pudo iniciar la recepción.");
    this.result = result;
  }
}
