import { describe, expect, it } from 'vitest';
import { createPublicIndexEvidence } from '../../src/review-ui/live-evidence.js';
import { draftRevision, fingerprint } from '../../src/references/audit/scan.js';
import type { Draft, Gap } from '../../src/references/audit/scan.js';

const claim = 'Earlier work reduced queue latency.';
const draft: Draft = {
  sources: {
    'main.tex':
      '\\documentclass{article}\n\\begin{document}\n' +
      claim +
      '\n\\bibliography{refs}\n\\end{document}',
    'refs.bib':
      '@article{prior,title={Latency of distributed queues},author={Alice Reed},year={2020},journal={Systems},doi={10.1234/queues}}',
  },
};
const start = draft.sources['main.tex']!.indexOf(claim);
const gap: Gap = {
  id: fingerprint('live-composition-fixture'),
  revision: draftRevision(draft),
  file: 'main.tex',
  line: 3,
  column: 1,
  start,
  end: start + claim.length,
  claim,
  kind: 'uncited-claim',
  reason: 'Borrowed finding.',
  ambiguous: false,
  citationKeys: ['prior'],
  contextHash: fingerprint(claim),
};
const emptyFeed =
  '<feed xmlns="http://www.w3.org/2005/Atom" xmlns:o="http://a9.com/-/spec/opensearch/1.1/"><o:totalResults>0</o:totalResults></feed>';
const crossref = {
  status: 'ok',
  'message-type': 'work',
  message: {
    DOI: '10.1234/queues',
    title: ['Latency of distributed queues'],
    author: [{ given: 'Alice', family: 'Reed' }],
    published: { 'date-parts': [[2020]] },
    'container-title': ['Systems'],
    type: 'journal-article',
    abstract: claim,
  },
};
function transport() {
  const urls: URL[] = [];
  const request: typeof fetch = async (input) => {
    const url = new URL(input instanceof Request ? input.url : String(input));
    urls.push(url);
    if (url.origin === 'https://api.crossref.org')
      return new Response(JSON.stringify(crossref), {
        headers: { 'content-type': 'application/json' },
      });
    if (url.origin === 'https://export.arxiv.org')
      return new Response(emptyFeed, {
        headers: { 'content-type': 'application/atom+xml' },
      });
    throw new Error('UNEXPECTED_ORIGIN');
  };
  return { urls, request };
}

describe('opt-in public-index evidence composition', () => {
  it('preserves a failed discovery index even when another supplies a verified candidate', async () => {
    let arxivCalls = 0;
    const request: typeof fetch = async (input) => {
      const url = new URL(input instanceof Request ? input.url : String(input));
      if (url.origin === 'https://export.arxiv.org') {
        arxivCalls++;
        return arxivCalls === 1
          ? new Response('', { status: 400 })
          : new Response(emptyFeed, {
              headers: { 'content-type': 'application/atom+xml' },
            });
      }
      return new Response(
        JSON.stringify(
          url.search
            ? {
                status: 'ok',
                'message-type': 'work-list',
                message: { items: [crossref.message] },
              }
            : crossref,
        ),
        { headers: { 'content-type': 'application/json' } },
      );
    };
    const port = createPublicIndexEvidence({ fetch: request });
    const emptyDraft: Draft = { sources: { ...draft.sources, 'refs.bib': '' } };
    const current = {
      ...gap,
      revision: draftRevision(emptyDraft),
      citationKeys: [],
    };
    const result = await port.prepare(
      emptyDraft,
      current,
      { searchTerms: 'Latency of distributed queues' },
      new AbortController().signal,
    );
    expect(result.candidates.some((c) => c.identity === 'verified')).toBe(true);
    expect(result.status).toBe('partial');
    expect(result.limitations).toContain('partial-discovery');
  });
  it('does no work on construction and prepares cached abstract evidence without a model', async () => {
    const { urls, request } = transport();
    const port = createPublicIndexEvidence({ fetch: request });
    expect(urls).toHaveLength(0);
    const result = await port.prepare(
      draft,
      gap,
      {},
      new AbortController().signal,
    );
    expect(result.candidates[0]).toMatchObject({
      identity: 'verified',
      support: 'not-assessed',
      scope: 'abstract-only',
      inspectedText: claim,
    });
    expect(urls.length).toBeGreaterThan(0);
    expect(
      urls.every((url) =>
        ['https://api.crossref.org', 'https://export.arxiv.org'].includes(
          url.origin,
        ),
      ),
    ).toBe(true);
    const requests = port.usage().requests;
    await port.prepare(draft, gap, {}, new AbortController().signal);
    expect(port.usage().requests).toBe(requests);
    expect(port.usage().cachedObservations).toBeGreaterThan(0);
  });

  it('enforces a process request ceiling even across provider fallbacks and repeated preparation', async () => {
    const { urls, request } = transport();
    const port = createPublicIndexEvidence({ fetch: request, maxRequests: 1 });
    await port.prepare(draft, gap, {}, new AbortController().signal);
    await port.prepare(draft, gap, {}, new AbortController().signal);
    expect(urls).toHaveLength(1);
    expect(port.usage().requests).toBe(1);
  });

  it('retries transient failures after recovery and continues caching successful and not-found observations', async () => {
    const { request } = transport();
    let offline = true;
    const port = createPublicIndexEvidence({
      fetch: async (input, init) => {
        const url = new URL(
          input instanceof Request ? input.url : String(input),
        );
        if (offline && url.origin === 'https://api.crossref.org')
          throw new Error('SYNTHETIC_OUTAGE');
        return request(input, init);
      },
    });
    const failed = await port.prepare(
      draft,
      gap,
      {},
      new AbortController().signal,
    );
    expect(failed.candidates[0]!.identity).toBe('unverified');
    const before = port.usage().requests;
    offline = false;
    const recovered = await port.prepare(
      draft,
      gap,
      {},
      new AbortController().signal,
    );
    expect(recovered.candidates[0]).toMatchObject({
      identity: 'verified',
      scope: 'abstract-only',
      inspectedText: claim,
    });
    expect(port.usage().requests).toBeGreaterThan(before);
    const after = port.usage().requests;
    await port.prepare(draft, gap, {}, new AbortController().signal);
    expect(port.usage().requests).toBe(after);
    expect(recovered.sourceUsage.totalRequests).toBe(after);
    expect(port.usage().cachedObservations).toBeGreaterThan(0);
  });

  it('rejects arbitrary source URLs and honors cancellation before public requests', async () => {
    const { urls, request } = transport();
    const port = createPublicIndexEvidence({ fetch: request });
    await expect(async () =>
      port.prepare(
        draft,
        gap,
        { url: 'http://127.0.0.1/private' },
        new AbortController().signal,
      ),
    ).rejects.toThrow('INVALID_INPUT');
    const cancelled = await port.prepare(draft, gap, {}, AbortSignal.abort());
    expect(cancelled.limitations).toContain('stopped');
    expect(urls).toHaveLength(0);
  });
});
