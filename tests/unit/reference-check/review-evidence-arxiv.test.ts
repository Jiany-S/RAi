import { expect, it } from 'vitest';
import { createArxivResolver } from '../../../src/connectors/arxiv/index.js';
import type { ArxivRecord } from '../../../src/connectors/arxiv/index.js';
import type { ReferenceResolver } from '../../../src/connectors/resolver.js';
import {
  assessSourceEvidence,
  candidateFromRecord,
  prepareSourceEvidence,
  sourceCandidateKey,
  workIdentifiers,
} from '../../../src/references/audit/evidence.js';
import type { EvidencePreparationDependencies } from '../../../src/references/audit/evidence.js';
import { formatCitation } from '../../../src/references/audit/format.js';
import {
  draftRevision,
  fingerprint,
} from '../../../src/references/audit/scan.js';
import type { Draft, Gap } from '../../../src/references/audit/scan.js';

const claim = 'Earlier work introduced attention.';
const base = '1706.03762';
function source(version = 'v7'): Draft {
  return {
    sources: {
      'main.tex':
        '\\documentclass{article}\n\\begin{document}\n' +
        claim +
        '\n\\bibliography{refs}\n\\end{document}',
      'refs.bib':
        '@misc{prior,title={Attention Is All You Need},author={Ashish Vaswani},year={2017},eprint={' +
        base +
        version +
        '},archivePrefix={arXiv}}',
    },
  };
}
function gap(draft: Draft): Gap {
  const start = draft.sources['main.tex']!.indexOf(claim);
  return {
    id: fingerprint(['arxiv-version', draftRevision(draft)]),
    revision: draftRevision(draft),
    file: 'main.tex',
    start,
    end: start + claim.length,
    line: 3,
    column: 1,
    claim,
    kind: 'uncited-claim',
    reason: 'Prior work',
    ambiguous: false,
    citationKeys: [],
    contextHash: fingerprint(claim),
  };
}
function record(version: number | null = 7): ArxivRecord {
  const sourceUrl =
    'https://arxiv.org/abs/' + base + (version === null ? '' : 'v' + version);
  return {
    title: 'Attention Is All You Need',
    authors: ['Ashish Vaswani'],
    year: 2017,
    venue: null,
    type: 'preprint',
    doi: null,
    arxivId: base,
    source: 'arxiv',
    sourceUrl,
    retrievedAt: '2026-11-28T00:00:00Z',
    abstract: claim,
    publishedAt: '2017-06-12T00:00:00Z',
    updatedAt: '2023-08-02T00:00:00Z',
    journalRef: null,
    primaryCategory: 'cs.CL',
    version,
    versions:
      version === null
        ? []
        : [{ version, updatedAt: '2023-08-02T00:00:00Z', sourceUrl }],
    versionHistoryComplete: false,
  };
}
function resolver(r: ArxivRecord): ReferenceResolver {
  return {
    async lookupById() {
      return { status: 'found', records: [r] };
    },
    async lookupByEntry() {
      return { status: 'found', records: [r] };
    },
  };
}
const cache = {
  async read() {
    return undefined;
  },
  async write() {},
};
async function prepare(
  draft: Draft,
  resolvers: EvidencePreparationDependencies['resolution']['resolvers'],
  passages?: EvidencePreparationDependencies['passages'],
) {
  return prepareSourceEvidence(
    draft,
    gap(draft),
    { resolution: { resolvers, cache }, ...(passages ? { passages } : {}) },
    new AbortController().signal,
  );
}

it('accepts a versioned BibTeX entry against the actual arXiv resolver record shape', async () => {
  const feed =
    '<feed xmlns="http://www.w3.org/2005/Atom" xmlns:arxiv="http://arxiv.org/schemas/atom" xmlns:o="http://a9.com/-/spec/opensearch/1.1/"><o:totalResults>1</o:totalResults><entry><id>http://arxiv.org/abs/1706.03762v7</id><title>Attention Is All You Need</title><summary>' +
    claim +
    '</summary><published>2017-06-12T00:00:00Z</published><updated>2023-08-02T00:00:00Z</updated><author><name>Ashish Vaswani</name></author></entry></feed>';
  const arxiv = createArxivResolver({ fetch: async () => new Response(feed) });
  const result = await prepare(source(), { arxiv });
  expect(result.candidates[0]).toMatchObject({
    identity: 'verified',
    scope: 'abstract-only',
    support: 'not-assessed',
    inspectedWork: 'arxiv:' + base + 'v7',
    record: { arxivId: base, version: 7 },
  });
  expect(workIdentifiers(record())).toEqual([
    'arxiv:' + base,
    'arxiv:' + base + 'v7',
  ]);
});

it.each([8, null])(
  'refuses an explicitly requested v7 when the observed version is %s',
  async (version) => {
    const result = await prepare(source(), {
      arxiv: resolver(record(version)),
    });
    expect(result.candidates[0]!.identity).not.toBe('verified');
    expect(result.candidates[0]!.scope).toBe('none');
  },
);

it('identifies an unversioned entry and exposes the exact observed version', async () => {
  const result = await prepare(source(''), { arxiv: resolver(record()) });
  expect(result.candidates[0]).toMatchObject({
    identity: 'verified',
    inspectedWork: 'arxiv:' + base + 'v7',
  });
});

it('binds a selected v7 passage across consistent providers and prefers it over an arbitrary abstract', async () => {
  const known = { ...record(), abstract: null };
  const result = await prepare(
    source(''),
    { openalex: resolver(record(null)), arxiv: resolver(known) },
    [{ work: 'arxiv:' + base + 'v7', locator: 'Page 2', text: claim }],
  );
  expect(result.candidates[0]).toMatchObject({
    identity: 'verified',
    scope: 'full-text-passage',
    inspectedWork: 'arxiv:' + base + 'v7',
    record: { version: 7 },
  });
  const same = await prepare(source(), {
    openalex: resolver(record()),
    arxiv: resolver(record()),
  });
  expect(same.candidates[0]!.identity).toBe('verified');
  const abstract = await prepare(source(''), {
    openalex: resolver(record(null)),
    arxiv: resolver(record()),
  });
  expect(abstract.candidates[0]).toMatchObject({
    identity: 'verified',
    scope: 'abstract-only',
    inspectedWork: 'arxiv:' + base + 'v7',
  });
  const conflict = await prepare(source(), {
    openalex: resolver(record(8)),
    arxiv: resolver(record()),
  });
  expect(conflict.candidates[0]!.identity).toBe('ambiguous');
});

it('preserves explicit versions in discovery candidates and deduplicates by version before a shared DOI', async () => {
  const first = candidateFromRecord({ ...record(7), doi: '10.1234/same' });
  const second = candidateFromRecord({ ...record(8), doi: '10.1234/same' });
  expect(first.reference.arxivId).toBe(base + 'v7');
  expect(sourceCandidateKey(first)).not.toBe(sourceCandidateKey(second));
  const requested: string[] = [];
  const arxiv: ReferenceResolver = {
    async lookupById(input) {
      requested.push(input.arxivId ?? input.doi!);
      return {
        status: 'found',
        records: [
          {
            ...record(input.arxivId?.endsWith('v7') ? 7 : 8),
            doi: '10.1234/same',
          },
        ],
      };
    },
    async lookupByEntry() {
      return { status: 'not-found' };
    },
  };
  const empty: Draft = { root: 'main.tex', sources: { 'main.tex': claim } };
  const result = await prepareSourceEvidence(
    empty,
    { ...gap(empty), line: 1 },
    { selected: [first, second], resolution: { resolvers: { arxiv }, cache } },
    new AbortController().signal,
  );
  expect(result.candidates).toHaveLength(2);
  expect(result.candidates.every((item) => item.identity === 'verified')).toBe(
    true,
  );
  expect(requested).toEqual([base + 'v7', base + 'v8']);
});

it('does not silently reuse an existing v8 bibliography entry for a v7 evidence proposal', async () => {
  const draft = source('v8');
  const requested = gap(draft);
  const result = await prepareSourceEvidence(
    draft,
    requested,
    {
      selected: [candidateFromRecord(record())],
      resolution: { resolvers: { arxiv: resolver(record()) }, cache },
    },
    new AbortController().signal,
  );
  const evidence = result.candidates.find(
    (item) => item.identity === 'verified',
  )!;
  const quote = { start: 0, end: claim.length, text: claim };
  const assessed = assessSourceEvidence(draft, requested, evidence, {
    label: 'supported',
    explanation: 'Exact fixture quote',
    sentenceQuotes: [quote],
    abstractQuotes: [quote],
  });
  if (assessed.status !== 'assessed')
    throw new Error('Expected assessed proposal');
  expect(
    formatCitation(draft, requested, assessed.evidence, {
      id: 'fixture',
      citationCommand: 'cite',
      punctuation: 'before',
      required: [],
    }),
  ).toEqual({
    status: 'review-needed',
    reason: 'conflicting-bibliography-record',
  });
});

it('renders canonical arXiv eprints, distinguishes exact versions and reuses an existing entry', async () => {
  const newKeys = new Set<string>();
  for (const { version, existing } of [
    { version: 7, existing: false },
    { version: 8, existing: false },
    { version: null, existing: false },
    { version: 7, existing: true },
  ]) {
    const draft = source('');
    if (!existing) draft.sources = { ...draft.sources, 'refs.bib': '' };
    const requested = gap(draft);
    const resolved =
      version === null
        ? { ...record(null), arxivId: 'https://arxiv.org/pdf/' + base + '.pdf' }
        : record(version);
    const result = await prepareSourceEvidence(
      draft,
      requested,
      {
        selected: [candidateFromRecord(resolved)],
        resolution: { resolvers: { arxiv: resolver(resolved) }, cache },
      },
      new AbortController().signal,
    );
    const evidence = result.candidates.find(
      (item) => item.identity === 'verified',
    )!;
    const quote = { start: 0, end: claim.length, text: claim };
    const assessed = assessSourceEvidence(draft, requested, evidence, {
      label: 'supported',
      explanation: 'Exact fixture quote',
      sentenceQuotes: [quote],
      abstractQuotes: [quote],
    });
    if (assessed.status !== 'assessed')
      throw new Error('Expected assessed proposal');
    const preview = formatCitation(draft, requested, assessed.evidence, {
      id: 'fixture',
      citationCommand: 'cite',
      punctuation: 'before',
      required: [],
    });
    if (preview.status !== 'proposed') throw new Error(preview.reason);
    if (existing) {
      expect(preview.key).toBe('prior');
      expect(preview.edits.map((edit) => edit.file)).toEqual(['main.tex']);
    } else {
      newKeys.add(preview.key);
      expect(
        preview.edits.find((edit) => edit.file === 'refs.bib')!.after,
      ).toContain(
        'eprint = {' + base + (version === null ? '' : 'v' + version) + '}',
      );
    }
  }
  expect(newKeys.size).toBe(3);
});
