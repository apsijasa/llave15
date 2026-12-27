import { pathToFileURL } from "node:url";
import { drizzle } from "drizzle-orm/postgres-js";
import postgres from "postgres";
import { getDbEnv } from "../src/lib/env.ts";
import { seedDemoShop } from "../src/server/shops/demo-seed.ts";
import { DEMO_DATA } from "./demo-data.ts";

async function main(): Promise<number> {
  let client: ReturnType<typeof postgres> | undefined;
  let connected = false;
  try {
    client = postgres(getDbEnv().DATABASE_URL, { max: 1, connect_timeout: 5 });
    await client`select 1`;
    connected = true;
    const result = await seedDemoShop(drizzle({ client }), DEMO_DATA, new Date());
    console.log(JSON.stringify(result));
    return 0;
  } catch {
    // Nunca imprimir el error original: puede contener consultas, datos o credenciales.
    console.error(
      JSON.stringify({
        ok: false,
        code: connected ? "seed_failed" : "connection_failed",
        message: connected ? "No se pudo crear el taller demo" : "No se pudo conectar a la base",
      }),
    );
    return 2;
  } finally {
    await client?.end({ timeout: 1 }).catch(() => undefined);
  }
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  process.exitCode = await main();
}
