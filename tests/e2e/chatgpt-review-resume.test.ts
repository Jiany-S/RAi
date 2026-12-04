import { Client } from '@modelcontextprotocol/sdk/client/index.js';
import { InMemoryTransport } from '@modelcontextprotocol/sdk/inMemory.js';
import { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js';
import { expect, it, vi } from 'vitest';
import { registerChatReviewTools } from '../../src/chatgpt-review/mcp.js';
import { createChatReviewService } from '../../src/chatgpt-review/service.js';
import { createMemoryChatReviewStore } from '../../src/chatgpt-review/state.js';
import { createCitationProjectApp } from '../../src/citation-projects/app.js';
import { createCitationProjectService } from '../../src/citation-projects/service.js';
import { createLogger } from '../../src/observability/logger.js';
import type { CitationProjectRepository } from '../../src/citation-projects/repository.js';
import { chatAccess } from '../helpers/chatgpt-review.js';
import { identityHarness } from '../helpers/identity.js';

it('lists and resumes owned reviews across HTTP, MCP and fresh service instances', async () => {
  const origin = 'https://rai.example';
  const identity = identityHarness(origin);
  const owner = await identity.login();
  identity.setSubject('auth0|foreign');
  const foreign = await identity.login();
  expect(owner.actor.subject).not.toBe(foreign.actor.subject);
  const access = await chatAccess('latex');
  const projectId = access.project.id;
  access.project.ownerId = owner.actor.subject;
  const snapshots = {
    async getCurrentReviewSnapshot(
      actor: string,
      project: string,
      snapshot: string,
    ) {
      if (
        actor === owner.actor.subject &&
        project === projectId &&
        snapshot === access.snapshot.id
      )
        return access;
      return undefined;
    },
  };
  const store = createMemoryChatReviewStore(async (actor, project) => {
    if (actor !== owner.actor.subject || project !== projectId)
      return undefined;
    return {
      project: {
        id: projectId,
        title: access.project.title,
        activeSnapshotId: access.project.activeSnapshotId,
        sourceGeneration: access.sourceGeneration ?? 0,
      },
      source: {
        rawHash: access.snapshot.rawHash,
        derivedHash: access.snapshot.derivedHash!,
      },
    };
  });
  let clock = Date.UTC(2026, 11, 4);
  const initial = createChatReviewService({
    snapshots,
    store,
    now: () => new Date(clock++),
  });
  const openInput = { projectId, snapshotId: access.snapshot.id };
  const signal = new AbortController().signal;
  const a = await initial.open(owner.actor, openInput, signal);
  const b = await initial.open(owner.actor, openInput, signal);
  const work = await initial.work(
    owner.actor,
    { handle: a.ref.handle },
    signal,
  );
  const assessed = await initial.record(
    owner.actor,
    {
      handle: a.ref.handle,
      expectedVersion: a.ref.version,
      batchId: work.batch!.id,
      assessments: work.batch!.units.map(({ id }) => ({
        unitId: id,
        findings: [],
      })),
    },
    signal,
  );
  const fresh = createChatReviewService({ snapshots, store });
  const open = vi.spyOn(fresh, 'open');
  const app = createCitationProjectApp({
    origin,
    logger: createLogger('silent'),
    readiness: { check: async () => {} },
    identity: identity.service,
    service: createCitationProjectService({} as CitationProjectRepository),
    chatReviews: fresh,
  });
  const server = new McpServer({ name: 'rai-resume-test', version: '1' });
  let actor = owner.actor;
  registerChatReviewTools(server, {
    origin,
    html: '<!doctype html><main id="root">RAi</main>',
    reviews: fresh,
    authorize: async () => actor,
  });
  const client = new Client({ name: 'rai-resume-test', version: '1' });
  const [left, right] = InMemoryTransport.createLinkedPair();
  await server.connect(right);
  await client.connect(left);
  const url = '/api/citation-projects/' + projectId + '/chat-reviews?limit=1';
  const headers = {
    host: 'rai.example',
    cookie: identity.service.sessionCookieName + '=' + owner.session,
  };
  const list = (input: Record<string, unknown>) =>
    client.callTool({ name: 'rai_review_list', arguments: input });
  try {
    const result = await app.inject({ url, headers });
    expect(result.statusCode).toBe(200);
    const page = result.json();
    expect(page).toEqual({
      schemaVersion: 'rai-review-list@1',
      project: {
        id: projectId,
        title: access.project.title,
        activeSnapshotId: access.snapshot.id,
        sourceGeneration: 0,
      },
      reviews: [
        {
          handle: a.ref.handle,
          version: assessed.ref.version,
          savedAt: assessed.saved.at,
          manuscript: { name: a.manuscript.name, format: 'latex' },
          sourceStatus: 'current',
        },
      ],
      nextCursor: expect.any(String),
    });
    const tool = await list({ projectId, limit: 1 });
    expect(tool.structuredContent).toEqual({ status: 'ok', result: page });
    expect(tool._meta).toBeUndefined();
    const next = await app.inject({
      url: url + '&after=' + page.nextCursor,
      headers,
    });
    expect(next.json()).toMatchObject({
      reviews: [{ handle: b.ref.handle }],
      nextCursor: null,
    });
    const reopened = await client.callTool({
      name: 'rai_review_panel',
      arguments: { handle: a.ref.handle },
    });
    expect(reopened.structuredContent).toMatchObject({
      review: { ref: assessed.ref, progress: assessed.progress },
    });
    expect(open).not.toHaveBeenCalled();
    expect(await fresh.list(owner.actor, { projectId }, signal)).toMatchObject({
      reviews: [{ handle: a.ref.handle }, { handle: b.ref.handle }],
    });

    const unauthorized = await app.inject({
      url,
      headers: { host: 'rai.example' },
    });
    expect(unauthorized.statusCode).toBe(401);
    expect(unauthorized.json()).toEqual({ code: 'UNAUTHORIZED' });
    const denied = await app.inject({
      url: url + '&after=' + page.nextCursor,
      headers: {
        ...headers,
        cookie: identity.service.sessionCookieName + '=' + foreign.session,
      },
    });
    expect(denied.statusCode).toBe(404);
    expect(denied.json()).toEqual({ code: 'REVIEW_NOT_FOUND' });
    actor = foreign.actor;
    expect((await list({ projectId, after: page.nextCursor })).content).toEqual(
      [{ type: 'text', text: '{"status":"error","code":"REVIEW_NOT_FOUND"}' }],
    );
    actor = owner.actor;
    await initial.open(owner.actor, openInput, signal);
    const afterWrite = await app.inject({
      url: url + '&after=' + page.nextCursor,
      headers,
    });
    expect(afterWrite.statusCode).toBe(409);
    expect(afterWrite.json()).toEqual({ code: 'REVIEW_LIST_CHANGED' });
    const refreshed = (await app.inject({ url, headers })).json();
    access.sourceGeneration = 1;
    const changed = await app.inject({
      url: url + '&after=' + refreshed.nextCursor,
      headers,
    });
    expect(changed.statusCode).toBe(409);
    expect(changed.json()).toEqual({ code: 'REVIEW_LIST_CHANGED' });
    expect((await app.inject({ url, headers })).json()).toMatchObject({
      reviews: [{ sourceStatus: 'stale' }],
    });
    await expect(
      fresh.panel(owner.actor, { handle: a.ref.handle }, signal),
    ).rejects.toMatchObject({ code: 'REVIEW_STALE' });
  } finally {
    await client.close();
    await server.close();
    await app.close();
  }
});
