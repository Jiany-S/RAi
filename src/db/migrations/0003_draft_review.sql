CREATE TABLE "human_review_proofs" (
	"token_hash" varchar(64) PRIMARY KEY NOT NULL,
	"owner_id" uuid NOT NULL,
	"project_id" uuid NOT NULL,
	"draft_id" uuid NOT NULL,
	"project_version" integer NOT NULL,
	"content_hash" varchar(64) NOT NULL,
	"created_at" timestamp with time zone NOT NULL,
	"expires_at" timestamp with time zone NOT NULL,
	"consumed_at" timestamp with time zone,
	"decision_id" uuid,
	CONSTRAINT "proof_owner_decision_unique" UNIQUE("owner_id","decision_id"),
	CONSTRAINT "proof_valid_state" CHECK ("human_review_proofs"."project_version" > 0 and "human_review_proofs"."expires_at" > "human_review_proofs"."created_at" and "human_review_proofs"."content_hash" ~ '^[a-f0-9]{64}$' and "human_review_proofs"."token_hash" ~ '^[a-f0-9]{64}$' and (("human_review_proofs"."consumed_at" is null) = ("human_review_proofs"."decision_id" is null)))
);
--> statement-breakpoint
CREATE TABLE "reply_drafts" (
	"id" uuid PRIMARY KEY NOT NULL,
	"owner_id" uuid NOT NULL,
	"project_id" uuid NOT NULL,
	"email_id" uuid NOT NULL,
	"project_version" integer NOT NULL,
	"mode" text NOT NULL,
	"content" text NOT NULL,
	"content_hash" varchar(64) NOT NULL,
	"status" text DEFAULT 'pending_review' NOT NULL,
	"usage" jsonb NOT NULL,
	"created_at" timestamp with time zone NOT NULL,
	"expires_at" timestamp with time zone NOT NULL,
	"decision_id" uuid,
	"decided_at" timestamp with time zone,
	CONSTRAINT "draft_owner_project_id_unique" UNIQUE("owner_id","project_id","id"),
	CONSTRAINT "draft_owner_decision_unique" UNIQUE("owner_id","decision_id"),
	CONSTRAINT "draft_valid_state" CHECK ("reply_drafts"."project_version" > 0 and "reply_drafts"."expires_at" > "reply_drafts"."created_at" and "reply_drafts"."mode" in ('pretrained', 'offline_template') and "reply_drafts"."status" in ('pending_review', 'approved', 'rejected') and length("reply_drafts"."content") between 1 and 8000 and "reply_drafts"."content_hash" ~ '^[a-f0-9]{64}$' and (("reply_drafts"."status" = 'pending_review' and "reply_drafts"."decision_id" is null and "reply_drafts"."decided_at" is null) or ("reply_drafts"."status" in ('approved', 'rejected') and "reply_drafts"."decision_id" is not null and "reply_drafts"."decided_at" is not null)))
);
--> statement-breakpoint
ALTER TABLE "human_review_proofs" ADD CONSTRAINT "human_review_proofs_owner_id_project_id_draft_id_reply_drafts_owner_id_project_id_id_fk" FOREIGN KEY ("owner_id","project_id","draft_id") REFERENCES "public"."reply_drafts"("owner_id","project_id","id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "reply_drafts" ADD CONSTRAINT "reply_drafts_owner_id_project_id_email_id_project_emails_owner_id_project_id_email_id_fk" FOREIGN KEY ("owner_id","project_id","email_id") REFERENCES "public"."project_emails"("owner_id","project_id","email_id") ON DELETE restrict ON UPDATE no action;