import { Client } from '@modelcontextprotocol/sdk/client/index.js';
import { InMemoryTransport } from '@modelcontextprotocol/sdk/inMemory.js';
import Fastify from 'fastify';
import { expect, it } from 'vitest';
import { snapshotMetadataSchema } from '../../src/citation-projects/contracts.js';
import { createOwnedReviewBridge } from '../../src/citation-projects/review-composition.js';
import { createCitationProjectServer } from '../../src/citation-projects/mcp.js';
import { createCitationProjectService } from '../../src/citation-projects/service.js';
import type { CitationProjectRepository } from '../../src/citation-projects/repository.js';
import type { ReviewCheckpoint } from '../../src/citation-projects/review-journal.js';
import { registerOwnedReviewRoutes } from '../../src/citation-projects/review-http.js';
import { readOwnedSourceDraft } from '../../src/citation-projects/review-source.js';
import {
  otherReviewOwner,
  reviewOwner,
  sourceReviewAccess,
} from '../helpers/owned-review.js';

const cited = 'One parser supports token caching';
const gap = 'A second parser supports incremental updates.';
const sourceText = cited + '. ' + gap;
const snapshot = {
  schemaVersion: 'rai-source-snapshot@1',
  documents: [
    {
      sourceId: 'parser-v1',
      work: 'arxiv:2401.01234v1',
      authorization: 'operator-selected',
      kind: 'source-text',
      text: sourceText,
      section: 'Synthetic features',
    },
  ],
  records: [
    {
      title: 'Synthetic parser features',
      authors: ['Example, A'],
      year: 2024,
      venue: 'Synthetic proceedings',
      type: 'article',
      doi: null,
      arxivId: '2401.01234v1',
      version: 1,
      source: 'arxiv',
      sourceUrl: 'https://arxiv.org/abs/2401.01234v1',
      retrievedAt: '2026-12-03T00:00:00Z',
    },
  ],
};
const files = (bundle = snapshot) => ({
  'main.tex':
    '\\documentclass{article}\n\\begin{document}\n\\input{section}\n\\bibliography{refs}\n\\end{document}\n',
  'section.tex': [
    'Outside section \\cite{parser}.',
    '',
    cited + ' \\cite{parser}.',
    '',
    gap,
    '',
    'Our implementation records its own timing.',
  ].join('\n'),
  'refs.bib':
    '@article{parser,title={Synthetic parser features},author={Example, A},year={2024},eprint={2401.01234v1},archivePrefix={arXiv}}',
  'rai-sources.txt': JSON.stringify(bundle),
});

it('binds the 20-tool catalog to owned supplied source versions, scoped citations, saved guidance and revocation', async () => {
  const original = await sourceReviewAccess(files());
  let current = original,
    actor = reviewOwner;
  let saved: ReviewCheckpoint | undefined;
  const reviews = createOwnedReviewBridge(
    {
      async getCurrentReviewSnapshot(
        owner,
        project,
        snapshotId,
        includeArchive,
      ) {
        return owner === current.project.ownerId &&
          project === current.project.id &&
          snapshotId === current.snapshot.id
          ? { ...current, archive: includeArchive ? current.archive : null }
          : undefined;
      },
    },
    {
      suppliedSources: true,
      journal: {
        async save(_actor, value) {
          saved = structuredClone(value);
        },
        async list() {
          return [];
        },
        async read() {
          return saved;
        },
      },
      template: {
        id: 'source-test@1',
        citationCommand: 'cite',
        punctuation: 'before',
        required: ['authors', 'year'],
      },
    },
  );
  const unavailable = async () => {
    throw Error('Unexpected project operation');
  };
  const repository: CitationProjectRepository = {
    importFile: unavailable,
    list: unavailable,
    get: unavailable,
    rename: unavailable,
    delete: unavailable,
    getImport: unavailable,
    getSnapshot: unavailable,
  };
  const server = createCitationProjectServer({
    service: createCitationProjectService(repository),
    reviews,
    authorize: async () => actor,
  });
  const client = new Client({ name: 'owned-source-fixture', version: '1' });
  const [left, right] = InMemoryTransport.createLinkedPair();
  await server.connect(right);
  await client.connect(left);
  async function call(name: string, args: Record<string, unknown>) {
    const result = await client.callTool({
      name: 'rai_project_review_' + name,
      arguments: args,
    });
    expect(result.isError, JSON.stringify(result.content)).not.toBe(true);
    return (result.structuredContent as { result: Record<string, unknown> })
      .result;
  }
  try {
    const tools = (await client.listTools()).tools;
    expect(tools).toHaveLength(20);
    expect(
      tools.filter((tool) => /cited|source_text/.test(tool.name)),
    ).toHaveLength(5);
    const opened = await reviews.open(
      reviewOwner,
      {
        projectId: current.project.id,
        snapshotId: current.snapshot.id,
        selection: { file: 'section.tex', startLine: 3, endLine: 5 },
      },
      AbortSignal.timeout(10000),
    );
    const ref = { reviewId: opened.reviewId, revision: opened.revision };
    expect(opened.surfaceVersion).toBe('owned-source-review@4');
    expect(opened.limitations).toContain(
      'snapshot-replay-not-fresh-identity-validation',
    );
    const catalog = await call('source_text', {
      ...ref,
      request: { operation: 'catalog' },
    });
    expect(JSON.stringify(catalog)).toContain('arxiv:2401.01234v1');
    const context = await reviews.citedContext(
      reviewOwner,
      ref,
      AbortSignal.timeout(10000),
    );
    expect(context.occurrences).toHaveLength(1);
    const occurrence = context.occurrences[0]!;
    const result = await reviews.sourceText(
      reviewOwner,
      {
        ...ref,
        request: { operation: 'search', query: 'token caching' },
      },
      AbortSignal.timeout(10000),
    );
    if (!('hits' in result)) throw Error('Expected search');
    const window = result.hits[0]!;
    expect(window.text).toBe(sourceText);
    const inspected = await reviews.inspectCited(
      reviewOwner,
      {
        ...ref,
        request: {
          operation: 'inspect',
          occurrenceId: occurrence.id,
          claim: { text: cited },
          selectionId: window.selectionId,
        },
      },
      AbortSignal.timeout(10000),
    );
    if (!inspected.ok) throw Error(inspected.reason);
    expect(inspected.value.evidence?.inspectedWork).toBe('arxiv:2401.01234v1');
    await call('record_cited_assessment', {
      ...ref,
      pairId: inspected.value.claim.id,
      evidenceId: inspected.value.evidence!.id,
      attribution: { host: 'fixture', model: 'no-inference' },
      grounds: 'supporting-text',
      claimScope: 'local',
      materiality: 'substantive',
      answer: {
        label: 'supported',
        explanation: 'Exact synthetic feature.',
        sentenceQuotes: [{ text: cited }],
        abstractQuotes: [{ text: cited }],
      },
    });
    const batch = (
      await reviews.nextBatch(reviewOwner, ref, AbortSignal.timeout(10000))
    ).batch!;
    await reviews.recordAssessment(
      reviewOwner,
      {
        ...ref,
        assessment: {
          revision: ref.revision,
          batchId: batch.id,
          attribution: { host: 'fixture', model: 'no-inference' },
          paragraphs: batch.paragraphs.map((p) => ({
            paragraphId: p.id,
            findings:
              p.text === gap
                ? [
                    {
                      claim: gap,
                      kind: 'uncited-claim',
                      reason: 'Declared synthetic feature.',
                      ambiguous: false,
                    },
                  ]
                : [],
          })),
        },
      },
      AbortSignal.timeout(10000),
    );
    const view = await reviews.operatorView(
      reviewOwner,
      ref,
      AbortSignal.timeout(10000),
    );
    const claimId = view.page.items[0]!.finding.gap.id;
    const evidence = await reviews.inspectEvidence(
      reviewOwner,
      {
        ...ref,
        claimId,
        input: { searchTerms: 'incremental updates' },
      },
      AbortSignal.timeout(10000),
    );
    expect(
      evidence.candidates.some((c) => c.inspectedText?.includes(gap)),
    ).toBe(true);
    expect(evidence.candidates[0]?.limitations).toContain(
      'metadata-trusted-host-supplied-not-independently-attested',
    );
    await call('save', ref);
    expect(saved?.citedReview?.records).toHaveLength(1);
    expect(saved?.citedReview?.records[0]?.evidence?.inspectedText).toBe(
      sourceText,
    );
    actor = otherReviewOwner;
    expect(
      (
        await client.callTool({
          name: 'rai_project_review_source_text',
          arguments: { ...ref, request: { operation: 'catalog' } },
        })
      ).isError,
    ).toBe(true);
    actor = reviewOwner;
    const replacement = await sourceReviewAccess(
      files({
        ...snapshot,
        documents: [
          {
            ...snapshot.documents[0]!,
            text: 'Replacement text revokes the previous source.',
          },
        ],
      }),
    );
    current = {
      ...replacement,
      project: {
        ...original.project,
        activeSnapshotId: replacement.snapshot.id,
      },
      snapshot: {
        ...replacement.snapshot,
        projectId: original.project.id,
        documentId: original.snapshot.documentId,
      },
    };
    await expect(
      reviews.checkpoint(reviewOwner, ref, AbortSignal.timeout(10000)),
    ).rejects.toThrow('OWNED_REVIEW_STALE');
    const restored = await sourceReviewAccess(files());
    current = {
      ...restored,
      project: { ...original.project, activeSnapshotId: restored.snapshot.id },
      snapshot: {
        ...restored.snapshot,
        projectId: original.project.id,
        documentId: original.snapshot.documentId,
      },
    };
    await expect(
      reviews.sourceText(
        reviewOwner,
        { ...ref, request: { operation: 'catalog' } },
        AbortSignal.timeout(10000),
      ),
    ).rejects.toThrow('OWNED_REVIEW_NOT_FOUND');
    const fresh = await reviews.open(
      reviewOwner,
      { projectId: current.project.id, snapshotId: current.snapshot.id },
      AbortSignal.timeout(10000),
    );
    expect(fresh.revision).toBe(ref.revision);
    expect(fresh.resolution.accepted).toBe(0);
  } finally {
    reviews.close();
    await client.close();
    await server.close();
  }
});

it('requires opt-in and rejects forged source snapshot fields', async () => {
  const access = await sourceReviewAccess(files());
  expect(
    (await readOwnedSourceDraft(access, AbortSignal.timeout(10000)))
      .sourceAccess,
  ).toBeUndefined();
  const forged = { ...snapshot, verified: true, approvedBy: 'model' };
  const bad = await sourceReviewAccess({
    ...files(),
    'rai-sources.txt': JSON.stringify(forged),
  });
  await expect(
    readOwnedSourceDraft(bad, AbortSignal.timeout(10000), {
      suppliedSources: true,
    }),
  ).rejects.toThrow('REVIEW_SOURCE_BUNDLE_INVALID');
});

it('withholds old supplied text when the owned snapshot changes during final MCP authorization', async () => {
  const original = await sourceReviewAccess(files());
  const changed = await sourceReviewAccess(
    files({
      ...snapshot,
      documents: [
        {
          ...snapshot.documents[0]!,
          text: 'Only this replacement remains permitted.',
        },
      ],
    }),
  );
  let current = original;
  let authorizations = 0;
  const reviews = createOwnedReviewBridge(
    {
      async getCurrentReviewSnapshot(
        owner,
        project,
        snapshotId,
        includeArchive,
      ) {
        if (
          owner === current.project.ownerId &&
          project === current.project.id &&
          snapshotId === current.snapshot.id
        )
          return {
            ...current,
            archive: includeArchive ? current.archive : null,
          };
      },
    },
    { suppliedSources: true },
  );
  const unexpected = async () => {
    throw Error('Unexpected project operation');
  };
  const repository: CitationProjectRepository = {
    importFile: unexpected,
    list: unexpected,
    get: unexpected,
    rename: unexpected,
    delete: unexpected,
    getImport: unexpected,
    getSnapshot: unexpected,
  };
  const server = createCitationProjectServer({
    service: createCitationProjectService(repository),
    reviews,
    async authorize() {
      if (++authorizations === 2)
        current = {
          ...changed,
          project: {
            ...original.project,
            activeSnapshotId: changed.snapshot.id,
          },
          snapshot: {
            ...changed.snapshot,
            projectId: original.project.id,
            documentId: original.snapshot.documentId,
          },
        };
      return reviewOwner;
    },
  });
  const client = new Client({
    name: 'source-revocation-fixture',
    version: '1',
  });
  const [left, right] = InMemoryTransport.createLinkedPair();
  await server.connect(right);
  await client.connect(left);
  try {
    const opened = await reviews.open(
      reviewOwner,
      {
        projectId: original.project.id,
        snapshotId: original.snapshot.id,
      },
      AbortSignal.timeout(10000),
    );
    const revoked = await client.callTool({
      name: 'rai_project_review_source_text',
      arguments: {
        reviewId: opened.reviewId,
        revision: opened.revision,
        request: { operation: 'read', sourceId: 'parser-v1', start: 0 },
      },
    });
    expect(authorizations).toBe(2);
    expect(revoked.isError).toBe(true);
    expect(JSON.stringify(revoked)).not.toContain(sourceText);
    const newReview = await reviews.open(
      reviewOwner,
      {
        projectId: current.project.id,
        snapshotId: current.snapshot.id,
      },
      AbortSignal.timeout(10000),
    );
    expect(newReview.revision).toBe(opened.revision);
    expect(newReview.reviewId).not.toBe(opened.reviewId);
  } finally {
    reviews.close();
    await client.close();
    await server.close();
  }
});

it('retains exact inspected source text and saves cited guidance for large contributor lists', async () => {
  const authors = Array.from(
    { length: 90 },
    (_, index) =>
      'Family' +
      String(index).padStart(3, '0') +
      'Longname'.repeat(49) +
      ', Given',
  );
  const permitted =
    sourceText +
    ' The proof also includes a deterministic worked example without new results.'.repeat(
      88,
    );
  const bundled = files({
    ...snapshot,
    documents: [{ ...snapshot.documents[0]!, text: permitted }],
    records: [{ ...snapshot.records[0]!, authors }],
  });
  bundled['refs.bib'] = bundled['refs.bib'].replace(
    'Example, A',
    authors.join(' and '),
  );
  const owned = await sourceReviewAccess(bundled);
  let saved: ReviewCheckpoint | undefined;
  const reviews = createOwnedReviewBridge(
    {
      async getCurrentReviewSnapshot(
        _owner,
        _project,
        _snapshotId,
        includeArchive,
      ) {
        return { ...owned, archive: includeArchive ? owned.archive : null };
      },
    },
    {
      suppliedSources: true,
      journal: {
        async save(_actor, value) {
          saved = structuredClone(value);
        },
        async list() {
          return [];
        },
        async read() {
          return saved;
        },
      },
    },
  );
  const signal = AbortSignal.timeout(10000);
  try {
    const opened = await reviews.open(
      reviewOwner,
      {
        projectId: owned.project.id,
        snapshotId: owned.snapshot.id,
        selection: { file: 'section.tex', startLine: 3, endLine: 5 },
      },
      signal,
    );
    const ref = { reviewId: opened.reviewId, revision: opened.revision };
    const context = await reviews.citedContext(reviewOwner, ref, signal);
    const windows = await reviews.sourceText(
      reviewOwner,
      {
        ...ref,
        request: { operation: 'search', query: 'token caching' },
      },
      signal,
    );
    if (!('hits' in windows)) throw Error('Expected search results');
    const inspected = await reviews.inspectCited(
      reviewOwner,
      {
        ...ref,
        request: {
          operation: 'inspect',
          occurrenceId: context.occurrences[0]!.id,
          claim: { text: cited },
          selectionId: windows.hits[0]!.selectionId,
        },
      },
      signal,
    );
    expect(inspected.ok).toBe(true);
    const report = await reviews.citedReport(
      reviewOwner,
      { ...ref, maxBytes: 48000 },
      signal,
    );
    expect(report.warnings.tool).toBe('rai_project_review_cited_report');
    expect(report.limitations).toContain(
      'snapshot-replay-not-fresh-identity-validation',
    );
    expect(report.records[0]?.evidence?.source).toMatchObject({
      authorCount: 90,
    });
    expect(report.records[0]?.evidence?.inspectedText).toBe(permitted);
    await reviews.checkpoint(reviewOwner, ref, signal);
    expect(saved?.citedReview?.records[0]?.evidence?.inspectedText).toBe(
      permitted,
    );
  } finally {
    reviews.close();
  }
});

it.each([
  { operation: 'evidence', change: 'snapshot' },
  { operation: 'view', change: 'snapshot' },
  { operation: 'warnings', change: 'snapshot' },
  { operation: 'cited', change: 'snapshot' },
  { operation: 'download', change: 'snapshot' },
  { operation: 'saved', change: 'snapshot' },
  { operation: 'saved', change: 'checkpoint' },
])(
  'fences $operation JSON when final browser auth changes the $change',
  async ({ operation, change }) => {
    const originalText =
      sourceText +
      ' Private fixture detail appears only in the supplied paper.';
    const original = await sourceReviewAccess(
      files({
        ...snapshot,
        documents: [{ ...snapshot.documents[0]!, text: originalText }],
      }),
    );
    const changed = await sourceReviewAccess(
      files({
        ...snapshot,
        documents: [
          { ...snapshot.documents[0]!, text: 'Replacement supplied source.' },
        ],
      }),
    );
    let current = original;
    let saved: ReviewCheckpoint | undefined;
    let duringFinalAuth: (() => void) | undefined;
    const reviews = createOwnedReviewBridge(
      {
        async getCurrentReviewSnapshot(
          owner,
          project,
          snapshotId,
          includeArchive,
        ) {
          if (
            owner === current.project.ownerId &&
            project === current.project.id &&
            snapshotId === current.snapshot.id
          )
            return {
              ...current,
              archive: includeArchive ? current.archive : null,
            };
        },
      },
      {
        suppliedSources: true,
        journal: {
          async save(_actor, value) {
            saved = structuredClone(value);
          },
          async list() {
            return [];
          },
          async read() {
            return structuredClone(saved);
          },
        },
      },
    );
    const unexpected = async () => {
      throw Error('Unexpected project operation');
    };
    const repository: CitationProjectRepository = {
      importFile: unexpected,
      list: unexpected,
      rename: unexpected,
      delete: unexpected,
      getImport: unexpected,
      getSnapshot: unexpected,
      async get() {
        return {
          project: current.project,
          snapshots: [snapshotMetadataSchema.strip().parse(current.snapshot)],
        };
      },
    };
    const app = Fastify();
    const signal = AbortSignal.timeout(10000);
    registerOwnedReviewRoutes(app, {
      service: createCitationProjectService(repository),
      reviews,
      context: () => ({ actor: reviewOwner, signal }),
      async reauthorize() {
        duringFinalAuth?.();
        return reviewOwner;
      },
    });
    try {
      const opened = await reviews.open(
        reviewOwner,
        {
          projectId: original.project.id,
          snapshotId: original.snapshot.id,
          selection: { file: 'section.tex', startLine: 3, endLine: 5 },
        },
        signal,
      );
      const ref = { reviewId: opened.reviewId, revision: opened.revision };
      const context = await reviews.citedContext(reviewOwner, ref, signal);
      const windows = await reviews.sourceText(
        reviewOwner,
        {
          ...ref,
          request: { operation: 'search', query: 'token caching' },
        },
        signal,
      );
      if (!('hits' in windows)) throw Error('Expected source search');
      const inspected = await reviews.inspectCited(
        reviewOwner,
        {
          ...ref,
          request: {
            operation: 'inspect',
            occurrenceId: context.occurrences[0]!.id,
            claim: { text: cited },
            selectionId: windows.hits[0]!.selectionId,
          },
        },
        signal,
      );
      expect(inspected.ok).toBe(true);
      const batch = (await reviews.nextBatch(reviewOwner, ref, signal)).batch!;
      await reviews.recordAssessment(
        reviewOwner,
        {
          ...ref,
          assessment: {
            revision: ref.revision,
            batchId: batch.id,
            attribution: { host: 'fixture', model: 'no-inference' },
            paragraphs: batch.paragraphs.map((p) => ({
              paragraphId: p.id,
              findings:
                p.text === gap
                  ? [
                      {
                        claim: gap,
                        kind: 'uncited-claim',
                        reason: 'Declared synthetic feature.',
                        ambiguous: false,
                      },
                    ]
                  : [],
            })),
          },
        },
        signal,
      );
      const before = await reviews.operatorView(reviewOwner, ref, signal);
      const claimId = before.page.items[0]!.finding.gap.id;
      const evidence = await reviews.inspectEvidence(
        reviewOwner,
        {
          ...ref,
          claimId,
          input: { searchTerms: 'incremental updates' },
        },
        signal,
      );
      expect(evidence.candidates[0]).toMatchObject({
        inspectedText: originalText,
        identityBasis: 'supplied-snapshot-metadata',
      });
      await reviews.checkpoint(reviewOwner, ref, signal);
      expect(saved?.citedReview?.records[0]?.evidence?.inspectedText).toBe(
        originalText,
      );
      const base =
        '/api/citation-projects/' + original.project.id + '/reviews/';
      const request = () =>
        operation === 'saved'
          ? app.inject({ method: 'GET', url: base + 'saved/' + ref.reviewId })
          : app.inject({
              method: 'POST',
              url: base + operation,
              payload: {
                ...ref,
                ...(operation === 'evidence' ? { claimId } : {}),
                ...(operation === 'warnings' ? { section: 'evidence' } : {}),
              },
            });
      const available = await request();
      expect(available.statusCode, available.body).toBe(200);
      expect(available.body).toContain(
        operation === 'view' ? gap : originalText,
      );
      if (operation === 'evidence')
        expect(available.json().page.items[0].identityBasis).toBe(
          'supplied-snapshot-metadata',
        );

      let finalAuthReached = false;
      duringFinalAuth = () => {
        finalAuthReached = true;
        if (change === 'checkpoint') {
          saved = { ...saved!, savedAt: '2026-12-03T10:10:00Z' };
        } else {
          current = {
            ...changed,
            project: {
              ...original.project,
              activeSnapshotId: changed.snapshot.id,
            },
            snapshot: {
              ...changed.snapshot,
              projectId: original.project.id,
              documentId: original.snapshot.documentId,
            },
          };
        }
      };
      const stale = await request();
      expect(finalAuthReached).toBe(true);
      expect(stale.statusCode, stale.body).toBe(409);
      expect(stale.json()).toEqual({
        status: 'error',
        code: 'OWNED_REVIEW_STALE',
      });
      expect(stale.headers['content-disposition']).toBeUndefined();
      expect(stale.body).not.toContain(originalText);
    } finally {
      await app.close();
      reviews.close();
    }
  },
);
