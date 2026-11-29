import { z } from 'zod';
import {
  assessSourceEvidence,
  prepareSourceEvidence,
  sourceCandidateKey,
  workIdentifiers,
} from '../references/audit/evidence.js';
import type {
  Candidate,
  EvidencePreparationDependencies,
  SelectedPassage,
} from '../references/audit/evidence.js';
import type {
  createSourceCorpus,
  SourceWindow,
} from '../references/retrieval/source-corpus.js';
import { parseInput } from './contracts.js';
import type { EvidencePort } from './service.js';

export function passageFromSourceWindow(window: SourceWindow): SelectedPassage {
  if (window.kind === 'abstract') throw new Error('ABSTRACT_IS_NOT_FULL_TEXT');
  return {
    work: window.work,
    text: window.text,
    locator:
      'Source ' +
      window.sourceId +
      ' sha256 ' +
      window.sourceTextSha256 +
      ' UTF16 ' +
      window.start +
      ':' +
      window.end,
    ...(window.role === undefined ? {} : { role: window.role }),
    references: window.references,
  };
}
/**
 * Explicit opt-in for a frozen, host-authorized local corpus. No model, public
 * discovery or URL fetch. Candidate ordering is advisory; identity still resolves.
 */
export function createCorpusEvidencePort(options: {
  corpus: ReturnType<typeof createSourceCorpus>;
  resolution: EvidencePreparationDependencies['resolution'];
  /** Metadata candidates from the trusted source snapshot, not inferred from text. */
  candidates: readonly Candidate[];
}): EvidencePort {
  if (options.candidates.length > 50) throw new Error('SOURCE_CANDIDATE_LIMIT');
  return {
    assess: assessSourceEvidence,
    async prepare(draft, gap, raw, signal) {
      const input = parseInput(
        z.strictObject({
          searchTerms: z.string().trim().min(1).max(240).optional(),
        }),
        raw,
      );
      const search = input.searchTerms
        ? options.corpus.search({ query: input.searchTerms, maxResults: 5 })
        : null;
      const windows = search?.hits ?? [];
      const byWork = new Map<string, SourceWindow>();
      for (const window of windows) {
        const previous = byWork.get(window.work);
        if (
          !previous ||
          (previous.kind === 'abstract' && window.kind === 'source-text')
        )
          byWork.set(window.work, window);
      }
      const unique = [...byWork.values()];
      const seenCandidates = new Set<string>();
      const preferred = unique
        .flatMap((window) =>
          options.candidates.filter((item) =>
            workIdentifiers(item.reference).includes(window.work),
          ),
        )
        .filter((candidate) => {
          const key = sourceCandidateKey(candidate);
          if (seenCandidates.has(key)) return false;
          seenCandidates.add(key);
          return true;
        });
      const result = await prepareSourceEvidence(
        draft,
        gap,
        {
          resolution: options.resolution,
          preferred,
          passages: unique
            .filter((window) => window.kind === 'source-text')
            .map(passageFromSourceWindow),
        },
        signal,
      );
      return {
        ...result,
        status: 'partial',
        limitations: [
          ...new Set([
            ...result.limitations,
            ...(search?.limitations ?? ['source-search-not-requested']),
            'source-corpus-only',
            'retrieval-is-not-support',
          ]),
        ],
      };
    },
  };
}
