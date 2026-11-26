import { describe, expect, it } from 'vitest';
import { bm25Topical } from '../../../evals/baselines/reference-check/bm25-topical.js';
import {
  cocitation,
  rank,
} from '../../../evals/baselines/reference-check/cocitation.js';
import type { Reference } from '../../../evals/baselines/reference-check/input.js';
import { lookupAbstain } from '../../../evals/baselines/reference-check/lookup-abstain.js';
import { lookupNaive } from '../../../evals/baselines/reference-check/lookup-naive.js';
import { popular } from '../../../evals/baselines/reference-check/popular.js';
import { uncitedClaim } from '../../../evals/baselines/reference-check/uncited-claim.js';
import { additionsSchema } from '../../../evals/benchmarks/reference-check/additions/schema.js';
import { createCaptureCache } from '../../../evals/benchmarks/reference-check/run/cache.js';
import { createGuardedResolver } from '../../../evals/benchmarks/reference-check/run/leak-guard.js';
import type { ResolverResponse } from '../../../evals/benchmarks/reference-check/run/types.js';
import {
  systemVerdictsSchema,
  type Verdict,
} from '../../../evals/benchmarks/reference-check/schema.js';
import { locate } from '../../../src/references/latex/index.js';

const alpha: Reference = {
  key: 'alpha',
  title: 'Graph convolution and message passing',
  authors: ['Ada Smith'],
  year: 2020,
  venue: 'Graph Studies',
  venueField: 'journal',
  doi: '10.1234/alpha',
  arxiv: null,
  abstract: '',
};
const beta = {
  ...alpha,
  key: 'beta',
  title: 'Forest canopy temperature measurements',
};
const shared = {
  system: { name: 'fixture', version: '1' },
  paper: { id: '2609.07780', version: 2 },
  run: 1,
  usage: {
    inputTokens: 0,
    cachedInputTokens: 0,
    outputTokens: 0,
    searches: 0,
    usd: 0,
    seconds: 0,
    fetchedUrls: [],
  },
};
const validate = (references: Verdict[]) =>
  systemVerdictsSchema.parse({
    ...shared,
    schemaVersion: 'reference-check-verdicts@1',
    view: 'V2',
    references,
  }).references;
const found = (
  title: string,
  year: number,
  isSearch = false,
): ResolverResponse => {
  const hit = {
    title: [title],
    DOI: alpha.doi,
    author: [{ given: 'Ada', family: 'Smith' }],
    issued: { 'date-parts': [[year]] },
    'container-title': [alpha.venue],
  };
  return {
    status: 'found',
    payload: { message: isSearch ? { items: [hit] } : hit },
  };
};

function fixture(use = 'alpha') {
  const result = locate({
    'main.tex': String.raw`\documentclass{article}
\begin{document}
\section{Introduction}
Graph convolution and message passing works \cite{${use}}.
Prior work has been shown to improve benchmarks.
\section{Results}
Prior work inspired these results.
\end{document}`,
  });
  if (!result.ok) throw new Error(result.error.code);
  return result.project;
}

describe('free reference-check baselines', () => {
  it.each([
    ['not-found', { status: 'not-found' }],
    ['upstream', { status: 'unreachable', reason: 'upstream' }],
    ['budget', { status: 'unreachable', reason: 'budget' }],
  ] as const)('lookup-abstain abstains on %s', async (_label, response) => {
    const output = validate(await lookupAbstain([alpha], async () => response));
    expect(output[0]).toMatchObject({
      verdict: 'unresolved',
      probability: null,
    });
  });

  it('reports incompatible identifier hits as identity conflicts', async () => {
    const output = validate(
      await lookupAbstain([alpha], async ({ url }) => {
        expect(new URL(url).pathname).toBe('/works/10.1234/alpha');
        return found(beta.title, 2020);
      }),
    );
    expect(output[0]).toMatchObject({
      verdict: 'unresolved',
      evidence: [{ source: 'identity-conflict', quote: beta.title }],
    });
  });

  it('corrects metadata for a matching title search', async () => {
    const output = validate(
      await lookupAbstain([{ ...alpha, doi: '' }], async () =>
        found(alpha.title, 2021, true),
      ),
    );
    expect(output[0]).toMatchObject({
      verdict: 'wrong-metadata',
      proposedFix: {
        action: 'restore-fields',
        fields: { year: '2021' },
      },
    });
    expect(
      validate(
        await lookupAbstain([alpha], async () => found(alpha.title, 2020)),
      )[0]?.verdict,
    ).toBe('ok');
  });

  it('lookup-naive assigns 0.9 to genuine lookup failure', async () => {
    expect(
      validate(
        await lookupNaive([alpha], async () => ({ status: 'not-found' })),
      )[0],
    ).toMatchObject({ verdict: 'fabricated', probability: 0.9 });
    expect(
      validate(
        await lookupNaive([alpha], async () => ({
          status: 'unreachable',
          reason: 'budget',
        })),
      )[0]?.verdict,
    ).toBe('unresolved');
  });

  it('keeps the top-ranked citation and locates a lower-ranked key', () => {
    expect(validate(bm25Topical([alpha, beta], fixture().citations))).toEqual(
      [],
    );
    const project = fixture('beta');
    expect(
      validate(bm25Topical([alpha, beta], project.citations, 2))[0],
    ).toMatchObject({
      citeKey: 'beta',
      location: project.citations[0]!.keyLocation,
      verdict: 'misplaced',
      proposedFix: { action: 'replace-key', key: 'alpha' },
      probability: null,
    });
  });

  it('guards co-citation seeds and candidates and validates each additions output', async () => {
    const guard = createGuardedResolver({
      deny: {
        arxivIds: [],
        doi: null,
        semanticScholarId: null,
        openAlexId: 'W99',
        dblpKey: null,
        openReviewForumId: null,
        title: 'source paper',
        fingerprints: [],
      },
      cache: createCaptureCache(),
      resolver: async ({ url }) => {
        const pathname = new URL(url).pathname;
        const id = pathname.endsWith('/W2')
          ? 'W2'
          : pathname.endsWith('/W3')
            ? 'W3'
            : 'W1';
        if (id === 'W1')
          expect(pathname).toBe('/works/https://doi.org/10.1234/alpha');
        return {
          status: 'found',
          payload: {
            id,
            display_name: 'Related ' + id,
            cited_by_count: id === 'W2' ? 3 : 9,
            referenced_works: id === 'W1' ? ['W3', 'W99', 'W2', 'W2'] : [],
          },
        };
      },
    });
    const candidates = await cocitation([alpha], guard.resolve);
    await guard.finish();
    expect(guard.runLog(shared).blocked).toBe(1);
    const co = rank(candidates, 'count');
    const mostCited = popular(candidates);
    const gaps = uncitedClaim(fixture(), co);
    const base = {
      ...shared,
      schemaVersion: 'reference-check-additions@1',
      mode: 'silent',
    };
    expect(
      additionsSchema
        .parse({ ...base, gaps: [], paperWide: co })
        .paperWide.map(({ rank, work }) => [rank, work.title]),
    ).toEqual([
      [1, 'Related W2'],
      [2, 'Related W3'],
    ]);
    expect(
      additionsSchema
        .parse({ ...base, gaps: [], paperWide: mostCited })
        .paperWide.map(({ work }) => work.title),
    ).toEqual(['Related W3', 'Related W2']);
    expect(
      additionsSchema.parse({ ...base, gaps, paperWide: [] }).gaps,
    ).toMatchObject([
      {
        claimSpan: 'Prior work has been shown to improve benchmarks.',
        location: { file: 'main.tex', line: 5, column: 1 },
        suggestions: [{ rank: 1 }, { rank: 2 }],
      },
    ]);
  });
});
