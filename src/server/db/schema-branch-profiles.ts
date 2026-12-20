import { sql } from "drizzle-orm";
import {
  boolean,
  check,
  integer,
  jsonb,
  pgTable,
  text,
  uuid,
} from "drizzle-orm/pg-core";
import type { WeekHours } from "./schema-shops.ts";
import { branches, createdAt, updatedAt } from "./schema.ts";

/** Ajustes operativos de cada sucursal; la identidad del taller sigue en `shops`. */
export const branchProfiles = pgTable(
  "branch_profiles",
  {
    branchId: uuid("branch_id")
      .primaryKey()
      .references(() => branches.id, { onDelete: "restrict" }),
    email: text("email").notNull(),
    notifyEmail: text("notify_email").notNull(),
    phone: text("phone").notNull(),
    phoneDisplay: text("phone_display").notNull(),
    streetAddress: text("street_address").notNull(),
    addressShort: text("address_short").notNull(),
    locality: text("locality").notNull(),
    region: text("region").notNull(),
    mapsUrl: text("maps_url"),
    receptionHours: jsonb("reception_hours").$type<WeekHours>().notNull(),
    pickupHours: jsonb("pickup_hours").$type<WeekHours>().notNull(),
    dailyCapacity: integer("daily_capacity").notNull(),
    blockMinutes: integer("block_minutes").notNull(),
    minNoticeMinutes: integer("min_notice_minutes").notNull(),
    horizonDays: integer("horizon_days").notNull(),
    pickupEnabled: boolean("pickup_enabled").notNull().default(false),
    pickupFeeClp: integer("pickup_fee_clp").notNull().default(0),
    pickupComunas: text("pickup_comunas").array().notNull().default(sql`'{}'::text[]`),
    createdAt: createdAt(),
    updatedAt: updatedAt(),
  },
  (_t) => [
    check("branch_profiles_capacity_check", sql`daily_capacity between 1 and 20`),
    check("branch_profiles_block_minutes_check", sql`block_minutes in (15, 20, 30, 45, 60)`),
    check("branch_profiles_notice_check", sql`min_notice_minutes between 0 and 10080`),
    check("branch_profiles_horizon_check", sql`horizon_days between 1 and 120`),
    check("branch_profiles_pickup_fee_check", sql`pickup_fee_clp >= 0`),
    check(
      "branch_profiles_pickup_check",
      sql`not pickup_enabled or cardinality(pickup_comunas) > 0`,
    ),
  ],
);

export const branchProfileTables = [branchProfiles] as const;
