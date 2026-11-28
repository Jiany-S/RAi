CREATE TABLE "memory_decisions" (
	"id" uuid NOT NULL,
	"owner_id" uuid NOT NULL,
	"project_id" uuid NOT NULL,
	"proposal_id" uuid NOT NULL,
	"request_hash" text NOT NULL,
	"result" jsonb NOT NULL,
	CONSTRAINT "memory_decisions_owner_id_project_id_id_pk" PRIMARY KEY("owner_id","project_id","id"),
	CONSTRAINT "memory_decisions_bounds" CHECK ("memory_decisions"."request_hash" ~ '^[a-f0-9]{64}$' and octet_length("memory_decisions"."result"::text)<=4096)
);
--> statement-breakpoint
CREATE TABLE "memory_proposals" (
	"id" uuid PRIMARY KEY NOT NULL,
	"owner_id" uuid NOT NULL,
	"project_id" uuid NOT NULL,
	"document_id" uuid NOT NULL,
	"fingerprint" text NOT NULL,
	"body" jsonb NOT NULL,
	CONSTRAINT "memory_proposals_owned_id" UNIQUE("owner_id","project_id","id"),
	CONSTRAINT "memory_proposals_fingerprint" UNIQUE("owner_id","project_id","document_id","fingerprint"),
	CONSTRAINT "memory_proposals_bindings" CHECK ("memory_proposals"."fingerprint" ~ '^[a-f0-9]{64}$' and octet_length("memory_proposals"."body"::text)<=32768 and "memory_proposals"."body"->>'id'="memory_proposals"."id"::text and "memory_proposals"."body"->>'ownerId'="memory_proposals"."owner_id"::text and "memory_proposals"."body"->>'projectId'="memory_proposals"."project_id"::text and "memory_proposals"."body"->>'documentId'="memory_proposals"."document_id"::text and "memory_proposals"."body"->>'fingerprint'="memory_proposals"."fingerprint")
);
--> statement-breakpoint
ALTER TABLE "memory_decisions" ADD CONSTRAINT "memory_decisions_owner_id_project_id_proposal_id_memory_proposals_owner_id_project_id_id_fk" FOREIGN KEY ("owner_id","project_id","proposal_id") REFERENCES "public"."memory_proposals"("owner_id","project_id","id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "memory_proposals" ADD CONSTRAINT "memory_proposals_owner_id_project_id_projects_owner_id_id_fk" FOREIGN KEY ("owner_id","project_id") REFERENCES "public"."projects"("owner_id","id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "memory_proposals" ADD CONSTRAINT "memory_proposals_owner_id_project_id_document_id_document_selections_owner_id_project_id_document_id_fk" FOREIGN KEY ("owner_id","project_id","document_id") REFERENCES "public"."document_selections"("owner_id","project_id","document_id") ON DELETE cascade ON UPDATE no action;