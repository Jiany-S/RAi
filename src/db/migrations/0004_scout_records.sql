CREATE TABLE "scout_candidates" (
	"owner_id" uuid NOT NULL,
	"project_id" uuid NOT NULL,
	"run_id" uuid NOT NULL,
	"researcher_id" text NOT NULL,
	"ordinal" integer NOT NULL,
	"payload" jsonb NOT NULL,
	CONSTRAINT "scout_candidates_pk" PRIMARY KEY("owner_id","project_id","run_id","researcher_id"),
	CONSTRAINT "scout_candidate_order" UNIQUE("owner_id","project_id","run_id","ordinal"),
	CONSTRAINT "scout_candidate_valid" CHECK ("scout_candidates"."ordinal" between 1 and 10 and "scout_candidates"."researcher_id" ~ '^https://openalex.org/A[1-9][0-9]*$')
);
--> statement-breakpoint
CREATE TABLE "scout_exposure_items" (
	"owner_id" uuid NOT NULL,
	"project_id" uuid NOT NULL,
	"run_id" uuid NOT NULL,
	"exposure_id" uuid NOT NULL,
	"recommendation_id" text NOT NULL,
	"ordinal" integer NOT NULL,
	CONSTRAINT "scout_exposure_items_pk" PRIMARY KEY("owner_id","project_id","run_id","exposure_id","recommendation_id"),
	CONSTRAINT "scout_exposure_item_order" UNIQUE("owner_id","project_id","run_id","exposure_id","ordinal"),
	CONSTRAINT "scout_exposure_item_valid" CHECK ("scout_exposure_items"."ordinal" between 1 and 3)
);
--> statement-breakpoint
CREATE TABLE "scout_exposures" (
	"owner_id" uuid NOT NULL,
	"project_id" uuid NOT NULL,
	"run_id" uuid NOT NULL,
	"id" uuid NOT NULL,
	"actor_id" uuid NOT NULL,
	"created_at" timestamp with time zone NOT NULL,
	"payload" jsonb NOT NULL,
	CONSTRAINT "scout_exposures_pk" PRIMARY KEY("owner_id","project_id","run_id","id"),
	CONSTRAINT "scout_exposure_valid" CHECK ("scout_exposures"."actor_id" = "scout_exposures"."owner_id" and "scout_exposures"."payload"->>'schemaVersion' = '1' and "scout_exposures"."payload"->>'provenance' in ('human_acknowledged','synthetic_fixture'))
);
--> statement-breakpoint
CREATE TABLE "scout_feedback" (
	"owner_id" uuid NOT NULL,
	"project_id" uuid NOT NULL,
	"run_id" uuid NOT NULL,
	"id" uuid NOT NULL,
	"exposure_id" uuid NOT NULL,
	"recommendation_id" text NOT NULL,
	"other_recommendation_id" text,
	"actor_id" uuid NOT NULL,
	"created_at" timestamp with time zone NOT NULL,
	"payload" jsonb NOT NULL,
	CONSTRAINT "scout_feedback_pk" PRIMARY KEY("owner_id","project_id","run_id","id"),
	CONSTRAINT "scout_feedback_valid" CHECK ("scout_feedback"."actor_id" = "scout_feedback"."owner_id" and "scout_feedback"."payload"->>'schemaVersion' = '1' and "scout_feedback"."payload"->>'kind' in ('rating','correction','rejection','preference') and octet_length("scout_feedback"."payload"::text) < 8192)
);
--> statement-breakpoint
CREATE TABLE "scout_outcomes" (
	"owner_id" uuid NOT NULL,
	"project_id" uuid NOT NULL,
	"run_id" uuid NOT NULL,
	"id" uuid NOT NULL,
	"verifier_id" uuid NOT NULL,
	"created_at" timestamp with time zone NOT NULL,
	"payload" jsonb NOT NULL,
	CONSTRAINT "scout_outcomes_pk" PRIMARY KEY("owner_id","project_id","run_id","id"),
	CONSTRAINT "scout_outcome_valid" CHECK ("scout_outcomes"."verifier_id" = "scout_outcomes"."owner_id" and "scout_outcomes"."payload"->>'schemaVersion' = '1' and "scout_outcomes"."payload"->>'verificationStatus' = 'verified' and octet_length("scout_outcomes"."payload"::text) < 8192)
);
--> statement-breakpoint
CREATE TABLE "scout_recommendations" (
	"owner_id" uuid NOT NULL,
	"project_id" uuid NOT NULL,
	"run_id" uuid NOT NULL,
	"id" text NOT NULL,
	"researcher_id" text NOT NULL,
	"rank" integer NOT NULL,
	"score" double precision NOT NULL,
	"content_hash" varchar(64) NOT NULL,
	CONSTRAINT "scout_recommendations_pk" PRIMARY KEY("owner_id","project_id","run_id","id"),
	CONSTRAINT "scout_recommendation_order" UNIQUE("owner_id","project_id","run_id","rank"),
	CONSTRAINT "scout_recommendation_valid" CHECK ("scout_recommendations"."rank" between 1 and 3 and "scout_recommendations"."id" ~ '^R-[0-9]{1,3}$' and "scout_recommendations"."content_hash" ~ '^[a-f0-9]{64}$' and "scout_recommendations"."score" not in ('NaN'::float8,'Infinity'::float8,'-Infinity'::float8))
);
--> statement-breakpoint
CREATE TABLE "scout_responses" (
	"owner_id" uuid NOT NULL,
	"project_id" uuid NOT NULL,
	"run_id" uuid NOT NULL,
	"id" uuid NOT NULL,
	"transport" text NOT NULL,
	"created_at" timestamp with time zone NOT NULL,
	"status" text NOT NULL,
	"recommendation_ids" jsonb NOT NULL,
	"content_hash" varchar(64) NOT NULL,
	CONSTRAINT "scout_responses_pk" PRIMARY KEY("owner_id","project_id","run_id","id"),
	CONSTRAINT "scout_response_valid" CHECK ("scout_responses"."transport" in ('rest','mcp','internal') and "scout_responses"."status" = 'prepared' and jsonb_typeof("scout_responses"."recommendation_ids") = 'array' and jsonb_array_length("scout_responses"."recommendation_ids") <= 3 and "scout_responses"."content_hash" ~ '^[a-f0-9]{64}$')
);
--> statement-breakpoint
CREATE TABLE "scout_runs" (
	"id" uuid PRIMARY KEY NOT NULL,
	"owner_id" uuid NOT NULL,
	"project_id" uuid NOT NULL,
	"project_version" integer NOT NULL,
	"schema_version" integer DEFAULT 1 NOT NULL,
	"correlation_id" text NOT NULL,
	"status" text NOT NULL,
	"started_at" timestamp with time zone NOT NULL,
	"deadline_at" timestamp with time zone NOT NULL,
	"finished_at" timestamp with time zone,
	"expires_at" timestamp with time zone NOT NULL,
	"metadata" jsonb NOT NULL,
	"output" jsonb,
	CONSTRAINT "scout_run_scope" UNIQUE("owner_id","project_id","id"),
	CONSTRAINT "scout_run_valid" CHECK ("scout_runs"."schema_version" = 1 and "scout_runs"."project_version" > 0 and length("scout_runs"."correlation_id") between 1 and 64 and "scout_runs"."status" in ('running','completed','partial','abstained','escalated','failed','cancelled','timed_out','budget_exhausted','stale_project') and (("scout_runs"."status" = 'running' and "scout_runs"."finished_at" is null and "scout_runs"."output" is null) or ("scout_runs"."status" <> 'running' and "scout_runs"."finished_at" is not null and ("scout_runs"."output" is not null or "scout_runs"."status" in ('failed','timed_out','cancelled')))) and "scout_runs"."expires_at" > "scout_runs"."started_at" and "scout_runs"."deadline_at" > "scout_runs"."started_at")
);
--> statement-breakpoint
CREATE TABLE "scout_steps" (
	"owner_id" uuid NOT NULL,
	"project_id" uuid NOT NULL,
	"run_id" uuid NOT NULL,
	"sequence" integer NOT NULL,
	"parent_sequence" integer,
	"payload" jsonb NOT NULL,
	CONSTRAINT "scout_steps_pk" PRIMARY KEY("owner_id","project_id","run_id","sequence"),
	CONSTRAINT "scout_step_valid" CHECK ("scout_steps"."sequence" between 0 and 31 and ("scout_steps"."parent_sequence" is null or "scout_steps"."parent_sequence" < "scout_steps"."sequence") and "scout_steps"."payload"->>'schemaVersion' = '1' and octet_length("scout_steps"."payload"::text) < 8192)
);
--> statement-breakpoint
ALTER TABLE "scout_candidates" ADD CONSTRAINT "scout_candidates_run_fk" FOREIGN KEY ("owner_id","project_id","run_id") REFERENCES "public"."scout_runs"("owner_id","project_id","id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "scout_exposure_items" ADD CONSTRAINT "scout_exposure_items_exposure_fk" FOREIGN KEY ("owner_id","project_id","run_id","exposure_id") REFERENCES "public"."scout_exposures"("owner_id","project_id","run_id","id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "scout_exposure_items" ADD CONSTRAINT "scout_exposure_items_recommendation_fk" FOREIGN KEY ("owner_id","project_id","run_id","recommendation_id") REFERENCES "public"."scout_recommendations"("owner_id","project_id","run_id","id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "scout_exposures" ADD CONSTRAINT "scout_exposures_run_fk" FOREIGN KEY ("owner_id","project_id","run_id") REFERENCES "public"."scout_runs"("owner_id","project_id","id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "scout_feedback" ADD CONSTRAINT "scout_feedback_subject_fk" FOREIGN KEY ("owner_id","project_id","run_id","exposure_id","recommendation_id") REFERENCES "public"."scout_exposure_items"("owner_id","project_id","run_id","exposure_id","recommendation_id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "scout_feedback" ADD CONSTRAINT "scout_feedback_preference_fk" FOREIGN KEY ("owner_id","project_id","run_id","exposure_id","other_recommendation_id") REFERENCES "public"."scout_exposure_items"("owner_id","project_id","run_id","exposure_id","recommendation_id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "scout_outcomes" ADD CONSTRAINT "scout_outcomes_run_fk" FOREIGN KEY ("owner_id","project_id","run_id") REFERENCES "public"."scout_runs"("owner_id","project_id","id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "scout_recommendations" ADD CONSTRAINT "scout_recommendations_candidate_fk" FOREIGN KEY ("owner_id","project_id","run_id","researcher_id") REFERENCES "public"."scout_candidates"("owner_id","project_id","run_id","researcher_id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "scout_responses" ADD CONSTRAINT "scout_responses_run_fk" FOREIGN KEY ("owner_id","project_id","run_id") REFERENCES "public"."scout_runs"("owner_id","project_id","id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "scout_runs" ADD CONSTRAINT "scout_runs_project_fk" FOREIGN KEY ("owner_id","project_id") REFERENCES "public"."projects"("owner_id","id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "scout_steps" ADD CONSTRAINT "scout_steps_run_fk" FOREIGN KEY ("owner_id","project_id","run_id") REFERENCES "public"."scout_runs"("owner_id","project_id","id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "scout_steps" ADD CONSTRAINT "scout_steps_parent_fk" FOREIGN KEY ("owner_id","project_id","run_id","parent_sequence") REFERENCES "public"."scout_steps"("owner_id","project_id","run_id","sequence") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "scout_runs_retention_idx" ON "scout_runs" USING btree ("owner_id","expires_at");