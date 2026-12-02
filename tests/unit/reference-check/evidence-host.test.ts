import { describe, expect, it } from 'vitest';
import type {
  ReferenceResolver,
  ResolvedRecord,
} from '../../../src/connectors/resolver.js';
import type { EvidencePreparationDependencies } from '../../../src/references/audit/evidence.js';
import {
  assessSourceEvidence,
  prepareSourceEvidence,
} from '../../../src/references/audit/evidence.js';
import {
  draftRevision,
  fingerprint,
} from '../../../src/references/audit/scan.js';
import type { Draft, Gap } from '../../../src/references/audit/scan.js';

const claim = 'Prior experiments found lower latency.';
const draft: Draft = {
  sources: {
    'main.tex':
      '\\documentclass{article}\n\\begin{document}\n' +
      claim +
      '\n\\bibliography{refs}\n\\end{document}',
    'refs.bib': '',
  },
};
const start = draft.sources['main.tex']!.indexOf(claim);
const gap: Gap = {
  id: fingerprint('host-evidence-fixture'),
  revision: draftRevision(draft),
  file: 'main.tex',
  line: 3,
  column: 1,
  start,
  end: start + claim.length,
  claim,
  kind: 'uncited-claim',
  reason: 'Borrowed result.',
  ambiguous: false,
  citationKeys: [],
  contextHash: fingerprint(claim),
};
const record: ResolvedRecord = {
  title: 'Prior experiments on latency',
  authors: ['Alice Reed'],
  year: 2020,
  venue: 'Example Journal',
  type: 'journal-article',
  doi: '10.1234/latency',
  arxivId: null,
  source: 'fixture',
  sourceUrl: 'https://example.org/latency',
  retrievedAt: '2026-11-28T00:00:00Z',
  abstract:
    'Prior experiments found lower latency. This finding was limited to one dataset.',
};
const reference = (r: ResolvedRecord) => ({
  title: r.title,
  authors: r.authors,
  year: r.year!,
  doi: r.doi!,
});
const signal = () => new AbortController().signal;
const quote = (text: string) => ({ start: 0, end: text.length, text });
function dependencies(
  records: ResolvedRecord[] = [record],
): EvidencePreparationDependencies {
  const resolver: ReferenceResolver = {
    async lookupById({ doi }) {
      const found = records.find((r) => r.doi === doi);
      return found
        ? { status: 'found', records: [found] }
        : { status: 'not-found' };
    },
    async lookupByEntry() {
      return { status: 'not-found' };
    },
  };
  return {
    selected: [{ reference: reference(record) }],
    resolution: {
      resolvers: { crossref: resolver },
      cache: {
        async read() {
          return undefined;
        },
        async write() {},
      },
    },
  };
}

describe('host-driven evidence', () => {
  it('returns inspectable evidence without a model dependency or a semantic verdict', async () => {
    const result = await prepareSourceEvidence(
      draft,
      gap,
      dependencies(),
      signal(),
    );
    expect(result.candidates).toHaveLength(1);
    expect(result.candidates[0]).toMatchObject({
      identity: 'verified',
      support: 'not-assessed',
      scope: 'abstract-only',
      inspectedText: record.abstract,
      passage: { text: record.abstract, locator: 'Abstract' },
      limitations: ['full-text-unavailable'],
    });
    const evidence = result.candidates[0]!;
    const judged = assessSourceEvidence(draft, gap, evidence, {
      label: 'supported',
      explanation:
        'The supplied abstract states this result with a qualification.',
      sentenceQuotes: [quote(claim)],
      abstractQuotes: [quote(claim)],
    });
    expect(judged.status).toBe('assessed');
    if (judged.status === 'assessed') {
      expect(judged.evidence.support).toBe('supported');
      expect(judged.evidence.passage?.text).toBe(claim);
      expect(judged.evidence.inspectedText).toBe(record.abstract);
    }
    expect(evidence.support).toBe('not-assessed');
  });

  it('rejects fabricated quotes, injected approval fields, and stale drafts', async () => {
    const evidence = (
      await prepareSourceEvidence(draft, gap, dependencies(), signal())
    ).candidates[0]!;
    const answer = {
      label: 'supported',
      explanation: 'Synthetic proposal.',
      sentenceQuotes: [quote(claim)],
      abstractQuotes: [quote('invented evidence')],
    };
    expect(assessSourceEvidence(draft, gap, evidence, answer)).toEqual({
      status: 'review-needed',
      reason: 'invalid-evidence-assessment',
    });
    expect(
      assessSourceEvidence(draft, gap, evidence, {
        ...answer,
        abstractQuotes: [quote(claim)],
        approved: true,
      }).status,
    ).toBe('review-needed');
    const changed = {
      sources: {
        ...draft.sources,
        'main.tex': draft.sources['main.tex'] + '\nChanged.',
      },
    };
    expect(assessSourceEvidence(changed, gap, evidence, answer)).toEqual({
      status: 'review-needed',
      reason: 'stale-evidence',
    });
  });

  it('keeps unavailable text separate from contradictory evidence', async () => {
    const noText = { ...record, abstract: null };
    const evidence = (
      await prepareSourceEvidence(draft, gap, dependencies([noText]), signal())
    ).candidates[0]!;
    expect(evidence).toMatchObject({
      identity: 'verified',
      scope: 'none',
      support: 'not-assessed',
    });
    expect(
      assessSourceEvidence(draft, gap, evidence, { label: 'unsupported' }),
    ).toEqual({ status: 'review-needed', reason: 'evidence-not-inspected' });
  });

  it('reserves external discovery even when at least five internal candidates exist', async () => {
    const refs = Array.from({ length: 6 }, (_, i) => ({
      ...record,
      title: 'Prior experiments latency ' + i,
      doi: '10.1234/internal' + i,
    }));
    const crowded: Draft = {
      sources: {
        ...draft.sources,
        'refs.bib': refs
          .map(
            (r, i) =>
              '@article{r' +
              i +
              ', title={' +
              r.title +
              '}, author={Alice Reed}, year={2020}, doi={' +
              r.doi +
              '}}',
          )
          .join('\n'),
      },
    };
    const current = { ...gap, revision: draftRevision(crowded) };
    const deps = dependencies([...refs, record]);
    let searches = 0;
    const result = await prepareSourceEvidence(
      crowded,
      current,
      {
        ...deps,
        selected: [],
        discover: async () => {
          searches++;
          return [{ reference: reference(record) }];
        },
      },
      signal(),
      'latency experiment',
    );
    expect(searches).toBe(1);
    expect(result.candidates.some((c) => c.record?.doi === record.doi)).toBe(
      true,
    );
    expect(result.candidates.length).toBeLessThanOrEqual(5);
  });
});
