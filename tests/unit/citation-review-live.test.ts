import { describe, expect, it } from 'vitest';
import { createPublicIndexEvidence } from '../../src/review-ui/live-evidence.js';
import { ReviewSessions } from '../../src/review-ui/service.js';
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

const broadQuery = 'distributed system workloads';
const focusedQuery = 'Latency of distributed queues';
function discoveryTransport() {
  const urls: URL[] = [];
  const request: typeof fetch = async (input) => {
    const url = new URL(input instanceof Request ? input.url : String(input));
    urls.push(url);
    if (url.origin === 'https://export.arxiv.org')
      return new Response(emptyFeed);
    if (url.origin !== 'https://api.crossref.org')
      throw new Error('UNEXPECTED_ORIGIN');
    if (!url.search) return Response.json(crossref);
    const items =
      url.searchParams.get('query.bibliographic') === broadQuery
        ? Array.from({ length: 5 }, (_, index) => ({
            ...crossref.message,
            DOI: '10.1234/metadata.' + index,
            title: ['Metadata-only candidate ' + index],
            abstract: undefined,
          }))
        : [crossref.message];
    return Response.json({
      status: 'ok',
      'message-type': 'work-list',
      message: { items },
    });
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

  it.each([4, 6])(
    'leaves room to refine five metadata-only leads and verify a chosen source at a %i-request ceiling',
    async (maxRequests) => {
      const { request, urls } = discoveryTransport();
      const port = createPublicIndexEvidence({ fetch: request, maxRequests });
      const signal = new AbortController().signal;
      const broad = await port.prepare(
        draft,
        gap,
        { searchTerms: broadQuery, discoveryOnly: true },
        signal,
      );
      expect(broad).toMatchObject({
        status: 'partial',
        limitations: ['discovery-only', 'candidate-selection-required'],
        sourceUsage: { totalRequests: 2, maxRequests },
      });
      expect(broad.candidates).toHaveLength(5);
      expect(
        broad.candidates.every(
          (candidate) =>
            candidate.identity === 'unverified' && candidate.scope === 'none',
        ),
      ).toBe(true);
      expect(urls.every((url) => url.search.length > 0)).toBe(true);

      const refined = await port.prepare(
        draft,
        gap,
        { searchTerms: focusedQuery, discoveryOnly: true },
        signal,
      );
      expect(refined.sourceUsage.totalRequests).toBe(4);
      expect(refined.candidates).toHaveLength(1);
      const lead = refined.candidates[0]!;
      expect(lead).toMatchObject({
        identity: 'unverified',
        scope: 'abstract-only',
        support: 'not-assessed',
        inspectedText: claim,
        record: { doi: '10.1234/queues', source: 'crossref' },
      });

      const selected = await port.prepareSelected(draft, gap, lead, signal);
      expect(selected.candidates).toHaveLength(1);
      expect(selected.sourceUsage.totalRequests).toBe(maxRequests);
      expect(urls).toHaveLength(maxRequests);
      if (maxRequests === 4) {
        expect(selected).toMatchObject({
          status: 'partial',
          candidates: [
            { identity: 'unverified', scope: 'none', support: 'not-assessed' },
          ],
        });
      } else {
        expect(selected).toMatchObject({
          status: 'complete',
          candidates: [
            {
              identity: 'verified',
              scope: 'abstract-only',
              support: 'not-assessed',
              inspectedText: claim,
            },
          ],
        });
        expect(selected.candidates[0]!.id).not.toBe(lead.id);
        expect(urls[4]!.pathname).toBe('/works/10.1234%2Fqueues');
      }
      const exhausted = await port.prepare(
        draft,
        gap,
        { searchTerms: 'follow-up query', discoveryOnly: true },
        signal,
      );
      expect(exhausted).toMatchObject({
        status: 'partial',
        candidates: [],
        limitations: ['discovery-only', 'public-index-budget-exhausted'],
        sourceUsage: { totalRequests: maxRequests, maxRequests },
      });
      expect(urls).toHaveLength(maxRequests);
    },
  );

  it('keeps an available observation when an oversized result cannot fit the hosted response', async () => {
    const { request } = discoveryTransport();
    const port = createPublicIndexEvidence({
      fetch: async (input, init) => {
        const url = new URL(
          input instanceof Request ? input.url : String(input),
        );
        if (url.origin !== 'https://api.crossref.org')
          return request(input, init);
        return Response.json({
          status: 'ok',
          'message-type': 'work-list',
          message: {
            items: [
              {
                ...crossref.message,
                DOI: '10.1234/long-metadata',
                author: Array.from({ length: 32 }, (_, index) => ({
                  family: 'x'.repeat(4000) + index,
                })),
              },
              crossref.message,
            ],
          },
        });
      },
    });
    const result = await port.prepare(
      draft,
      gap,
      { searchTerms: focusedQuery, discoveryOnly: true },
      new AbortController().signal,
    );
    expect(result).toMatchObject({
      status: 'partial',
      candidates: [{ record: { doi: '10.1234/queues' } }],
      sourceUsage: { totalRequests: 2 },
    });
    expect(result.limitations).toContain('discovery-result-limit');
    expect(Buffer.byteLength(JSON.stringify(result), 'utf8')).toBeLessThan(
      128_000,
    );
  });

  it('rejects foreign and reverted discovery handles and requires verified evidence for support', async () => {
    const { request, urls } = discoveryTransport();
    const sessions = new ReviewSessions({
      evidence: createPublicIndexEvidence({ fetch: request }),
    });
    const attribution = { host: 'fixture', model: 'no-model' };
    function recordClaim(reference: { sessionId: string; revision: string }) {
      const batch = sessions.nextBatch(reference)!;
      sessions.recordAssessment({
        ...reference,
        assessment: {
          batchId: batch.id,
          revision: reference.revision,
          attribution,
          paragraphs: batch.paragraphs.map((paragraph) => ({
            paragraphId: paragraph.id,
            findings: paragraph.text.includes(claim)
              ? [
                  {
                    claim,
                    kind: 'uncited-claim',
                    reason: 'Synthetic fixture.',
                    ambiguous: false,
                  },
                ]
              : [],
          })),
        },
      });
      const claimId = sessions.report(reference).findings[0]!.gap.id;
      return { ...reference, claimId };
    }
    try {
      const original = sessions.open(draft);
      const reference = {
        sessionId: original.sessionId,
        revision: original.revision,
      };
      const first = recordClaim(reference);
      const foreign = sessions.open(draft);
      const second = recordClaim({
        sessionId: foreign.sessionId,
        revision: foreign.revision,
      });
      const request = { searchTerms: focusedQuery, discoveryOnly: true };
      const signal = new AbortController().signal;
      const lead = (
        await sessions.inspectEvidence({ ...first, input: request }, signal)
      ).candidates[0]!;
      const ownLead = (
        await sessions.inspectEvidence({ ...second, input: request }, signal)
      ).candidates[0]!;
      expect(ownLead.id).not.toBe(lead.id);
      const select = { input: { candidateId: lead.id } };
      await expect(
        sessions.inspectEvidence({ ...second, ...select }, signal),
      ).rejects.toThrow('EVIDENCE_NOT_FOUND');
      expect(urls).toHaveLength(4);

      const quote = { text: claim, start: 0, end: claim.length };
      const assessment = {
        attribution,
        answer: {
          label: 'supported',
          explanation: 'Synthetic test of exact evidence anchoring.',
          sentenceQuotes: [quote],
          abstractQuotes: [quote],
        },
      };
      expect(
        sessions.recordEvidenceAssessment({
          ...first,
          evidenceId: lead.id,
          assessment,
        }),
      ).toEqual({ status: 'review-needed', reason: 'evidence-not-inspected' });
      const verified = (
        await sessions.inspectEvidence({ ...first, ...select }, signal)
      ).candidates[0]!;
      expect(
        sessions.recordEvidenceAssessment({
          ...first,
          evidenceId: verified.id,
          assessment,
        }),
      ).toMatchObject({
        status: 'assessed',
        evidence: { identity: 'verified', scope: 'abstract-only' },
      });
      expect(urls).toHaveLength(6);

      const changed = sessions.edit({
        ...reference,
        generation: original.generation,
        draft: {
          ...draft,
          sources: {
            ...draft.sources,
            'main.tex': draft.sources['main.tex']! + '\n% change',
          },
        },
      });
      const restored = sessions.edit({
        sessionId: reference.sessionId,
        revision: changed.revision,
        generation: changed.generation,
        draft,
      });
      expect(restored.revision).toBe(reference.revision);
      const current = recordClaim(reference);
      const freshLead = (
        await sessions.inspectEvidence({ ...current, input: request }, signal)
      ).candidates[0]!;
      expect(freshLead.id).not.toBe(lead.id);
      await expect(
        sessions.inspectEvidence({ ...current, ...select }, signal),
      ).rejects.toThrow('EVIDENCE_NOT_FOUND');
      expect(urls).toHaveLength(8);
    } finally {
      sessions.close();
    }
  });
});
