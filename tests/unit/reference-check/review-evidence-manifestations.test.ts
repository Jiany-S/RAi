import { expect, it } from 'vitest';
import type { ArxivRecord } from '../../../src/connectors/arxiv/index.js';
import type {
  ReferenceResolver,
  ResolvedRecord,
} from '../../../src/connectors/resolver.js';
import { prepareSourceEvidence } from '../../../src/references/audit/evidence.js';
import {
  draftRevision,
  fingerprint,
} from '../../../src/references/audit/scan.js';
import type { Draft, Gap } from '../../../src/references/audit/scan.js';

const claim = 'Prior experiments reduced latency.';
const draft: Draft = { sources: { 'main.tex': claim } };
const gap: Gap = {
  id: fingerprint('manifestations'),
  revision: draftRevision(draft),
  file: 'main.tex',
  line: 1,
  column: 1,
  start: 0,
  end: claim.length,
  claim,
  kind: 'uncited-claim',
  reason: 'Borrowed result',
  ambiguous: false,
  citationKeys: [],
  contextHash: fingerprint(claim),
};
const publication: ResolvedRecord = {
  title: 'Latency experiments',
  authors: ['Alice Reed'],
  year: 2020,
  venue: null,
  type: 'proceedings-article',
  doi: '10.1234/latency',
  arxivId: null,
  source: 'crossref',
  sourceUrl: 'https://doi.org/10.1234/latency',
  retrievedAt: '2026-11-29T00:00:00Z',
  abstract: 'The publication reports reduced latency.',
};
const preprint: ArxivRecord = {
  ...publication,
  year: 2019,
  type: 'preprint',
  doi: null,
  arxivId: '1901.00001',
  version: 1,
  source: 'arxiv',
  sourceUrl: 'https://arxiv.org/abs/1901.00001v1',
  abstract: 'The first preprint reports reduced latency.',
  publishedAt: '2019-01-01T00:00:00Z',
  updatedAt: '2019-01-01T00:00:00Z',
  journalRef: null,
  primaryCategory: 'cs.LG',
  versions: [],
  versionHistoryComplete: false,
};
function resolver(
  record: ResolvedRecord,
  kind: 'doi' | 'arxivId',
): ReferenceResolver {
  return {
    async lookupById(input) {
      return input[kind]
        ? { status: 'found', records: [record] }
        : { status: 'unreachable', reason: 'unsupported-id' };
    },
    async lookupByEntry() {
      return { status: 'found', records: [record] };
    },
  };
}
function prepare(
  kind: 'preprint' | 'publication',
  other?: ResolvedRecord,
  omitExact = false,
) {
  const pinned = kind === 'preprint';
  const selected = pinned
    ? {
        title: preprint.title,
        authors: preprint.authors,
        year: 2019,
        arxivId: '1901.00001v1',
      }
    : {
        title: publication.title,
        authors: publication.authors,
        year: 2020,
        doi: publication.doi!,
      };
  const absent: ReferenceResolver = {
    async lookupById() {
      return { status: 'not-found' };
    },
    async lookupByEntry() {
      return { status: 'not-found' };
    },
  };
  return prepareSourceEvidence(
    draft,
    gap,
    {
      selected: [{ reference: selected }],
      resolution: {
        resolvers: pinned
          ? {
              arxiv: omitExact ? absent : resolver(preprint, 'arxivId'),
              crossref: resolver(other ?? publication, 'doi'),
            }
          : {
              crossref: omitExact ? absent : resolver(publication, 'doi'),
              arxiv: resolver(other ?? preprint, 'arxivId'),
            },
        cache: {
          async read() {
            return undefined;
          },
          async write() {},
        },
      },
    },
    new AbortController().signal,
  );
}

it.each(['preprint', 'publication'] as const)(
  'keeps exact %s evidence when title search returns an unlinked other manifestation',
  async (kind) => {
    const result = await prepare(kind);
    expect(result.candidates[0]).toMatchObject({
      identity: 'verified',
      scope: 'abstract-only',
      support: 'not-assessed',
      inspectedText:
        kind === 'preprint' ? preprint.abstract : publication.abstract,
      inspectedWork:
        kind === 'preprint' ? 'arxiv:1901.00001v1' : 'doi:10.1234/latency',
    });
    expect(result.candidates[0]!.limitations).toContain(
      'unlinked-metadata-alternative',
    );
  },
);

it('still blocks contradictory metadata carrying the requested DOI', async () => {
  const result = await prepare('publication', {
    ...publication,
    source: 'arxiv',
    year: 2019,
  });
  expect(result.candidates[0]).toMatchObject({
    identity: 'ambiguous',
    scope: 'none',
    limitations: ['conflicting-metadata'],
  });
  expect(result.candidates[0]!.inspectedText).toBeUndefined();
});

it('still blocks a contradictory explicit arXiv version', async () => {
  const result = await prepare('preprint', {
    ...preprint,
    arxivId: '1901.00001v2',
    version: 2,
  } as ArxivRecord);
  expect(result.candidates[0]).toMatchObject({
    identity: 'ambiguous',
    scope: 'none',
    limitations: ['conflicting-metadata'],
  });
});

it('does not promote unlinked title-search text when exact identifier evidence is unavailable', async () => {
  const result = await prepare('preprint', undefined, true);
  expect(result.candidates[0]!.identity).not.toBe('verified');
  expect(result.candidates[0]!.scope).toBe('none');
  expect(result.candidates[0]!.inspectedText).toBeUndefined();
});
