import { expect, it } from 'vitest';
import type {
  ReferenceResolver,
  ResolvedRecord,
} from '../../../src/connectors/resolver.js';
import {
  assessSourceEvidence,
  prepareSourceEvidence,
} from '../../../src/references/audit/evidence.js';
import type { EvidencePreparationDependencies } from '../../../src/references/audit/evidence.js';
import {
  draftRevision,
  fingerprint,
} from '../../../src/references/audit/scan.js';
import type { Draft, Gap } from '../../../src/references/audit/scan.js';

const claim = 'Prior experiments found lower latency.';
const draft: Draft = { root: 'main.tex', sources: { 'main.tex': claim } };
const gap: Gap = {
  id: fingerprint('review'),
  revision: draftRevision(draft),
  file: 'main.tex',
  line: 1,
  column: 1,
  start: 0,
  end: claim.length,
  claim,
  kind: 'uncited-claim',
  reason: 'Prior work',
  ambiguous: false,
  citationKeys: [],
  contextHash: fingerprint(claim),
};
const record: ResolvedRecord = {
  title: 'Prior experiments latency',
  authors: ['Alice Reed'],
  year: 2020,
  venue: 'Example Journal',
  type: 'journal-article',
  doi: '10.1234/latency',
  arxivId: null,
  source: 'fixture',
  sourceUrl: 'https://example.org/latency',
  retrievedAt: '2026-11-28T00:00:00Z',
  abstract: claim,
};
const reference = (r: ResolvedRecord) => ({
  title: r.title,
  authors: r.authors,
  year: r.year!,
  doi: r.doi!,
});
function deps(
  records: ResolvedRecord[] = [record],
): EvidencePreparationDependencies {
  const resolver: ReferenceResolver = {
    async lookupById({ doi }) {
      const r = records.find((x) => x.doi === doi);
      return r ? { status: 'found', records: [r] } : { status: 'not-found' };
    },
    async lookupByEntry() {
      return { status: 'not-found' };
    },
  };
  return {
    selected: records.map((r) => ({ reference: reference(r) })),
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
const signal = () => new AbortController().signal;

it('distinguishes configured discovery with no requested query from disabled discovery', async () => {
  let searches = 0;
  const result = await prepareSourceEvidence(
    draft,
    gap,
    {
      ...deps(),
      discover: async () => {
        searches++;
        return [];
      },
    },
    signal(),
  );
  expect(searches).toBe(0);
  expect(result.limitations).toContain('scholarly-search-not-requested');
  expect(result.limitations).not.toContain('scholarly-search-not-enabled');
  expect(result.candidates[0]!.support).toBe('not-assessed');
});

it('binds a prepared evidence ID to the inspected text and locator', async () => {
  const first = await prepareSourceEvidence(
    draft,
    gap,
    {
      ...deps(),
      passages: [
        { work: 'doi:10.1234/latency', locator: 'Page 1', text: claim },
      ],
    },
    signal(),
  );
  const second = await prepareSourceEvidence(
    draft,
    gap,
    {
      ...deps(),
      passages: [
        {
          work: 'doi:10.1234/latency',
          locator: 'Page 2',
          text: claim + ' Only in one restricted setting.',
        },
      ],
    },
    signal(),
  );
  expect(first.candidates[0]!.id).not.toBe(second.candidates[0]!.id);
  const repeated = await prepareSourceEvidence(
    draft,
    gap,
    {
      ...deps(),
      passages: [
        { work: 'doi:10.1234/latency', locator: 'Page 1', text: claim },
      ],
    },
    signal(),
  );
  expect(repeated.candidates[0]!.id).toBe(first.candidates[0]!.id);
});

it('keeps a local original-attribution link reachable in host mode', async () => {
  const original = {
    ...record,
    doi: '10.1234/original',
    title: 'Original latency experiment',
  };
  const dependency = deps([record, original]);
  dependency.selected = [{ reference: reference(record) }];
  const result = await prepareSourceEvidence(
    draft,
    { ...gap, kind: 'original-attribution' },
    {
      ...dependency,
      passages: [
        {
          work: 'doi:10.1234/latency',
          locator: 'Page 1',
          text: claim + ' [4]',
          role: 'secondary-report',
          references: [
            {
              marker: '[4]',
              offset: claim.length + 1,
              target: reference(original),
            },
          ],
        },
        {
          work: 'doi:10.1234/original',
          locator: 'Page 4',
          text: claim,
          role: 'original-result',
        },
      ],
    },
    signal(),
  );
  expect(result.candidates).toHaveLength(1);
  expect(result.candidates[0]).toMatchObject({
    support: 'not-assessed',
    role: 'secondary-report',
    limitations: ['original-source-unverified'],
    mappedReferences: [
      {
        relation: 'mapped-reference',
        marker: '[4]',
        offset: claim.length + 1,
        target: reference(original),
      },
    ],
  });
});

it('reuses unspent discovery reservations when discovery returns no candidates', async () => {
  const records = Array.from({ length: 5 }, (_, i) => ({
    ...record,
    doi: '10.1234/paper' + i,
    title: 'Prior experiments latency ' + i,
  }));
  const searched: string[] = [];
  const result = await prepareSourceEvidence(
    draft,
    gap,
    {
      ...deps(records),
      discover: async (terms) => {
        searched.push(terms);
        return [];
      },
    },
    signal(),
    ' latency ',
  );
  expect(result.candidates).toHaveLength(5);
  expect(searched).toEqual(['latency']);
});

it('does not reserve unavailable discovery slots for overlong terms', async () => {
  const records = Array.from({ length: 5 }, (_, i) => ({
    ...record,
    doi: '10.1234/paper' + i,
    title: 'Prior experiments latency ' + i,
  }));
  const result = await prepareSourceEvidence(
    draft,
    gap,
    { ...deps(records), discover: async () => [] },
    signal(),
    'x'.repeat(241),
  );
  expect(result.candidates).toHaveLength(5);
});

it('excludes invalid reference offsets, bounds mappings and changes the artifact ID when valid mappings change', async () => {
  const target = reference(record);
  const text = claim + ' [4]';
  const passage = {
    work: 'doi:10.1234/latency',
    locator: 'Page 1',
    text,
    references: [
      { marker: '[4]', offset: claim.length + 1, target },
      { marker: '[4]', offset: -1, target },
      { marker: '[4]', offset: 0, target },
      { marker: '[9]', offset: claim.length + 1, target },
    ],
  };
  const result = await prepareSourceEvidence(
    draft,
    gap,
    { ...deps(), passages: [passage] },
    signal(),
  );
  expect(result.candidates[0]!.mappedReferences).toEqual([
    {
      relation: 'mapped-reference',
      marker: '[4]',
      offset: claim.length + 1,
      target,
    },
  ]);
  expect(result.limitations).toContain('invalid-reference-mapping');
  const changed = await prepareSourceEvidence(
    draft,
    gap,
    {
      ...deps(),
      passages: [
        {
          ...passage,
          references: [
            {
              marker: '[4]',
              offset: claim.length + 1,
              target: { ...target, doi: '10.1234/other' },
            },
          ],
        },
      ],
    },
    signal(),
  );
  expect(changed.candidates[0]!.id).not.toBe(result.candidates[0]!.id);
  const many = Array.from({ length: 21 }, (_, i) => ({
    marker: '[' + i + ']',
    offset: 0,
    target,
  }));
  let mappedText = '';
  for (const edge of many) {
    edge.offset = mappedText.length;
    mappedText += edge.marker + ' ';
  }
  const bounded = await prepareSourceEvidence(
    draft,
    gap,
    {
      ...deps(),
      passages: [{ ...passage, text: mappedText, references: many }],
    },
    signal(),
  );
  expect(bounded.candidates[0]!.mappedReferences).toHaveLength(20);
  expect(bounded.limitations).toContain('reference-mapping-limit');
  const largeTargets = many
    .slice(0, 4)
    .map((edge) => ({ ...edge, target: { title: 'T'.repeat(4096) } }));
  const byteBound = await prepareSourceEvidence(
    draft,
    gap,
    {
      ...deps(),
      passages: [{ ...passage, text: mappedText, references: largeTargets }],
    },
    signal(),
  );
  expect(
    Buffer.byteLength(
      JSON.stringify(byteBound.candidates[0]!.mappedReferences),
      'utf8',
    ),
  ).toBeLessThanOrEqual(12000);
  expect(byteBound.limitations).toContain('reference-mapping-limit');
});

it('binds versioned works exactly and keeps a different-version passage out of inspected evidence', async () => {
  const versions = ['2301.00001v1', '2301.00001v2'];
  async function prepare(version: string, passageVersion = version) {
    const r = { ...record, doi: null, arxivId: version };
    const resolver: ReferenceResolver = {
      async lookupById() {
        return { status: 'found', records: [r] };
      },
      async lookupByEntry() {
        return { status: 'not-found' };
      },
    };
    return (
      await prepareSourceEvidence(
        draft,
        gap,
        {
          selected: [
            {
              reference: {
                title: r.title,
                authors: r.authors,
                year: r.year!,
                arxivId: version,
              },
            },
          ],
          resolution: {
            resolvers: { arxiv: resolver },
            cache: {
              async read() {
                return undefined;
              },
              async write() {},
            },
          },
          passages: [
            { work: 'arxiv:' + passageVersion, locator: 'Page 2', text: claim },
          ],
        },
        signal(),
      )
    ).candidates[0]!;
  }
  const first = await prepare(versions[0]!);
  const second = await prepare(versions[1]!);
  expect(first.id).not.toBe(second.id);
  expect(first).toMatchObject({
    scope: 'full-text-passage',
    inspectedWork: 'arxiv:2301.00001v1',
  });
  const mismatched = await prepare(versions[0]!, versions[1]!);
  expect(mismatched).toMatchObject({
    scope: 'abstract-only',
    inspectedWork: 'arxiv:2301.00001v1',
  });
});

it('keeps prepared and assessed evidence independent of caller-owned mutable objects', async () => {
  const dependency = deps();
  const inputPassage = {
    work: 'doi:10.1234/latency',
    locator: 'Page 1',
    text: claim,
    references: [{ marker: 'Prior', offset: 0, target: reference(record) }],
  };
  const prepared = (
    await prepareSourceEvidence(
      draft,
      gap,
      { ...dependency, passages: [inputPassage] },
      signal(),
    )
  ).candidates[0]!;
  dependency.selected![0]!.reference.title = 'Mutated selected title';
  inputPassage.references[0]!.target.title = 'Mutated reference title';
  expect(prepared.original.reference.title).toBe(record.title);
  expect(prepared.mappedReferences![0]!.target.title).toBe(record.title);
  const tampered = structuredClone(prepared);
  tampered.inspectedText += ' An added qualification.';
  expect(
    assessSourceEvidence(draft, gap, tampered, {
      label: 'supported',
      explanation: 'Replayed proposal',
      sentenceQuotes: [{ start: 0, end: claim.length, text: claim }],
      abstractQuotes: [{ start: 0, end: claim.length, text: claim }],
    }),
  ).toEqual({ status: 'review-needed', reason: 'invalid-prepared-evidence' });
  const judged = assessSourceEvidence(draft, gap, prepared, {
    label: 'supported',
    explanation: 'Host proposal',
    sentenceQuotes: [{ start: 0, end: claim.length, text: claim }],
    abstractQuotes: [{ start: 0, end: claim.length, text: claim }],
  });
  expect(judged.status).toBe('assessed');
  if (judged.status !== 'assessed') throw new Error('Expected assessment');
  judged.evidence.original.reference.title = 'Mutated returned assessment';
  judged.evidence.mappedReferences![0]!.target.title = 'Changed mapped target';
  expect(prepared.original.reference.title).toBe(record.title);
  expect(prepared.mappedReferences![0]!.target.title).toBe(record.title);
});

it('marks uninspected remaining candidates partial after the retrieval budget is spent', async () => {
  const records = Array.from({ length: 6 }, (_, i) => ({
    ...record,
    doi: '10.1234/paper' + i,
    title: 'Prior experiments latency ' + i,
  }));
  const result = await prepareSourceEvidence(
    draft,
    gap,
    { ...deps(records), discover: async () => [] },
    signal(),
    ' latency ',
  );
  expect(result.candidates).toHaveLength(5);
  expect(result.status).toBe('partial');
  expect(result.limitations).toContain('candidate-limit');
});
