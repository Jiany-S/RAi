import { Client } from '@modelcontextprotocol/sdk/client/index.js';
import { InMemoryTransport } from '@modelcontextprotocol/sdk/inMemory.js';
import { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js';
import Fastify from 'fastify';
import { expect, it } from 'vitest';
import { snapshotMetadataSchema } from '../../src/citation-projects/contracts.js';
import { createOwnedReviewBridge } from '../../src/citation-projects/review-composition.js';
import { createCitationProjectServer } from '../../src/citation-projects/mcp.js';
import { registerOwnedReviewTools } from '../../src/citation-projects/review-mcp.js';
import { mcpToolCallScope } from '../../src/citation-projects/remote-mcp.js';
import { createCitationProjectService } from '../../src/citation-projects/service.js';
import type { CitationProjectRepository } from '../../src/citation-projects/repository.js';
import type { ReviewCheckpoint } from '../../src/citation-projects/review-journal.js';
import type { SourceEvidence } from '../../src/references/audit/evidence.js';
import { createPublicIndexEvidence } from '../../src/review-ui/live-evidence.js';
import { registerOwnedReviewRoutes } from '../../src/citation-projects/review-http.js';
import { readOwnedSourceDraft } from '../../src/citation-projects/review-source.js';
import {
  otherReviewOwner,
  reviewOwner,
  sourceReviewAccess,
} from '../helpers/owned-review.js';

const cited = 'One parser supports token caching';
const gap = 'A second parser supports incremental updates.';
const secondGap = 'The parser preserves a stable cursor.';
const sourceText = [cited + '.', gap, secondGap].join(' ');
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
    {
      sourceId: 'parser-v2-unmatched',
      work: 'arxiv:2401.01234v2',
      authorization: 'operator-selected',
      kind: 'source-text',
      text: 'The later parser needs a different tokenization strategy.',
      section: 'Synthetic v2 features',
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
const files = (bundle = snapshot, twoGaps = false) => ({
  'main.tex':
    '\\documentclass{article}\n\\begin{document}\n\\input{section}\n\\bibliography{refs}\n\\end{document}\n',
  'section.tex': [
    'Outside section \\cite{parser}.',
    '',
    cited + ' \\cite{parser}.',
    '',
    twoGaps ? gap + ' ' + secondGap : gap,
    '',
    'Our implementation records its own timing.',
  ].join('\n'),
  'refs.bib':
    '@article{parser,title={Synthetic parser features},author={Example, A},year={2024},eprint={2401.01234v1},archivePrefix={arXiv}}',
  'rai-sources.txt': JSON.stringify(bundle),
});

it('binds the 20-tool catalog to owned supplied source versions, scoped citations, saved guidance and revocation', async () => {
  const sectionFiles = (bundle = snapshot) => files(bundle, true);
  const original = await sourceReviewAccess(sectionFiles());
  let current = original,
    actor = reviewOwner;
  let saved: ReviewCheckpoint | undefined;
  const publicEvidence = createPublicIndexEvidence({
    async fetch(input) {
      const url = new URL(input instanceof Request ? input.url : String(input));
      if (url.origin === 'https://export.arxiv.org')
        return new Response(
          '<feed xmlns="http://www.w3.org/2005/Atom" xmlns:o="http://a9.com/-/spec/opensearch/1.1/"><o:totalResults>0</o:totalResults></feed>',
        );
      if (url.origin !== 'https://api.crossref.org')
        throw new Error('PUBLIC_FIXTURE_ORIGIN');
      const record = {
        DOI: '10.1234/synthetic.parser',
        title: ['Public fixture parser'],
        author: [{ given: 'Example', family: 'Tester' }],
        published: { 'date-parts': [[2024]] },
        'container-title': ['Synthetic publication'],
        type: 'journal-article',
        abstract: gap,
      };
      return Response.json(
        url.search
          ? {
              status: 'ok',
              'message-type': 'work-list',
              message: { items: [record] },
            }
          : { status: 'ok', 'message-type': 'work', message: record },
      );
    },
  });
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
      evidence: publicEvidence,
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
    // The HTTP gateway preflight must ask for the same scope each tool declares.
    for (const tool of tools) {
      const declared = (
        tool._meta as { securitySchemes?: { scopes?: string[] }[] } | undefined
      )?.securitySchemes?.[0]?.scopes?.[0];
      expect(declared, tool.name).toMatch(/^rai:(read|write)$/u);
      expect(mcpToolCallScope(tool.name), tool.name).toBe(declared);
    }
    const evidenceTool = tools.find(
      (tool) => tool.name === 'rai_project_review_inspect_evidence',
    )!;
    expect(evidenceTool.description).toContain('input {selectionId}');
    expect(evidenceTool.inputSchema.properties?.input).toMatchObject({
      anyOf: [
        {
          properties: { selectionId: expect.any(Object) },
          additionalProperties: false,
        },
        {
          properties: { searchTerms: expect.any(Object) },
          additionalProperties: false,
        },
        {
          properties: {
            searchTerms: expect.any(Object),
            discoveryOnly: { const: true },
          },
          additionalProperties: false,
        },
        {
          properties: { candidateId: expect.any(Object) },
          additionalProperties: false,
        },
      ],
    });
    const openSelected = () =>
      reviews.open(
        reviewOwner,
        {
          projectId: current.project.id,
          snapshotId: current.snapshot.id,
          selection: { file: 'section.tex', startLine: 3, endLine: 5 },
        },
        AbortSignal.timeout(10000),
      );
    const opened = await openSelected();
    const ref = { reviewId: opened.reviewId, revision: opened.revision };
    expect(opened.surfaceVersion).toBe('owned-source-review@4');
    expect(opened.capabilities.suppliedSourceBundle).toBe(true);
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
    async function recordGaps(currentRef: typeof ref) {
      const batch = (
        await reviews.nextBatch(
          reviewOwner,
          currentRef,
          AbortSignal.timeout(10000),
        )
      ).batch!;
      await reviews.recordAssessment(
        reviewOwner,
        {
          ...currentRef,
          assessment: {
            revision: currentRef.revision,
            batchId: batch.id,
            attribution: { host: 'fixture', model: 'no-inference' },
            paragraphs: batch.paragraphs.map((p) => ({
              paragraphId: p.id,
              findings: [gap, secondGap]
                .filter((claim) => p.text.includes(claim))
                .map((claim) => ({
                  claim,
                  kind: 'uncited-claim',
                  reason: 'Declared synthetic feature.',
                  ambiguous: false,
                })),
            })),
          },
        },
        AbortSignal.timeout(10000),
      );
    }
    await recordGaps(ref);
    const view = await reviews.operatorView(
      reviewOwner,
      ref,
      AbortSignal.timeout(10000),
    );
    const findings = view.page.items.map((item) => item.finding.gap);
    expect(findings.map((finding) => finding.claim)).toEqual([gap, secondGap]);
    const claimId = findings[0]!.id;
    const evidence = await reviews.inspectEvidence(
      reviewOwner,
      { ...ref, claimId, input: { searchTerms: 'incremental updates' } },
      AbortSignal.timeout(10000),
    );
    expect(
      evidence.candidates.some((c) => c.inspectedText?.includes(gap)),
    ).toBe(true);
    expect(evidence.candidates[0]?.limitations).toContain(
      'metadata-trusted-host-supplied-not-independently-attested',
    );
    const receipt = { selectionId: window.selectionId };
    const gapWindowIds = new Set<string>();
    for (const finding of findings) {
      const reuse = await call('inspect_evidence', {
        ...ref,
        claimId: finding.id,
        input: receipt,
      });
      const candidates = reuse.candidates as SourceEvidence[];
      expect(candidates).toHaveLength(1);
      const candidate = candidates[0]!;
      gapWindowIds.add(candidate.id);
      expect(candidate).toMatchObject({
        claimId: finding.id,
        scope: 'full-text-passage',
        support: 'not-assessed',
        inspectedWork: window.work,
        inspectedText: window.text,
        record: { arxivId: '2401.01234v1', version: 1 },
        passage: {
          locator:
            'Source ' +
            window.sourceId +
            ' sha256 ' +
            window.sourceTextSha256 +
            ' UTF16 ' +
            window.start +
            ':' +
            window.end,
        },
      });
      await call('record_evidence_assessment', {
        ...ref,
        claimId: finding.id,
        evidenceId: candidate.id,
        assessment: {
          attribution: { host: 'fixture', model: 'no-inference' },
          answer: {
            label: 'supported',
            explanation: 'Matching synthetic feature.',
            sentenceQuotes: [{ text: finding.claim }],
            abstractQuotes: [{ text: finding.claim }],
          },
        },
      });
      const preview = await call('preview_citation', {
        ...ref,
        claimId: finding.id,
        evidenceId: candidate.id,
        templateId: 'source-test@1',
      });
      expect(preview.status).toBe('proposed');
    }
    expect(gapWindowIds.size).toBe(2);
    for (const injected of [
      { ...receipt, doi: '10.0000/forged' },
      { ...receipt, searchTerms: 'also search' },
      { ...receipt, work: 'arxiv:2401.01234v2', text: 'Injected' },
    ]) {
      expect(
        (
          await client.callTool({
            name: 'rai_project_review_inspect_evidence',
            arguments: { ...ref, claimId, input: injected },
          })
        ).isError,
      ).toBe(true);
    }

    await expect(
      reviews.inspectEvidence(
        reviewOwner,
        { ...ref, claimId, input: { searchTerms: gap, discoveryOnly: true } },
        AbortSignal.timeout(10000),
      ),
    ).rejects.toThrow('INVALID_INPUT');
    expect(publicEvidence.usage().requests).toBe(0);

    const read = await call('source_text', {
      ...ref,
      request: { operation: 'read', sourceId: 'parser-v2-unmatched', start: 0 },
    });
    const unbound = await call('inspect_evidence', {
      ...ref,
      claimId,
      input: {
        selectionId: (read.window as { selectionId: string }).selectionId,
      },
    });
    expect(unbound.candidates).toEqual([]);
    expect(unbound.limitations).toContain('source-window-identity-unavailable');

    const freshGeneration = await openSelected();
    expect(freshGeneration.revision).toBe(ref.revision);
    const freshRef = {
      reviewId: freshGeneration.reviewId,
      revision: freshGeneration.revision,
    };
    await recordGaps(freshRef);
    await expect(
      reviews.inspectEvidence(
        reviewOwner,
        { ...freshRef, claimId, input: receipt },
        AbortSignal.timeout(10000),
      ),
    ).rejects.toThrow('INVALID_SOURCE_SELECTION');

    await call('save', ref);
    expect(saved?.citedReview?.records).toHaveLength(1);
    expect(saved?.citedReview?.records[0]?.evidence?.inspectedText).toBe(
      sourceText,
    );
    actor = otherReviewOwner;
    expect(
      (
        await client.callTool({
          name: 'rai_project_review_inspect_evidence',
          arguments: { ...ref, claimId, input: receipt },
        })
      ).isError,
    ).toBe(true);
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
      sectionFiles({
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
      reviews.inspectEvidence(
        reviewOwner,
        { ...ref, claimId, input: receipt },
        AbortSignal.timeout(10000),
      ),
    ).rejects.toThrow('OWNED_REVIEW_STALE');
    const restored = await sourceReviewAccess(sectionFiles());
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

    const {
      'main.tex': main,
      'section.tex': section,
      'refs.bib': bib,
    } = sectionFiles();
    current = await sourceReviewAccess({
      'main.tex': main,
      'section.tex': section,
      'refs.bib': bib,
    });
    const noBundle = await openSelected();
    expect(noBundle.capabilities).toMatchObject({
      suppliedSources: true,
      suppliedSourceBundle: false,
      sourceIdentityMode: 'configured-adapter',
    });
    const publicRef = {
      reviewId: noBundle.reviewId,
      revision: noBundle.revision,
    };
    await recordGaps(publicRef);
    await expect(
      reviews.inspectEvidence(
        reviewOwner,
        { ...publicRef, claimId, input: receipt },
        AbortSignal.timeout(10000),
      ),
    ).rejects.toThrow('REVIEW_CAPABILITY_UNAVAILABLE');
    expect(publicEvidence.usage().requests).toBe(0);
    const discovered = await call('inspect_evidence', {
      ...publicRef,
      claimId,
      input: { searchTerms: 'Public fixture parser', discoveryOnly: true },
    });
    const candidate = (discovered.candidates as SourceEvidence[])[0]!;
    expect(candidate).toMatchObject({
      identity: 'unverified',
      scope: 'abstract-only',
    });
    const verified = await call('inspect_evidence', {
      ...publicRef,
      claimId,
      input: { candidateId: candidate.id },
    });
    expect(verified.candidates).toEqual([
      expect.objectContaining({
        identity: 'verified',
        scope: 'abstract-only',
        inspectedText: gap,
      }),
    ]);
    expect(publicEvidence.usage().requests).toBeGreaterThan(0);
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

it('acknowledges an already saved review while a portal poll is checking the same grant', async () => {
  const access = await sourceReviewAccess(files());
  let startPoll!: () => void;
  let finishPoll!: () => void;
  const entered = new Promise<void>((resolve) => {
    startPoll = resolve;
  });
  const release = new Promise<void>((resolve) => {
    finishPoll = resolve;
  });
  let blockNextRead = false;
  let saved = 0;
  const reviews = createOwnedReviewBridge(
    {
      async getCurrentReviewSnapshot(
        owner,
        project,
        snapshotId,
        includeArchive,
      ) {
        if (
          owner !== access.project.ownerId ||
          project !== access.project.id ||
          snapshotId !== access.snapshot.id
        )
          return;
        if (blockNextRead) {
          blockNextRead = false;
          startPoll();
          await release;
        }
        return { ...access, archive: includeArchive ? access.archive : null };
      },
    },
    {
      suppliedSources: true,
      journal: {
        async save() {
          saved++;
        },
        async list() {
          return [];
        },
        async read() {
          return undefined;
        },
      },
    },
  );
  const signal = AbortSignal.timeout(10000);
  const { reviewId, revision } = await reviews.open(
    reviewOwner,
    {
      projectId: access.project.id,
      snapshotId: access.snapshot.id,
    },
    signal,
  );
  const ref = { reviewId, revision };
  let authCalls = 0;
  let poll: ReturnType<typeof reviews.operatorView> | undefined;
  const server = new McpServer({ name: 'review-save-poll-test', version: '1' });
  registerOwnedReviewTools(server, {
    reviews,
    async authorize() {
      if (++authCalls === 2) {
        expect(saved).toBe(1);
        blockNextRead = true;
        poll = reviews.operatorView(reviewOwner, ref, signal);
        await entered;
      }
      return reviewOwner;
    },
  });
  const client = new Client({ name: 'review-save-poll-test', version: '1' });
  const [left, right] = InMemoryTransport.createLinkedPair();
  await server.connect(right);
  await client.connect(left);
  try {
    const response = await client.callTool({
      name: 'rai_project_review_save',
      arguments: ref,
    });
    expect(response.structuredContent).toMatchObject({
      status: 'ok',
      result: ref,
    });
    expect(saved).toBe(1);
    finishPoll();
    await poll;
    await expect(
      reviews.assertCurrent(reviewOwner, ref, AbortSignal.abort()),
    ).rejects.toMatchObject({ code: 'CANCELLED' });
    await expect(
      reviews.assertCurrent(reviewOwner, ref, signal),
    ).resolves.toBeUndefined();
  } finally {
    finishPoll();
    await poll;
    await client.close();
    await server.close();
    reviews.close();
  }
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
