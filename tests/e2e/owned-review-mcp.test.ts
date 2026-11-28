import { Client } from '@modelcontextprotocol/sdk/client/index.js';
import { InMemoryTransport } from '@modelcontextprotocol/sdk/inMemory.js';
import { expect, it } from 'vitest';
import { ReviewSessions } from '../../src/review-ui/service.js';
import { OwnedReviewSessions } from '../../src/citation-projects/owned-review.js';
import { readOwnedSourceDraft } from '../../src/citation-projects/review-source.js';
import { createCitationProjectServer } from '../../src/citation-projects/mcp.js';
import { createCitationProjectService } from '../../src/citation-projects/service.js';
import { McpAuthorizationError } from '../../src/mcp/authorization-error.js';
import {
  reviewOwner,
  otherReviewOwner,
  sourceReviewAccess,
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
async function harness() {
  let access: CurrentReviewSnapshot | undefined = await sourceReviewAccess(),
    actor = reviewOwner,
    unauthorized = false;
  const scopes: string[] = [];
  const reviews = new OwnedReviewSessions({
    snapshots: {
      read: async (owner, _ref, includeArchive) =>
        access && owner.subject === access.project.ownerId
          ? structuredClone({
              ...access,
              archive: includeArchive ? access.archive : null,
            })
          : undefined,
    },
    readSource: readOwnedSourceDraft,
    createEngine: () => new ReviewSessions(),
  });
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
it('runs the five hosted source-review tools over the real SDK without exposing local approval or arbitrary-draft tools', async () => {
  const h = await harness();
  try {
    expect(
      h.tools
        .filter((tool) => tool.name.startsWith('rai_project_review_'))
        .map((tool) => tool.name),
    ).toEqual([
      'rai_project_review_open',
      'rai_project_review_next_batch',
      'rai_project_review_record_assessment',
      'rai_project_review_report',
      'rai_project_review_export',
    ]);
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
      schemaVersion: 'rai-owned-review-export@1',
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
