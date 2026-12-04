import {
  assessSourceEvidence,
  prepareSourceEvidence,
  prepareSelectedSourceEvidence,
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
import {
  corpusSearchInput,
  parseInput,
  ReviewTransportError,
  selectedSourceWindowInput,
} from './contracts.js';
import type { EvidencePort } from './service.js';

export function passageFromSourceWindow(window: SourceWindow): SelectedPassage {
  if (window.kind === 'abstract') throw new Error('ABSTRACT_IS_NOT_FULL_TEXT');
  return {
    work: window.work,
    text: window.text,
    locator:
      (window.page === undefined
        ? ''
        : (window.section ? window.section + ' \u00b7 ' : '') +
          'Physical page ' +
          window.page +
          ' \u00b7 ') +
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
  /** Trusted lookup of a window already delivered within this review generation. */
  selectedWindow?(input: {
    generation: string;
    revision: string;
    selectionId: string;
  }): SourceWindow;
}): EvidencePort {
  if (options.candidates.length > 50) throw new Error('SOURCE_CANDIDATE_LIMIT');
  return {
    assess: assessSourceEvidence,
    async prepare(draft, gap, raw, signal, generation) {
      const selection = selectedSourceWindowInput.safeParse(raw);
      if (options.selectedWindow && selection.success) {
        if (!generation)
          throw new ReviewTransportError('INVALID_SOURCE_SELECTION');
        signal.throwIfAborted();
        const window = options.selectedWindow({
          generation,
          revision: gap.revision,
          selectionId: selection.data.selectionId,
        });
        const candidate = options.candidates.find((item) =>
          workIdentifiers(item.reference).includes(window.work),
        );
        const result = candidate
          ? await prepareSelectedSourceEvidence(
              draft,
              gap,
              candidate,
              options.resolution,
              signal,
              [passageFromSourceWindow(window)],
            )
          : null;
        const candidates = (result?.candidates ?? []).filter(
          (item) =>
            item.scope === 'full-text-passage' &&
            item.inspectedWork === window.work,
        );
        return {
          status: 'partial',
          candidates,
          limitations: [
            ...new Set([
              ...(result?.limitations ?? []),
              ...window.limitations,
              ...(!candidates.length
                ? ['source-window-identity-unavailable']
                : []),
              'source-corpus-only',
              'retrieval-is-not-support',
            ]),
          ],
        };
      }
      const input = parseInput(corpusSearchInput, raw);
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
