CREATE TABLE "income_goals" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"branch_id" uuid NOT NULL,
	"month" date NOT NULL,
	"amount_clp" integer NOT NULL,
	"updated_by" uuid NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "income_goals_month_check" CHECK (extract(day from month) = 1),
	CONSTRAINT "income_goals_amount_check" CHECK (amount_clp between 0 and 2000000000)
);
--> statement-breakpoint
ALTER TABLE "income_goals" ADD CONSTRAINT "income_goals_branch_id_branches_id_fk" FOREIGN KEY ("branch_id") REFERENCES "public"."branches"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "income_goals" ADD CONSTRAINT "income_goals_updated_by_users_id_fk" FOREIGN KEY ("updated_by") REFERENCES "public"."users"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
CREATE UNIQUE INDEX "uq_income_goals_branch_month" ON "income_goals" USING btree ("branch_id","month");