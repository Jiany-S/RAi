CREATE TABLE "citation_assets" (
	"id" uuid PRIMARY KEY NOT NULL,
	"owner_id" uuid NOT NULL,
	"project_id" uuid NOT NULL,
	"document_id" uuid NOT NULL,
	"role" text DEFAULT 'draft' NOT NULL,
	"raw_hash" varchar(64) NOT NULL,
	"byte_length" integer NOT NULL,
	"media_type" varchar(80) NOT NULL,
	"data" "bytea",
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "citation_assets_owned_id" UNIQUE("owner_id","project_id","id"),
	CONSTRAINT "citation_assets_bounds" CHECK ("citation_assets"."role"='draft' and "citation_assets"."raw_hash" ~ '^[a-f0-9]{64}$' and "citation_assets"."byte_length" between 1 and 10485760 and ("citation_assets"."data" is null or octet_length("citation_assets"."data")="citation_assets"."byte_length") and "citation_assets"."media_type" in ('application/pdf','application/zip'))
);
--> statement-breakpoint
CREATE TABLE "citation_document_snapshots" (
	"id" uuid PRIMARY KEY NOT NULL,
	"owner_id" uuid NOT NULL,
	"project_id" uuid NOT NULL,
	"document_id" uuid NOT NULL,
	"asset_id" uuid NOT NULL,
	"sequence" integer NOT NULL,
	"filename" varchar(255) NOT NULL,
	"state" text DEFAULT 'received' NOT NULL,
	"derived_hash" varchar(64),
	"extractor_version" varchar(120),
	"limitations" jsonb DEFAULT '[]'::jsonb NOT NULL,
	"extraction" jsonb,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "citation_snapshots_owned_id" UNIQUE("owner_id","project_id","document_id","id"),
	CONSTRAINT "citation_snapshots_bounds" CHECK ("citation_document_snapshots"."sequence">0 and length("citation_document_snapshots"."filename") between 1 and 255 and "citation_document_snapshots"."state" in ('received','processing','ready','partial','blocked','failed') and (("citation_document_snapshots"."state" in ('ready','partial')) = ("citation_document_snapshots"."extraction" is not null)) and (("citation_document_snapshots"."extraction" is not null) = ("citation_document_snapshots"."derived_hash" is not null and "citation_document_snapshots"."extractor_version" is not null)) and ("citation_document_snapshots"."derived_hash" is null or "citation_document_snapshots"."derived_hash" ~ '^[a-f0-9]{64}$') and jsonb_typeof("citation_document_snapshots"."limitations")='array' and jsonb_array_length("citation_document_snapshots"."limitations")<=32 and octet_length("citation_document_snapshots"."limitations"::text)<=32768 and ("citation_document_snapshots"."extraction" is null or octet_length("citation_document_snapshots"."extraction"::text)<=1048576))
);
--> statement-breakpoint
CREATE TABLE "citation_import_keys" (
	"owner_id" uuid NOT NULL,
	"key" varchar(128) NOT NULL,
	"request_hash" varchar(64) NOT NULL,
	"import_id" uuid NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "citation_import_keys_owner_id_key_pk" PRIMARY KEY("owner_id","key"),
	CONSTRAINT "citation_import_keys_bounds" CHECK (length("citation_import_keys"."key") between 1 and 128 and "citation_import_keys"."request_hash" ~ '^[a-f0-9]{64}$')
);
--> statement-breakpoint
CREATE TABLE "citation_import_operations" (
	"id" uuid PRIMARY KEY NOT NULL,
	"owner_id" uuid NOT NULL,
	"project_id" uuid NOT NULL,
	"document_id" uuid NOT NULL,
	"snapshot_id" uuid NOT NULL,
	"state" text DEFAULT 'received' NOT NULL,
	"error_code" varchar(80),
	"claim_token" uuid,
	"lease_until" timestamp with time zone,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "citation_imports_owned_id" UNIQUE("owner_id","id"),
	CONSTRAINT "citation_imports_state" CHECK ("citation_import_operations"."state" in ('received','processing','ready','partial','blocked','failed') and (("citation_import_operations"."state"='processing' and "citation_import_operations"."claim_token" is not null and "citation_import_operations"."lease_until" is not null) or ("citation_import_operations"."state"<>'processing' and "citation_import_operations"."claim_token" is null and "citation_import_operations"."lease_until" is null)) and (("citation_import_operations"."state" in ('blocked','failed')) = ("citation_import_operations"."error_code" is not null)) and ("citation_import_operations"."error_code" is null or "citation_import_operations"."error_code" in ('EXTRACTION_FAILED','UNSUPPORTED_INPUT','SCANNED_OR_EMPTY','PDF_ENCRYPTED','PDF_INVALID','ZIP_INVALID','ROOT_SELECTION_REQUIRED','DEADLINE_EXCEEDED','CANCELLED')))
);
--> statement-breakpoint
CREATE TABLE "citation_projects" (
	"id" uuid PRIMARY KEY NOT NULL,
	"owner_id" uuid NOT NULL,
	"document_id" uuid NOT NULL,
	"title" varchar(200) NOT NULL,
	"version" integer DEFAULT 1 NOT NULL,
	"active_snapshot_id" uuid,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	"deleted_at" timestamp with time zone,
	CONSTRAINT "citation_projects_owned_id" UNIQUE("owner_id","id"),
	CONSTRAINT "citation_projects_owned_document" UNIQUE("owner_id","id","document_id"),
	CONSTRAINT "citation_projects_bounds" CHECK ("citation_projects"."version">0 and length(btrim("citation_projects"."title")) between 1 and 200)
);
--> statement-breakpoint
ALTER TABLE "citation_assets" ADD CONSTRAINT "citation_assets_owner_id_project_id_document_id_citation_projects_owner_id_id_document_id_fk" FOREIGN KEY ("owner_id","project_id","document_id") REFERENCES "public"."citation_projects"("owner_id","id","document_id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "citation_document_snapshots" ADD CONSTRAINT "citation_document_snapshots_owner_id_project_id_document_id_citation_projects_owner_id_id_document_id_fk" FOREIGN KEY ("owner_id","project_id","document_id") REFERENCES "public"."citation_projects"("owner_id","id","document_id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "citation_document_snapshots" ADD CONSTRAINT "citation_document_snapshots_owner_id_project_id_asset_id_citation_assets_owner_id_project_id_id_fk" FOREIGN KEY ("owner_id","project_id","asset_id") REFERENCES "public"."citation_assets"("owner_id","project_id","id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "citation_import_keys" ADD CONSTRAINT "citation_import_keys_owner_id_import_id_citation_import_operations_owner_id_id_fk" FOREIGN KEY ("owner_id","import_id") REFERENCES "public"."citation_import_operations"("owner_id","id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "citation_import_operations" ADD CONSTRAINT "citation_import_operations_owner_id_project_id_document_id_snapshot_id_citation_document_snapshots_owner_id_project_id_document_id_id_fk" FOREIGN KEY ("owner_id","project_id","document_id","snapshot_id") REFERENCES "public"."citation_document_snapshots"("owner_id","project_id","document_id","id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "citation_projects" ADD CONSTRAINT "citation_projects_owner_id_users_id_fk" FOREIGN KEY ("owner_id") REFERENCES "public"."users"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "citation_projects" ADD CONSTRAINT "citation_projects_active_snapshot" FOREIGN KEY ("owner_id","id","document_id","active_snapshot_id") REFERENCES "public"."citation_document_snapshots"("owner_id","project_id","document_id","id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
CREATE UNIQUE INDEX "citation_assets_exact_file" ON "citation_assets" USING btree ("owner_id","project_id","role","raw_hash");--> statement-breakpoint
CREATE UNIQUE INDEX "citation_snapshots_owned_lookup" ON "citation_document_snapshots" USING btree ("owner_id","project_id","id");--> statement-breakpoint
CREATE UNIQUE INDEX "citation_snapshots_asset" ON "citation_document_snapshots" USING btree ("owner_id","project_id","asset_id");--> statement-breakpoint
CREATE UNIQUE INDEX "citation_snapshots_sequence" ON "citation_document_snapshots" USING btree ("owner_id","project_id","sequence");--> statement-breakpoint
CREATE INDEX "citation_import_keys_receipt" ON "citation_import_keys" USING btree ("owner_id","import_id");--> statement-breakpoint
CREATE UNIQUE INDEX "citation_imports_snapshot" ON "citation_import_operations" USING btree ("owner_id","project_id","snapshot_id");--> statement-breakpoint
CREATE INDEX "citation_imports_owner_project" ON "citation_import_operations" USING btree ("owner_id","project_id");--> statement-breakpoint
CREATE INDEX "citation_projects_owner_page" ON "citation_projects" USING btree ("owner_id","id") WHERE "citation_projects"."deleted_at" is null;