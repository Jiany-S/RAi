/**
 * LOCAL Scout action contract for issue #24 (SC2). Reconcile with the #23 `ResearcherProvider`
 * method names and the #22 run-step record when those land.
 */
import { z } from 'zod';
import { ApplicationError } from '../../domain/errors.js';
import {
  SCOUT_CEILINGS,
  abstainReasonSchema,
  authorIdSchema,
  escalateReasonSchema,
  evidenceIdSchema,
} from './contracts.js';
import { isIsoDate } from './dates.js';

/** Concise, observable decision reason. It is untrusted model text and is never a source. */
const rationale = z.string().trim().min(1).max(200);
const evidenceIds = z.array(evidenceIdSchema).max(20).default([]);
const isoDate = z.string().refine(isIsoDate, 'not a calendar date');
const factIndexes = (max: number) =>
  z
    .array(z.number().int().min(0).max(max))
    .max(max + 1)
    .default([]);

/**
 * `search_authors` carries fact INDEXES into the owned profile, never a query string: the core builds
 * the public query from the selected keywords and methods only.
 */
export const searchAuthorsAction = z.strictObject({
  action: z.literal('search_authors'),
  keywordIndexes: factIndexes(49),
  methodIndexes: factIndexes(19),
  limit: z.number().int().min(1).max(SCOUT_CEILINGS.returnedAuthors),
  rationale,
  evidenceIds,
});
export const inspectAuthorAction = z.strictObject({
  action: z.literal('inspect_author'),
  authorId: authorIdSchema,
  rationale,
  evidenceIds,
});
export const inspectWorksAction = z.strictObject({
  action: z.literal('inspect_works'),
  authorId: authorIdSchema,
  limit: z.number().int().min(1).max(SCOUT_CEILINGS.worksPerCandidate),
  since: isoDate,
  rationale,
  evidenceIds,
});
export const finishAction = z.strictObject({
  action: z.literal('finish'),
  recommendations: z
    .array(
      z.strictObject({
        authorId: authorIdSchema,
        evidenceIds: z.array(evidenceIdSchema).min(1).max(20),
      }),
    )
    .min(1)
    .max(SCOUT_CEILINGS.recommendations),
  rationale,
  evidenceIds,
});
export const abstainAction = z.strictObject({
  action: z.literal('abstain'),
  reason: abstainReasonSchema,
  rationale,
  evidenceIds,
});
export const escalateAction = z.strictObject({
  action: z.literal('escalate'),
  reason: escalateReasonSchema,
  authorIds: z
    .array(authorIdSchema)
    .max(SCOUT_CEILINGS.inspectedCandidates)
    .default([]),
  rationale,
  evidenceIds,
});

export const scoutActionSchema = z.discriminatedUnion('action', [
  searchAuthorsAction,
  inspectAuthorAction,
  inspectWorksAction,
  finishAction,
  abstainAction,
  escalateAction,
]);
export type ScoutAction = z.infer<typeof scoutActionSchema>;
export type SearchAuthorsAction = z.infer<typeof searchAuthorsAction>;
export type ScoutActionName = ScoutAction['action'];

/** Which provider method each action calls. Terminal actions call no tool. */
export const ACTION_TOOL_MAP = {
  search_authors: 'searchAuthors',
  inspect_author: 'getAuthor',
  inspect_works: 'listAuthorWorks',
  finish: null,
  abstain: null,
  escalate: null,
} as const satisfies Record<ScoutActionName, string | null>;
export const TERMINAL_ACTIONS: readonly ScoutActionName[] = [
  'finish',
  'abstain',
  'escalate',
];

/** Strict parse of model output. Anything else, including extra fields such as `send`, is invalid. */
export function parseAction(raw: unknown): ScoutAction {
  const parsed = scoutActionSchema.safeParse(raw);
  if (!parsed.success) throw new ApplicationError('OUTPUT_INVALID');
  return parsed.data;
}

/** What the run already knows. Model text can only refer to things in these sets. */
export interface ActionRunView {
  readonly discoveredAuthorIds: ReadonlySet<string>;
  readonly inspectedAuthorIds: ReadonlySet<string>;
  readonly evidenceIds: ReadonlySet<string>;
  readonly keywordCount: number;
  readonly methodCount: number;
  /** Inclusive works window, ISO dates; `end` is the frozen `asOf`. */
  readonly window: { readonly start: string; readonly end: string };
  readonly maxInspected: number;
  readonly maxRecommendations: number;
}

export const ACTION_REJECTIONS = [
  'fact_index_out_of_range',
  'duplicate_fact_index',
  'empty_selection',
  'unknown_author',
  'author_already_inspected',
  'author_not_inspected',
  'inspection_limit',
  'since_out_of_window',
  'unknown_evidence',
  'duplicate_recommendation',
  'too_many_recommendations',
  'uninspected_recommendation',
] as const;
export type ActionRejection = (typeof ACTION_REJECTIONS)[number];
export type ActionCheck =
  | { readonly ok: true; readonly action: ScoutAction }
  | { readonly ok: false; readonly reason: ActionRejection };

const reject = (reason: ActionRejection): ActionCheck => ({
  ok: false,
  reason,
});
const hasDuplicates = (values: readonly unknown[]) =>
  new Set(values).size !== values.length;

/**
 * Server-side checks of an already schema-valid action against the run. A rejected action is an
 * invalid model output: it consumes no tool budget and the loop counts it toward its invalid limit.
 * Limits are never widened or silently clamped upward: an out-of-range request is rejected.
 */
export function checkAction(
  action: ScoutAction,
  view: ActionRunView,
): ActionCheck {
  if (!action.evidenceIds.every((id) => view.evidenceIds.has(id)))
    return reject('unknown_evidence');
  switch (action.action) {
    case 'search_authors': {
      if (
        hasDuplicates(action.keywordIndexes) ||
        hasDuplicates(action.methodIndexes)
      )
        return reject('duplicate_fact_index');
      if (action.keywordIndexes.length + action.methodIndexes.length === 0)
        return reject('empty_selection');
      if (
        action.keywordIndexes.some((i) => i >= view.keywordCount) ||
        action.methodIndexes.some((i) => i >= view.methodCount)
      )
        return reject('fact_index_out_of_range');
      return { ok: true, action };
    }
    case 'inspect_author': {
      if (!view.discoveredAuthorIds.has(action.authorId))
        return reject('unknown_author');
      if (view.inspectedAuthorIds.has(action.authorId))
        return reject('author_already_inspected');
      if (view.inspectedAuthorIds.size >= view.maxInspected)
        return reject('inspection_limit');
      return { ok: true, action };
    }
    case 'inspect_works': {
      if (!view.discoveredAuthorIds.has(action.authorId))
        return reject('unknown_author');
      if (!view.inspectedAuthorIds.has(action.authorId))
        return reject('author_not_inspected');
      if (action.since < view.window.start || action.since > view.window.end)
        return reject('since_out_of_window');
      return { ok: true, action };
    }
    case 'finish': {
      if (action.recommendations.length > view.maxRecommendations)
        return reject('too_many_recommendations');
      const ids = action.recommendations.map((r) => r.authorId);
      if (hasDuplicates(ids)) return reject('duplicate_recommendation');
      if (!ids.every((id) => view.inspectedAuthorIds.has(id)))
        return reject('uninspected_recommendation');
      if (
        !action.recommendations.every((r) =>
          r.evidenceIds.every((id) => view.evidenceIds.has(id)),
        )
      )
        return reject('unknown_evidence');
      return { ok: true, action };
    }
    case 'abstain':
      return { ok: true, action };
    case 'escalate':
      return action.authorIds.every((id) => view.discoveredAuthorIds.has(id))
        ? { ok: true, action }
        : reject('unknown_author');
  }
}
