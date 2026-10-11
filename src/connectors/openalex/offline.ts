import type { PaperProvider, PaperSearchResult } from '../papers.js';
import { checkCancellation, paperSearchSchema } from '../papers.js';
import { validated } from '../../domain/project-profile/service.js';
import { normalizeWork } from './normalize.js';
import { sourceSchema } from '../../domain/project-profile/contracts.js';
import { ApplicationError } from '../../domain/errors.js';

/** A supplied, explicitly labeled candidate set; query relevance belongs to Radar. */
export function createOfflinePaperProvider(fixture: {
  id: string;
  recordedAt: string;
  works: readonly unknown[];
}): PaperProvider {
  // Reuse the normalizer's provenance validation and bound fixture processing too.
  if (
    !/^[A-Za-z0-9._:-]{1,256}$/.test(fixture.id) ||
    !sourceSchema.safeParse({
      kind: 'fixture',
      reference: fixture.id,
      recordedAt: fixture.recordedAt,
    }).success ||
    fixture.works.length > 500
  )
    throw new ApplicationError('INVALID_INPUT');
  const works = structuredClone(fixture.works);
  return {
    mode: 'offline',
    async search(context, input) {
      checkCancellation(context.signal);
      const { limit } = validated(paperSearchSchema, input);
      const papers: PaperSearchResult['papers'] = [];
      const publicationDates: Record<string, string> = {};
      const seen = new Set<string>();
      const warnings = new Set<PaperSearchResult['warnings'][number]>();
      let duplicates = 0,
        invalidRecords = 0,
        incompleteRecords = 0;
      for (const raw of works) {
        checkCancellation(context.signal);
        const normalized = normalizeWork(raw, {
          mode: 'offline',
          recordedAt: fixture.recordedAt,
          fixtureId: fixture.id,
        });
        if (!normalized) {
          invalidRecords++;
          warnings.add('INVALID_RECORDS');
          continue;
        }
        if (normalized.incomplete) {
          incompleteRecords++;
          warnings.add('INCOMPLETE_METADATA');
        }
        if (seen.has(normalized.paper.id)) {
          duplicates++;
          continue;
        }
        seen.add(normalized.paper.id);
        papers.push(normalized.paper);
        if (normalized.publicationDate)
          publicationDates[normalized.paper.id] = normalized.publicationDate;
        if (papers.length >= limit) break;
      }
      return {
        mode: 'offline',
        status: warnings.size ? 'partial' : 'complete',
        warnings: [...warnings],
        papers,
        publicationDates,
        usage: { provider: 'offline_fixture', retries: 0, costUsd: 0 },
        retrieval: {
          requests: 0,
          pages: 0,
          durationMs: 0,
          duplicates,
          invalidRecords,
          incompleteRecords,
        },
      };
    },
  };
}
