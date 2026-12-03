import { expect, it } from 'vitest';
import type { ResolvedRecord } from '../../../src/connectors/resolver.js';
import type { SourceEvidence } from '../../../src/references/audit/evidence.js';
import {
  fairmetaSmokeTemplate,
  formatCitation,
} from '../../../src/references/audit/format.js';
import { draftRevision } from '../../../src/references/audit/scan.js';
import type { Gap } from '../../../src/references/audit/scan.js';

const claim = 'A synthetic experiment reported lower latency';
const doi = '10.1234/fixture';
const journal: ResolvedRecord = {
  title: 'Synthetic experiments',
  authors: ['Lee, Sam'],
  year: 2025,
  venue: 'Fixture Journal',
  type: 'journal-article',
  doi,
  arxivId: null,
  source: 'fixture',
  sourceUrl: 'https://example.invalid/fixture',
  retrievedAt: '2026-11-28T00:00:00Z',
};
const preprint = {
  ...journal,
  arxivId: '2501.12345',
  version: 2,
  type: 'preprint',
  venue: null,
};
function fixture({
  bibliography = '',
  prose = claim + '.',
  style = 'assets/plainnat',
  source = journal,
}: {
  bibliography?: string;
  prose?: string;
  style?: string;
  source?: ResolvedRecord;
} = {}) {
  const draft = {
    root: 'paper.tex',
    sources: {
      'paper.tex': [
        '\\documentclass[]{fairmeta}',
        '\\begin{document}',
        prose,
        '',
        '\\bibliographystyle{' + style + '}',
        '\\bibliography{references}',
        '\\end{document}',
      ].join('\n'),
      'references.bib': bibliography,
    },
  };
  const revision = draftRevision(draft);
  const start = draft.sources['paper.tex'].indexOf(claim);
  const gap: Gap = {
    id: 'fixture-claim',
    revision,
    file: 'paper.tex',
    start,
    end: start + claim.length,
    line: 3,
    column: 1,
    claim,
    kind: 'uncited-claim',
    reason: 'Fixture',
    ambiguous: false,
    citationKeys: [],
    contextHash: 'fixture',
  };
  const evidence: SourceEvidence = {
    id: 'ab'.repeat(32),
    revision,
    claimId: gap.id,
    identity: 'verified',
    relevance: 'candidate',
    passage: { text: claim, start: 0, end: claim.length, locator: 'Abstract' },
    scope: 'abstract-only',
    support: 'supported',
    record: source,
    original: { reference: { doi } },
    chain: [],
    limitations: [],
  };
  return { draft, gap, evidence };
}

it('adds a parenthetical citation before punctuation and a linked bibliography entry', () => {
  const conference = {
    ...journal,
    doi: doi.toUpperCase(),
    type: 'proceedings-article',
    venue: 'Fixture Proceedings',
  };
  const { draft, gap, evidence } = fixture({ source: conference });
  const preview = formatCitation(draft, gap, evidence, fairmetaSmokeTemplate);
  if (preview.status !== 'proposed') throw new Error(preview.reason);
  expect(preview.key).toBe('rai-' + evidence.id.slice(0, 12));
  const [citation, bibliography] = preview.edits;
  expect(citation).toMatchObject({
    file: 'paper.tex',
    start: gap.end,
    after: ' \\citep{' + preview.key + '}',
  });
  expect(draft.sources['paper.tex'][citation!.start]).toBe('.');
  expect(bibliography).toMatchObject({ file: 'references.bib', before: '' });
  expect(bibliography!.after).toContain('@inproceedings{' + preview.key);
  expect(bibliography!.after).toContain('booktitle = {Fixture Proceedings}');
  expect(bibliography!.after).toContain('doi = {' + conference.doi + '}');
});

it('preserves a correctly linked existing key without changing its entry or narrative citation', () => {
  const { draft, gap, evidence } = fixture({
    prose: '\\citet{kept} reported an earlier result.\n\n' + claim + '.',
    bibliography:
      '@article{kept,title={Synthetic experiments},author={Lee, Sam},year={2025},journal={Fixture Journal},doi={' +
      doi +
      '}}',
  });
  const preview = formatCitation(draft, gap, evidence, fairmetaSmokeTemplate);
  expect(preview).toMatchObject({
    status: 'proposed',
    key: 'kept',
    edits: [{ file: 'paper.tex', start: gap.end, after: ' \\citep{kept}' }],
  });
  expect(draft.sources['paper.tex']).toContain('\\citet{kept}');
});

it.each([
  { ...journal, title: '' },
  { ...journal, authors: [] },
  { ...journal, authors: [' '] },
  { ...journal, year: null },
  { ...journal, venue: null },
  { ...journal, type: 'proceedings-article', venue: ' ' },
])('leaves missing required metadata for review ($type)', (source) => {
  const { draft, gap, evidence } = fixture({ source });
  expect(formatCitation(draft, gap, evidence, fairmetaSmokeTemplate)).toEqual({
    status: 'review-needed',
    reason: 'template-required-metadata',
  });
});

it('stores the observed preprint revision and renders an explicit versioned URL', () => {
  const { draft, gap, evidence } = fixture({ source: preprint });
  const preview = formatCitation(draft, gap, evidence, fairmetaSmokeTemplate);
  if (preview.status !== 'proposed') throw new Error(preview.reason);
  expect(preview.edits[1]!.after).toContain('doi = {' + doi + '}');
  expect(preview.edits[1]!.after).toContain('eprint = {2501.12345v2}');
  expect(preview.edits[1]!.after).toContain(
    'url = {https://arxiv.org/abs/2501.12345v2}',
  );
  const unversioned = { ...evidence, record: { ...preprint, version: null } };
  expect(
    formatCitation(draft, gap, unversioned, fairmetaSmokeTemplate),
  ).toEqual({
    status: 'review-needed',
    reason: 'versioned-arxiv-required',
  });
});

it('keeps fully supported missing-credit findings in FairMeta guidance', () => {
  const { draft, gap, evidence } = fixture();
  expect(
    formatCitation(
      draft,
      { ...gap, kind: 'missing-credit' },
      evidence,
      fairmetaSmokeTemplate,
    ),
  ).toEqual({ status: 'review-needed', reason: 'author-decision-required' });
});

it('leaves clause-only or narrative edits for review', () => {
  const { draft, gap, evidence } = fixture({
    prose: 'The authors report that ' + claim + '.',
  });
  expect(formatCitation(draft, gap, evidence, fairmetaSmokeTemplate)).toEqual({
    status: 'review-needed',
    reason: 'author-decision-required',
  });
});

it.each([',', ';', ':'])('keeps %s clause boundaries for review', (mark) => {
  const { draft, gap, evidence } = fixture({
    prose: claim + mark + ' our team measured another outcome.',
  });
  for (const selected of [
    gap,
    { ...gap, claim: gap.claim + mark, end: gap.end + 1 },
  ]) {
    expect(
      formatCitation(draft, selected, evidence, fairmetaSmokeTemplate),
    ).toEqual({
      status: 'review-needed',
      reason: 'ambiguous-insertion',
    });
  }
});

it('rejects an incompatible live style and a different configured command', () => {
  const wrong = fixture({ style: 'plain' });
  expect(
    formatCitation(
      wrong.draft,
      wrong.gap,
      wrong.evidence,
      fairmetaSmokeTemplate,
    ),
  ).toEqual({
    status: 'review-needed',
    reason: 'template-profile-mismatch',
  });
  const { draft, gap, evidence } = fixture();
  expect(
    formatCitation(draft, gap, evidence, {
      ...fairmetaSmokeTemplate,
      citationCommand: 'cite',
    }),
  ).toEqual({
    status: 'review-needed',
    reason: 'template-profile-mismatch',
  });
});
