CREATE TABLE "connection_consents" (
	"id" uuid PRIMARY KEY NOT NULL,
	"owner_id" uuid NOT NULL,
	"connection_id" uuid NOT NULL,
	"action" text NOT NULL,
	"scopes" text[] NOT NULL,
	"policy_version" text NOT NULL,
	"recorded_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "consent_action" CHECK ("connection_consents"."action" in ('connect','disconnect'))
);
--> statement-breakpoint
CREATE TABLE "connection_transactions" (
	"digest" text PRIMARY KEY NOT NULL,
	"owner_id" uuid NOT NULL,
	"connection_id" uuid NOT NULL,
	"session_digest" text NOT NULL,
	"revision" integer NOT NULL,
	"epoch" integer NOT NULL,
	"encrypted" text NOT NULL,
	"expires_at" timestamp with time zone NOT NULL
);
--> statement-breakpoint
CREATE TABLE "research_connections" (
	"id" uuid PRIMARY KEY NOT NULL,
	"owner_id" uuid NOT NULL,
	"provider" text NOT NULL,
	"account_id" text,
	"scopes" text[] NOT NULL,
	"status" text DEFAULT 'pending' NOT NULL,
	"revision" integer DEFAULT 1 NOT NULL,
	"epoch" integer DEFAULT 1 NOT NULL,
	"encrypted" text,
	"expires_at" timestamp with time zone,
	"consent_version" text NOT NULL,
	"consent_at" timestamp with time zone NOT NULL,
	"lease_id" uuid,
	"lease_until" timestamp with time zone,
	"revoke_pending" boolean DEFAULT false NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "connections_owned_id" UNIQUE("owner_id","id"),
	CONSTRAINT "connections_status" CHECK ("research_connections"."status" in ('pending','active','expired','reconnect_required','revoking','revoked','error')),
	CONSTRAINT "connections_provider" CHECK ("research_connections"."provider" in ('google_drive','overleaf','microsoft365')),
	CONSTRAINT "connections_versions" CHECK ("research_connections"."revision">0 and "research_connections"."epoch">0)
);
--> statement-breakpoint
ALTER TABLE "connection_consents" ADD CONSTRAINT "connection_consents_owner_id_connection_id_research_connections_owner_id_id_fk" FOREIGN KEY ("owner_id","connection_id") REFERENCES "public"."research_connections"("owner_id","id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "connection_transactions" ADD CONSTRAINT "connection_transactions_owner_id_connection_id_research_connections_owner_id_id_fk" FOREIGN KEY ("owner_id","connection_id") REFERENCES "public"."research_connections"("owner_id","id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "research_connections" ADD CONSTRAINT "research_connections_owner_id_users_id_fk" FOREIGN KEY ("owner_id") REFERENCES "public"."users"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "connection_transactions_expiry" ON "connection_transactions" USING btree ("expires_at");--> statement-breakpoint
CREATE UNIQUE INDEX "connections_account" ON "research_connections" USING btree ("owner_id","provider","account_id");--> statement-breakpoint
CREATE INDEX "connections_owner_page" ON "research_connections" USING btree ("owner_id","id");