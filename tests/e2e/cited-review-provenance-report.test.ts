import { afterEach, expect, it, vi } from 'vitest';
import { Client } from '@modelcontextprotocol/sdk/client/index.js';
import { InMemoryTransport } from '@modelcontextprotocol/sdk/inMemory.js';
import { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js';
import { createOwnedReviewBridge } from '../../src/citation-projects/review-composition.js';
import { registerOwnedReviewTools } from '../../src/citation-projects/review-mcp.js';
import type { ReviewCheckpoint } from '../../src/citation-projects/review-journal.js';
import {
  otherReviewOwner,
  reviewOwner,
  sourceReviewAccess,
} from '../helpers/owned-review.js';
import { createCitationReviewServer } from '../../src/mcp/tools/citation-review.js';
import { registerCitedReviewTools } from '../../src/mcp/tools/cited-review.js';
import { ReviewSessions } from '../../src/review-ui/service.js';
import { ReviewSourceSessions } from '../../src/review-ui/source-review.js';
import { createSnapshotSourceAccess } from '../../src/review-ui/source-snapshot.js';
import type { AuthorizedSourceDocument } from '../../src/references/retrieval/source-corpus.js';
import type { ResolvedRecord } from '../../src/connectors/resolver.js';

// Scripted semantic proposals exercise transport/provenance only, not real
// researcher judgments, source authenticity or human approval.
const claim = 'Prior experiments found lower latency';
const draft = {
  sources: {
    'main.tex':
      '\\documentclass{article}\n\\begin{document}\n' +
      claim +
      ' \\cite{review}.\n\\bibliography{refs}\n\\end{document}',
    'refs.bib':
      '@article{review,title={Latency review},author={Example, Alice},year={2026},doi={10.1234/review}}',
  },
};
const reviewPrefix = 'Front matter 😀\r\n';
const middlePrefix = 'Earlier page header\n';
const reviewQuote = claim + ' [7].';
const middleQuote = claim + ' [3].';
const originalQuote = claim + ' in a controlled test.';
const reviewBody =
  'Evidence summary: ' + reviewQuote + ' Additional limits apply.';
const middleBody = 'Secondary account: ' + middleQuote + ' Further context.';
const documents: AuthorizedSourceDocument[] = [
  {
    sourceId: 'review-source',
    work: 'doi:10.1234/review',
    authorization: 'operator-selected',
    role: 'secondary-report',
    section: 'Review passage',
    text: reviewPrefix + reviewBody,
    references: [
      {
        marker: '[7]',
        offset: reviewPrefix.length + reviewBody.indexOf('[7]'),
        target: {
          doi: '10.1234/middle',
          title: 'Latency middle',
          authors: ['Alice Example'],
          year: 2026,
        },
      },
    ],
  },
  {
    sourceId: 'middle-source',
    work: 'doi:10.1234/middle',
    authorization: 'operator-selected',
    role: 'secondary-report',
    section: 'Earlier report',
    text: middlePrefix + middleBody,
    references: [
      {
        marker: '[3]',
        offset: middlePrefix.length + middleBody.indexOf('[3]'),
        target: {
          doi: '10.1234/original',
          title: 'Latency original',
          authors: ['Alice Example'],
          year: 2026,
        },
      },
    ],
  },
  {
    sourceId: 'original-source',
    work: 'doi:10.1234/original',
    authorization: 'operator-selected',
    role: 'original-result',
    section: 'Original experiment',
    text: originalQuote,
  },
];
const records: ResolvedRecord[] = ['review', 'middle', 'original'].map(
  (key) => ({
    title: key === 'review' ? 'Latency review' : 'Latency ' + key,
    authors: ['Alice Example'],
    year: 2026,
    venue: null,
    type: 'article',
    doi: '10.1234/' + key,
    arxivId: null,
    source: 'crossref',
    sourceUrl: 'https://example.invalid/' + key,
    retrievedAt: '2026-11-29T00:00:00Z',
    abstract: 'Synthetic metadata abstract.',
  }),
);
type Quote = { text: string; start: number; end: number };
type FollowUp = {
  parentEvidenceId: string;
  parentMarker: { marker: string; offset: number };
  parentQuote: Quote;
  hop: number;
};
type Pair = {
  bindingId: string;
  occurrenceId: string;
  claim: { id: string };
  evidence: { id: string; inspectedText: string };
};
type FollowedPair = Pair & FollowUp;
type ReportRow = {
  pairId: string;
  bindingId: string;
  followUp: FollowUp | null;
  evidence: { id: string };
  sourceWindow: { start: number };
};
type Report = {
  records: ReportRow[];
  nextOffset: number | null;
  generation: string;
  coverage: {
    boundClaimPairs: number;
    hostAssessedClaimPairs: number;
    attributionFollowUps: number;
    hostAssessedAttributionFollowUps: number;
  };
};
const cleanups: (() => Promise<void>)[] = [];
afterEach(async () => {
  for (const close of cleanups.splice(0)) await close();
  vi.unstubAllGlobals();
});
const span = (text: string, quote: string): Quote => {
  const start = text.indexOf(quote);
  if (start < 0) throw new Error('TEST_QUOTE_NOT_FOUND');
  return { text: quote, start, end: start + quote.length };
};

async function fixture(owned = false) {
  const access = createSnapshotSourceAccess({
    schemaVersion: 'rai-source-snapshot@1',
    documents,
    records,
  });
  let authorized = access.documents;
  const sessions = new ReviewSessions();
  const sourceSessions = new ReviewSourceSessions(sessions, {
    resolution: access.resolution,
    sources: () => authorized,
  });
  const ownedDraft = owned
    ? await sourceReviewAccess({
        ...draft.sources,
        'rai-sources.txt': JSON.stringify({
          schemaVersion: 'rai-source-snapshot@1',
          documents,
          records,
        }),
      })
    : undefined;
  let actor = reviewOwner;
  let sourceGeneration = 0;
  let checkpoint: ReviewCheckpoint | undefined;
  const server = ownedDraft
    ? new McpServer({ name: 'owned-cited-provenance-test', version: '1' })
    : createCitationReviewServer(sessions);
  if (ownedDraft) {
    const reviews = createOwnedReviewBridge(
      {
        async getCurrentReviewSnapshot(
          owner,
          project,
          snapshot,
          includeArchive,
        ) {
          if (
            owner !== ownedDraft.project.ownerId ||
            project !== ownedDraft.project.id ||
            snapshot !== ownedDraft.snapshot.id
          )
            return undefined;
          return {
            ...ownedDraft,
            sourceGeneration,
            archive: includeArchive ? ownedDraft.archive : null,
          };
        },
      },
      {
        suppliedSources: true,
        journal: {
          async save(_actor, record) {
            checkpoint = structuredClone(record);
          },
          async list() {
            return [];
          },
          async read() {
            return checkpoint;
          },
        },
      },
    );
    registerOwnedReviewTools(server, {
      reviews,
      authorize: async () => actor,
    });
  } else {
    registerCitedReviewTools(server, sourceSessions);
  }
  const client = new Client({
    name: 'cited-report-provenance-test',
    version: '1',
  });
  cleanups.push(async () => {
    await client.close();
    await server.close();
    sessions.close();
  });
  const [left, right] = InMemoryTransport.createLinkedPair();
  await server.connect(right);
  await client.connect(left);
  async function call<T>(name: string, args: Record<string, unknown>) {
    const { sessionId, ...fields } = args;
    const reply = await client.callTool({
      name: ownedDraft
        ? name.replace('rai_review_', 'rai_project_review_')
        : name,
      arguments:
        ownedDraft && sessionId ? { ...fields, reviewId: sessionId } : args,
    });
    expect(reply.isError).not.toBe(true);
    const content = reply.structuredContent as { status: string; result: T };
    expect(content.status).toBe('ok');
    return {
      result: content.result,
      bytes: Buffer.byteLength(JSON.stringify(content), 'utf8'),
    };
  }
  const opened = (
    await call<{
      sessionId?: string;
      reviewId?: string;
      revision: string;
      generation: string;
    }>(
      'rai_review_open',
      ownedDraft
        ? {
            projectId: ownedDraft.project.id,
            snapshotId: ownedDraft.snapshot.id,
          }
        : { draft },
    )
  ).result;
  const ref = {
    sessionId: opened.reviewId ?? opened.sessionId!,
    revision: opened.revision,
  };
  const context = (
    await call<{ occurrences: { id: string }[] }>(
      'rai_review_cited_context',
      ref,
    )
  ).result.occurrences[0]!;
  async function selection(sourceId: string, start: number) {
    const { result } = await call<{
      window: { selectionId: string; start: number };
    }>('rai_review_source_text', {
      ...ref,
      request: { operation: 'read', sourceId, start },
    });
    return result.window;
  }
  const review = await selection('review-source', reviewPrefix.length);
  const alternative = await selection('review-source', 0);
  const middle = await selection('middle-source', middlePrefix.length);
  const original = await selection('original-source', 0);
  async function inspect(selectionId: string) {
    const { result } = await call<{ ok: true; value: Pair }>(
      'rai_review_inspect_cited',
      {
        ...ref,
        request: {
          operation: 'inspect',
          occurrenceId: context.id,
          claim: { text: claim },
          selectionId,
        },
      },
    );
    expect(result.ok).toBe(true);
    return result.value;
  }
  async function assess(pair: Pair, quote: string) {
    const { result } = await call<{ ok: boolean }>(
      'rai_review_record_cited_assessment',
      {
        ...ref,
        pairId: pair.claim.id,
        evidenceId: pair.evidence.id,
        attribution: { host: 'synthetic-test', model: 'scripted' },
        grounds: 'supporting-text',
        claimScope: 'local',
        materiality: 'substantive',
        answer: {
          label: 'supported',
          explanation: 'Scripted provenance fixture proposal.',
          sentenceQuotes: [{ text: claim }],
          abstractQuotes: [{ text: quote }],
        },
      },
    );
    expect(result.ok).toBe(true);
  }
  async function follow(parent: Pair, marker: string, selectionId: string) {
    const { result } = await call<
      { ok: true; value: FollowedPair } | { ok: false; reason: string }
    >('rai_review_inspect_cited', {
      ...ref,
      request: {
        operation: 'follow-reference',
        pairId: parent.claim.id,
        evidenceId: parent.evidence.id,
        offset: parent.evidence.inspectedText.indexOf(marker),
        intent: 'original-contribution',
        selectionId,
      },
    });
    if (!result.ok) throw new Error('TEST_FOLLOW_FAILED:' + result.reason);
    return result.value;
  }
  const direct = await inspect(review.selectionId);
  const otherSelection = await inspect(alternative.selectionId);
  await assess(direct, reviewQuote);
  const firstHop = await follow(direct, '[7]', middle.selectionId);
  await assess(firstHop, middleQuote);
  const secondHop = await follow(firstHop, '[3]', original.selectionId);
  await assess(secondHop, originalQuote);
  return {
    client,
    call,
    sessions,
    opened,
    ref,
    direct,
    otherSelection,
    firstHop,
    secondHop,
    review,
    middle,
    saved: () => checkpoint,
    revoke: () => {
      sourceGeneration++;
      authorized = [];
    },
    changeOwner: () => {
      actor = otherReviewOwner;
    },
    restoreOwner: () => {
      actor = reviewOwner;
    },
    restore: () => {
      authorized = access.documents;
    },
  };
}

it('preserves original-source lineage on the hosted profile and fences old reports', async () => {
  vi.stubGlobal('fetch', () => {
    throw new Error('UNEXPECTED_FETCH');
  });
  const f = await fixture(true);
  const report = (await f.call<Report>('rai_review_cited_report', f.ref))
    .result;
  expect(report.coverage).toMatchObject({
    attributionFollowUps: 2,
    hostAssessedAttributionFollowUps: 2,
  });
  const lineage = {
    parentEvidenceId: f.firstHop.evidence.id,
    parentMarker: { marker: '[3]', offset: middleBody.indexOf('[3]') },
    parentQuote: span(middleBody, middleQuote),
    hop: 2,
  };
  expect(
    report.records.find((row) => row.evidence.id === f.secondHop.evidence.id)
      ?.followUp,
  ).toEqual(lineage);
  await f.call('rai_review_save', f.ref);
  expect(f.saved()?.report.decisions).toEqual([]);
  expect(
    f
      .saved()
      ?.citedReview?.records.find(
        (row) => row.evidence?.id === f.secondHop.evidence.id,
      ),
  ).toMatchObject({
    followUp: lineage,
    evidence: { inspectedText: originalQuote },
  });
  const read = () =>
    f.client.callTool({
      name: 'rai_project_review_cited_report',
      arguments: { reviewId: f.ref.sessionId, revision: f.ref.revision },
    });
  f.changeOwner();
  const denied = await read();
  expect(denied.isError).toBe(true);
  expect(JSON.stringify(denied)).not.toContain(originalQuote);
  f.restoreOwner();
  f.revoke();
  const stale = await read();
  expect(stale.isError).toBe(true);
  expect(JSON.stringify(stale)).toContain('OWNED_REVIEW_STALE');
  expect(JSON.stringify(stale)).not.toContain(originalQuote);
});

it('reconstructs shared bindings and exact two-hop provenance from bounded real SDK report pages', async () => {
  const fetcher = vi.fn(() => {
    throw new Error('UNEXPECTED_FETCH');
  });
  vi.stubGlobal('fetch', fetcher);
  const f = await fixture();
  expect(f.direct.claim.id).not.toBe(f.otherSelection.claim.id);
  expect(f.direct.bindingId).toBe(f.otherSelection.bindingId);
  expect(f.review.start).toBeGreaterThan(0);
  expect(f.middle.start).toBeGreaterThan(0);
  expect(f.firstHop).toMatchObject({
    parentEvidenceId: f.direct.evidence.id,
    parentMarker: { marker: '[7]', offset: reviewBody.indexOf('[7]') },
    parentQuote: span(reviewBody, reviewQuote),
    hop: 1,
  });
  expect(f.secondHop).toMatchObject({
    parentEvidenceId: f.firstHop.evidence.id,
    parentMarker: { marker: '[3]', offset: middleBody.indexOf('[3]') },
    parentQuote: span(middleBody, middleQuote),
    hop: 2,
  });
  const all = await f.call<Report>('rai_review_cited_report', {
    ...f.ref,
    maxPairs: 10,
    maxBytes: 48_000,
  });
  const sizes: number[] = [];
  for (let offset = 0; offset < 4; offset++) {
    const single = await f.call<Report>('rai_review_cited_report', {
      ...f.ref,
      offset,
      maxPairs: 1,
      maxBytes: 48_000,
    });
    sizes.push(single.bytes);
  }
  const maxBytes = Math.max(...sizes);
  expect(all.bytes).toBeGreaterThan(maxBytes);
  const rows: ReportRow[] = [];
  let offset: number | null = 0,
    pages = 0;
  while (offset !== null) {
    const page: { result: Report; bytes: number } = await f.call<Report>(
      'rai_review_cited_report',
      {
        ...f.ref,
        offset,
        maxPairs: 10,
        maxBytes,
      },
    );
    expect(page.bytes).toBeLessThanOrEqual(maxBytes);
    expect(page.result.generation).toBe(f.opened.generation);
    rows.push(...page.result.records);
    if (page.result.nextOffset !== null)
      expect(page.result.nextOffset).toBeGreaterThan(offset);
    offset = page.result.nextOffset;
    pages++;
  }
  expect(pages).toBeGreaterThan(1);
  expect(rows).toEqual(all.result.records);
  expect(rows).toHaveLength(4);
  const inspected = [f.direct, f.otherSelection, f.firstHop, f.secondHop];
  expect(rows.map((row) => row.bindingId)).toEqual(
    inspected.map((pair) => pair.bindingId),
  );
  expect(rows.map((row) => row.pairId)).toEqual(
    inspected.map((pair) => pair.claim.id),
  );
  expect(rows.slice(0, 2).map((row) => row.followUp)).toEqual([null, null]);
  for (const [row, pair] of [
    [rows[2]!, f.firstHop],
    [rows[3]!, f.secondHop],
  ] as const) {
    expect(row.followUp).toEqual({
      parentEvidenceId: pair.parentEvidenceId,
      parentMarker: pair.parentMarker,
      parentQuote: pair.parentQuote,
      hop: pair.hop,
    });
    expect(
      rows.find(
        (parent) => parent.evidence.id === row.followUp!.parentEvidenceId,
      ),
    ).toBeDefined();
  }
  expect(all.result.coverage).toMatchObject({
    boundClaimPairs: 1,
    hostAssessedClaimPairs: 1,
    attributionFollowUps: 2,
    hostAssessedAttributionFollowUps: 2,
  });
  const terminal = await f.call<Report>('rai_review_cited_report', {
    ...f.ref,
    offset: 4,
    maxBytes,
  });
  expect(terminal.result.records).toEqual([]);
  expect(terminal.result.nextOffset).toBeNull();
  const tooSmall = await f.client.callTool({
    name: 'rai_review_cited_report',
    arguments: { ...f.ref, maxBytes: 1000 },
  });
  expect(tooSmall.isError).toBe(true);
  expect(tooSmall.structuredContent).toMatchObject({
    code: 'CITED_REPORT_TOO_LARGE',
  });
  expect(f.sessions.report(f.ref).decisions).toEqual([]);
  expect(fetcher).not.toHaveBeenCalled();
});

it('does not replay exported lineage after edit/revert or a latched source-grant revocation', async () => {
  const f = await fixture();
  expect(
    (await f.call<Report>('rai_review_cited_report', f.ref)).result.records,
  ).toHaveLength(4);
  const changed = f.sessions.edit({
    ...f.ref,
    generation: f.opened.generation,
    draft: {
      sources: {
        ...draft.sources,
        'main.tex': draft.sources['main.tex'] + '\n% changed',
      },
    },
  });
  const stale = await f.client.callTool({
    name: 'rai_review_cited_report',
    arguments: f.ref,
  });
  expect(stale.isError).toBe(true);
  expect(stale.structuredContent).toMatchObject({ code: 'STALE_REVISION' });
  const reverted = f.sessions.edit({
    sessionId: f.ref.sessionId,
    revision: changed.revision,
    generation: changed.generation,
    draft,
  });
  expect(reverted.revision).toBe(f.ref.revision);
  const fresh = (await f.call<Report>('rai_review_cited_report', f.ref)).result;
  expect(fresh.generation).not.toBe(f.opened.generation);
  expect(fresh.records).toEqual([]);
  expect(fresh.coverage.attributionFollowUps).toBe(0);
  f.revoke();
  const revoked = await f.client.callTool({
    name: 'rai_review_cited_report',
    arguments: f.ref,
  });
  expect(revoked.isError).toBe(true);
  expect(revoked.structuredContent).toMatchObject({
    code: 'SOURCE_SCOPE_CHANGED',
  });
  f.restore();
  const restored = await f.client.callTool({
    name: 'rai_review_cited_report',
    arguments: f.ref,
  });
  expect(restored.isError).toBe(true);
  expect(restored.structuredContent).toMatchObject({
    code: 'SOURCE_SCOPE_CHANGED',
  });
});
