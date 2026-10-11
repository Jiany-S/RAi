CREATE TABLE "projects" (
	"id" uuid PRIMARY KEY NOT NULL,
	"owner_id" uuid NOT NULL,
	"version" integer DEFAULT 1 NOT NULL,
	"profile" jsonb NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "projects_positive_version" CHECK ("projects"."version" > 0)
);
--> statement-breakpoint
CREATE INDEX "projects_owner_id_id_idx" ON "projects" USING btree ("owner_id","id");