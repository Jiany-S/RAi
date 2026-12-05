import { createHash } from 'node:crypto';
import { expect, it, vi } from 'vitest';
import {
  createPmlrSourceProvider,
  PMLR_SOURCE_LIMITS,
} from '../../src/chatgpt-review/pmlr-source.js';
import { createPublicChatEvidence } from '../../src/chatgpt-review/evidence.js';
import { chatStateSchema } from '../../src/chatgpt-review/state.js';
import { createSelectedFileFetcher } from '../../src/citation-projects/file-fetch.js';
import { publicationReceiptSchema } from '../../src/references/audit/bibliography-binding.js';
import { pdfFixture } from '../helpers/document-extract.js';

const signal = () => new AbortController().signal;
const sha = (value: Uint8Array | string) =>
  createHash('sha256').update(value).digest('hex');
const url = 'https://proceedings.mlr.press/v70/synthetic17a.html';
const pdfUrl =
  'https://proceedings.mlr.press/v70/synthetic17a/synthetic17a.pdf';
const title = 'Synthetic PMLR boundary paper';
const page = (change: Record<string, string> = {}) =>
  Buffer.from(
    '<!doctype html><html><head>' +
      Object.entries({
        citation_publisher: 'PMLR',
        citation_title: title,
        citation_abstract_html_url: url,
        citation_pdf_url: pdfUrl.replace('https:', 'http:'),
        citation_publication_date: '2017/07/17',
        citation_conference_title: 'Synthetic Conference',
        ...change,
      })
        .map(
          ([name, value]) =>
            '<meta name="' + name + '" content="' + value + '">',
        )
        .join('') +
      '<meta content="Researcher, Alex" name="citation_author"></head></html>',
  );
const paper = pdfFixture([
  'CONTROL ONLY: a synthetic supporting paragraph.',
  'CONTROL ONLY: a second physical page.',
]);
const fetcher = () =>
  vi.fn(async (requested: string) =>
    Buffer.from(requested === url ? page() : paper),
  );

it('retrieves only the selected original publisher page/PDF with exact hashes, physical pages and no invented ID', async () => {
  const download = fetcher();
  const sources = await createPmlrSourceProvider({
    fetchFile: download,
    now: () => new Date('2026-12-04T00:00:00Z'),
  })(url, signal());
  expect(download.mock.calls.map(([requested]) => requested)).toEqual([
    url,
    pdfUrl,
  ]);
  expect(sources).toHaveLength(2);
  for (const [index, source] of sources.entries()) {
    expect(source.record).toMatchObject({
      title,
      doi: null,
      arxivId: null,
      source: 'pmlr',
      sourceUrl: url,
      year: 2017,
    });
    expect(source.identityOrigin).toBe('retrieved');
    expect(source.locator).toEqual({
      kind: 'pdf',
      filename: 'synthetic17a.pdf',
      physicalPage: index + 1,
    });
    expect(source.publication).toMatchObject({
      rawPdfSha256: sha(paper),
      metadataSha256: sha(page()),
      pageTextSha256: sha(source.text),
      physicalPage: index + 1,
      totalPages: 2,
      processedPages: [1, 2],
    });
    expect(publicationReceiptSchema.safeParse(source.publication).success).toBe(
      true,
    );
    expect(
      chatStateSchema.shape.document.shape.sources.element.safeParse(source)
        .success,
    ).toBe(true);
    expect(
      chatStateSchema.shape.document.shape.sources.element.safeParse({
        ...source,
        text: source.text + ' changed',
      }).success,
    ).toBe(false);
    expect(
      chatStateSchema.shape.document.shape.sources.element.safeParse({
        ...source,
        identityOrigin: 'supplied',
      }).success,
    ).toBe(false);
    expect(source.limitations.join(' ')).toContain(
      'no DOI or arXiv equivalence',
    );
  }
});

it.each([
  'http://proceedings.mlr.press/v70/synthetic17a.html',
  'https://proceedings.mlr.press:443/v70/synthetic17a.html',
  'https://user@proceedings.mlr.press/v70/synthetic17a.html',
  'https://proceedings.mlr.press.evil.example/v70/synthetic17a.html',
  'https://proceedings.mlr.press/v70/../synthetic17a.html',
  'https://proceedings.mlr.press/v70/%73ynthetic17a.html',
  'https://proceedings.mlr.press/v70/synthetic17a.html?redirect=x',
  'https://proceedings.mlr.press/v70/synthetic17a.html#page=2',
  'https://127.0.0.1/private',
  'https://arxiv.org/abs/1706.04599v2',
])(
  'refuses noncanonical or out-of-scope source %s before any download',
  async (input) => {
    const download = fetcher();
    await expect(
      createPmlrSourceProvider({ fetchFile: download })(input, signal()),
    ).rejects.toMatchObject({ code: 'PMLR_URL_REFUSED' });
    expect(download).not.toHaveBeenCalled();
  },
);

it.each([
  {
    citation_abstract_html_url:
      'https://proceedings.mlr.press/v70/other17a.html',
  },
  { citation_pdf_url: 'https://evil.example/paper.pdf' },
  {
    citation_pdf_url: 'https://proceedings.mlr.press/v70/other17a/other17a.pdf',
  },
  { citation_title: '' },
  { citation_publication_date: 'unknown' },
  { citation_publisher: 'Other publisher' },
])(
  'refuses mismatched or missing primary metadata without following its PDF URL',
  async (change) => {
    const download = vi.fn(async () => page(change));
    await expect(
      createPmlrSourceProvider({ fetchFile: download })(url, signal()),
    ).rejects.toMatchObject({ code: 'PMLR_METADATA_INVALID' });
    expect(download).toHaveBeenCalledTimes(1);
  },
);

it('retains page/text-limit qualifications rather than implying complete source coverage', async () => {
  const large = pdfFixture(
    Array.from(
      { length: 21 },
      (_, i) => 'CONTROL ONLY physical page ' + (i + 1),
    ),
  );
  const sources = await createPmlrSourceProvider({
    fetchFile: async (requested) =>
      Buffer.from(requested === url ? page() : large),
  })(url, signal());
  expect(sources).toHaveLength(20);
  expect(sources[0]!.publication?.totalPages).toBe(21);
  expect(sources[19]!.publication?.physicalPage).toBe(20);
  expect(sources[0]!.limitations).toContain('PMLR_PDF_PAGE_LIMIT');
});

it('uses the existing public-address and no-redirect downloader policy for both publisher requests', async () => {
  const transport = vi.fn(async () => ({
    status: 302,
    body: (async function* () {
      yield Buffer.from('redirect');
    })(),
    close: vi.fn(),
  }));
  const denied = createSelectedFileFetcher({
    allowedHosts: ['proceedings.mlr.press'],
    maxBytes: PMLR_SOURCE_LIMITS.pdfBytes,
    resolve: async () => [{ address: '127.0.0.1', family: 4 }],
    transport,
  });
  await expect(
    createPmlrSourceProvider({ fetchFile: denied })(url, signal()),
  ).rejects.toMatchObject({ code: 'PMLR_SOURCE_UNAVAILABLE' });
  expect(transport).not.toHaveBeenCalled();
  const redirect = createSelectedFileFetcher({
    allowedHosts: ['proceedings.mlr.press'],
    maxBytes: PMLR_SOURCE_LIMITS.pdfBytes,
    resolve: async () => [{ address: '93.184.216.34', family: 4 }],
    transport,
  });
  await expect(
    createPmlrSourceProvider({ fetchFile: redirect })(url, signal()),
  ).rejects.toMatchObject({ code: 'PMLR_SOURCE_UNAVAILABLE' });
  expect(transport).toHaveBeenCalledTimes(1);
});

it('enforces metadata/PDF byte bounds and stops on caller cancellation even for a noncooperating port', async () => {
  await expect(
    createPmlrSourceProvider({
      fetchFile: async () => Buffer.alloc(PMLR_SOURCE_LIMITS.metadataBytes + 1),
    })(url, signal()),
  ).rejects.toMatchObject({ code: 'PMLR_SOURCE_LIMIT' });
  const controller = new AbortController();
  const pending = createPmlrSourceProvider({
    fetchFile: () => new Promise(() => {}),
  })(url, controller.signal);
  controller.abort();
  await expect(pending).rejects.toMatchObject({ code: 'PMLR_CANCELLED' });
});

it('routes exact PMLR selection before indexes and gives two independent searches their own unchanged request ceiling', async () => {
  const index = vi.fn<typeof fetch>();
  const download = fetcher();
  const port = createPublicChatEvidence({
    fetch: index,
    publicationFetcher: download,
    maxRequests: 2,
  });
  expect(await port.search(url, signal())).toHaveLength(2);
  expect(index).not.toHaveBeenCalled();
  expect(await port.search(url, signal())).toHaveLength(2);
  expect(download).toHaveBeenCalledTimes(4);
  await expect(
    port.search('https://evil.example/private', signal()),
  ).rejects.toMatchObject({ code: 'WEB_SOURCE_URL_REFUSED' });
  expect(index).not.toHaveBeenCalled();
});

it('isolates concurrent search counters while each publisher operation remains bounded', async () => {
  const download = fetcher();
  const port = createPublicChatEvidence({
    publicationFetcher: download,
    maxRequests: 2,
  });
  const results = await Promise.all([
    port.search(url, signal()),
    port.search(url, signal()),
  ]);
  expect(results.map((sources) => sources.length)).toEqual([2, 2]);
  expect(download).toHaveBeenCalledTimes(4);
});

it('refuses the second dispatch within one exhausted search without draining the next search', async () => {
  const download = fetcher();
  const port = createPublicChatEvidence({
    publicationFetcher: download,
    maxRequests: 1,
  });
  for (let i = 0; i < 2; i++)
    await expect(port.search(url, signal())).rejects.toMatchObject({
      code: 'PMLR_SOURCE_UNAVAILABLE',
    });
  expect(download).toHaveBeenCalledTimes(2);
  expect(download.mock.calls.every(([requested]) => requested === url)).toBe(
    true,
  );
});

it('keeps caller budgets at dispatch after shared provider pacing and externally drained fetch callbacks', async () => {
  const controlled = [
    '10.1016/j.neunet.2025.108172',
    '10.1109/ijcnn.1989.118324',
  ].map((DOI, index) => ({
    DOI,
    title: ['OFFLINE CONTROL caller ' + (index === 0 ? 'A' : 'B')],
    author: [{ family: 'Control' }],
    issued: { 'date-parts': [[2026]] },
    type: 'journal-article',
    abstract: 'OFFLINE CONTROL ONLY; no scientific evidence.',
  }));
  const observed: { caller: string; host: string }[] = [];
  const callbacks: {
    release: (response: Response) => void;
    response: Response;
  }[] = [];
  // Registered before any search, so callback delivery has neither caller's ALS
  // scope. Both connector pacing and response continuations must preserve it.
  const drain = setInterval(() => {
    const pending = callbacks.shift();
    pending?.release(pending.response);
  }, 20);
  try {
    const port = createPublicChatEvidence({
      maxRequests: 3,
      fetch: async (input) => {
        const request = new URL(String(input));
        if (request.hostname !== 'api.crossref.org') {
          observed.push({
            caller: request.searchParams
              .get('search_query')!
              .includes('caller A')
              ? 'A'
              : 'B',
            host: request.hostname,
          });
          return new Response(
            '<feed xmlns="http://www.w3.org/2005/Atom" xmlns:opensearch="http://a9.com/-/spec/opensearch/1.1/"><opensearch:totalResults>0</opensearch:totalResults></feed>',
          );
        }
        const searching = request.pathname === '/works';
        const index = searching
          ? request.searchParams
              .get('query.bibliographic')!
              .includes('caller A')
            ? 0
            : 1
          : controlled.findIndex(
              (record) =>
                decodeURIComponent(request.pathname.slice('/works/'.length)) ===
                record.DOI,
            );
        if (index < 0) throw Error('UNEXPECTED_CONTROL_REQUEST');
        observed.push({
          caller: index === 0 ? 'A' : 'B',
          host: request.hostname,
        });
        const message = searching
          ? { items: [controlled[index]] }
          : controlled[index];
        return new Promise<Response>((release) =>
          callbacks.push({
            release,
            response: new Response(JSON.stringify({ message }), {
              headers: { 'content-type': 'application/json' },
            }),
          }),
        );
      },
    });
    const found = await Promise.all([
      port.search('CONTROL caller A', AbortSignal.timeout(12000)),
      port.search('CONTROL caller B', AbortSignal.timeout(12000)),
    ]);
    expect(found.map((records) => records.length)).toEqual([1, 1]);
    for (const caller of ['A', 'B']) {
      const dispatches = observed.filter((item) => item.caller === caller);
      expect(dispatches).toHaveLength(3);
      expect(
        dispatches.filter((item) => item.host === 'api.crossref.org'),
      ).toHaveLength(2);
      expect(
        dispatches.filter((item) => item.host === 'export.arxiv.org'),
      ).toHaveLength(1);
    }
  } finally {
    clearInterval(drain);
  }
});
