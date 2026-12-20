import { mkdir, readFile, writeFile } from "node:fs/promises";
import { join } from "node:path";
import type { getGetnetUatEnv } from "../../lib/env.ts";
import { reference, saleSchema } from "./uat.ts";

export async function recordAttempt(
  directory: string,
  config: ReturnType<typeof getGetnetUatEnv>,
  input: unknown,
  create: boolean,
) {
  const sale = saleSchema.parse(input);
  const file = join(directory, `${reference(config, sale)}.json`);
  if (create) {
    await mkdir(directory, { recursive: true, mode: 0o700 });
    // Reservar antes del POST. Incluso un timeout conserva el bloqueo local.
    await writeFile(file, JSON.stringify(sale), { flag: "wx", mode: 0o600 });
  } else {
    const stored = saleSchema.parse(JSON.parse(await readFile(file, "utf8")));
    if (
      stored.amount !== sale.amount ||
      stored.employeeId !== sale.employeeId ||
      stored.ticketNumber !== sale.ticketNumber
    ) {
      throw new Error("La referencia no coincide con el intento original");
    }
  }
  return sale;
}
