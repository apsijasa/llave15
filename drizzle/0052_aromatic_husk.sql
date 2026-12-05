CREATE TABLE "agent_messages" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"branch_id" uuid NOT NULL,
	"phone_id" uuid NOT NULL,
	"user_id" uuid NOT NULL,
	"direction" text NOT NULL,
	"wamid" text,
	"body" text NOT NULL,
	"status" text DEFAULT 'received' NOT NULL,
	"meta_timestamp" timestamp with time zone,
	"claimed_at" timestamp with time zone,
	"answered_at" timestamp with time zone,
	"reply_to_id" uuid,
	"model" text,
	"prompt_version" text,
	"tokens_in" integer DEFAULT 0 NOT NULL,
	"tokens_out" integer DEFAULT 0 NOT NULL,
	"steps" jsonb DEFAULT '[]'::jsonb NOT NULL,
	"error_code" text,
	"purged_at" timestamp with time zone,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "agent_messages_direction_check" CHECK (direction in ('in', 'out')),
	CONSTRAINT "agent_messages_status_check" CHECK (status in ('received', 'processing', 'answered', 'failed', 'ignored', 'sent')),
	CONSTRAINT "agent_messages_tokens_check" CHECK (tokens_in >= 0 and tokens_out >= 0)
);
--> statement-breakpoint
CREATE TABLE "agent_pending_actions" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"branch_id" uuid NOT NULL,
	"phone_id" uuid NOT NULL,
	"user_id" uuid NOT NULL,
	"message_id" uuid NOT NULL,
	"tool" text NOT NULL,
	"args" jsonb NOT NULL,
	"summary" text NOT NULL,
	"status" text DEFAULT 'pending' NOT NULL,
	"expires_at" timestamp with time zone NOT NULL,
	"resolved_at" timestamp with time zone,
	"result_code" text,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "agent_pending_actions_status_check" CHECK (status in ('pending', 'confirmed', 'cancelled', 'expired', 'failed'))
);
--> statement-breakpoint
CREATE TABLE "agent_phones" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"branch_id" uuid NOT NULL,
	"user_id" uuid NOT NULL,
	"phone_e164" text NOT NULL,
	"label" text DEFAULT '' NOT NULL,
	"is_active" boolean DEFAULT true NOT NULL,
	"created_by" uuid NOT NULL,
	"last_seen_at" timestamp with time zone,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "agent_phones_phone_check" CHECK (phone_e164 ~ '^\+[1-9][0-9]{7,14}$')
);
--> statement-breakpoint
ALTER TABLE "agent_messages" ADD CONSTRAINT "agent_messages_branch_id_branches_id_fk" FOREIGN KEY ("branch_id") REFERENCES "public"."branches"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "agent_messages" ADD CONSTRAINT "agent_messages_phone_id_agent_phones_id_fk" FOREIGN KEY ("phone_id") REFERENCES "public"."agent_phones"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "agent_messages" ADD CONSTRAINT "agent_messages_user_id_users_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."users"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "agent_messages" ADD CONSTRAINT "agent_messages_reply_to_id_agent_messages_id_fk" FOREIGN KEY ("reply_to_id") REFERENCES "public"."agent_messages"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "agent_pending_actions" ADD CONSTRAINT "agent_pending_actions_branch_id_branches_id_fk" FOREIGN KEY ("branch_id") REFERENCES "public"."branches"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "agent_pending_actions" ADD CONSTRAINT "agent_pending_actions_phone_id_agent_phones_id_fk" FOREIGN KEY ("phone_id") REFERENCES "public"."agent_phones"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "agent_pending_actions" ADD CONSTRAINT "agent_pending_actions_user_id_users_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."users"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "agent_pending_actions" ADD CONSTRAINT "agent_pending_actions_message_id_agent_messages_id_fk" FOREIGN KEY ("message_id") REFERENCES "public"."agent_messages"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "agent_phones" ADD CONSTRAINT "agent_phones_branch_id_branches_id_fk" FOREIGN KEY ("branch_id") REFERENCES "public"."branches"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "agent_phones" ADD CONSTRAINT "agent_phones_user_id_users_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."users"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "agent_phones" ADD CONSTRAINT "agent_phones_created_by_users_id_fk" FOREIGN KEY ("created_by") REFERENCES "public"."users"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
CREATE UNIQUE INDEX "uq_agent_messages_wamid" ON "agent_messages" USING btree ("wamid") WHERE wamid is not null;--> statement-breakpoint
CREATE INDEX "idx_agent_messages_phone_created" ON "agent_messages" USING btree ("phone_id","created_at");--> statement-breakpoint
CREATE INDEX "idx_agent_messages_branch_created" ON "agent_messages" USING btree ("branch_id","created_at");--> statement-breakpoint
CREATE INDEX "idx_agent_messages_status_claimed" ON "agent_messages" USING btree ("status","claimed_at");--> statement-breakpoint
CREATE UNIQUE INDEX "uq_agent_pending_actions_open" ON "agent_pending_actions" USING btree ("phone_id") WHERE status = 'pending';--> statement-breakpoint
CREATE INDEX "idx_agent_pending_actions_branch" ON "agent_pending_actions" USING btree ("branch_id");--> statement-breakpoint
CREATE UNIQUE INDEX "uq_agent_phones_phone" ON "agent_phones" USING btree ("phone_e164");--> statement-breakpoint
CREATE INDEX "idx_agent_phones_branch" ON "agent_phones" USING btree ("branch_id");