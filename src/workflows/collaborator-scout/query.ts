/**
 * LOCAL public-query guard for issue #24 (SC6).
 *
 * The public author query leaves the platform for a third-party API. It is built here, in code, from
 * only the project keywords and methods the model SELECTED BY INDEX, after term normalization. The
 * model has no free-text query field. Title, aims, context, emails, prior-contact evidence and any
 * model-written string (rationale, evidence IDs, reasons) have no path into the query.
 */
import { normalizeTerms } from '../research-radar/text.js';
import { RADAR_QUERY_MAX_LENGTH } from '../research-radar/query.js';
import type { Project } from '../../domain/project-profile/contracts.js';
import type { SearchAuthorsAction } from './actions.js';

export const SCOUT_QUERY_MAX_LENGTH = RADAR_QUERY_MAX_LENGTH;

export type QueryRejection =
  'EMPTY_SELECTION' | 'INDEX_OUT_OF_RANGE' | 'DUPLICATE_INDEX' | 'EMPTY_QUERY';
export type QueryResult =
  | { readonly ok: true; readonly query: string }
  | { readonly ok: false; readonly reason: QueryRejection };

const reject = (reason: QueryRejection): QueryResult => ({ ok: false, reason });
const unique = (values: readonly number[]) =>
  new Set(values).size === values.length;

export function buildAuthorQuery(
  project: Pick<Project, 'keywords' | 'methods'>,
  selection: {
    readonly keywordIndexes: readonly number[];
    readonly methodIndexes: readonly number[];
  },
): QueryResult {
  const { keywordIndexes, methodIndexes } = selection;
  if (keywordIndexes.length + methodIndexes.length === 0)
    return reject('EMPTY_SELECTION');
  if (!unique(keywordIndexes) || !unique(methodIndexes))
    return reject('DUPLICATE_INDEX');
  const inRange = (indexes: readonly number[], length: number) =>
    indexes.every((i) => Number.isInteger(i) && i >= 0 && i < length);
  if (
    !inRange(keywordIndexes, project.keywords.length) ||
    !inRange(methodIndexes, project.methods.length)
  )
    return reject('INDEX_OUT_OF_RANGE');
  // Ascending index order, keywords first, so the query does not depend on the order the model chose.
  const texts = [
    ...[...keywordIndexes]
      .sort((a, b) => a - b)
      .map((i) => project.keywords[i]!.text),
    ...[...methodIndexes]
      .sort((a, b) => a - b)
      .map((i) => project.methods[i]!.text),
  ];
  let query = '';
  for (const term of normalizeTerms(texts.join(' '))) {
    const next = query ? `${query} ${term}` : term;
    if (next.length > SCOUT_QUERY_MAX_LENGTH) break;
    query = next;
  }
  return query ? { ok: true, query } : reject('EMPTY_QUERY');
}

/** The exact request handed to `searchAuthors`: the query bytes and the clamped result limit. */
export function prepareSearchRequest(
  project: Pick<Project, 'keywords' | 'methods'>,
  action: Pick<
    SearchAuthorsAction,
    'keywordIndexes' | 'methodIndexes' | 'limit'
  >,
):
  | { readonly ok: true; readonly query: string; readonly limit: number }
  | { readonly ok: false; readonly reason: QueryRejection } {
  const built = buildAuthorQuery(project, action);
  return built.ok
    ? { ok: true, query: built.query, limit: action.limit }
    : built;
}
