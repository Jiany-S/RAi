import {
  createSourceCorpus,
  SourceCorpusError,
  SOURCE_CORPUS_LIMITS,
} from '../../src/references/retrieval/source-corpus.js';
import type { AuthorizedSourceDocument } from '../../src/references/retrieval/source-corpus.js';

const DEFAULT_BYTES = 10_000;
const MAX_BYTES = 32_000;
const MAX_LINE_LENGTH = 160;
const MAX_HEADINGS_PER_SOURCE = 128;
const MAX_HEADINGS = 256;
const NUMBERED_HEADING =
  /^(?:[0-9]{1,3}(?:\.[0-9]{1,3}){0,5}\.?|[IVXLCDM]{1,8}\.?)\s+(?=\P{Ll})\p{L}.*(?<![.?!;])$/u;
const CONVENTIONAL_HEADING =
  /^(?:abstract|introduction|(?:materials and )?methods|results|discussion|conclusions?|(?:data|code|data\s*(?:and|\/)\s*code|code\s*(?:and|\/)\s*data) availability|references|acknowledg(?:e)?ments?)$/iu;

type Heading = { sourceId: string; start: number; end: number; text: string };
type ErrorCode =
  | 'invalid-source-documents'
  | 'source-corpus-limit'
  | 'invalid-byte-limit'
  | 'output-limit';

const failure = (code: ErrorCode) => ({ ok: false as const, code });
const headingCounts = () => ({
  linesScanned: 0,
  overlongLinesSkipped: 0,
  headingsMatched: 0,
  headingsIncluded: 0,
  headingsOmittedByEntryLimit: 0,
  headingsOmittedByByteLimit: 0,
});

/** Build a navigation hint from host-selected source snapshots. The caller binds it to the
 * current revision and grants, and owns delivery. maxBytes covers the serialized success. */
export function projectSourceNavigation(input: {
  documents: readonly AuthorizedSourceDocument[];
  maxBytes?: number;
}) {
  try {
    const { documents, maxBytes = DEFAULT_BYTES } = input;
    if (!Number.isSafeInteger(maxBytes) || maxBytes < 1 || maxBytes > MAX_BYTES)
      return failure('invalid-byte-limit');
    if (
      !Array.isArray(documents) ||
      documents.length > SOURCE_CORPUS_LIMITS.documents
    )
      return failure('invalid-source-documents');

    // Capture text once so corpus validation, hashes and offsets use the same string values.
    const snapshots = Array.from(documents, (document) => ({ ...document }));
    const corpus = createSourceCorpus(snapshots).metadata();
    const headings: Heading[] = [];
    const totals = headingCounts();
    const bySource = new Map<string, ReturnType<typeof headingCounts>>();

    const sources = snapshots.map((document, index) => {
      const source = corpus.documents[index]!;
      const counts = headingCounts();
      bySource.set(source.sourceId, counts);
      for (const line of document.text.matchAll(
        /[^\r\n\f\u0085\u2028\u2029]+/gu,
      )) {
        const trimmedStart = line[0].trimStart();
        const text = trimmedStart.trimEnd();
        if (!text.length) continue;
        counts.linesScanned++;
        if (text.length > MAX_LINE_LENGTH) {
          counts.overlongLinesSkipped++;
          continue;
        }
        if (!NUMBERED_HEADING.test(text) && !CONVENTIONAL_HEADING.test(text))
          continue;

        counts.headingsMatched++;
        if (
          counts.headingsIncluded === MAX_HEADINGS_PER_SOURCE ||
          headings.length === MAX_HEADINGS
        ) {
          counts.headingsOmittedByEntryLimit++;
          continue;
        }
        const start = line.index + line[0].length - trimmedStart.length;
        headings.push({
          sourceId: source.sourceId,
          start,
          end: start + text.length,
          text,
        });
        counts.headingsIncluded++;
      }
      totals.linesScanned += counts.linesScanned;
      totals.overlongLinesSkipped += counts.overlongLinesSkipped;
      totals.headingsMatched += counts.headingsMatched;
      totals.headingsIncluded += counts.headingsIncluded;
      totals.headingsOmittedByEntryLimit += counts.headingsOmittedByEntryLimit;
      return {
        sourceId: source.sourceId,
        work: source.work,
        sourceTextSha256: source.sourceTextSha256,
        authorization: source.authorization,
        kind: source.kind,
        availableScope: source.availableScope,
        page: source.page,
        section: source.section,
        role: source.role,
        sourceTextBytesInspected: source.textBytes,
        counts,
      };
    });

    const result = {
      ok: true as const,
      value: {
        version: 'source-navigation@1' as const,
        offsetUnit: 'utf16' as const,
        headings,
        sources,
        sourceDocuments: sources.length,
        sourceTextBytesInspected: corpus.totalTextBytes,
        counts: totals,
        limitations: [
          'heuristic-heading-detection-can-miss-or-misclassify-lines',
          'extracted-text-order-and-coverage-unverified',
          'read-source-passages-before-assessing-support',
          'no-source-wide-absence-or-full-paper-coverage-inference',
        ],
      },
    };
    while (Buffer.byteLength(JSON.stringify(result), 'utf8') > maxBytes) {
      const omitted = headings.pop();
      if (!omitted) return failure('output-limit');
      const counts = bySource.get(omitted.sourceId)!;
      counts.headingsIncluded--;
      counts.headingsOmittedByByteLimit++;
      totals.headingsIncluded--;
      totals.headingsOmittedByByteLimit++;
    }
    return result;
  } catch (error) {
    return failure(
      error instanceof SourceCorpusError && error.code === 'SOURCE_CORPUS_LIMIT'
        ? 'source-corpus-limit'
        : 'invalid-source-documents',
    );
  }
}
