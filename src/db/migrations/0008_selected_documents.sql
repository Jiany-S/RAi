CREATE TABLE "document_selections" (
	"id" uuid PRIMARY KEY NOT NULL,
	"owner_id" uuid NOT NULL,
	"project_id" uuid NOT NULL,
	"document_id" uuid NOT NULL,
	"epoch" integer NOT NULL,
	"revision" integer DEFAULT 1 NOT NULL,
	"enabled" boolean DEFAULT true NOT NULL,
	"checkpoint" jsonb,
	CONSTRAINT "document_selections_owned_id" UNIQUE("owner_id","id"),
	CONSTRAINT "document_selections_project_document" UNIQUE("owner_id","project_id","document_id"),
	CONSTRAINT "document_selections_bounds" CHECK ("document_selections"."epoch">=0 and "document_selections"."revision">0 and ("document_selections"."checkpoint" is null or octet_length("document_selections"."checkpoint"::text)<=16384))
);
--> statement-breakpoint
CREATE TABLE "selected_document_versions" (
	"owner_id" uuid NOT NULL,
	"document_id" uuid NOT NULL,
	"remote_revision" text NOT NULL,
	"content_hash" text NOT NULL,
	"raw_content_hash" text NOT NULL,
	"observed_at" timestamp with time zone NOT NULL,
	"modified_at" timestamp with time zone,
	"mode" text NOT NULL,
	"provider_media_type" text NOT NULL,
	"provider_path" text,
	"extracted" jsonb NOT NULL,
	CONSTRAINT "selected_document_versions_owner_id_document_id_remote_revision_pk" PRIMARY KEY("owner_id","document_id","remote_revision"),
	CONSTRAINT "selected_versions_bounds" CHECK (length("selected_document_versions"."remote_revision") between 1 and 128 and "selected_document_versions"."content_hash" ~ '^[a-f0-9]{64}$' and "selected_document_versions"."raw_content_hash" ~ '^[a-f0-9]{64}$' and "selected_document_versions"."mode" in ('live','manual','fixture') and length("selected_document_versions"."provider_media_type") between 1 and 256 and ("selected_document_versions"."provider_path" is null or length("selected_document_versions"."provider_path") between 1 and 512) and octet_length("selected_document_versions"."extracted"::text)<=1048576)
);
--> statement-breakpoint
CREATE TABLE "selected_documents" (
	"id" uuid PRIMARY KEY NOT NULL,
	"owner_id" uuid NOT NULL,
	"provider" text NOT NULL,
	"connection_id" uuid,
	"provider_item_id" text NOT NULL,
	"current_revision" text,
	"current_epoch" integer DEFAULT 0 NOT NULL,
	"available" boolean DEFAULT false NOT NULL,
	CONSTRAINT "selected_documents_owned_id" UNIQUE("owner_id","id"),
	CONSTRAINT "selected_documents_provider_item" UNIQUE NULLS NOT DISTINCT("owner_id","provider","connection_id","provider_item_id"),
	CONSTRAINT "selected_documents_source" CHECK ("selected_documents"."provider" in ('google_drive','overleaf','manual_zip') and length("selected_documents"."provider_item_id") between 1 and 512 and "selected_documents"."current_epoch">=0 and (("selected_documents"."provider"='manual_zip' and "selected_documents"."connection_id" is null) or ("selected_documents"."provider"<>'manual_zip' and "selected_documents"."connection_id" is not null)) and (not "selected_documents"."available" or "selected_documents"."current_revision" is not null))
);
--> statement-breakpoint
ALTER TABLE "document_selections" ADD CONSTRAINT "document_selections_owner_id_users_id_fk" FOREIGN KEY ("owner_id") REFERENCES "public"."users"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "document_selections" ADD CONSTRAINT "document_selections_owner_id_project_id_projects_owner_id_id_fk" FOREIGN KEY ("owner_id","project_id") REFERENCES "public"."projects"("owner_id","id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "document_selections" ADD CONSTRAINT "document_selections_owner_id_document_id_selected_documents_owner_id_id_fk" FOREIGN KEY ("owner_id","document_id") REFERENCES "public"."selected_documents"("owner_id","id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "selected_document_versions" ADD CONSTRAINT "selected_document_versions_owner_id_document_id_selected_documents_owner_id_id_fk" FOREIGN KEY ("owner_id","document_id") REFERENCES "public"."selected_documents"("owner_id","id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "selected_documents" ADD CONSTRAINT "selected_documents_owner_id_users_id_fk" FOREIGN KEY ("owner_id") REFERENCES "public"."users"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "selected_documents" ADD CONSTRAINT "selected_documents_owner_id_connection_id_research_connections_owner_id_id_fk" FOREIGN KEY ("owner_id","connection_id") REFERENCES "public"."research_connections"("owner_id","id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "selected_documents" ADD CONSTRAINT "selected_documents_current_version" FOREIGN KEY ("owner_id","id","current_revision") REFERENCES "public"."selected_document_versions"("owner_id","document_id","remote_revision") ON DELETE no action ON UPDATE no action;