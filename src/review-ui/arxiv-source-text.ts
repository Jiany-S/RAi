import { createHash } from 'node:crypto';
import { z } from 'zod';
import type { ResolvedRecord } from '../connectors/resolver.js';
import {
  extractDocument,
  extractedDocumentSchema,
  DocumentExtractionError,
} from '../documents/extract.js';
import { fingerprint, untilStopped } from '../references/audit/scan.js';
import {
  createSnapshotSourceAccess,
  SOURCE_SNAPSHOT_LIMITS,
} from './source-snapshot.js';
import type { SourceSnapshot } from './source-snapshot.js';

const bindingSchema = z.strictObject({
  id: z.string().regex(/^[A-Za-z0-9._:-]{1,128}$/u),
  revision: z.string().regex(/^[a-f0-9]{64}$/u),
  generation: z.int().nonnegative(),
  observationId: z.string().regex(/^[A-Za-z0-9._:-]{1,128}$/u),
  scopeId: z.string().regex(/^[A-Za-z0-9._:-]{1,128}$/u),
});
export type ArxivSourceTextBinding = z.infer<typeof bindingSchema>;
export type ArxivSourceTextCode =
  | DocumentExtractionError['code']
  | 'INVALID_SELECTION'
  | 'STALE_BINDING'
  | 'DOWNLOAD_FAILED'
  | 'REDIRECT_REFUSED'
  | 'HTTP_UNAVAILABLE'
  | 'BODY_LIMIT'
  | 'INVALID_PDF_RESPONSE'
  | 'EXTRACTION_FAILED'
  | 'INVALID_EXTRACTION'
  | 'SOURCE_LIMIT';
class PreparationError extends Error {
  constructor(readonly code: ArxivSourceTextCode) {
    super(code);
  }
}
function fail(code: ArxivSourceTextCode): never {
  throw new PreparationError(code);
}
const sha = (text: string | Uint8Array) =>
  createHash('sha256').update(text).digest('hex');
const ceiling = {
  maxBytes: 5 * 1024 * 1024,
  maxPages: 50,
  maxChars: 131072,
  unitBytes: 80000,
  timeoutMs: 30000,
};
export interface ArxivSourceTextOptions {
  /** Required host-owned transport, including the shared actual-request counter. */
  fetch: typeof fetch;
  extract?: typeof extractDocument;
  current?: () => ArxivSourceTextBinding | null | undefined;
  limits?: Partial<typeof ceiling>;
}
function freeze<T>(value: T): T {
  if (value && typeof value === 'object') {
    for (const child of Object.values(value)) freeze(child);
    Object.freeze(value);
  }
  return value;
}
const aligned = (text: string, at: number) =>
  !(
    at > 0 &&
    at < text.length &&
    /[\uD800-\uDBFF]/u.test(text[at - 1]!) &&
    /[\uDC00-\uDFFF]/u.test(text[at]!)
  );

/** Trusted-host preparation only: selection is not identity attestation, support or approval. */
export async function prepareArxivSourceText(
  input: {
    record: ResolvedRecord & { version?: number | null };
    binding: ArxivSourceTextBinding;
  },
  options: ArxivSourceTextOptions,
  signal: AbortSignal,
) {
  let phase: ArxivSourceTextCode = 'INVALID_INPUT';
  const deadline = new AbortController();
  let timer: ReturnType<typeof setTimeout> | undefined;
  try {
    const binding = bindingSchema.parse(input.binding);
    const observed = structuredClone(input.record);
    const limits = { ...ceiling, timeoutMs: 10000, ...options.limits };
    for (const key of Object.keys(limits) as (keyof typeof ceiling)[])
      if (
        !(key in ceiling) ||
        !Number.isSafeInteger(limits[key]) ||
        limits[key] < (key === 'unitBytes' ? 4 : 1) ||
        limits[key] > ceiling[key]
      )
        fail('INVALID_INPUT');
    if (typeof options.fetch !== 'function') fail('INVALID_INPUT');
    phase = 'INVALID_SELECTION';
    const match =
      /^((?:\d{2}(?:0[1-9]|1[0-2])\.\d{4,5}|[a-z-]+(?:\.[a-z]{2})?\/\d{2}(?:0[1-9]|1[0-2])\d{3}))(?:v([1-9]\d{0,4}))?$/u.exec(
        observed.arxivId?.toLowerCase() ?? '',
      );
    const version = match?.[2] ? Number(match[2]) : observed.version;
    if (
      !match ||
      !Number.isSafeInteger(version) ||
      Number(version) < 1 ||
      Number(version) > 99999 ||
      (observed.version != null && observed.version !== version)
    )
      fail('INVALID_SELECTION');
    const arxivId = match[1] + 'v' + version;
    const work = 'arxiv:' + arxivId;
    const record: SourceSnapshot['records'][number] = {
      title: observed.title,
      authors: observed.authors,
      year: observed.year,
      venue: observed.venue,
      type: observed.type,
      doi: observed.doi,
      arxivId,
      version: Number(version),
      source: observed.source,
      sourceUrl: observed.sourceUrl,
      retrievedAt: observed.retrievedAt,
      ...(observed.abstract === undefined
        ? {}
        : { abstract: observed.abstract }),
    };
    if (
      Buffer.byteLength(JSON.stringify(observed)) >
      SOURCE_SNAPSHOT_LIMITS.metadataBytes
    )
      fail('INVALID_SELECTION');
    createSnapshotSourceAccess({
      schemaVersion: 'rai-source-snapshot@1',
      documents: [],
      records: [record],
    });
    const url = 'https://arxiv.org/pdf/' + arxivId;
    const startedAt = Date.now();
    const deadlineAt = startedAt + limits.timeoutMs;
    timer = setTimeout(() => deadline.abort(), limits.timeoutMs);
    const stopped = AbortSignal.any([signal, deadline.signal]);
    const guard = () => {
      if (signal.aborted) fail('ABORTED');
      if (deadline.signal.aborted || Date.now() >= deadlineAt)
        fail('DEADLINE_EXCEEDED');
      try {
        if (options.current) {
          const current = bindingSchema.safeParse(options.current());
          if (
            !current.success ||
            fingerprint(current.data) !== fingerprint(binding)
          )
            fail('STALE_BINDING');
        }
      } catch {
        fail('STALE_BINDING');
      }
    };
    guard();
    phase = 'DOWNLOAD_FAILED';
    const response = await untilStopped(stopped, () =>
      options
        .fetch(url, {
          method: 'GET',
          redirect: 'manual',
          signal: stopped,
          headers: {
            accept: 'application/pdf',
            'user-agent': 'RAi-Source-Text/1.0',
          },
        })
        .then((value) => {
          if (stopped.aborted) {
            void value.body?.cancel().catch(() => {});
            fail(signal.aborted ? 'ABORTED' : 'DEADLINE_EXCEEDED');
          }
          return value;
        }),
    );
    try {
      guard();
      if (response.status >= 300 && response.status < 400)
        fail('REDIRECT_REFUSED');
      if (!response.ok || !response.body) fail('HTTP_UNAVAILABLE');
      if (
        response.headers
          .get('content-type')
          ?.split(';')[0]
          ?.trim()
          .toLowerCase() !== 'application/pdf'
      )
        fail('INVALID_PDF_RESPONSE');
      const declared = response.headers.get('content-length');
      if (
        declared !== null &&
        (!/^\d+$/u.test(declared) || Number(declared) > limits.maxBytes)
      )
        fail('BODY_LIMIT');
      const reader = response.body.getReader(),
        storage = Buffer.alloc(limits.maxBytes);
      let size = 0;
      try {
        for (;;) {
          const next = await untilStopped(stopped, () => reader.read());
          guard();
          if (next.done) break;
          if (size + next.value.byteLength > limits.maxBytes)
            fail('BODY_LIMIT');
          storage.set(next.value, size);
          size += next.value.byteLength;
        }
      } finally {
        void reader.cancel().catch(() => {});
      }
      const bytes = storage.subarray(0, size);
      if (bytes.subarray(0, 5).toString('ascii') !== '%PDF-')
        fail('INVALID_PDF_RESPONSE');
      const rawPdfSha256 = sha(bytes);
      phase = 'EXTRACTION_FAILED';
      const result = await untilStopped(stopped, () =>
        (options.extract ?? extractDocument)(
          { bytes, mediaType: 'application/pdf' },
          {
            signal: stopped,
            deadlineAt,
            maxBytes: limits.maxBytes,
            maxPages: limits.maxPages,
            maxChars: limits.maxChars,
          },
        ),
      );
      guard();
      phase = 'INVALID_EXTRACTION';
      const extracted = extractedDocumentSchema.parse(result);
      const coverage = extracted.pageCoverage;
      if (
        extracted.sourceMediaType !== 'application/pdf' ||
        extracted.rawContentHash !== rawPdfSha256 ||
        sha(bytes) !== rawPdfSha256 ||
        !coverage
      )
        fail('INVALID_EXTRACTION');
      if (
        extracted.text.length > limits.maxChars ||
        coverage.processedPages.length > limits.maxPages ||
        (extracted.status === 'complete' &&
          (coverage.processedPages.length !== coverage.totalPages ||
            coverage.emptyPages.length))
      )
        fail('INVALID_EXTRACTION');
      let cursor = 0,
        lastPage = 0;
      const pageText = new Map<number, boolean>();
      for (const locator of extracted.locators) {
        const page = Number(locator.label.slice(5));
        const hasText = !!extracted.text
          .slice(locator.start, locator.end)
          .trim();
        if (
          !coverage.processedPages.includes(page) ||
          page <= lastPage ||
          (coverage.emptyPages.includes(page) && hasText) ||
          !aligned(extracted.text, locator.start) ||
          !aligned(extracted.text, locator.end) ||
          extracted.text.slice(cursor, locator.start) !== (cursor ? '\n' : '')
        )
          fail('INVALID_EXTRACTION');
        cursor = locator.end;
        lastPage = page;
        pageText.set(page, hasText);
      }
      if (cursor !== extracted.text.length) fail('INVALID_EXTRACTION');
      const textLimited = extracted.warnings.includes('TEXT_LIMIT');
      // The UTF-8 cap can omit a processed tail after the worker's character cap.
      // Earlier nonempty pages still require text; declared empty pages cannot
      // contain nonwhitespace text in the retained locators checked above.
      if (
        coverage.processedPages.some(
          (page) =>
            !coverage.emptyPages.includes(page) &&
            !pageText.get(page) &&
            (!textLimited || page < lastPage),
        )
      )
        fail('INVALID_EXTRACTION');
      const ranges: { start: number; end: number }[] = [];
      for (let start = 0; start < extracted.text.length;) {
        let end = start,
          count = 0;
        for (const point of extracted.text.slice(start)) {
          count += Buffer.byteLength(point);
          if (count > limits.unitBytes) break;
          end += point.length;
        }
        const pageEnd = extracted.locators
          .filter((page) => page.end > start && page.end <= end)
          .at(-1)?.end;
        if (end < extracted.text.length && pageEnd !== undefined) end = pageEnd;
        if (end === start || ranges.length >= 20) fail('SOURCE_LIMIT');
        ranges.push({ start, end });
        start = end;
      }
      const units = ranges.map(({ start, end }, index) => {
        const pages = extracted.locators
          .filter((p) => p.end > start && p.start < end)
          .map((p) => ({
            page: Number(p.label.slice(5)),
            start: Math.max(start, p.start) - start,
            end: Math.min(end, p.end) - start,
          }));
        if (!pages.length) fail('SOURCE_LIMIT');
        return {
          sourceId:
            'arxiv-text-' +
            fingerprint([binding, work, extracted.contentHash, index]),
          start,
          end,
          textSha256: sha(extracted.text.slice(start, end)),
          pages,
        };
      });
      const snapshot: SourceSnapshot = {
        schemaVersion: 'rai-source-snapshot@1',
        records: [record],
        documents: units.map((unit) => ({
          sourceId: unit.sourceId,
          work,
          authorization: 'operator-selected',
          kind: 'source-text',
          text: extracted.text.slice(unit.start, unit.end),
          ...(unit.pages.length === 1
            ? { page: unit.pages[0]!.page }
            : {
                section: `PDF pages ${unit.pages[0]!.page}-${unit.pages.at(-1)!.page} (extracted text)`,
              }),
        })),
      };
      phase = 'SOURCE_LIMIT';
      const access = createSnapshotSourceAccess(snapshot);
      const scope = {
        work,
        status: extracted.status,
        warnings: extracted.warnings,
        pageCoverage: coverage,
        retainedPages: extracted.locators.map((p) => Number(p.label.slice(5))),
        lastRetainedPageMayBePartial: textLimited,
        limitations: [
          'PDF_TEXT_ONLY',
          'reading-order-not-verified',
          'tables-formulae-graphics-not-verified',
          'source-identity-not-independently-attested',
          'semantic-support-not-assessed',
          'not-researcher-approval',
        ],
      };
      const manifest = {
        schemaVersion: 'rai-arxiv-source-text@1' as const,
        binding,
        scope,
        acquisition: {
          url,
          startedAt: new Date(startedAt).toISOString(),
          transportCalls: 1,
          bytes: bytes.length,
          rawPdfSha256: extracted.rawContentHash,
        },
        metadata: {
          observationId: binding.observationId,
          recordSha256: fingerprint(observed),
          retrievedAt: record.retrievedAt,
          source: record.source,
          sourceUrl: record.sourceUrl,
        },
        extraction: {
          version: extracted.extractorVersion,
          pdfjsVersion: '6.4.299',
          injectedExtractor: options.extract !== undefined,
          config: limits,
          textSha256: extracted.contentHash,
          textBytes: Buffer.byteLength(extracted.text),
          pageLocators: extracted.locators,
        },
        units,
        sourceSnapshotSha256: fingerprint(snapshot),
        sourceCatalogSha256: fingerprint(access.corpus.metadata()),
      };
      guard();
      return freeze({
        ok: true as const,
        value: {
          snapshot,
          manifest,
          manifestSha256: fingerprint(manifest),
          scope,
        },
      });
    } finally {
      void response.body?.cancel().catch(() => {});
    }
  } catch (error) {
    const code = signal.aborted
      ? 'ABORTED'
      : deadline.signal.aborted
        ? 'DEADLINE_EXCEEDED'
        : error instanceof PreparationError ||
            error instanceof DocumentExtractionError
          ? error.code
          : phase;
    return { ok: false as const, code };
  } finally {
    if (timer !== undefined) clearTimeout(timer);
  }
}
