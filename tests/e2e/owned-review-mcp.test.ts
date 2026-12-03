import { createHash } from 'node:crypto';
import { Client } from '@modelcontextprotocol/sdk/client/index.js';
import { InMemoryTransport } from '@modelcontextprotocol/sdk/inMemory.js';
import { expect, it } from 'vitest';
import { createOwnedReviewBridge } from '../../src/citation-projects/review-composition.js';
import type { ReviewJournal } from '../../src/citation-projects/review-journal.js';
import { createCitationProjectServer } from '../../src/citation-projects/mcp.js';
import { createCitationProjectService } from '../../src/citation-projects/service.js';
import { McpAuthorizationError } from '../../src/mcp/authorization-error.js';
import {
  reviewOwner,
  otherReviewOwner,
  sourceReviewAccess,
  sourceFiles,
  warningHeavySources,
} from '../helpers/owned-review.js';
import type {
  CurrentReviewSnapshot,
  CitationProjectRepository,
} from '../../src/citation-projects/repository.js';

function result<T>(value: Awaited<ReturnType<Client['callTool']>>): T {
  expect(value.isError).not.toBe(true);
  return (value.structuredContent as { result: T }).result;
}
function code(value: Awaited<ReturnType<Client['callTool']>>) {
  expect(value.isError).toBe(true);
  expect(value.structuredContent).toBeUndefined();
  return JSON.parse((value.content as { text: string }[])[0]!.text)
    .code as string;
}
async function harness(
  sources: Record<string, string> = sourceFiles,
  journal?: ReviewJournal,
) {
  let access: CurrentReviewSnapshot | undefined =
      await sourceReviewAccess(sources),
    actor = reviewOwner,
    unauthorized = false;
  const scopes: string[] = [];
  const reviews = createOwnedReviewBridge(
    {
      async getCurrentReviewSnapshot(
        owner,
        projectId,
        snapshotId,
        includeArchive,
      ) {
        if (
          !access ||
          access.project.ownerId !== owner ||
          access.project.id !== projectId ||
          access.snapshot.id !== snapshotId
        )
          return undefined;
        return structuredClone({
          ...access,
          archive: includeArchive ? access.archive : null,
        });
      },
    },
    journal ? { journal } : {},
  );
  // No project operation is used here. This throws if a review tool bypasses its dedicated port.
  const unavailable = async () => {
    throw Error('UNEXPECTED_PROJECT_REPOSITORY_CALL');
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
    authorize: async (scope) => {
      scopes.push(scope);
      if (unauthorized)
        throw new McpAuthorizationError(
          401,
          'Bearer resource_metadata="https://rai.example/.well-known/oauth-protected-resource/mcp"',
        );
      return actor;
    },
  });
  const client = new Client({ name: 'owned-review-fixture', version: '1' }),
    [left, right] = InMemoryTransport.createLinkedPair();
  await server.connect(right);
  await client.connect(left);
  const tools = (await client.listTools()).tools;
  return {
    client,
    tools,
    scopes,
    ref: { projectId: access.project.id, snapshotId: access.snapshot.id },
    actor: (value: typeof reviewOwner) => {
      actor = value;
    },
    expire: () => {
      unauthorized = true;
    },
    remove: () => {
      access = undefined;
    },
    close: async () => {
      reviews.close();
      await client.close();
      await server.close();
    },
  };
}
it('runs the nine hosted review tools over the real SDK without exposing approval or arbitrary-draft tools', async () => {
  const h = await harness();
  try {
    expect(
      h.tools
        .filter((tool) => tool.name.startsWith('rai_project_review_'))
        .map((tool) => tool.name)
        .sort(),
    ).toEqual(
      [
        'rai_project_review_save',
        'rai_project_review_inspect_evidence',
        'rai_project_review_record_evidence_assessment',
        'rai_project_review_preview_citation',
        'rai_project_review_open',
        'rai_project_review_next_batch',
        'rai_project_review_record_assessment',
        'rai_project_review_report',
        'rai_project_review_export',
      ].sort(),
    );
    expect(
      h.tools.some(
        (tool) =>
          tool.name === 'rai_review_open' ||
          /accept|apply|decision/.test(tool.name),
      ),
    ).toBe(false);
    const opened = result<{
        reviewId: string;
        revision: string;
        persistence: string;
      }>(
        await h.client.callTool({
          name: 'rai_project_review_open',
          arguments: h.ref,
        }),
      ),
      ref = { reviewId: opened.reviewId, revision: opened.revision };
    expect(opened.persistence).toBe('process-local');
    const batch = result<{
      batch: { id: string; paragraphs: { id: string; text: string }[] };
    }>(
      await h.client.callTool({
        name: 'rai_project_review_next_batch',
        arguments: ref,
      }),
    ).batch;
    const recorded = result<{
      coverage: { status: string };
      capabilities: { humanDecisions: boolean; sourceVerification: string };
    }>(
      await h.client.callTool({
        name: 'rai_project_review_record_assessment',
        arguments: {
          ...ref,
          assessment: {
            batchId: batch.id,
            revision: ref.revision,
            attribution: { host: 'SDK fixture', model: 'scripted' },
            paragraphs: batch.paragraphs.map((paragraph) => ({
              paragraphId: paragraph.id,
              findings: [],
            })),
          },
        },
      }),
    );
    expect(recorded.coverage.status).toBe('complete');
    expect(recorded.capabilities).toMatchObject({
      humanDecisions: false,
      sourceVerification: 'not-wired',
    });
    const report = result<{ page: { items: unknown[]; nextOffset: null } }>(
      await h.client.callTool({
        name: 'rai_project_review_report',
        arguments: ref,
      }),
    );
    expect(report.page).toMatchObject({ items: [], nextOffset: null });
    const exported = result<{ schemaVersion: string; status: string }>(
      await h.client.callTool({
        name: 'rai_project_review_export',
        arguments: ref,
      }),
    );
    expect(exported).toMatchObject({
      schemaVersion: 'rai-owned-review-export@3',
      status: 'unreviewed-proposal',
    });
    expect(
      h.tools.find((tool) => tool.name === 'rai_project_review_report')?._meta
        ?.securitySchemes,
    ).toEqual([{ type: 'oauth2', scopes: ['rai:read'] }]);
    expect(h.scopes).toContain('rai:write');
    expect(h.scopes).toContain('rai:read');
  } finally {
    await h.close();
  }
});
function paragraphSources(count: number) {
  return {
    'main.tex': [
      '\\documentclass{article}',
      '\\begin{document}',
      ...Array.from(
        { length: count },
        (_, index) =>
          'Authored coverage fixture paragraph ' + (index + 1) + '.',
      ),
      '\\end{document}',
    ].join('\n\n'),
  };
}

type Traversal = {
  prepared: number;
  remainingReachable: number;
  unreachable: number;
  pendingAssessment: number;
  nextAction:
    'record-assessment' | 'request-next-batch' | 'review-warnings' | 'none';
};
type OwnedSummary = {
  reviewId: string;
  revision: string;
  coverage: {
    status: 'complete' | 'partial';
    assessed: number;
    remaining: number;
    total: number;
  };
  paragraphTraversal: Traversal;
  reviewRepresentation: { parserLimits: { maxParagraphs: number } };
};
type OwnedBatch = { id: string; paragraphs: { id: string }[] };
type OwnedBatchReply = OwnedSummary & { batch: OwnedBatch | null };

async function recordFixtureBatch(
  client: Client,
  ref: { reviewId: string; revision: string },
  batch: OwnedBatch,
) {
  return result<OwnedSummary>(
    await client.callTool({
      name: 'rai_project_review_record_assessment',
      arguments: {
        ...ref,
        assessment: {
          batchId: batch.id,
          revision: ref.revision,
          attribution: { host: 'SDK fixture', model: 'authored-no-model' },
          paragraphs: batch.paragraphs.map(({ id }) => ({
            paragraphId: id,
            findings: [],
          })),
        },
      },
    }),
  );
}

it('continues the same owned review after saving the end of its findings page', async () => {
  const savedCoverage: number[] = [];
  const journal: ReviewJournal = {
    async save(_actor, checkpoint) {
      savedCoverage.push(checkpoint.report.coverage.assessed);
    },
    async list() {
      return [];
    },
    async read() {
      return undefined;
    },
  };
  const h = await harness(paragraphSources(21), journal);
  try {
    const opened = result<OwnedSummary>(
      await h.client.callTool({
        name: 'rai_project_review_open',
        arguments: h.ref,
      }),
    );
    const ref = { reviewId: opened.reviewId, revision: opened.revision };
    const next = async () =>
      result<OwnedBatchReply>(
        await h.client.callTool({
          name: 'rai_project_review_next_batch',
          arguments: { ...ref, maxParagraphs: 10, maxBytes: 24_000 },
        }),
      );
    expect(h.client.getInstructions()).toContain(
      'remainingReachable and pendingAssessment are both zero',
    );
    expect(h.client.getInstructions()).toContain(
      'same reviewId and revision with maxParagraphs 10 and maxBytes 24000',
    );
    expect(h.client.getInstructions()).toContain(
      'report.page.nextOffset applies only to that section',
    );
    expect(opened.paragraphTraversal).toEqual({
      prepared: 21,
      remainingReachable: 21,
      unreachable: 0,
      pendingAssessment: 0,
      nextAction: 'request-next-batch',
    });
    const first = await next();
    expect(first.batch?.paragraphs).toHaveLength(10);
    expect(first.paragraphTraversal).toMatchObject({
      pendingAssessment: 10,
      nextAction: 'record-assessment',
    });
    expect(
      code(
        await h.client.callTool({
          name: 'rai_project_review_next_batch',
          arguments: ref,
        }),
      ),
    ).toBe('batch-too-small');
    const recovered = await next();
    expect(recovered.batch).toEqual(first.batch);
    await recordFixtureBatch(h.client, ref, recovered.batch!);
    const report = result<
      OwnedSummary & { page: { nextOffset: number | null } }
    >(
      await h.client.callTool({
        name: 'rai_project_review_report',
        arguments: ref,
      }),
    );
    expect(report.page.nextOffset).toBeNull();
    expect(report.coverage).toMatchObject({
      status: 'partial',
      assessed: 10,
      remaining: 11,
    });
    expect(report.paragraphTraversal).toMatchObject({
      remainingReachable: 11,
      pendingAssessment: 0,
      nextAction: 'request-next-batch',
    });
    result(
      await h.client.callTool({
        name: 'rai_project_review_save',
        arguments: ref,
      }),
    );
    expect(savedCoverage).toEqual([10, 10]);
    expect(
      code(
        await h.client.callTool({
          name: 'rai_project_review_report',
          arguments: { ...ref, revision: '0'.repeat(64) },
        }),
      ),
    ).toBe('OWNED_REVIEW_STALE');
    const second = await next();
    expect(second.batch?.paragraphs).toHaveLength(10);
    expect(second.batch?.id).not.toBe(first.batch?.id);
    expect(second.paragraphTraversal.nextAction).toBe('record-assessment');
    await recordFixtureBatch(h.client, ref, second.batch!);
    const third = await next();
    expect(third.batch?.paragraphs).toHaveLength(1);
    const finished = await recordFixtureBatch(h.client, ref, third.batch!);
    expect(finished.coverage).toMatchObject({
      status: 'complete',
      assessed: 21,
    });
    expect(finished.paragraphTraversal).toMatchObject({
      remainingReachable: 0,
      pendingAssessment: 0,
      nextAction: 'none',
    });
    expect(savedCoverage).toEqual([10, 10, 20, 21]);
  } finally {
    await h.close();
  }
});

it.each([
  { units: 752, prepared: 752, nextAction: 'none', status: 'complete' },
  {
    units: 1001,
    prepared: 1000,
    nextAction: 'review-warnings',
    status: 'partial',
  },
])(
  'records exactly the reachable owned paragraphs out of $units source units',
  async ({ units, prepared, nextAction, status }) => {
    const h = await harness(paragraphSources(units));
    try {
      const opened = result<OwnedSummary>(
        await h.client.callTool({
          name: 'rai_project_review_open',
          arguments: h.ref,
        }),
      );
      const ref = { reviewId: opened.reviewId, revision: opened.revision };
      expect(opened.reviewRepresentation.parserLimits.maxParagraphs).toBe(1000);
      expect(opened.paragraphTraversal).toMatchObject({
        prepared,
        unreachable: units - prepared,
      });
      const assessed = new Set<string>();
      for (
        let batchNumber = 0;
        batchNumber <= Math.ceil(prepared / 10);
        batchNumber++
      ) {
        const page = result<OwnedBatchReply>(
          await h.client.callTool({
            name: 'rai_project_review_next_batch',
            arguments: { ...ref, maxParagraphs: 10, maxBytes: 24_000 },
          }),
        );
        if (page.batch) {
          for (const { id } of page.batch.paragraphs) {
            expect(assessed.has(id)).toBe(false);
            assessed.add(id);
          }
          await recordFixtureBatch(h.client, ref, page.batch);
        } else {
          expect(page.coverage).toEqual({
            status,
            assessed: prepared,
            total: units,
            remaining: units - prepared,
          });
          expect(page.paragraphTraversal).toEqual({
            prepared,
            remainingReachable: 0,
            unreachable: units - prepared,
            pendingAssessment: 0,
            nextAction,
          });
          break;
        }
        expect(batchNumber).toBeLessThan(Math.ceil(prepared / 10));
      }
      expect(assessed.size).toBe(prepared);
      const warnings = result<{
        page: { items: { origin: string; message: string }[] };
      }>(
        await h.client.callTool({
          name: 'rai_project_review_report',
          arguments: { ...ref, section: 'warnings' },
        }),
      );
      expect(
        warnings.page.items.some(
          ({ origin, message }) =>
            origin === 'review' && message === 'paragraph-limit',
        ),
      ).toBe(units > prepared);
    } finally {
      await h.close();
    }
  },
);

it('serves complete warning pages from a warning-heavy source ZIP through the hosted SDK contract', async () => {
  const h = await harness(warningHeavySources());
  type Warning = { origin: 'parser' | 'intake' | 'review'; message: string };
  type Page = {
    schemaVersion: string;
    warnings: { count: number; sha256: string };
    page: {
      section: string;
      offset: number;
      total: number;
      nextOffset: number | null;
      items: Warning[];
    };
  };
  try {
    const opened = result<{
      reviewId: string;
      revision: string;
      warnings: { count: number; sha256: string };
    }>(
      await h.client.callTool({
        name: 'rai_project_review_open',
        arguments: h.ref,
      }),
    );
    const ref = { reviewId: opened.reviewId, revision: opened.revision };
    expect(
      h.tools.find((tool) => tool.name === 'rai_project_review_report')
        ?._meta?.['rai/surface'],
    ).toBe('owned-source-review@3');
    expect(
      result<Page>(
        await h.client.callTool({
          name: 'rai_project_review_report',
          arguments: ref,
        }),
      ).page,
    ).toMatchObject({ section: 'findings', items: [], nextOffset: null });
    const warnings: Warning[] = [];
    let offset: number | null = 0;
    while (offset !== null) {
      const page: Page = result<Page>(
        await h.client.callTool({
          name: 'rai_project_review_report',
          arguments: { ...ref, section: 'warnings', offset, maxBytes: 6_000 },
        }),
      );
      expect(page.schemaVersion).toBe('rai-owned-review-report@3');
      expect(page.page.section).toBe('warnings');
      expect(page.page.total).toBe(opened.warnings.count);
      expect(page.warnings.sha256).toBe(opened.warnings.sha256);
      expect(Buffer.byteLength(JSON.stringify(page))).toBeLessThanOrEqual(
        6_000,
      );
      expect(page.page.items.length).toBeGreaterThan(0);
      if (page.page.nextOffset !== null)
        expect(page.page.nextOffset).toBeGreaterThan(offset);
      warnings.push(...page.page.items);
      offset = page.page.nextOffset;
    }
    expect(warnings.length).toBe(opened.warnings.count);
    expect(
      createHash('sha256').update(JSON.stringify(warnings)).digest('hex'),
    ).toBe(opened.warnings.sha256);
    expect(
      warnings.some(
        (warning) =>
          warning.origin === 'review' && warning.message.length > 240,
      ),
    ).toBe(true);
    const exported = result<Page>(
      await h.client.callTool({
        name: 'rai_project_review_export',
        arguments: { ...ref, section: 'warnings', maxBytes: 6_000 },
      }),
    );
    expect(exported.schemaVersion).toBe('rai-owned-review-export@3');
    expect(exported.warnings.sha256).toBe(opened.warnings.sha256);
    expect(exported.page.items).toEqual(
      warnings.slice(0, exported.page.items.length),
    );
    expect(
      code(
        await h.client.callTool({
          name: 'rai_project_review_export',
          arguments: { ...ref, section: 'warnings', maxBytes: 2_000 },
        }),
      ),
    ).toBe('REVIEW_PAGE_TOO_SMALL');
    h.actor(otherReviewOwner);
    expect(
      code(
        await h.client.callTool({
          name: 'rai_project_review_report',
          arguments: { ...ref, section: 'warnings' },
        }),
      ),
    ).toBe('OWNED_REVIEW_NOT_FOUND');
  } finally {
    await h.close();
  }
});
it('rejects injected ownership/approval, foreign or stale sessions and expired authorization without returning private source text', async () => {
  const h = await harness();
  try {
    expect(
      (
        await h.client.callTool({
          name: 'rai_project_review_open',
          arguments: {
            ...h.ref,
            ownerId: otherReviewOwner.subject,
            approved: true,
            draft: { sources: { 'main.tex': 'private-injected-text' } },
          },
        })
      ).isError,
    ).toBe(true);
    const opened = result<{ reviewId: string; revision: string }>(
        await h.client.callTool({
          name: 'rai_project_review_open',
          arguments: h.ref,
        }),
      ),
      ref = { reviewId: opened.reviewId, revision: opened.revision };
    h.actor(otherReviewOwner);
    expect(
      code(
        await h.client.callTool({
          name: 'rai_project_review_report',
          arguments: ref,
        }),
      ),
    ).toBe('OWNED_REVIEW_NOT_FOUND');
    h.actor(reviewOwner);
    h.remove();
    expect(
      code(
        await h.client.callTool({
          name: 'rai_project_review_report',
          arguments: ref,
        }),
      ),
    ).toBe('OWNED_REVIEW_STALE');
    const missing = await h.client.callTool({
      name: 'rai_project_review_report',
      arguments: ref,
    });
    expect(code(missing)).toBe('OWNED_REVIEW_NOT_FOUND');
    expect(JSON.stringify(missing)).not.toContain('borrowed method');
    h.expire();
    const expired = await h.client.callTool({
      name: 'rai_project_review_open',
      arguments: h.ref,
    });
    expect(expired.isError).toBe(true);
    expect(expired._meta?.['mcp/www_authenticate']).toEqual([
      'Bearer resource_metadata="https://rai.example/.well-known/oauth-protected-resource/mcp"',
    ]);
  } finally {
    await h.close();
  }
});
