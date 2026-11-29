CREATE TABLE "estimate_items" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"branch_id" uuid NOT NULL,
	"estimate_id" uuid NOT NULL,
	"kind" text NOT NULL,
	"service_id" uuid,
	"product_id" uuid,
	"description" text NOT NULL,
	"quantity" integer DEFAULT 1 NOT NULL,
	"unit_price_clp" integer NOT NULL,
	"estimated_minutes" integer DEFAULT 0 NOT NULL,
	"voided_at" timestamp with time zone,
	"voided_by" uuid,
	"created_by" uuid NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "estimate_items_kind_check" CHECK (kind in ('servicio', 'repuesto')),
	CONSTRAINT "estimate_items_quantity_check" CHECK (quantity between 1 and 100),
	CONSTRAINT "estimate_items_non_negative_check" CHECK (unit_price_clp >= 0 and estimated_minutes >= 0),
	CONSTRAINT "estimate_items_service_check" CHECK (service_id is null or kind = 'servicio'),
	CONSTRAINT "estimate_items_product_check" CHECK (product_id is null or kind = 'repuesto')
);
--> statement-breakpoint
CREATE TABLE "estimates" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"branch_id" uuid NOT NULL,
	"number" integer NOT NULL,
	"customer_id" uuid NOT NULL,
	"bike_type" text NOT NULL,
	"bike_label" text,
	"notes" text,
	"pricing_mode" text NOT NULL,
	"subtotal_clp" integer DEFAULT 0 NOT NULL,
	"vat_clp" integer DEFAULT 0 NOT NULL,
	"total_clp" integer DEFAULT 0 NOT NULL,
	"valid_until" date NOT NULL,
	"status" text DEFAULT 'vigente' NOT NULL,
	"last_sent_at" timestamp with time zone,
	"work_order_id" uuid,
	"converted_at" timestamp with time zone,
	"voided_at" timestamp with time zone,
	"voided_by" uuid,
	"void_reason" text,
	"created_by" uuid NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "estimates_status_check" CHECK (status in ('vigente', 'convertida', 'anulada')),
	CONSTRAINT "estimates_bike_type_check" CHECK (bike_type in ('mtb', 'ruta', 'gravel', 'urbana', 'ebike')),
	CONSTRAINT "estimates_pricing_mode_check" CHECK (pricing_mode in ('final', 'neto')),
	CONSTRAINT "estimates_totals_check" CHECK (subtotal_clp >= 0 and vat_clp >= 0 and total_clp >= 0),
	CONSTRAINT "estimates_converted_check" CHECK ((status = 'convertida') = (work_order_id is not null and converted_at is not null)),
	CONSTRAINT "estimates_voided_check" CHECK ((status = 'anulada') = (voided_at is not null))
);
--> statement-breakpoint
ALTER TABLE "branches" ADD COLUMN "next_estimate_number" integer DEFAULT 1 NOT NULL;--> statement-breakpoint
ALTER TABLE "estimate_items" ADD CONSTRAINT "estimate_items_branch_id_branches_id_fk" FOREIGN KEY ("branch_id") REFERENCES "public"."branches"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "estimate_items" ADD CONSTRAINT "estimate_items_estimate_id_estimates_id_fk" FOREIGN KEY ("estimate_id") REFERENCES "public"."estimates"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "estimate_items" ADD CONSTRAINT "estimate_items_service_id_services_id_fk" FOREIGN KEY ("service_id") REFERENCES "public"."services"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "estimate_items" ADD CONSTRAINT "estimate_items_product_id_products_id_fk" FOREIGN KEY ("product_id") REFERENCES "public"."products"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "estimate_items" ADD CONSTRAINT "estimate_items_voided_by_users_id_fk" FOREIGN KEY ("voided_by") REFERENCES "public"."users"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "estimate_items" ADD CONSTRAINT "estimate_items_created_by_users_id_fk" FOREIGN KEY ("created_by") REFERENCES "public"."users"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "estimates" ADD CONSTRAINT "estimates_branch_id_branches_id_fk" FOREIGN KEY ("branch_id") REFERENCES "public"."branches"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "estimates" ADD CONSTRAINT "estimates_customer_id_customers_id_fk" FOREIGN KEY ("customer_id") REFERENCES "public"."customers"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "estimates" ADD CONSTRAINT "estimates_work_order_id_work_orders_id_fk" FOREIGN KEY ("work_order_id") REFERENCES "public"."work_orders"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "estimates" ADD CONSTRAINT "estimates_voided_by_users_id_fk" FOREIGN KEY ("voided_by") REFERENCES "public"."users"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "estimates" ADD CONSTRAINT "estimates_created_by_users_id_fk" FOREIGN KEY ("created_by") REFERENCES "public"."users"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "idx_estimate_items_estimate" ON "estimate_items" USING btree ("estimate_id");--> statement-breakpoint
CREATE UNIQUE INDEX "uq_estimates_branch_number" ON "estimates" USING btree ("branch_id","number");--> statement-breakpoint
CREATE UNIQUE INDEX "uq_estimates_work_order" ON "estimates" USING btree ("work_order_id") WHERE work_order_id is not null;--> statement-breakpoint
CREATE INDEX "idx_estimates_branch_created" ON "estimates" USING btree ("branch_id","created_at");--> statement-breakpoint
CREATE INDEX "idx_estimates_customer" ON "estimates" USING btree ("customer_id");