import { createHash } from "node:crypto";
import { and, desc, eq, gt, inArray } from "drizzle-orm";
import { getGetnetUatEnv, getSmartPosMode } from "../../lib/env.ts";
import type { SessionUser } from "../auth/admin-auth.ts";
import type { AppDb } from "../db/client.ts";
import { smartPosTests as tests } from "../db/schema-getnet.ts";

type Actor = Pick<SessionUser, "id" | "branchId">;
type Attempt = typeof tests.$inferSelect;
type Scope = Pick<Attempt, "branchId" | "userId" | "environment" | "device">;

export function testScope(user: Actor): Scope | null {
  const environment = getSmartPosMode(user.branchId);
  if (environment === "incomplete") return null;
  let device = "local";
  if (environment === "uat") {
    const { clientId, terminal } = getGetnetUatEnv();
    device = createHash("sha256")
      .update(JSON.stringify([clientId, terminal]))
      .digest("hex");
  }
  return { branchId: user.branchId, userId: user.id, environment, device };
}

function visible(scope: Scope, now: Date) {
  return and(
    eq(tests.branchId, scope.branchId),
    eq(tests.userId, scope.userId),
    eq(tests.environment, scope.environment),
    eq(tests.device, scope.device),
    gt(tests.expiresAt, now),
  );
}

function asState(row: Attempt) {
  return {
    ticket: row.ticket,
    amount: row.amount,
    status: row.status,
    expires: row.expiresAt.getTime(),
  };
}

export async function findTest(db: AppDb, scope: Scope, ticket: string, now: Date) {
  const [row] = await db
    .select()
    .from(tests)
    .where(and(visible(scope, now), eq(tests.ticket, ticket)))
    .limit(1);
  return row ? asState(row) : null;
}

export async function recentTests(db: AppDb, scope: Scope, now: Date) {
  return db
    .select({
      ticket: tests.ticket,
      amount: tests.amount,
      status: tests.status,
      createdAt: tests.createdAt,
    })
    .from(tests)
    .where(visible(scope, now))
    .orderBy(desc(tests.createdAt), desc(tests.id))
    .limit(10);
}

/** El INSERT se confirma antes del primer contacto con Getnet. Solo el ganador puede enviar. */
export async function reserveTest(
  db: AppDb,
  scope: Scope,
  input: { ticket: string; amount: number; expires: number },
  now: Date,
) {
  const [row] = await db
    .insert(tests)
    .values({
      ...scope,
      ticket: input.ticket,
      amount: input.amount,
      status: "unknown",
      expiresAt: new Date(input.expires),
      createdAt: now,
      updatedAt: now,
    })
    .onConflictDoNothing({ target: tests.ticket })
    .returning({ id: tests.id });
  return Boolean(row);
}

/** Una consulta tardía no puede reemplazar una respuesta definitiva. */
export async function saveResult(
  db: AppDb,
  scope: Scope,
  ticket: string,
  status: Attempt["status"],
  now: Date,
) {
  const [row] = await db
    .update(tests)
    .set({ status, updatedAt: now })
    .where(
      and(
        visible(scope, now),
        eq(tests.ticket, ticket),
        inArray(tests.status, ["unknown", "pending"]),
      ),
    )
    .returning();
  return row ? asState(row) : findTest(db, scope, ticket, now);
}
