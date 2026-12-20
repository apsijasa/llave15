CREATE TABLE "smartpos_tests" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"branch_id" uuid NOT NULL,
	"user_id" uuid NOT NULL,
	"environment" text NOT NULL,
	"device" text NOT NULL,
	"ticket" text NOT NULL,
	"amount_clp" integer NOT NULL,
	"status" text NOT NULL,
	"expires_at" timestamp with time zone NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "smartpos_tests_amount_check" CHECK (amount_clp > 0),
	CONSTRAINT "smartpos_tests_environment_check" CHECK (environment in ('demo','uat')),
	CONSTRAINT "smartpos_tests_status_check" CHECK (status in ('unknown','pending','approved','declined','offline'))
);
--> statement-breakpoint
ALTER TABLE "smartpos_tests" ADD CONSTRAINT "smartpos_tests_branch_id_branches_id_fk" FOREIGN KEY ("branch_id") REFERENCES "public"."branches"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "smartpos_tests" ADD CONSTRAINT "smartpos_tests_user_id_users_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."users"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
CREATE UNIQUE INDEX "uq_smartpos_tests_ticket" ON "smartpos_tests" USING btree ("ticket");--> statement-breakpoint
CREATE INDEX "smartpos_tests_recent" ON "smartpos_tests" USING btree ("branch_id","user_id","environment","device","created_at");