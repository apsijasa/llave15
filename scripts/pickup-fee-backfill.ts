// Agrega el recargo de retiro a domicilio a las órdenes abiertas que se crearon antes de que la
// recepción lo cargara sola. Sin --apply solo cuenta (no escribe). Sale 0 (ok) o 2 (error).
// Imprime solo conteos; nunca datos personales ni credenciales.
import { drizzle } from "drizzle-orm/postgres-js";
import postgres from "postgres";
import { getDbEnv } from "../src/lib/env.ts";
import {
  backfillPickupFees,
  findOrdersMissingPickupFee,
} from "../src/server/taller/pickup-fee-backfill.ts";

function safeMessage(error: unknown): string {
  const message = error instanceof Error ? error.message : String(error);
  return message.replace(/postgres(ql)?:\/\/\S+/gi, "postgres://…");
}

const apply = process.argv.includes("--apply");
let client: ReturnType<typeof postgres> | undefined;
let exitCode = 2;
try {
  client = postgres(getDbEnv().DATABASE_URL, { max: 1, connect_timeout: 10 });
  const db = drizzle({ client });
  const pending = await findOrdersMissingPickupFee(db);
  const total = pending.reduce((sum, order) => sum + order.feeClp, 0);
  console.log(`Órdenes abiertas sin recargo de retiro: ${pending.length} (total ${total} CLP).`);
  if (apply) {
    const done = await backfillPickupFees(db, new Date());
    console.log(`Líneas agregadas: ${done}.`);
  } else {
    console.log("Simulación: no se escribió nada. Usa --apply para agregarlas.");
  }
  exitCode = 0;
} catch (error) {
  console.error(`No se pudo completar: ${safeMessage(error)}`);
} finally {
  await client?.end({ timeout: 5 }).catch(() => undefined);
}
process.exit(exitCode);
