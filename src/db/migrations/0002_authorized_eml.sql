CREATE TABLE "imported_emails" (
	"id" uuid PRIMARY KEY NOT NULL,
	"owner_id" uuid NOT NULL,
	"identity_hash" varchar(64) NOT NULL,
	"email" jsonb NOT NULL
);
--> statement-breakpoint
CREATE TABLE "project_emails" (
	"owner_id" uuid NOT NULL,
	"project_id" uuid NOT NULL,
	"email_id" uuid NOT NULL,
	"project_version" integer NOT NULL,
	"authorized" boolean NOT NULL,
	"authorized_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "project_emails_owner_id_project_id_email_id_pk" PRIMARY KEY("owner_id","project_id","email_id"),
	CONSTRAINT "project_emails_authorized_version" CHECK ("project_emails"."authorized" = true and "project_emails"."project_version" > 0)
);
--> statement-breakpoint
CREATE UNIQUE INDEX "emails_owner_identity_idx" ON "imported_emails" USING btree ("owner_id","identity_hash");--> statement-breakpoint
CREATE UNIQUE INDEX "emails_owner_id_idx" ON "imported_emails" USING btree ("owner_id","id");--> statement-breakpoint
CREATE UNIQUE INDEX "projects_owner_id_unique_idx" ON "projects" USING btree ("owner_id","id");--> statement-breakpoint
ALTER TABLE "project_emails" ADD CONSTRAINT "project_emails_owner_id_project_id_projects_owner_id_id_fk" FOREIGN KEY ("owner_id","project_id") REFERENCES "public"."projects"("owner_id","id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "project_emails" ADD CONSTRAINT "project_emails_owner_id_email_id_imported_emails_owner_id_id_fk" FOREIGN KEY ("owner_id","email_id") REFERENCES "public"."imported_emails"("owner_id","id") ON DELETE cascade ON UPDATE no action;
