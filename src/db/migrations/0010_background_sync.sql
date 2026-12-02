CREATE TABLE "sync_attempts" (
	"id" uuid PRIMARY KEY NOT NULL,
	"owner_id" uuid NOT NULL,
	"selection_id" uuid NOT NULL,
	"connection_id" uuid NOT NULL,
	"epoch" integer NOT NULL,
	"preference_revision" integer NOT NULL,
	"selection_revision" integer NOT NULL,
	"state" text DEFAULT 'queued' NOT NULL,
	"deliveries" integer DEFAULT 0 NOT NULL,
	"sent_at" timestamp with time zone,
	"lease_id" uuid,
	"lease_until" timestamp with time zone,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"finished_at" timestamp with time zone,
	"error_code" text,
	CONSTRAINT "sync_attempts_bounds" CHECK ("sync_attempts"."epoch">0 and "sync_attempts"."preference_revision">0 and "sync_attempts"."selection_revision">0 and "sync_attempts"."deliveries" between 0 and 3 and "sync_attempts"."state" in ('queued','running','retry','succeeded','partial','paused','failed','cancelled') and ("sync_attempts"."error_code" is null or length("sync_attempts"."error_code")<=64) and (("sync_attempts"."state"='running')=("sync_attempts"."lease_id" is not null and "sync_attempts"."lease_until" is not null)))
);
--> statement-breakpoint
CREATE TABLE "sync_daily_budgets" (
	"owner_id" uuid NOT NULL,
	"day" date NOT NULL,
	"jobs" integer DEFAULT 0 NOT NULL,
	"reserved_bytes" integer DEFAULT 0 NOT NULL,
	CONSTRAINT "sync_daily_budgets_owner_id_day_pk" PRIMARY KEY("owner_id","day"),
	CONSTRAINT "sync_budget_bounds" CHECK ("sync_daily_budgets"."jobs" between 0 and 24 and "sync_daily_budgets"."reserved_bytes" between 0 and 94371840)
);
--> statement-breakpoint
CREATE TABLE "sync_preferences" (
	"owner_id" uuid NOT NULL,
	"selection_id" uuid NOT NULL,
	"connection_id" uuid NOT NULL,
	"epoch" integer NOT NULL,
	"revision" integer DEFAULT 1 NOT NULL,
	"enabled" boolean DEFAULT false NOT NULL,
	"interval_seconds" integer DEFAULT 900 NOT NULL,
	"next_run_at" timestamp with time zone DEFAULT now() NOT NULL,
	"last_success_at" timestamp with time zone,
	"state" text DEFAULT 'paused' NOT NULL,
	"error_code" text,
	CONSTRAINT "sync_preferences_owner_id_selection_id_pk" PRIMARY KEY("owner_id","selection_id"),
	CONSTRAINT "sync_preferences_bounds" CHECK ("sync_preferences"."epoch">0 and "sync_preferences"."revision">0 and "sync_preferences"."interval_seconds" between 300 and 86400 and "sync_preferences"."state" in ('queued','running','retry','succeeded','partial','paused','failed','cancelled') and ("sync_preferences"."error_code" is null or length("sync_preferences"."error_code")<=64))
);
--> statement-breakpoint
ALTER TABLE "sync_attempts" ADD CONSTRAINT "sync_attempts_owner_id_selection_id_sync_preferences_owner_id_selection_id_fk" FOREIGN KEY ("owner_id","selection_id") REFERENCES "public"."sync_preferences"("owner_id","selection_id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "sync_daily_budgets" ADD CONSTRAINT "sync_daily_budgets_owner_id_users_id_fk" FOREIGN KEY ("owner_id") REFERENCES "public"."users"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "sync_preferences" ADD CONSTRAINT "sync_preferences_owner_id_selection_id_document_selections_owner_id_id_fk" FOREIGN KEY ("owner_id","selection_id") REFERENCES "public"."document_selections"("owner_id","id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "sync_preferences" ADD CONSTRAINT "sync_preferences_owner_id_connection_id_research_connections_owner_id_id_fk" FOREIGN KEY ("owner_id","connection_id") REFERENCES "public"."research_connections"("owner_id","id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
CREATE UNIQUE INDEX "sync_attempts_owner_running" ON "sync_attempts" USING btree ("owner_id") WHERE "sync_attempts"."state"='running';--> statement-breakpoint
CREATE INDEX "sync_attempts_outbox" ON "sync_attempts" USING btree ("created_at") WHERE "sync_attempts"."sent_at" is null and "sync_attempts"."state"='queued';--> statement-breakpoint
CREATE INDEX "sync_attempts_selection" ON "sync_attempts" USING btree ("owner_id","selection_id");--> statement-breakpoint
CREATE INDEX "sync_preferences_due" ON "sync_preferences" USING btree ("next_run_at") WHERE "sync_preferences"."enabled";