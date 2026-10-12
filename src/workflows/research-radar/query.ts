import { ApplicationError } from '../../domain/errors.js';
import type { Project } from '../../domain/project-profile/contracts.js';
import { normalizeTerms } from './text.js';

export const RADAR_QUERY_MAX_LENGTH = 200;

/**
 * The query leaves the platform for a public API, so it is built from keywords and methods only.
 * Aims and context are deliberately excluded.
 */
export function buildRadarQuery(
  project: Pick<Project, 'keywords' | 'methods'>,
): string {
  const terms = normalizeTerms(
    [...project.keywords, ...project.methods]
      .map((fact) => fact.text)
      .join(' '),
  );
  let query = '';
  for (const term of terms) {
    const next = query ? `${query} ${term}` : term;
    if (next.length > RADAR_QUERY_MAX_LENGTH) break;
    query = next;
  }
  if (!query) throw new ApplicationError('INVALID_INPUT');
  return query;
}
