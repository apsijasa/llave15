import { and, desc, eq, gte, isNull, lt, lte, sql } from "drizzle-orm";
import { DateTime } from "luxon";
import { z } from "zod";
import { localToday, TIMEZONE } from "../../lib/time.ts";
import type { SessionUser } from "../auth/admin-auth.ts";
import { can } from "../auth/permissions.ts";
import { HOLIDAYS } from "../booking/holidays.ts";
import type { AppDb } from "../db/client.ts";
import { incomeGoals } from "../db/schema-goals.ts";
import { payments } from "../db/schema-payments.ts";
import { shops } from "../db/schema-shops.ts";
import { branches } from "../db/schema.ts";
import { recordAudit } from "./audit.ts";
import {
  goalStatus,
  monthDayCounts,
  monthStart,
  parseGoalAmount,
  projectIncome,
  requiredDaily,
} from "./income-goal-rules.ts";

export type IncomeGoalProgress = {
  month: string;
  today: string;
  goalClp: number | null;
  incomeClp: number;
  progressPct: number | null;
  expectedPct: number;
  days: { total: number; elapsed: number; remaining: number };
  projectedClp: number | null;
  requiredDailyClp: number | null;
  status: ReturnType<typeof goalStatus>;
  history: { month: string; goalClp: number; incomeClp: number; progressPct: number }[];
};
type SaveResult =
  | { ok: true }
  | { ok: false; code: "forbidden" }
  | {
      ok: false;
      code: "validation_error";
      fields: { amount: string };
    };
const inputSchema = z.object({
  amount: z
    .string()
    .transform(parseGoalAmount)
    .refine((value) => value !== null),
});

export async function setIncomeGoal(
  db: AppDb,
  actor: SessionUser,
  input: { amount: string },
  now: Date,
): Promise<SaveResult> {
  if (!can(actor.role, "shop.manage")) return { ok: false, code: "forbidden" };
  const parsed = inputSchema.safeParse(input);
  if (!parsed.success || parsed.data.amount === null)
    return {
      ok: false,
      code: "validation_error",
      fields: { amount: "Escribe un monto en pesos, sin decimales." },
    };
  const month = monthStart(localToday(now));
  const amountClp = parsed.data.amount;
  await db.transaction(async (tx) => {
    const [row] = await tx
      .insert(incomeGoals)
      .values({
        branchId: actor.branchId,
        month,
        amountClp,
        updatedBy: actor.id,
        createdAt: now,
        updatedAt: now,
      })
      .onConflictDoUpdate({
        target: [incomeGoals.branchId, incomeGoals.month],
        set: { amountClp, updatedBy: actor.id, updatedAt: now },
      })
      .returning({ id: incomeGoals.id });
    if (!row) throw new Error("No se pudo guardar la meta.");
    await recordAudit(
      tx,
      {
        branchId: actor.branchId,
        actorUserId: actor.id,
        action: "income_goal.saved",
        entity: "income_goal",
        entityId: row.id,
        details: { month, amountClp },
      },
      now,
    );
  });
  return { ok: true };
}
async function goalsThrough(db: AppDb, actor: SessionUser, month: string) {
  return db
    .select()
    .from(incomeGoals)
    .where(and(eq(incomeGoals.branchId, actor.branchId), lte(incomeGoals.month, month)))
    .orderBy(desc(incomeGoals.month));
}
export async function myIncomeGoal(
  db: AppDb,
  actor: SessionUser,
  now: Date,
): Promise<{ amountClp: number | null; sinceMonth: string | null } | null> {
  if (!can(actor.role, "shop.manage")) return null;
  const [row] = await goalsThrough(db, actor, monthStart(localToday(now)));
  return { amountClp: row?.amountClp || null, sinceMonth: row?.month ?? null };
}
/** Una sola consulta para los pagos del mes actual y los seis anteriores, agrupados en Santiago. */
async function monthlyIncome(db: AppDb, actor: SessionUser, from: DateTime, today: string) {
  const month =
    sql<string>`to_char(date_trunc('month', ${payments.receivedAt} at time zone ${TIMEZONE}), 'YYYY-MM-DD')`.as(
      "income_month",
    );
  return db
    .select({
      month,
      incomeClp: sql<number>`coalesce(sum(${payments.amountClp}), 0)`.mapWith(Number),
    })
    .from(payments)
    .where(
      and(
        eq(payments.branchId, actor.branchId),
        isNull(payments.voidedAt),
        gte(payments.receivedAt, from.toJSDate()),
        lt(
          payments.receivedAt,
          DateTime.fromISO(today, { zone: TIMEZONE }).plus({ days: 1 }).startOf("day").toJSDate(),
        ),
      ),
    )
    .groupBy(sql`income_month`);
}
function goalHistory(
  month: DateTime,
  goals: (typeof incomeGoals.$inferSelect)[],
  income: { month: string; incomeClp: number }[],
) {
  return Array.from(
    { length: 6 },
    (_, index) => month.minus({ months: index + 1 }).toISODate() ?? "",
  ).flatMap((month) => {
    const goalClp = goals.find((row) => row.month <= month)?.amountClp ?? 0;
    if (!goalClp) return [];
    const incomeClp = income.find((row) => row.month === month)?.incomeClp ?? 0;
    return [{ month, goalClp, incomeClp, progressPct: Math.round((incomeClp * 100) / goalClp) }];
  });
}
export async function incomeGoalProgress(
  db: AppDb,
  actor: SessionUser,
  now: Date,
): Promise<IncomeGoalProgress | null> {
  if (!can(actor.role, "dashboard.finance")) return null;
  const today = localToday(now);
  const month = monthStart(today);
  const start = DateTime.fromISO(month, { zone: TIMEZONE });
  const [goals, income, [shop]] = await Promise.all([
    goalsThrough(db, actor, month),
    monthlyIncome(db, actor, start.minus({ months: 6 }), today),
    db
      .select({ hours: shops.receptionHours })
      .from(branches)
      .innerJoin(shops, eq(shops.id, branches.shopId))
      .where(eq(branches.id, actor.branchId))
      .limit(1),
  ]);
  const goalClp = goals[0]?.amountClp || null;
  const incomeClp = income.find((row) => row.month === month)?.incomeClp ?? 0;
  const days = monthDayCounts(month, today, shop?.hours ?? {}, HOLIDAYS);
  const projectedClp = projectIncome(incomeClp, days.elapsed, days.total);
  return {
    month,
    today,
    goalClp,
    incomeClp,
    days,
    projectedClp,
    progressPct: goalClp ? Math.round((incomeClp * 100) / goalClp) : null,
    expectedPct: Math.round((days.elapsed * 100) / days.total),
    requiredDailyClp: goalClp ? requiredDaily(goalClp, incomeClp, days.remaining) : null,
    status: goalStatus(goalClp, incomeClp, projectedClp),
    history: goalHistory(start, goals, income),
  };
}
