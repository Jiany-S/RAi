import { isDeepStrictEqual } from 'node:util';
import { untilStopped } from '../../src/references/audit/scan.js';
import { validSourceQuery } from '../../src/references/retrieval/lexical-index.js';
import type { AcquisitionBinding } from '../../src/references/retrieval/source-acquisition.js';
import type {
  SourceSearchResult,
  SourceWindow,
} from '../../src/references/retrieval/source-corpus.js';
import type { AssertionSourceAccess } from '../../src/references/review/assertion-workflow.js';

const MAX_WORKS = 3;
const SEARCH_HITS = 5;
const MAX_WINDOWS = 2;
const DEFAULT_BYTES = 18_000;
const MAX_BYTES = 196_000;
const SOURCE_TIMEOUT_MS = 10_000;

type InspectionBinding = Pick<
  AcquisitionBinding,
  'revision' | 'generation' | 'scopeId'
>;
interface InspectionInput {
  query: string;
  works: readonly string[];
  deliveredWindows: readonly SourceWindow[];
  binding: InspectionBinding;
  current: () => InspectionBinding;
  sourceAccess: Pick<AssertionSourceAccess, 'metadata' | 'search'>;
  maxBytes?: number;
  signal?: AbortSignal;
}

type SearchReceipt = Pick<SourceSearchResult, 'status' | 'limitations'> & {
  work: string;
};
type InspectionError =
  | 'invalid-input'
  | 'invalid-limits'
  | 'invalid-delivered-window'
  | 'stale-inspection'
  | 'aborted'
  | 'work-outside-scope'
  | 'invalid-source-result'
  | 'source-error'
  | 'source-timeout'
  | 'output-limit';

const failure = (code: InspectionError) => ({ ok: false as const, code });
const scalarText = (value: string) =>
  !/[\uD800-\uDBFF](?![\uDC00-\uDFFF])|(?<![\uD800-\uDBFF])[\uDC00-\uDFFF]|\0/u.test(
    value,
  );
const boundedText = (value: unknown, maxLength: number): value is string =>
  typeof value === 'string' &&
  value.length <= maxLength &&
  value.trim().length > 0 &&
  scalarText(value);

const scopeKey = ({ work, sourceId, sourceTextSha256 }: SourceWindow) =>
  JSON.stringify([work, sourceId, sourceTextSha256]);

function validInterval(window: SourceWindow) {
  return (
    !!window &&
    boundedText(window.work, 300) &&
    boundedText(window.id, 128) &&
    typeof window.sourceId === 'string' &&
    /^[A-Za-z0-9._:-]{1,128}$/u.test(window.sourceId) &&
    typeof window.sourceTextSha256 === 'string' &&
    /^[a-f0-9]{64}$/u.test(window.sourceTextSha256) &&
    Number.isSafeInteger(window.start) &&
    Number.isSafeInteger(window.end) &&
    window.start >= 0 &&
    window.end > window.start &&
    typeof window.text === 'string' &&
    window.end - window.start === window.text.length &&
    scalarText(window.text)
  );
}

type Interval = Pick<SourceWindow, 'start' | 'end'>;
function fullyCovered(window: SourceWindow, sorted: readonly Interval[]) {
  let coveredThrough = window.start;
  for (const { start, end } of sorted) {
    if (start > coveredThrough) return false;
    coveredThrough = Math.max(coveredThrough, end);
    if (coveredThrough >= window.end) return true;
  }
  return false;
}

/**
 * Inspect a literal draft clause in host-selected works from this revision's corpus.
 * The caller owns delivery provenance and the current binding. No author decision is inferred.
 * maxBytes bounds the UTF-8 JSON of the complete successful result.
 */
export async function inspectTargetedSource(input: InspectionInput) {
  if (!input) return failure('invalid-input');
  const { query, binding, current, sourceAccess, deliveredWindows, signal } =
    input;
  const { works, maxBytes = DEFAULT_BYTES } = input;
  if (
    !boundedText(query, 300) ||
    !validSourceQuery(query) ||
    !Array.isArray(works) ||
    works.length < 1 ||
    works.length > MAX_WORKS ||
    ![...works].every((work) => boundedText(work, 300)) ||
    new Set(works).size !== works.length ||
    !binding ||
    !boundedText(binding.revision, 200) ||
    !boundedText(binding.scopeId, 200) ||
    !Number.isSafeInteger(binding.generation) ||
    binding.generation < 0 ||
    typeof current !== 'function' ||
    typeof sourceAccess?.metadata !== 'function' ||
    typeof sourceAccess.search !== 'function' ||
    !Array.isArray(deliveredWindows)
  ) {
    return failure('invalid-input');
  }
  if (!Number.isSafeInteger(maxBytes) || maxBytes < 1 || maxBytes > MAX_BYTES)
    return failure('invalid-limits');

  const selectedWorks: string[] = [...works];
  const expected = {
    revision: binding.revision,
    generation: binding.generation,
    scopeId: binding.scopeId,
  };
  const fence = () => {
    try {
      const observed = current();
      if (
        observed.revision !== expected.revision ||
        observed.generation !== expected.generation ||
        observed.scopeId !== expected.scopeId
      ) {
        return failure('stale-inspection');
      }
    } catch {
      return failure('stale-inspection');
    }
    return signal?.aborted ? failure('aborted') : undefined;
  };

  const initialFence = fence();
  if (initialFence) return initialFence;
  const coverage = new Map<string, Interval[]>();
  for (const window of deliveredWindows) {
    if (!validInterval(window)) return failure('invalid-delivered-window');
    const key = scopeKey(window);
    const intervals = coverage.get(key) ?? [];
    intervals.push({ start: window.start, end: window.end });
    coverage.set(key, intervals);
  }
  for (const intervals of coverage.values())
    intervals.sort((left, right) => left.start - right.start);

  try {
    const { documents } = sourceAccess.metadata();
    const bySourceId = new Map(documents.map((doc) => [doc.sourceId, doc]));
    if (
      selectedWorks.some((work) => !documents.some((doc) => doc.work === work))
    )
      return failure('work-outside-scope');

    const searches: SearchReceipt[] = [];
    const eligible: SourceWindow[] = [];
    const hitsById = new Map<string, SourceWindow>();
    let seenWindows = 0;
    let duplicateWindows = 0;
    let coveredWindows = 0;
    for (const work of selectedWorks) {
      const timeout = new AbortController();
      const stop = signal
        ? AbortSignal.any([signal, timeout.signal])
        : timeout.signal;
      const timer = setTimeout(() => timeout.abort(), SOURCE_TIMEOUT_MS);
      const dispatched = await untilStopped(stop, async () => {
        const before = fence();
        if (before) return before;
        return {
          ok: true as const,
          result: await sourceAccess.search(
            { query, work, maxResults: SEARCH_HITS },
            stop,
          ),
        };
      })
        .catch(() =>
          failure(timeout.signal.aborted ? 'source-timeout' : 'source-error'),
        )
        .finally(() => clearTimeout(timer));
      const after = fence();
      if (after) return after;
      if (!dispatched.ok) return dispatched;
      const { result } = dispatched;

      if (!Array.isArray(result?.hits) || result.hits.length > SEARCH_HITS)
        return failure('invalid-source-result');
      searches.push({
        work,
        status: result.status,
        limitations: [...result.limitations],
      });
      seenWindows += result.hits.length;
      for (const window of result.hits) {
        if (!validInterval(window)) return failure('invalid-source-result');
        const document = bySourceId.get(window.sourceId);
        if (
          !document ||
          document.work !== work ||
          window.work !== work ||
          document.sourceTextSha256 !== window.sourceTextSha256 ||
          document.kind !== window.kind ||
          document.authorization !== window.authorization ||
          window.end > document.textLength
        ) {
          return failure('invalid-source-result');
        }
        const previous = hitsById.get(window.id);
        if (previous) {
          if (!isDeepStrictEqual(previous, window))
            return failure('invalid-source-result');
          duplicateWindows++;
          continue;
        }
        const retained = structuredClone(window);
        hitsById.set(retained.id, retained);
        if (fullyCovered(window, coverage.get(scopeKey(window)) ?? [])) {
          coveredWindows++;
        } else {
          eligible.push(retained);
        }
      }
    }

    const success = (
      windows: SourceWindow[],
      windowLimitOmissions: number,
    ) => ({
      ok: true as const,
      value: {
        binding: expected,
        query,
        works: selectedWorks,
        windows,
        searches,
        counts: {
          searchCalls: searches.length,
          // All hits returned by the port, including repeated receipt IDs.
          seenWindows,
          duplicateWindows,
          coveredWindows,
          includedWindows: windows.length,
          omittedWindows: seenWindows - windows.length,
          windowLimitOmissions,
          byteLimitOmissions:
            eligible.length - windows.length - windowLimitOmissions,
        },
        limitations: [
          'host-selected-works-only',
          'supplied-text-units-only',
          'source-completeness-not-attested',
          'lexical-match-is-not-semantic-support',
          'no-new-text-is-not-source-wide-absence',
        ],
      },
    });
    const fits = (value: ReturnType<typeof success>) =>
      Buffer.byteLength(JSON.stringify(value), 'utf8') <= maxBytes;

    let output = success([], 0);
    for (const [index, window] of eligible.entries()) {
      const next = [...output.value.windows, window];
      const atWindowLimit = next.length === MAX_WINDOWS;
      const omittedAfterLimit = atWindowLimit ? eligible.length - index - 1 : 0;
      const candidate = success(next, omittedAfterLimit);
      if (!fits(candidate)) continue;
      output = candidate;
      if (atWindowLimit) break;
    }
    const final = fits(output) ? output : failure('output-limit');
    return fence() ?? final;
  } catch {
    return fence() ?? failure('source-error');
  }
}
