import { createHash } from 'node:crypto';
import { describe, expect, it, vi } from 'vitest';
import type { ResolvedRecord } from '../../../src/connectors/resolver.js';
import type { ExtractedDocument } from '../../../src/documents/extract.js';
import { fingerprint } from '../../../src/references/audit/scan.js';
import { prepareArxivSourceText } from '../../../src/review-ui/arxiv-source-text.js';
import type { ArxivSourceTextBinding } from '../../../src/review-ui/arxiv-source-text.js';
import { createSnapshotSourceAccess } from '../../../src/review-ui/source-snapshot.js';
import { pdfFixture } from '../../helpers/document-extract.js';

const hash = (value: string | Uint8Array) =>
  createHash('sha256').update(value).digest('hex');
const binding: ArxivSourceTextBinding = {
  id: 'selection-one',
  revision: 'a'.repeat(64),
  generation: 0,
  observationId: 'observation-one',
  scopeId: 'scope-one',
};
const record = (
  changes: Partial<ResolvedRecord & { version?: number | null }> = {},
) => ({
  title: 'Synthetic source',
  authors: ['Example Author'],
  year: 2026,
  venue: null,
  type: 'preprint',
  doi: null,
  arxivId: '2608.12345v2',
  version: 2,
  source: 'arxiv',
  sourceUrl: 'https://arxiv.org/abs/2608.12345v2',
  retrievedAt: '2026-11-30T00:00:00Z',
  ...changes,
});
const signal = () => new AbortController().signal;
const pdf = pdfFixture(['First physical page', 'Second physical page']);
const response = (
  body: ConstructorParameters<typeof Response>[0] = pdf,
  headers: Record<string, string> = {},
) =>
  new Response(body, {
    headers: { 'content-type': 'application/pdf', ...headers },
  });
function extracted(
  bytes: Uint8Array,
  pages: string[],
  partial = false,
): ExtractedDocument {
  let text = '';
  const locators = pages.map((page, index) => {
    if (index) text += '\n';
    const start = text.length;
    text += page;
    return { label: 'page ' + (index + 1), start, end: text.length };
  });
  return {
    text,
    contentHash: hash(text),
    rawContentHash: hash(bytes),
    mediaType: 'text/plain',
    sourceMediaType: 'application/pdf',
    extractorVersion: 'bounded-documents@2',
    pageCoverage: {
      totalPages: pages.length + Number(partial),
      processedPages: pages.map((_, i) => i + 1),
      emptyPages: [],
    },
    locators,
    status: partial ? 'partial' : 'complete',
    warnings: partial ? ['TEXT_LIMIT'] : [],
  };
}

describe('optional selected-version arXiv PDF preparation', () => {
  it('uses one canonical GET and the existing PDF worker; metadata URLs never direct fetching', async () => {
    const observed = record({
      sourceUrl: 'http://127.0.0.1/private?secret=ignored',
    });
    const fetcher = vi.fn<typeof fetch>().mockResolvedValue(response());
    const result = await prepareArxivSourceText(
      { record: observed, binding },
      { fetch: fetcher },
      signal(),
    );
    expect(result.ok).toBe(true);
    expect(fetcher).toHaveBeenCalledOnce();
    expect(fetcher.mock.calls[0]?.[0]).toBe(
      'https://arxiv.org/pdf/2608.12345v2',
    );
    expect(fetcher.mock.calls[0]?.[1]).toMatchObject({
      method: 'GET',
      redirect: 'manual',
      headers: { accept: 'application/pdf' },
    });
    if (!result.ok) return;
    expect(result.value.scope.status).toBe('complete');
    expect(result.value.scope.pageCoverage.processedPages).toEqual([1, 2]);
    expect(result.value.snapshot.documents[0]).toMatchObject({
      work: 'arxiv:2608.12345v2',
      section: 'PDF pages 1-2 (extracted text)',
    });
    expect(result.value.snapshot.documents[0]).not.toHaveProperty('page');
    expect(result.value.manifest.acquisition.rawPdfSha256).toBe(hash(pdf));
    expect(result.value.manifest.metadata.recordSha256).toBe(
      fingerprint(observed),
    );
    expect(result.value.manifest.metadata.retrievedAt).toBe(
      observed.retrievedAt,
    );
    expect(result.value.manifestSha256).toBe(
      fingerprint(result.value.manifest),
    );
    expect(result.value.manifest.sourceSnapshotSha256).toBe(
      fingerprint(result.value.snapshot),
    );
    expect(result.value.manifest.sourceCatalogSha256).toBe(
      fingerprint(
        createSnapshotSourceAccess(result.value.snapshot).corpus.metadata(),
      ),
    );
    observed.title = 'Changed after preparation';
    expect(result.value.snapshot.records[0]?.title).toBe('Synthetic source');
    expect(Object.isFrozen(result.value.manifest.units[0]?.pages)).toBe(true);
    expect(() => {
      result.value.snapshot.documents[0]!.text = 'tampered';
    }).toThrow();
    expect(result.value.scope.limitations).toContain('not-researcher-approval');
  });

  it('accepts the actual resolver base-ID plus explicit version shape and unordered current bindings', async () => {
    const current = {
      scopeId: binding.scopeId,
      observationId: binding.observationId,
      generation: binding.generation,
      revision: binding.revision,
      id: binding.id,
    };
    const result = await prepareArxivSourceText(
      { record: record({ arxivId: '2608.12345' }), binding },
      {
        fetch: vi.fn<typeof fetch>().mockResolvedValue(response()),
        current: () => current,
      },
      signal(),
    );
    expect(result.ok).toBe(true);
  });

  it('accepts real PDF extraction with an empty physical page and retains its coverage warning', async () => {
    const bytes = pdfFixture(['First page', '', 'Third page']);
    const result = await prepareArxivSourceText(
      { record: record(), binding },
      { fetch: vi.fn<typeof fetch>().mockResolvedValue(response(bytes)) },
      signal(),
    );
    expect(result.ok).toBe(true);
    if (!result.ok) return;
    expect(result.value.scope).toMatchObject({
      status: 'partial',
      warnings: ['EMPTY_PAGES'],
      retainedPages: [1, 3],
      pageCoverage: {
        totalPages: 3,
        processedPages: [1, 2, 3],
        emptyPages: [2],
      },
    });
    expect(
      result.value.manifest.extraction.pageLocators.map((p) => p.label),
    ).toEqual(['page 1', 'page 3']);
  });

  it('accepts a real UTF-8-limited PDF with processed nonempty pages omitted only from the retained tail', async () => {
    // Equal-length font-size replacement preserves stream sizes and xref offsets.
    // Small text fits the page and exercises the real parser's character/byte caps.
    const bytes = Buffer.from(
      Buffer.from(
        pdfFixture(Array.from({ length: 20 }, () => 'é'.repeat(3000))),
      )
        .toString('latin1')
        .replaceAll('/F1 12 Tf', '/F1 .1 Tf'),
      'latin1',
    );
    const result = await prepareArxivSourceText(
      { record: record(), binding },
      { fetch: vi.fn<typeof fetch>().mockResolvedValue(response(bytes)) },
      signal(),
    );
    expect(result.ok).toBe(true);
    if (!result.ok) return;
    expect(result.value.scope.status).toBe('partial');
    expect(result.value.scope.warnings).toContain('TEXT_LIMIT');
    expect(result.value.scope.pageCoverage.processedPages).toHaveLength(20);
    expect(result.value.scope.pageCoverage.emptyPages).toEqual([]);
    expect(result.value.scope.retainedPages.length).toBeLessThan(20);
    expect(result.value.scope.lastRetainedPageMayBePartial).toBe(true);
    const text = result.value.snapshot.documents.map((d) => d.text).join('');
    expect(Buffer.byteLength(text)).toBeLessThanOrEqual(131072);
    expect(hash(text)).toBe(result.value.manifest.extraction.textSha256);
  });

  it.each([
    { arxivId: null },
    { arxivId: '2608.12345', version: null },
    { arxivId: 'https://arxiv.org/pdf/2608.12345v2' },
    { arxivId: '2608.12345v2/../../private' },
    { arxivId: '2608.12345v0' },
    { version: 3 },
    { doi: '10.48550/arxiv.2608.12345v3' },
    { doi: '10.48550/arxiv.2608.12346v2' },
  ])(
    'rejects missing/invalid/conflicting observed identity before HTTP: %j',
    async (change) => {
      const fetcher = vi.fn<typeof fetch>();
      expect(
        await prepareArxivSourceText(
          { record: record(change), binding },
          { fetch: fetcher },
          signal(),
        ),
      ).toEqual({ ok: false, code: 'INVALID_SELECTION' });
      expect(fetcher).not.toHaveBeenCalled();
    },
  );

  it.each([
    new Response(null, {
      status: 302,
      headers: { location: 'http://127.0.0.1/private' },
    }),
    new Response(null, { status: 404 }),
    response('not-pdf', { 'content-type': 'text/html' }),
    response('not-pdf'),
    response(pdf, { 'content-length': '9999999' }),
  ])(
    'refuses redirects, HTTP errors, incorrect representations and declared oversize',
    async (reply) => {
      const codes =
        reply.status === 302
          ? 'REDIRECT_REFUSED'
          : reply.status === 404
            ? 'HTTP_UNAVAILABLE'
            : reply.headers.has('content-length')
              ? 'BODY_LIMIT'
              : 'INVALID_PDF_RESPONSE';
      const fetcher = vi.fn<typeof fetch>().mockResolvedValue(reply);
      const extractor = vi.fn();
      expect(
        await prepareArxivSourceText(
          { record: record(), binding },
          { fetch: fetcher, extract: extractor },
          signal(),
        ),
      ).toEqual({ ok: false, code: codes });
      expect(fetcher).toHaveBeenCalledOnce();
      expect(extractor).not.toHaveBeenCalled();
    },
  );

  it('counts streamed bytes despite a small declared length and cancels overflow', async () => {
    const cancel = vi.fn();
    const body = new ReadableStream<Uint8Array>({
      start(controller) {
        controller.enqueue(Buffer.from('%PDF-' + 'x'.repeat(40)));
      },
      cancel,
    });
    const result = await prepareArxivSourceText(
      { record: record(), binding },
      {
        fetch: vi
          .fn<typeof fetch>()
          .mockResolvedValue(response(body, { 'content-length': '5' })),
        limits: { maxBytes: 32 },
      },
      signal(),
    );
    expect(result).toEqual({ ok: false, code: 'BODY_LIMIT' });
    expect(cancel).toHaveBeenCalledOnce();
  });

  it.each(['fetch', 'read', 'extract'])(
    'bounds a noncooperating %s with the total deadline',
    async (phase) => {
      const fetcher =
        phase === 'fetch'
          ? vi.fn<typeof fetch>(() => new Promise(() => {}))
          : vi
              .fn<typeof fetch>()
              .mockResolvedValue(
                phase === 'read'
                  ? response(
                      new ReadableStream({ pull: () => new Promise(() => {}) }),
                    )
                  : response(),
              );
      const result = await prepareArxivSourceText(
        { record: record(), binding },
        {
          fetch: fetcher,
          ...(phase === 'extract'
            ? { extract: () => new Promise<ExtractedDocument>(() => {}) }
            : {}),
          limits: { timeoutMs: 20 },
        },
        signal(),
      );
      expect(result).toEqual({ ok: false, code: 'DEADLINE_EXCEEDED' });
      expect(fetcher).toHaveBeenCalledOnce();
    },
  );

  it('honors caller cancellation and sanitizes transport failures', async () => {
    const cancelled = new AbortController();
    cancelled.abort();
    const fetcher = vi.fn<typeof fetch>();
    expect(
      await prepareArxivSourceText(
        { record: record(), binding },
        { fetch: fetcher },
        cancelled.signal,
      ),
    ).toEqual({ ok: false, code: 'ABORTED' });
    expect(fetcher).not.toHaveBeenCalled();
    expect(
      await prepareArxivSourceText(
        { record: record(), binding },
        {
          fetch: vi
            .fn<typeof fetch>()
            .mockRejectedValue(new Error('private provider detail')),
        },
        signal(),
      ),
    ).toEqual({ ok: false, code: 'DOWNLOAD_FAILED' });
  });

  it('stops an in-flight noncooperating transport when the caller cancels', async () => {
    const caller = new AbortController();
    const pending = prepareArxivSourceText(
      { record: record(), binding },
      { fetch: vi.fn<typeof fetch>(() => new Promise(() => {})) },
      caller.signal,
    );
    caller.abort();
    expect(await pending).toEqual({ ok: false, code: 'ABORTED' });
  });

  it('fences selection changes before dispatch and after asynchronous work', async () => {
    let current = { ...binding, generation: 1 };
    const fetcher = vi.fn<typeof fetch>();
    expect(
      await prepareArxivSourceText(
        { record: record(), binding },
        { fetch: fetcher, current: () => current },
        signal(),
      ),
    ).toEqual({ ok: false, code: 'STALE_BINDING' });
    expect(fetcher).not.toHaveBeenCalled();
    current = { ...binding };
    const afterFetch = await prepareArxivSourceText(
      { record: record(), binding },
      {
        fetch: vi.fn<typeof fetch>(async () => {
          current.generation++;
          return response();
        }),
        current: () => current,
      },
      signal(),
    );
    expect(afterFetch).toEqual({ ok: false, code: 'STALE_BINDING' });
    current = { ...binding };
    const afterExtract = await prepareArxivSourceText(
      { record: record(), binding },
      {
        fetch: vi.fn<typeof fetch>().mockResolvedValue(response()),
        current: () => current,
        extract: async ({ bytes }) => {
          current.generation++;
          return extracted(bytes, ['One']);
        },
      },
      signal(),
    );
    expect(afterExtract).toEqual({ ok: false, code: 'STALE_BINDING' });
  });

  it('groups exact continuous partial text and keeps physical-page offsets outside multi-page labels', async () => {
    const pages = [
      'A'.repeat(30000),
      'B'.repeat(30000),
      'C'.repeat(30000),
      'D'.repeat(30000),
    ];
    const result = await prepareArxivSourceText(
      { record: record(), binding },
      {
        fetch: vi.fn<typeof fetch>().mockResolvedValue(response()),
        extract: async ({ bytes }) => extracted(bytes, pages, true),
      },
      signal(),
    );
    expect(result.ok).toBe(true);
    if (!result.ok) return;
    expect(result.value.snapshot.documents.map((d) => d.text).join('')).toBe(
      pages.join('\n'),
    );
    expect(result.value.snapshot.documents.map((d) => d.section)).toEqual([
      'PDF pages 1-2 (extracted text)',
      'PDF pages 3-4 (extracted text)',
    ]);
    expect(
      result.value.snapshot.documents.every(
        (d) => d.page === undefined && Buffer.byteLength(d.text) <= 80000,
      ),
    ).toBe(true);
    expect(result.value.scope).toMatchObject({
      status: 'partial',
      warnings: ['TEXT_LIMIT'],
      retainedPages: [1, 2, 3, 4],
      lastRetainedPageMayBePartial: true,
    });
    expect(result.value.scope.pageCoverage.totalPages).toBe(5);
    for (const unit of result.value.manifest.units) {
      const text = result.value.snapshot.documents.find(
        (d) => d.sourceId === unit.sourceId,
      )!.text;
      expect(hash(text)).toBe(unit.textSha256);
      for (const locator of unit.pages)
        expect(text.slice(locator.start, locator.end)).toBe(
          pages[locator.page - 1],
        );
    }
  });

  it('splits a large physical page at Unicode scalar boundaries without dropping separators', async () => {
    const pages = ['One😀', 'é😀'.repeat(12)];
    const result = await prepareArxivSourceText(
      { record: record(), binding },
      {
        fetch: vi.fn<typeof fetch>().mockResolvedValue(response()),
        extract: async ({ bytes }) => extracted(bytes, pages),
        limits: { unitBytes: 20 },
      },
      signal(),
    );
    expect(result.ok).toBe(true);
    if (!result.ok) return;
    expect(result.value.snapshot.documents.map((d) => d.text).join('')).toBe(
      pages.join('\n'),
    );
    expect(
      result.value.snapshot.documents.every(
        (d) =>
          Buffer.byteLength(d.text) <= 20 &&
          !/[\uD800-\uDBFF](?![\uDC00-\uDFFF])|(?<![\uD800-\uDBFF])[\uDC00-\uDFFF]/u.test(
            d.text,
          ),
      ),
    ).toBe(true);
    expect(
      result.value.snapshot.documents.slice(1).every((d) => d.page === 2),
    ).toBe(true);
  });

  it.each([
    'raw-hash',
    'text-hash',
    'page',
    'coverage',
    'mutated-bytes',
    'missing-complete-page',
    'false-empty-page',
    'missing-interior-page',
    'blank-nonempty-page',
  ])('rejects malformed extractor provenance: %s', async (fault) => {
    const result = await prepareArxivSourceText(
      { record: record(), binding },
      {
        fetch: vi.fn<typeof fetch>().mockResolvedValue(response()),
        extract: async ({ bytes }) => {
          const value = extracted(
            bytes,
            fault === 'blank-nonempty-page'
              ? ['One', ' ']
              : fault === 'missing-interior-page'
                ? ['One', 'Three']
                : ['One'],
          );
          if (fault === 'raw-hash') value.rawContentHash = '0'.repeat(64);
          if (fault === 'text-hash') value.contentHash = '0'.repeat(64);
          if (fault === 'page') value.locators[0]!.label = 'page 2';
          if (fault === 'coverage') value.pageCoverage!.totalPages = 2;
          if (fault === 'missing-complete-page')
            value.pageCoverage = {
              totalPages: 2,
              processedPages: [1, 2],
              emptyPages: [],
            };
          if (fault === 'false-empty-page') {
            value.pageCoverage!.emptyPages = [1];
            value.status = 'partial';
            value.warnings = ['EMPTY_PAGES'];
          }
          if (fault === 'missing-interior-page') {
            value.locators[1]!.label = 'page 3';
            value.pageCoverage = {
              totalPages: 3,
              processedPages: [1, 2, 3],
              emptyPages: [],
            };
            value.status = 'partial';
            value.warnings = ['TEXT_LIMIT'];
          }
          if (fault === 'mutated-bytes') {
            bytes[0] = 0;
            value.rawContentHash = hash(bytes);
          }
          return value;
        },
      },
      signal(),
    );
    expect(result).toEqual({ ok: false, code: 'INVALID_EXTRACTION' });
  });

  it('preserves the existing twenty-unit limit and rejects attempts to raise limits', async () => {
    const fetcher = vi.fn<typeof fetch>();
    expect(
      await prepareArxivSourceText(
        { record: record(), binding },
        { fetch: fetcher, limits: { maxBytes: 5 * 1024 * 1024 + 1 } },
        signal(),
      ),
    ).toEqual({ ok: false, code: 'INVALID_INPUT' });
    expect(fetcher).not.toHaveBeenCalled();
    const result = await prepareArxivSourceText(
      { record: record(), binding },
      {
        fetch: vi.fn<typeof fetch>().mockResolvedValue(response()),
        extract: async ({ bytes }) => extracted(bytes, ['a'.repeat(100)]),
        limits: { unitBytes: 4 },
      },
      signal(),
    );
    expect(result).toEqual({ ok: false, code: 'SOURCE_LIMIT' });
  });
});
