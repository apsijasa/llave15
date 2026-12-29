import { eq } from "drizzle-orm";
import type { AppDb } from "../db/client.ts";
import { users } from "../db/schema.ts";

/** «Omitir» y «Terminar»: el recorrido de bienvenida no se vuelve a mostrar solo. */
export async function dismissTour(db: AppDb, userId: string, now: Date): Promise<void> {
  await db.update(users).set({ tourPending: false, updatedAt: now }).where(eq(users.id, userId));
}
