import { createHash } from 'node:crypto';
import { expect, it } from 'vitest';
import {
  bindExistingBibliography,
  pmlrBibliographyHints,
} from '../../src/references/audit/bibliography-binding.js';
import type {
  PublicationReceipt,
  ExistingBibliographyBinding,
} from '../../src/references/audit/bibliography-binding.js';
import { formatCitation } from '../../src/references/audit/format.js';
import { candidateFromRecord } from '../../src/references/audit/evidence.js';
import type { SourceEvidence } from '../../src/references/audit/evidence.js';
import { draftRevision } from '../../src/references/audit/scan.js';
import type { Draft, Gap } from '../../src/references/audit/scan.js';
import type { ResolvedRecord } from '../../src/connectors/resolver.js';
import { createPmlrSourceProvider } from '../../src/chatgpt-review/pmlr-source.js';
import { createChatReviewService } from '../../src/chatgpt-review/service.js';
import { createMemoryChatReviewStore } from '../../src/chatgpt-review/state.js';
import { readProjectArchive } from '../../src/chatgpt-review/project-archive.js';
import { chatAccess, chatClaim } from '../helpers/chatgpt-review.js';
import { reviewOwner } from '../helpers/owned-review.js';
import { pdfFixture } from '../helpers/document-extract.js';

const signal = () => new AbortController().signal;
const sha = (value: string | Uint8Array) =>
  createHash('sha256').update(value).digest('hex');
const url = 'https://proceedings.mlr.press/v70/synthetic17a.html';
const otherUrl = 'https://proceedings.mlr.press/v70/other17a.html';
const title = 'Synthetic PMLR boundary paper';
const bib =
  '@inproceedings{existing-2017,\r\n title = {{' +
  title +
  '}},\r\n author={Researcher, Alex}, year={2017}, booktitle={Synthetic Conference},\r\n url={' +
  url +
  '}\r\n}\r\n';
const draft: Draft = {
  root: 'main.tex',
  sources: {
    'main.tex':
      '\\documentclass{article}\r\n\\begin{document}\r\n' +
      chatClaim +
      '\r\n\\bibliographystyle{plain}\r\n\\bibliography{refs/library}\r\n\\end{document}\r\n',
    'refs/library.bib': bib,
  },
};
const record: ResolvedRecord = {
  title,
  authors: ['Alex Researcher'],
  year: 2017,
  venue: 'Synthetic Conference',
  type: 'conference-paper',
  doi: null,
  arxivId: null,
  source: 'pmlr',
  sourceUrl: url,
  retrievedAt: '2026-12-04T00:00:00Z',
};
const publication: PublicationReceipt = {
  schemaVersion: 'rai-pmlr-source@1',
  publicationUrl: url,
  pdfUrl: 'https://proceedings.mlr.press/v70/synthetic17a/synthetic17a.pdf',
  rawPdfSha256: 'a'.repeat(64),
  pdfBytes: 100,
  metadataSha256: 'b'.repeat(64),
  retrievedAt: record.retrievedAt,
  extractorVersion: 'bounded-documents@2',
  extractorConfigHash: 'c'.repeat(64),
  physicalPage: 1,
  totalPages: 1,
  processedPages: [1],
  pageTextSha256: sha('CONTROL ONLY.'),
};
function preview(
  current: Draft,
  observed: ResolvedRecord,
  binding: ExistingBibliographyBinding | undefined,
  receipt = publication,
) {
  const revision = draftRevision(current),
    start = current.sources['main.tex']!.indexOf(chatClaim);
  const gap: Gap = {
    id: 'test-gap',
    revision,
    file: 'main.tex',
    line: 3,
    column: 1,
    start,
    end: start + chatClaim.length,
    claim: chatClaim,
    kind: 'uncited-claim',
    reason: 'CONTROL ONLY',
    ambiguous: false,
    citationKeys: [],
    contextHash: 'd'.repeat(64),
  };
  const evidence: SourceEvidence = {
    id: 'test-receipt',
    revision,
    claimId: gap.id,
    identity: 'verified',
    relevance: 'candidate',
    record: observed,
    original: candidateFromRecord(observed),
    scope: 'full-text-passage',
    support: 'supported',
    passage: {
      text: 'CONTROL ONLY.',
      start: 0,
      end: 13,
      locator: 'Physical page1',
    },
    inspectedText: 'CONTROL ONLY.',
    ...(binding
      ? { existingBibliography: { binding, publication: receipt } }
      : {}),
    chain: [],
    limitations: ['OFFLINE CONTROL ONLY.'],
  };
  return formatCitation(current, gap, evidence, {
    id: 'operator-generic-cite@1',
    citationCommand: 'cite',
    punctuation: 'before',
    required: ['authors', 'year'],
  });
}

it('binds the exact current no-ID Bib entry and reuses only its existing key, preserving the original Bib bytes', () => {
  const binding = bindExistingBibliography(draft, record, publication)!;
  expect(binding).toMatchObject({
    key: 'existing-2017',
    file: 'refs/library.bib',
    revision: draftRevision(draft),
    rawPdfSha256: publication.rawPdfSha256,
    publicationUrl: url,
  });
  expect(pmlrBibliographyHints(draft)).toEqual([
    { key: 'existing-2017', title: '{' + title + '}', publicationUrl: url },
  ]);
  const result = preview(draft, record, binding);
  expect(result.status).toBe('proposed');
  if (result.status !== 'proposed') throw Error('CONTROL_PREVIEW_MISSING');
  expect(result.key).toBe('existing-2017');
  expect(result.edits).toHaveLength(1);
  expect(result.edits[0]).toMatchObject({
    file: 'main.tex',
    before: '',
    after: ' \\cite{existing-2017}',
  });
  expect(draft.sources['refs/library.bib']).toBe(bib);
  expect(JSON.stringify(result)).not.toContain('doi =');
});

it('keeps the identifier requirement for unbound no-ID source insertion', () => {
  expect(preview(draft, record, undefined)).toEqual({
    status: 'review-needed',
    reason: 'identifier-required-for-insertion',
  });
});

it.each([
  { key: 'other-key' },
  { entrySha256: '0'.repeat(64) },
  { revision: '0'.repeat(64) },
  { publicationUrl: otherUrl },
  { rawPdfSha256: '0'.repeat(64) },
])(
  'refuses stale or mismatched bound key, entry, revision, URL or PDF hash',
  (change) => {
    const binding = {
      ...bindExistingBibliography(draft, record, publication)!,
      ...change,
    };
    expect(preview(draft, record, binding)).toEqual({
      status: 'review-needed',
      reason: 'existing-bibliography-binding-mismatch',
    });
  },
);

it.each([
  { title: 'A different publication' },
  { authors: ['Different Author'] },
  { authors: ['A. Researcher'] },
  { year: 2018 },
  { sourceUrl: otherUrl },
  { doi: '10.48550/arxiv.1706.04599' },
  { arxivId: '1706.04599v2' },
])(
  'does not bind mismatched title/authors/year/URL or substitute an external publication identity',
  (change) => {
    const observed = { ...record, ...change };
    expect(
      bindExistingBibliography(draft, observed, publication),
    ).toBeUndefined();
    expect(
      preview(
        draft,
        observed,
        bindExistingBibliography(draft, record, publication)!,
      ),
    ).toMatchObject({ status: 'review-needed' });
  },
);

it('refuses changed original entries, ambiguous duplicate keys/URLs and dynamic URL macros', () => {
  const binding = bindExistingBibliography(draft, record, publication)!;
  const changed = {
    ...draft,
    sources: {
      ...draft.sources,
      'refs/library.bib': bib.replace('year={2017}', 'year={2018}'),
    },
  };
  expect(preview(changed, record, binding)).toEqual({
    status: 'review-needed',
    reason: 'existing-bibliography-binding-mismatch',
  });
  const ambiguous = {
    ...draft,
    sources: {
      ...draft.sources,
      'refs/library.bib': bib + bib.replace('existing-2017', 'another-key'),
    },
  };
  expect(
    bindExistingBibliography(ambiguous, record, publication),
  ).toBeUndefined();
  const macro = {
    ...draft,
    sources: {
      ...draft.sources,
      'refs/library.bib': bib.replace('url={' + url + '}', 'url=publisherUrl'),
    },
  };
  expect(bindExistingBibliography(macro, record, publication)).toBeUndefined();
});

it('offers all bounded publisher pages, survives restart, and exports only supported accepted TeX while preserving no-ID Bib and assets', async () => {
  const asset = Uint8Array.of(0, 128, 255, 3);
  const access = await chatAccess('latex', {
    ...draft.sources,
    'assets/unchanged.bin': asset,
  });
  const pdf = pdfFixture([
    'CONTROL ONLY page1.',
    'CONTROL ONLY page2.',
    'CONTROL ONLY page3.',
    'CONTROL ONLY evidence: ' + chatClaim,
  ]);
  const html = Buffer.from(
    '<meta name="citation_publisher" content="PMLR"><meta name="citation_title" content="' +
      title +
      '"><meta name="citation_author" content="Alex Researcher"><meta name="citation_publication_date" content="2017/07/17"><meta name="citation_conference_title" content="Synthetic Conference"><meta name="citation_abstract_html_url" content="' +
      url +
      '"><meta name="citation_pdf_url" content="' +
      publication.pdfUrl +
      '">',
  );
  const provider = createPmlrSourceProvider({
    fetchFile: async (requested) => Buffer.from(requested === url ? html : pdf),
    now: () => new Date(record.retrievedAt),
  });
  let lookups = 0;
  const deps = {
    store: createMemoryChatReviewStore(),
    snapshots: {
      async getCurrentReviewSnapshot() {
        return structuredClone(access);
      },
    },
    evidence: {
      async search(terms: string, stopped: AbortSignal) {
        lookups++;
        return terms === url
          ? provider(terms, stopped)
          : [
              {
                id: 'cached-control',
                title: 'CONTROL unrelated cached lead',
                work: 'control',
                text: 'CONTROL unrelated source containing ' + url,
                locator: {
                  kind: 'web' as const,
                  url: 'https://example.invalid/control',
                  label: 'Control',
                },
                access: 'abstract' as const,
                identityOrigin: 'host-supplied' as const,
                limitations: ['CONTROL ONLY.'],
              },
            ];
      },
    },
  };
  const service = createChatReviewService(deps);
  const opened = await service.open(
    reviewOwner,
    { projectId: access.project.id, snapshotId: access.snapshot.id },
    signal(),
  );
  const work = await service.work(
    reviewOwner,
    { handle: opened.ref.handle },
    signal(),
  );
  const assessed = await service.record(
    reviewOwner,
    {
      handle: opened.ref.handle,
      expectedVersion: opened.ref.version,
      batchId: work.batch!.id,
      assessments: work.batch!.units.map((unit) => ({
        unitId: unit.id,
        findings: unit.passage.text.includes(chatClaim)
          ? [
              {
                claim: chatClaim,
                kind: 'uncited-claim',
                reason: 'CONTROL ONLY.',
                ambiguous: false,
              },
            ]
          : [],
      })),
    },
    signal(),
  );
  await service.source(
    reviewOwner,
    { handle: opened.ref.handle, searchTerms: 'control' },
    signal(),
  );
  const sources = await service.source(
    reviewOwner,
    { handle: opened.ref.handle, searchTerms: url },
    signal(),
  );
  expect(lookups).toBe(2);
  expect(
    sources.passages.every((source) => source.identityOrigin === 'retrieved'),
  ).toBe(true);
  expect(sources.relatedSources).toHaveLength(4);
  expect(sources.sourceLookupHints?.[0]?.publicationUrl).toBe(url);
  const fourth = sources.relatedSources!.find(
    (source) =>
      source.locator.kind === 'pdf' && source.locator.physicalPage === 4,
  )!;
  const exact = await service.source(
    reviewOwner,
    { handle: opened.ref.handle, sourceId: fourth.sourceId },
    signal(),
  );
  expect(exact.passages[0]!.passage.text).toContain(chatClaim);
  const proposalInput = {
    handle: opened.ref.handle,
    expectedVersion: exact.panel.ref.version,
    findingId: assessed.findings[0]!.id,
    question: 'CONTROL ONLY: does the exact source support this claim?',
    evidence: [
      {
        receiptId: exact.passages[0]!.id,
        quote: chatClaim,
        support: 'insufficient',
        grounds: 'CONTROL ONLY.',
      },
    ],
    stopReason: 'settled',
  };
  const blocked = await service.propose(reviewOwner, proposalInput, signal());
  expect(blocked.findings[0]!.evidence[0]!.sourceLink).toEqual({
    url: publication.pdfUrl + '#page=4',
    label: 'Open source PDF · page 4',
  });
  expect(
    (await service.panel(reviewOwner, { handle: opened.ref.handle }, signal()))
      .findings[0]!.evidence[0]!.sourceLink,
  ).toEqual(blocked.findings[0]!.evidence[0]!.sourceLink);
  expect(blocked.findings[0]!.proposal?.canAccept).toBe(false);
  await expect(
    service.decide(
      reviewOwner,
      {
        handle: opened.ref.handle,
        expectedVersion: blocked.ref.version,
        findingId: assessed.findings[0]!.id,
        action: 'accept',
        idempotencyKey: 'control-blocked-accept',
      },
      signal(),
    ),
  ).rejects.toMatchObject({ code: 'REVIEW_PROPOSAL_BLOCKED' });
  const supported = await service.propose(
    reviewOwner,
    {
      ...proposalInput,
      expectedVersion: blocked.ref.version,
      evidence: [{ ...proposalInput.evidence[0], support: 'supported' }],
    },
    signal(),
  );
  expect(supported.counts.accepted).toBe(0);
  expect(supported.findings[0]!.proposal).toMatchObject({ canAccept: true });
  expect(supported.findings[0]!.proposal!.after).toContain(
    '\\cite{existing-2017}',
  );
  await expect(
    service.export(
      reviewOwner,
      { handle: opened.ref.handle, kind: 'corrected-project-zip' },
      signal(),
    ),
  ).rejects.toMatchObject({ code: 'REVIEW_EXPORT_UNAVAILABLE' });
  const accepted = await service.decide(
    reviewOwner,
    {
      handle: opened.ref.handle,
      expectedVersion: supported.ref.version,
      findingId: assessed.findings[0]!.id,
      action: 'accept',
      idempotencyKey: 'control-supported-accept',
    },
    signal(),
  );
  expect(accepted.counts.accepted).toBe(1);
  const restarted = createChatReviewService(deps);
  expect(
    (
      await restarted.panel(
        reviewOwner,
        { handle: opened.ref.handle },
        signal(),
      )
    ).counts.accepted,
  ).toBe(1);
  const exported = await restarted.export(
    reviewOwner,
    { handle: opened.ref.handle, kind: 'corrected-project-zip' },
    signal(),
  );
  const entries = await readProjectArchive(exported.bytes, signal());
  expect(
    Buffer.from(
      entries.find((entry) => entry.path === 'refs/library.bib')!.bytes,
    ),
  ).toEqual(Buffer.from(bib));
  expect(
    Buffer.from(
      entries.find((entry) => entry.path === 'assets/unchanged.bin')!.bytes,
    ),
  ).toEqual(Buffer.from(asset));
  expect(
    Buffer.from(
      entries.find((entry) => entry.path === 'main.tex')!.bytes,
    ).toString('utf8'),
  ).toContain('\\cite{existing-2017}');
  expect(access.archive).toBeDefined();
  access.sourceGeneration = (access.sourceGeneration ?? 0) + 1;
  await expect(
    restarted.export(
      reviewOwner,
      { handle: opened.ref.handle, kind: 'corrected-project-zip' },
      signal(),
    ),
  ).rejects.toMatchObject({ code: 'REVIEW_STALE' });
});
