import { sql } from "drizzle-orm";
import { check, date, index, integer, pgTable, text, uniqueIndex, uuid } from "drizzle-orm/pg-core";
import { products } from "./schema-inventory.ts";
import { workOrders } from "./schema-orders.ts";
import { customers, services } from "./schema-taller.ts";
import { branches, createdAt, instant, updatedAt, users } from "./schema.ts";

function branchReference() {
  return uuid("branch_id")
    .notNull()
    .references(() => branches.id, { onDelete: "restrict" });
}
function creatorReference() {
  return uuid("created_by")
    .notNull()
    .references(() => users.id, { onDelete: "restrict" });
}
export const estimates = pgTable(
  "estimates",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    branchId: branchReference(),
    number: integer("number").notNull(),
    customerId: uuid("customer_id")
      .notNull()
      .references(() => customers.id, { onDelete: "restrict" }),
    bikeType: text("bike_type").$type<"mtb" | "ruta" | "gravel" | "urbana" | "ebike">().notNull(),
    bikeLabel: text("bike_label"),
    notes: text("notes"),
    pricingMode: text("pricing_mode").$type<"final" | "neto">().notNull(),
    subtotalClp: integer("subtotal_clp").notNull().default(0),
    vatClp: integer("vat_clp").notNull().default(0),
    totalClp: integer("total_clp").notNull().default(0),
    validUntil: date("valid_until", { mode: "string" }).notNull(),
    status: text("status")
      .$type<"vigente" | "convertida" | "anulada">()
      .notNull()
      .default("vigente"),
    lastSentAt: instant("last_sent_at"),
    workOrderId: uuid("work_order_id").references(() => workOrders.id, { onDelete: "restrict" }),
    convertedAt: instant("converted_at"),
    voidedAt: instant("voided_at"),
    voidedBy: uuid("voided_by").references(() => users.id, { onDelete: "restrict" }),
    voidReason: text("void_reason"),
    createdBy: creatorReference(),
    createdAt: createdAt(),
    updatedAt: updatedAt(),
  },
  (t) => [
    uniqueIndex("uq_estimates_branch_number").on(t.branchId, t.number),
    uniqueIndex("uq_estimates_work_order").on(t.workOrderId).where(sql`work_order_id is not null`),
    index("idx_estimates_branch_created").on(t.branchId, t.createdAt),
    index("idx_estimates_customer").on(t.customerId),
    check("estimates_status_check", sql`status in ('vigente', 'convertida', 'anulada')`),
    check(
      "estimates_bike_type_check",
      sql`bike_type in ('mtb', 'ruta', 'gravel', 'urbana', 'ebike')`,
    ),
    check("estimates_pricing_mode_check", sql`pricing_mode in ('final', 'neto')`),
    check("estimates_totals_check", sql`subtotal_clp >= 0 and vat_clp >= 0 and total_clp >= 0`),
    check(
      "estimates_converted_check",
      sql`(status = 'convertida') = (work_order_id is not null and converted_at is not null)`,
    ),
    check("estimates_voided_check", sql`(status = 'anulada') = (voided_at is not null)`),
  ],
);
export const estimateItems = pgTable(
  "estimate_items",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    branchId: branchReference(),
    estimateId: uuid("estimate_id")
      .notNull()
      .references(() => estimates.id, { onDelete: "restrict" }),
    kind: text("kind").$type<"servicio" | "repuesto">().notNull(),
    serviceId: uuid("service_id").references(() => services.id, { onDelete: "restrict" }),
    productId: uuid("product_id").references(() => products.id, { onDelete: "restrict" }),
    description: text("description").notNull(),
    quantity: integer("quantity").notNull().default(1),
    unitPriceClp: integer("unit_price_clp").notNull(),
    estimatedMinutes: integer("estimated_minutes").notNull().default(0),
    voidedAt: instant("voided_at"),
    voidedBy: uuid("voided_by").references(() => users.id, { onDelete: "restrict" }),
    createdBy: creatorReference(),
    createdAt: createdAt(),
    updatedAt: updatedAt(),
  },
  (t) => [
    index("idx_estimate_items_estimate").on(t.estimateId),
    check("estimate_items_kind_check", sql`kind in ('servicio', 'repuesto')`),
    check("estimate_items_quantity_check", sql`quantity between 1 and 100`),
    check("estimate_items_non_negative_check", sql`unit_price_clp >= 0 and estimated_minutes >= 0`),
    check("estimate_items_service_check", sql`service_id is null or kind = 'servicio'`),
    check("estimate_items_product_check", sql`product_id is null or kind = 'repuesto'`),
  ],
);
export const estimateTables = [estimates, estimateItems] as const;
