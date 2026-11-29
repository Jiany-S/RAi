CREATE TABLE "citation_review_checkpoints" (
	"owner_id" uuid NOT NULL,
	"project_id" uuid NOT NULL,
	"document_id" uuid NOT NULL,
	"snapshot_id" uuid NOT NULL,
	"review_id" varchar(32) NOT NULL,
	"revision" varchar(64) NOT NULL,
	"raw_hash" varchar(64) NOT NULL,
	"derived_hash" varchar(64) NOT NULL,
	"artifact" jsonb NOT NULL,
	"saved_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "citation_review_checkpoints_owner_id_review_id_pk" PRIMARY KEY("owner_id","review_id"),
	CONSTRAINT "citation_review_checkpoint_bounds" CHECK ("citation_review_checkpoints"."review_id" ~ '^[a-f0-9]{32}$' and "citation_review_checkpoints"."revision" ~ '^[a-f0-9]{64}$' and "citation_review_checkpoints"."raw_hash" ~ '^[a-f0-9]{64}$' and "citation_review_checkpoints"."derived_hash" ~ '^[a-f0-9]{64}$' and jsonb_typeof("citation_review_checkpoints"."artifact")='object' and octet_length("citation_review_checkpoints"."artifact"::text)<=1048576)
);
--> statement-breakpoint
ALTER TABLE "citation_review_checkpoints" ADD CONSTRAINT "citation_review_checkpoints_owner_id_project_id_document_id_snapshot_id_citation_document_snapshots_owner_id_project_id_document_id_id_fk" FOREIGN KEY ("owner_id","project_id","document_id","snapshot_id") REFERENCES "public"."citation_document_snapshots"("owner_id","project_id","document_id","id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "citation_review_checkpoints_project" ON "citation_review_checkpoints" USING btree ("owner_id","project_id");