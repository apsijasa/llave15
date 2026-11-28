import { afterAll, beforeAll, expect, it } from "vitest";
import { createTestDb } from "../helpers/pglite.ts";
import type { TestDb } from "../helpers/pglite.ts";

/** Índices que sostienen las listas, el historial y los indicadores por sucursal y fecha. */
const INDEXES = [
  ["payments", "idx_payments_work_order", "(work_order_id)"],
  ["work_orders", "idx_work_orders_branch_created", "(branch_id, created_at)"],
  [
    "work_orders",
    "idx_work_orders_branch_delivered",
    "(branch_id, delivered_at) WHERE (delivered_at IS NOT NULL)",
  ],
  ["cash_movements", "idx_cash_movements_branch_created", "(branch_id, created_at)"],
  ["stock_movements", "idx_stock_movements_branch_reference", "(branch_id, reference_id)"],
  ["customers", "idx_customers_branch_created", "(branch_id, created_at)"],
] as const;

let test: TestDb;

beforeAll(async () => {
  test = await createTestDb();
});

afterAll(() => test.close());

it.each(INDEXES)("%s tiene el índice %s", async (table, name, definition) => {
  const result = await test.client.query<{ indexdef: string }>(
    "select indexdef from pg_indexes where schemaname = 'public' and tablename = $1 and indexname = $2",
    [table, name],
  );
  expect(result.rows).toHaveLength(1);
  expect(result.rows[0]?.indexdef.endsWith(definition)).toBe(true);
});
