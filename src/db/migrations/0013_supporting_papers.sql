CREATE TABLE "citation_supporting_papers" (
	"id" uuid PRIMARY KEY NOT NULL,
	"owner_id" uuid NOT NULL,
	"project_id" uuid NOT NULL,
	"filename" varchar(255) NOT NULL,
	"raw_hash" varchar(64) NOT NULL,
	"byte_length" integer NOT NULL,
	"data" "bytea",
	"identity" jsonb NOT NULL,
	"projection" jsonb NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"removed_at" timestamp with time zone,
	CONSTRAINT "citation_supporting_papers_bounds" CHECK ("citation_supporting_papers"."raw_hash" ~ '^[a-f0-9]{64}$' and "citation_supporting_papers"."byte_length" between 1 and 10485760 and ("citation_supporting_papers"."data" is null or octet_length("citation_supporting_papers"."data")="citation_supporting_papers"."byte_length") and octet_length("citation_supporting_papers"."projection"::text)<=1048576 and octet_length("citation_supporting_papers"."identity"::text)<=32768)
);
--> statement-breakpoint
ALTER TABLE "citation_projects" ADD COLUMN "source_generation" integer DEFAULT 0 NOT NULL;--> statement-breakpoint
ALTER TABLE "citation_supporting_papers" ADD CONSTRAINT "citation_supporting_papers_owner_id_project_id_citation_projects_owner_id_id_fk" FOREIGN KEY ("owner_id","project_id") REFERENCES "public"."citation_projects"("owner_id","id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "citation_supporting_papers_project" ON "citation_supporting_papers" USING btree ("owner_id","project_id");