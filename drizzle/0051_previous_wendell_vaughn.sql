CREATE INDEX "idx_cash_movements_branch_created" ON "cash_movements" USING btree ("branch_id","created_at");--> statement-breakpoint
CREATE INDEX "idx_stock_movements_branch_reference" ON "stock_movements" USING btree ("branch_id","reference_id");--> statement-breakpoint
CREATE INDEX "idx_work_orders_branch_created" ON "work_orders" USING btree ("branch_id","created_at");--> statement-breakpoint
CREATE INDEX "idx_work_orders_branch_delivered" ON "work_orders" USING btree ("branch_id","delivered_at") WHERE delivered_at is not null;--> statement-breakpoint
CREATE INDEX "idx_payments_work_order" ON "payments" USING btree ("work_order_id");--> statement-breakpoint
CREATE INDEX "idx_customers_branch_created" ON "customers" USING btree ("branch_id","created_at");