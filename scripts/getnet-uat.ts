import { z } from "zod";
import { getGetnetUatEnv, EnvError } from "../src/lib/env.ts";
import { log } from "../src/lib/log.ts";
import { recordAttempt } from "../src/server/getnet/attempt.ts";
import { connectUat, reference, saleSchema } from "../src/server/getnet/uat.ts";

async function main() {
  const [action, ticketNumber, amount, employeeId, ...extra] = process.argv.slice(2);
  const mode = z.enum(["conexion", "venta", "consulta"]).parse(action);
  if (extra.length || (mode === "conexion" && ticketNumber !== undefined)) throw new Error();
  const config = getGetnetUatEnv();
  const client = await connectUat(config);
  if (mode === "conexion") {
    const connected = await client.check();
    log.info("getnet.uat.conexion", { connected });
    if (!connected) process.exitCode = 1;
    return;
  }
  const input = saleSchema.parse({
    ticketNumber,
    amount: Number(amount),
    employeeId: Number(employeeId),
  });
  const customId = reference(config, input);
  log.info("getnet.uat.referencia", { customId });
  if (mode === "venta" && !(await client.check())) {
    log.warn("getnet.uat.sin_conexion");
    process.exitCode = 1;
    return;
  }
  const sale = await recordAttempt(".getnet-uat", config, input, mode === "venta");
  const result = mode === "venta" ? await client.send(sale) : await client.lookup(sale);
  log.info("getnet.uat.resultado", result);
  if (result.status !== "approved") process.exitCode = 2;
}
main().catch((error: unknown) => {
  const detail =
    error instanceof EnvError
      ? error.message
      : "No se confirmó la operación. Revisa la configuración y usa consulta antes de repetir una venta.";
  log.error("getnet.uat.error", { detail });
  process.exitCode = 1;
});
