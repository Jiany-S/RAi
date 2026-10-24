import { sql } from 'drizzle-orm';
import {
  pgTable,
  uuid,
  text,
  integer,
  timestamp,
  jsonb,
  varchar,
  doublePrecision,
  unique,
  foreignKey,
  primaryKey,
  check,
  index,
} from 'drizzle-orm/pg-core';
import { projects } from './projects.js';
import type { ScoutOutput } from '../../scout/contracts.js';

export const scoutRuns = pgTable(
  'scout_runs',
  {
    id: uuid('id').primaryKey(),
    ownerId: uuid('owner_id').notNull(),
    projectId: uuid('project_id').notNull(),
    projectVersion: integer('project_version').notNull(),
    schemaVersion: integer('schema_version').notNull().default(1),
    correlationId: text('correlation_id').notNull(),
    status: text('status').notNull(),
    startedAt: timestamp('started_at', { withTimezone: true }).notNull(),
    deadlineAt: timestamp('deadline_at', { withTimezone: true }).notNull(),
    finishedAt: timestamp('finished_at', { withTimezone: true }),
    expiresAt: timestamp('expires_at', { withTimezone: true }).notNull(),
    metadata: jsonb('metadata').$type<Record<string, unknown>>().notNull(),
    output: jsonb('output').$type<ScoutOutput>(),
  },
  (t) => [
    unique('scout_run_scope').on(t.ownerId, t.projectId, t.id),
    foreignKey({
      name: 'scout_runs_project_fk',
      columns: [t.ownerId, t.projectId],
      foreignColumns: [projects.ownerId, projects.id],
    }).onDelete('cascade'),
    index('scout_runs_retention_idx').on(t.ownerId, t.expiresAt),
    check(
      'scout_run_valid',
      sql`${t.schemaVersion} = 1 and ${t.projectVersion} > 0 and length(${t.correlationId}) between 1 and 64 and ${t.status} in ('running','completed','partial','abstained','escalated','failed','cancelled','timed_out','budget_exhausted','stale_project') and ((${t.status} = 'running' and ${t.finishedAt} is null and ${t.output} is null) or (${t.status} <> 'running' and ${t.finishedAt} is not null and (${t.output} is not null or ${t.status} in ('failed','timed_out','cancelled')))) and ${t.expiresAt} > ${t.startedAt} and ${t.deadlineAt} > ${t.startedAt}`,
    ),
  ],
);
const scope = () => ({
  ownerId: uuid('owner_id').notNull(),
  projectId: uuid('project_id').notNull(),
  runId: uuid('run_id').notNull(),
});
export const scoutSteps = pgTable(
  'scout_steps',
  {
    ...scope(),
    sequence: integer('sequence').notNull(),
    parentSequence: integer('parent_sequence'),
    payload: jsonb('payload').$type<Record<string, unknown>>().notNull(),
  },
  (t) => [
    primaryKey({
      name: 'scout_steps_pk',
      columns: [t.ownerId, t.projectId, t.runId, t.sequence],
    }),
    foreignKey({
      name: 'scout_steps_run_fk',
      columns: [t.ownerId, t.projectId, t.runId],
      foreignColumns: [scoutRuns.ownerId, scoutRuns.projectId, scoutRuns.id],
    }).onDelete('cascade'),
    foreignKey({
      name: 'scout_steps_parent_fk',
      columns: [t.ownerId, t.projectId, t.runId, t.parentSequence],
      foreignColumns: [t.ownerId, t.projectId, t.runId, t.sequence],
    }),
    check(
      'scout_step_valid',
      sql`${t.sequence} between 0 and 31 and (${t.parentSequence} is null or ${t.parentSequence} < ${t.sequence}) and ${t.payload}->>'schemaVersion' = '1' and octet_length(${t.payload}::text) < 8192`,
    ),
  ],
);
export const scoutCandidates = pgTable(
  'scout_candidates',
  {
    ...scope(),
    researcherId: text('researcher_id').notNull(),
    ordinal: integer('ordinal').notNull(),
    payload: jsonb('payload').$type<Record<string, unknown>>().notNull(),
  },
  (t) => [
    primaryKey({
      name: 'scout_candidates_pk',
      columns: [t.ownerId, t.projectId, t.runId, t.researcherId],
    }),
    unique('scout_candidate_order').on(
      t.ownerId,
      t.projectId,
      t.runId,
      t.ordinal,
    ),
    foreignKey({
      name: 'scout_candidates_run_fk',
      columns: [t.ownerId, t.projectId, t.runId],
      foreignColumns: [scoutRuns.ownerId, scoutRuns.projectId, scoutRuns.id],
    }).onDelete('cascade'),
    check(
      'scout_candidate_valid',
      sql`${t.ordinal} between 1 and 10 and ${t.researcherId} ~ '^https://openalex.org/A[1-9][0-9]*$'`,
    ),
  ],
);
export const scoutRecommendations = pgTable(
  'scout_recommendations',
  {
    ...scope(),
    id: text('id').notNull(),
    researcherId: text('researcher_id').notNull(),
    rank: integer('rank').notNull(),
    score: doublePrecision('score').notNull(),
    contentHash: varchar('content_hash', { length: 64 }).notNull(),
  },
  (t) => [
    primaryKey({
      name: 'scout_recommendations_pk',
      columns: [t.ownerId, t.projectId, t.runId, t.id],
    }),
    unique('scout_recommendation_order').on(
      t.ownerId,
      t.projectId,
      t.runId,
      t.rank,
    ),
    foreignKey({
      name: 'scout_recommendations_candidate_fk',
      columns: [t.ownerId, t.projectId, t.runId, t.researcherId],
      foreignColumns: [
        scoutCandidates.ownerId,
        scoutCandidates.projectId,
        scoutCandidates.runId,
        scoutCandidates.researcherId,
      ],
    }).onDelete('cascade'),
    check(
      'scout_recommendation_valid',
      sql`${t.rank} between 1 and 3 and ${t.id} ~ '^R-[0-9]{1,3}$' and ${t.contentHash} ~ '^[a-f0-9]{64}$' and ${t.score} not in ('NaN'::float8,'Infinity'::float8,'-Infinity'::float8)`,
    ),
  ],
);
export const scoutResponses = pgTable(
  'scout_responses',
  {
    ...scope(),
    id: uuid('id').notNull(),
    transport: text('transport').notNull(),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull(),
    status: text('status').notNull(),
    recommendationIds: jsonb('recommendation_ids').$type<string[]>().notNull(),
    contentHash: varchar('content_hash', { length: 64 }).notNull(),
  },
  (t) => [
    primaryKey({
      name: 'scout_responses_pk',
      columns: [t.ownerId, t.projectId, t.runId, t.id],
    }),
    foreignKey({
      name: 'scout_responses_run_fk',
      columns: [t.ownerId, t.projectId, t.runId],
      foreignColumns: [scoutRuns.ownerId, scoutRuns.projectId, scoutRuns.id],
    }).onDelete('cascade'),
    check(
      'scout_response_valid',
      sql`${t.transport} in ('rest','mcp','internal') and ${t.status} = 'prepared' and jsonb_typeof(${t.recommendationIds}) = 'array' and jsonb_array_length(${t.recommendationIds}) <= 3 and ${t.contentHash} ~ '^[a-f0-9]{64}$'`,
    ),
  ],
);
export const scoutExposures = pgTable(
  'scout_exposures',
  {
    ...scope(),
    id: uuid('id').notNull(),
    actorId: uuid('actor_id').notNull(),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull(),
    payload: jsonb('payload').$type<Record<string, unknown>>().notNull(),
  },
  (t) => [
    primaryKey({
      name: 'scout_exposures_pk',
      columns: [t.ownerId, t.projectId, t.runId, t.id],
    }),
    foreignKey({
      name: 'scout_exposures_run_fk',
      columns: [t.ownerId, t.projectId, t.runId],
      foreignColumns: [scoutRuns.ownerId, scoutRuns.projectId, scoutRuns.id],
    }).onDelete('cascade'),
    check(
      'scout_exposure_valid',
      sql`${t.actorId} = ${t.ownerId} and ${t.payload}->>'schemaVersion' = '1' and ${t.payload}->>'provenance' in ('human_acknowledged','synthetic_fixture')`,
    ),
  ],
);
export const scoutExposureItems = pgTable(
  'scout_exposure_items',
  {
    ...scope(),
    exposureId: uuid('exposure_id').notNull(),
    recommendationId: text('recommendation_id').notNull(),
    ordinal: integer('ordinal').notNull(),
  },
  (t) => [
    primaryKey({
      name: 'scout_exposure_items_pk',
      columns: [
        t.ownerId,
        t.projectId,
        t.runId,
        t.exposureId,
        t.recommendationId,
      ],
    }),
    unique('scout_exposure_item_order').on(
      t.ownerId,
      t.projectId,
      t.runId,
      t.exposureId,
      t.ordinal,
    ),
    foreignKey({
      name: 'scout_exposure_items_exposure_fk',
      columns: [t.ownerId, t.projectId, t.runId, t.exposureId],
      foreignColumns: [
        scoutExposures.ownerId,
        scoutExposures.projectId,
        scoutExposures.runId,
        scoutExposures.id,
      ],
    }).onDelete('cascade'),
    foreignKey({
      name: 'scout_exposure_items_recommendation_fk',
      columns: [t.ownerId, t.projectId, t.runId, t.recommendationId],
      foreignColumns: [
        scoutRecommendations.ownerId,
        scoutRecommendations.projectId,
        scoutRecommendations.runId,
        scoutRecommendations.id,
      ],
    }).onDelete('cascade'),
    check('scout_exposure_item_valid', sql`${t.ordinal} between 1 and 3`),
  ],
);
export const scoutFeedback = pgTable(
  'scout_feedback',
  {
    ...scope(),
    id: uuid('id').notNull(),
    exposureId: uuid('exposure_id').notNull(),
    recommendationId: text('recommendation_id').notNull(),
    otherRecommendationId: text('other_recommendation_id'),
    actorId: uuid('actor_id').notNull(),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull(),
    payload: jsonb('payload').$type<Record<string, unknown>>().notNull(),
  },
  (t) => [
    primaryKey({
      name: 'scout_feedback_pk',
      columns: [t.ownerId, t.projectId, t.runId, t.id],
    }),
    foreignKey({
      name: 'scout_feedback_subject_fk',
      columns: [
        t.ownerId,
        t.projectId,
        t.runId,
        t.exposureId,
        t.recommendationId,
      ],
      foreignColumns: [
        scoutExposureItems.ownerId,
        scoutExposureItems.projectId,
        scoutExposureItems.runId,
        scoutExposureItems.exposureId,
        scoutExposureItems.recommendationId,
      ],
    }).onDelete('cascade'),
    foreignKey({
      name: 'scout_feedback_preference_fk',
      columns: [
        t.ownerId,
        t.projectId,
        t.runId,
        t.exposureId,
        t.otherRecommendationId,
      ],
      foreignColumns: [
        scoutExposureItems.ownerId,
        scoutExposureItems.projectId,
        scoutExposureItems.runId,
        scoutExposureItems.exposureId,
        scoutExposureItems.recommendationId,
      ],
    }).onDelete('cascade'),
    check(
      'scout_feedback_valid',
      sql`${t.actorId} = ${t.ownerId} and ${t.payload}->>'schemaVersion' = '1' and ${t.payload}->>'kind' in ('rating','correction','rejection','preference') and octet_length(${t.payload}::text) < 8192`,
    ),
  ],
);
export const scoutOutcomes = pgTable(
  'scout_outcomes',
  {
    ...scope(),
    id: uuid('id').notNull(),
    verifierId: uuid('verifier_id').notNull(),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull(),
    payload: jsonb('payload').$type<Record<string, unknown>>().notNull(),
  },
  (t) => [
    primaryKey({
      name: 'scout_outcomes_pk',
      columns: [t.ownerId, t.projectId, t.runId, t.id],
    }),
    foreignKey({
      name: 'scout_outcomes_run_fk',
      columns: [t.ownerId, t.projectId, t.runId],
      foreignColumns: [scoutRuns.ownerId, scoutRuns.projectId, scoutRuns.id],
    }).onDelete('cascade'),
    check(
      'scout_outcome_valid',
      sql`${t.verifierId} = ${t.ownerId} and ${t.payload}->>'schemaVersion' = '1' and ${t.payload}->>'verificationStatus' = 'verified' and octet_length(${t.payload}::text) < 8192`,
    ),
  ],
);
