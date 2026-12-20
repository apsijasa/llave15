import { sql } from "drizzle-orm";
import { check, index, integer, pgTable, text, uniqueIndex, uuid } from "drizzle-orm/pg-core";
import { branches, createdAt, instant, updatedAt, users } from "./schema.ts";

// Solo simulación y UAT. Esta tabla nunca representa pagos ni movimientos de caja.
export const smartPosTests = pgTable(
  "smartpos_tests",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    branchId: uuid("branch_id")
      .notNull()
      .references(() => branches.id, { onDelete: "restrict" }),
    userId: uuid("user_id")
      .notNull()
      .references(() => users.id, { onDelete: "restrict" }),
    environment: text("environment", { enum: ["demo", "uat"] }).notNull(),
    device: text("device").notNull(),
    ticket: text("ticket").notNull(),
    amount: integer("amount_clp").notNull(),
    status: text("status", {
      enum: ["unknown", "pending", "approved", "declined", "offline"],
    }).notNull(),
    expiresAt: instant("expires_at").notNull(),
    createdAt: createdAt(),
    updatedAt: updatedAt(),
  },
  (t) => [
    uniqueIndex("uq_smartpos_tests_ticket").on(t.ticket),
    index("smartpos_tests_recent").on(t.branchId, t.userId, t.environment, t.device, t.createdAt),
    check("smartpos_tests_amount_check", sql`amount_clp > 0`),
    check("smartpos_tests_environment_check", sql`environment in ('demo','uat')`),
    check(
      "smartpos_tests_status_check",
      sql`status in ('unknown','pending','approved','declined','offline')`,
    ),
  ],
);
export const getnetTables = [smartPosTests] as const;
