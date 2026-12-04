CREATE TABLE "citation_chat_reviews" (
	"handle" varchar(48) PRIMARY KEY NOT NULL,
	"owner_id" uuid NOT NULL,
	"project_id" uuid NOT NULL,
	"snapshot_id" uuid NOT NULL,
	"source_generation" integer NOT NULL,
	"raw_hash" varchar(64) NOT NULL,
	"derived_hash" varchar(64) NOT NULL,
	"version" integer NOT NULL,
	"artifact" jsonb NOT NULL,
	"saved_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "citation_chat_reviews_bounds" CHECK ("citation_chat_reviews"."handle" ~ '^[a-f0-9]{48}$' and "citation_chat_reviews"."version">=0 and "citation_chat_reviews"."source_generation">=0 and "citation_chat_reviews"."raw_hash" ~ '^[a-f0-9]{64}$' and "citation_chat_reviews"."derived_hash" ~ '^[a-f0-9]{64}$' and jsonb_typeof("citation_chat_reviews"."artifact")='object' and octet_length("citation_chat_reviews"."artifact"::text)<=4194304)
);
--> statement-breakpoint
ALTER TABLE "citation_chat_reviews" ADD CONSTRAINT "citation_chat_reviews_snapshot_id_citation_document_snapshots_id_fk" FOREIGN KEY ("snapshot_id") REFERENCES "public"."citation_document_snapshots"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "citation_chat_reviews" ADD CONSTRAINT "citation_chat_reviews_owner_id_project_id_citation_projects_owner_id_id_fk" FOREIGN KEY ("owner_id","project_id") REFERENCES "public"."citation_projects"("owner_id","id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "citation_chat_reviews_project" ON "citation_chat_reviews" USING btree ("owner_id","project_id");
--> statement-breakpoint
-- Soft deletion must remove private excerpts and accepted/rejected recommendations too.
CREATE FUNCTION citation_chat_reviews_delete_project() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  IF NEW.deleted_at IS NOT NULL AND OLD.deleted_at IS NULL THEN
    DELETE FROM citation_chat_reviews WHERE owner_id=NEW.owner_id AND project_id=NEW.id;
  END IF;
  RETURN NEW;
END;
$$;
--> statement-breakpoint
CREATE TRIGGER citation_chat_reviews_delete_project AFTER UPDATE OF deleted_at ON citation_projects
FOR EACH ROW EXECUTE FUNCTION citation_chat_reviews_delete_project();
