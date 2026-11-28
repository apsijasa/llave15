import { sql } from "drizzle-orm";
import { check, date, integer, pgTable, uniqueIndex, uuid } from "drizzle-orm/pg-core";
import { branches, users, createdAt, updatedAt } from "./schema.ts";

export const incomeGoals = pgTable(
  "income_goals",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    branchId: uuid("branch_id")
      .notNull()
      .references(() => branches.id, { onDelete: "restrict" }),
    month: date("month", { mode: "string" }).notNull(),
    amountClp: integer("amount_clp").notNull(),
    updatedBy: uuid("updated_by")
      .notNull()
      .references(() => users.id, { onDelete: "restrict" }),
    createdAt: createdAt(),
    updatedAt: updatedAt(),
  },
  (t) => [
    uniqueIndex("uq_income_goals_branch_month").on(t.branchId, t.month),
    check("income_goals_month_check", sql`extract(day from month) = 1`),
    check("income_goals_amount_check", sql`amount_clp between 0 and 2000000000`),
  ],
);
export const goalTables = [incomeGoals] as const;
