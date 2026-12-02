CREATE TABLE "mcp_authorizations" (
	"owner_id" uuid NOT NULL,
	"client_id" text NOT NULL,
	"enabled" boolean DEFAULT true NOT NULL,
	"not_before" timestamp with time zone DEFAULT 'epoch'::timestamptz NOT NULL,
	CONSTRAINT "mcp_authorizations_owner_id_client_id_pk" PRIMARY KEY("owner_id","client_id")
);
--> statement-breakpoint
ALTER TABLE "mcp_authorizations" ADD CONSTRAINT "mcp_authorizations_owner_id_users_id_fk" FOREIGN KEY ("owner_id") REFERENCES "public"."users"("id") ON DELETE no action ON UPDATE no action;