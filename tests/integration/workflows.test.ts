import { randomUUID } from 'node:crypto';
import { readFile } from 'node:fs/promises';
import { createPostgresDraftRepository } from '../../src/db/repositories/drafts.js';
import { spawnSync } from 'node:child_process';
import { afterAll, beforeAll, beforeEach, expect, it } from 'vitest';
import { PostgreSqlContainer } from '@testcontainers/postgresql';
import type { StartedPostgreSqlContainer } from '@testcontainers/postgresql';
import { migrate } from 'drizzle-orm/node-postgres/migrator';
import { and, eq, sql } from 'drizzle-orm';
import { Client } from '@modelcontextprotocol/sdk/client/index.js';
import { InMemoryTransport } from '@modelcontextprotocol/sdk/inMemory.js';
import { createDatabase } from '../../src/db/client.js';
import { replyDrafts, humanReviewProofs } from '../../src/db/schema/drafts.js';
import { composePlatform } from '../../src/composition.js';
import { createLogger } from '../../src/observability/logger.js';
import { loadConfig } from '../../src/security/config.js';
import { resolveReviewActor } from '../../src/security/review-credential.js';
import { createApp } from '../../src/app.js';
import { createMcpServer } from '../../src/mcp/server.js';
import { createOfflinePaperProvider } from '../../src/connectors/openalex/offline.js';
import { hashToken } from '../../src/domain/approvals/token.js';
import type {
  WorkflowInput,
  WorkflowOutput,
} from '../../src/workflows/contracts.js';
import type { DraftModel } from '../../src/workflows/academic-inbox/model.js';
import {
  alice,
  bob,
  aliceToken,
  context,
  profile,
} from '../helpers/platform.js';
import { fixture } from '../helpers/email.js';
import { work, recordedAt } from '../helpers/openalex.js';

let container: StartedPostgreSqlContainer;
let database: ReturnType<typeof createDatabase>;
let now = new Date('2026-10-15T10:00:00Z');
const logger = createLogger('silent');
function composition(model?: DraftModel) {
  return composePlatform(
    database,
    loadConfig({
      DATABASE_URL: container.getConnectionUri(),
      RAI_AUTH_TOKENS: JSON.stringify([{ ...alice, token: aliceToken }]),
      OPERATION_TIMEOUT_MS: '5000',
    }),
    logger,
    { clock: () => now, ...(model ? { model } : {}) },
  );
}
beforeAll(async () => {
  container = await new PostgreSqlContainer('postgres:17-alpine').start();
  database = createDatabase(container.getConnectionUri(), 2000, logger);
  await migrate(database.db, { migrationsFolder: 'src/db/migrations' });
  await migrate(database.db, { migrationsFolder: 'src/db/migrations' });
});
beforeEach(() => {
  now = new Date('2026-10-15T10:00:00Z');
});
afterAll(async () => {
  await database?.close();
  await container?.stop();
});
async function setup(model?: DraftModel) {
  const composed = composition(model);
  const project = await composed.platform.create(context(), profile);
  const imported = await composed.platform.run(context(), 'importEmail', {
    projectId: project.id,
    authorized: true,
    eml: fixture,
  });
  const draft = await composed.platform.run(context(), 'draftReply', {
    projectId: project.id,
    emailId: imported.email.id,
    expectedProjectVersion: project.version,
    mode: 'offline_template',
  });
  return { ...composed, project, imported, draft };
}
async function proof(
  h: Awaited<ReturnType<typeof setup>>,
  decision: 'approve' | 'reject' = 'approve',
): Promise<WorkflowInput<'reviewDraft'>> {
  const request = {
    projectId: h.project.id,
    draftId: h.draft.draftId,
    expectedProjectVersion: h.project.version,
    contentHash: h.draft.contentHash,
  };
  // Explicitly simulated trusted human channel for synthetic test data, not an agent-issued proof.
  const token = await h.drafts.issueProof(context(), request);
  return {
    ...request,
    decision,
    decisionId: randomUUID(),
    humanReviewToken: token,
  };
}

it('supports readiness and the complete edited human-review flow under separated database capabilities', async () => {
  await database.pool.query(
    await readFile('deploy/database-roles.sql', 'utf8'),
  );
  const h = await setup();
  const url = new URL(container.getConnectionUri());
  url.searchParams.set('options', '-c role=rai_web_runtime');
  const web = createDatabase(url.href, 2000, logger);
  url.searchParams.set('options', '-c role=rai_review_runtime');
  const reviewer = createDatabase(url.href, 2000, logger);
  try {
    await expect(
      web.checkSchema(['users', 'mcp_authorizations'], 8),
    ).resolves.toBeUndefined();
    await expect(web.checkRuntimeRole()).resolves.toBeUndefined();
    const drafts = createPostgresDraftRepository(reviewer.db, () => now);
    const edited = await drafts.edit(context(), {
      projectId: h.project.id,
      draftId: h.draft.draftId,
      contentHash: h.draft.contentHash,
      content: 'Synthetic text explicitly edited by the human review fixture.',
    });
    const input = {
      projectId: h.project.id,
      draftId: edited.id,
      expectedProjectVersion: 1,
      contentHash: edited.contentHash,
    };
    const token = await drafts.issueProof(context(), input);
    expect(
      await drafts.review(context(), {
        ...input,
        decision: 'reject',
        decisionId: randomUUID(),
        humanReviewToken: token,
      }),
    ).toMatchObject({ status: 'rejected', delivery: 'internal_only' });
  } finally {
    await web.close();
    await reviewer.close();
  }
});

it('runs the joint synthetic REST/MCP flow with explicit offline evidence and internal decisions', async () => {
  const composed = composition();
  const app = createApp({ logger, readiness: database, ...composed });
  const server = createMcpServer({ platform: composed.platform, actor: alice });
  const client = new Client({ name: 'joint-workflow-fixture', version: '1' });
  const [ct, st] = InMemoryTransport.createLinkedPair();
  const headers = { authorization: 'Bearer ' + aliceToken };
  try {
    await server.connect(st);
    await client.connect(ct);
    const created = await app.inject({
      method: 'POST',
      url: '/v1/projects',
      headers,
      payload: profile,
    });
    expect(created.statusCode).toBe(201);
    const project = created.json();
    const radar = await client.callTool({
      name: 'rai_research_radar',
      arguments: { projectId: project.id, mode: 'offline', limit: 3 },
    });
    expect(radar.isError).not.toBe(true);
    expect(radar.structuredContent).toMatchObject({
      mode: 'offline',
      retrieval: { status: 'complete', warnings: [] },
      usage: { provider: 'offline_fixture', costUsd: 0 },
    });
    const importedResponse = await app.inject({
      method: 'POST',
      url: `/v1/projects/${project.id}/emails/import`,
      headers,
      payload: { authorized: true, eml: fixture },
    });
    expect(importedResponse.statusCode).toBe(200);
    const imported = importedResponse.json<WorkflowOutput<'importEmail'>>();
    const drafted = await client.callTool({
      name: 'rai_reply_draft',
      arguments: {
        projectId: project.id,
        emailId: imported.email.id,
        expectedProjectVersion: 1,
        mode: 'offline_template',
      },
    });
    expect(drafted.isError).not.toBe(true);
    const draft = drafted.structuredContent as WorkflowOutput<'draftReply'>;
    expect(draft).toMatchObject({
      status: 'pending_review',
      content: { trust: 'untrusted' },
      usage: { provider: 'offline_template', costUsd: 0 },
    });
    expect(JSON.stringify(draft)).not.toContain('humanReviewToken');
    const request = {
      projectId: project.id,
      draftId: draft.draftId,
      expectedProjectVersion: 1,
      contentHash: draft.contentHash,
    };
    const token = await composed.drafts.issueProof(context(), request);
    const reviewed = await app.inject({
      method: 'POST',
      url: `/v1/projects/${project.id}/drafts/${draft.draftId}/review`,
      headers,
      payload: {
        expectedProjectVersion: 1,
        contentHash: draft.contentHash,
        decisionId: randomUUID(),
        decision: 'reject',
        humanReviewToken: token,
      },
    });
    expect(reviewed.statusCode).toBe(200);
    expect(reviewed.json()).toMatchObject({
      status: 'rejected',
      delivery: 'internal_only',
      usage: { provider: 'internal_review', costUsd: 0 },
    });
    const stored = await composed.drafts.getOwned(
      context(),
      project.id,
      draft.draftId,
    );
    expect(stored?.status).toBe('rejected');
    const [storedProof] = await database.db
      .select()
      .from(humanReviewProofs)
      .where(eq(humanReviewProofs.tokenHash, hashToken(token)));
    expect(storedProof?.consumedAt).toBeInstanceOf(Date);
    expect(JSON.stringify(storedProof)).not.toContain(token);
    const tools = await client.listTools();
    expect(
      tools.tools.some((tool) => /proof|token|send/i.test(tool.name)),
    ).toBe(false);
    expect(
      (await app.inject({ method: 'POST', url: '/send', headers, payload: {} }))
        .statusCode,
    ).toBe(404);
  } finally {
    await app.close();
    await client.close();
    await server.close();
  }
});

it('preserves partial retrieval warnings through both production REST and MCP schemas', async () => {
  const base = composition();
  const config = loadConfig({
    DATABASE_URL: container.getConnectionUri(),
    RAI_AUTH_TOKENS: JSON.stringify([{ ...alice, token: aliceToken }]),
  });
  const partial = composePlatform(database, config, logger, {
    papers: {
      offline: createOfflinePaperProvider({
        id: 'partial-fixture',
        recordedAt,
        works: [{}, work()],
      }),
    },
  });
  const project = await base.platform.create(context(), profile);
  const app = createApp({ logger, readiness: database, ...partial });
  const server = createMcpServer({ platform: partial.platform, actor: alice });
  const client = new Client({ name: 'partial-fixture', version: '1' });
  const [ct, st] = InMemoryTransport.createLinkedPair();
  try {
    await server.connect(st);
    await client.connect(ct);
    const rest = await app.inject({
      method: 'POST',
      url: `/v1/projects/${project.id}/radar`,
      headers: { authorization: 'Bearer ' + aliceToken },
      payload: { mode: 'offline', limit: 3 },
    });
    expect(rest.statusCode).toBe(200);
    expect(rest.json().retrieval).toEqual({
      status: 'partial',
      warnings: ['INVALID_RECORDS'],
    });
    const mcp = await client.callTool({
      name: 'rai_research_radar',
      arguments: { projectId: project.id, mode: 'offline', limit: 3 },
    });
    expect(
      (mcp.structuredContent as WorkflowOutput<'radar'>).retrieval,
    ).toEqual(rest.json().retrieval);
    expect(rest.json().recommendations).toHaveLength(1);
  } finally {
    await app.close();
    await client.close();
    await server.close();
  }
});

it.each(['approve', 'reject'] as const)(
  'consumes a proof once for %s even with concurrent replay',
  async (decision) => {
    const h = await setup();
    const request = await proof(h, decision);
    const results = await Promise.allSettled([
      h.platform.run(context(), 'reviewDraft', request),
      h.platform.run(context(), 'reviewDraft', request),
    ]);
    expect(
      results.filter((result) => result.status === 'fulfilled'),
    ).toHaveLength(1);
    expect(
      results.find((result) => result.status === 'rejected'),
    ).toMatchObject({ reason: { code: 'APPROVAL_REPLAYED' } });
    expect(
      (await h.drafts.getOwned(context(), h.project.id, h.draft.draftId))
        ?.status,
    ).toBe(decision === 'approve' ? 'approved' : 'rejected');
  },
);

it('rolls back proof consumption if the draft decision write fails, allowing a safe retry', async () => {
  const h = await setup();
  const request = await proof(h);
  await database.db.execute(
    sql`create function rai_fail_decision() returns trigger language plpgsql as $$ begin if NEW.status = 'approved' then raise exception 'synthetic failure'; end if; return NEW; end $$`,
  );
  await database.db.execute(
    sql`create trigger rai_fail_decision_trigger before update on reply_drafts for each row execute function rai_fail_decision()`,
  );
  try {
    await expect(
      h.platform.run(context(), 'reviewDraft', request),
    ).rejects.toMatchObject({ code: 'INTERNAL_ERROR' });
    const [stored] = await database.db
      .select()
      .from(humanReviewProofs)
      .where(
        eq(humanReviewProofs.tokenHash, hashToken(request.humanReviewToken)),
      );
    expect(stored?.consumedAt).toBeNull();
    expect(
      (await h.drafts.getOwned(context(), h.project.id, h.draft.draftId))
        ?.status,
    ).toBe('pending_review');
  } finally {
    await database.db.execute(
      sql`drop trigger rai_fail_decision_trigger on reply_drafts`,
    );
    await database.db.execute(sql`drop function rai_fail_decision()`);
  }
  await expect(
    h.platform.run(context(), 'reviewDraft', request),
  ).resolves.toMatchObject({ status: 'approved' });
});

it('rejects a decision-ID race across different drafts without consuming the losing proof', async () => {
  const a = await setup();
  const b = await setup();
  const first = await proof(a);
  const second = { ...(await proof(b)), decisionId: first.decisionId };
  const results = await Promise.allSettled([
    a.platform.run(context(), 'reviewDraft', first),
    b.platform.run(context(), 'reviewDraft', second),
  ]);
  expect(
    results.filter((result) => result.status === 'fulfilled'),
  ).toHaveLength(1);
  expect(results.find((result) => result.status === 'rejected')).toMatchObject({
    reason: { code: 'APPROVAL_REPLAYED' },
  });
  const pending = await database.db
    .select()
    .from(humanReviewProofs)
    .where(
      and(
        eq(humanReviewProofs.ownerId, alice.subject),
        eq(
          humanReviewProofs.tokenHash,
          hashToken(
            results[0]?.status === 'rejected'
              ? first.humanReviewToken
              : second.humanReviewToken,
          ),
        ),
      ),
    );
  expect(pending[0]?.consumedAt).toBeNull();
});

it('invalidates proofs after an edit and permits a fresh proof only for the edited content', async () => {
  const h = await setup();
  const request = await proof(h);
  const edited = await h.drafts.edit(context(), {
    projectId: h.project.id,
    draftId: h.draft.draftId,
    contentHash: h.draft.contentHash,
    content: 'An explicitly edited synthetic reply.',
  });
  await expect(
    h.platform.run(context(), 'reviewDraft', request),
  ).rejects.toMatchObject({ code: 'APPROVAL_INVALID' });
  const fresh = {
    projectId: h.project.id,
    draftId: edited.id,
    expectedProjectVersion: 1,
    contentHash: edited.contentHash,
  };
  const token = await h.drafts.issueProof(context(), fresh);
  await expect(
    h.platform.run(context(), 'reviewDraft', {
      ...fresh,
      humanReviewToken: token,
      decisionId: randomUUID(),
      decision: 'reject',
    }),
  ).resolves.toMatchObject({ status: 'rejected' });
});

const unusableDraftCases = [
  'expired-draft',
  'decided-draft',
  'moved-version',
  'wrong-hash',
] as const;
it.each(
  (['edit', 'issueProof'] as const).flatMap((operation) =>
    unusableDraftCases.map((kind) => [operation, kind] as const),
  ),
)(
  '%s refuses a draft that is unusable (%s) and leaves it unchanged',
  async (operation, kind) => {
    const h = await setup();
    const request = await proof(h);
    const key = { projectId: h.project.id, draftId: h.draft.draftId };
    const expectedProjectVersion = h.project.version;
    let contentHash = h.draft.contentHash;
    if (kind === 'expired-draft') now = new Date(now.getTime() + 25 * 3600_000);
    if (kind === 'decided-draft')
      await h.platform.run(context(), 'reviewDraft', request);
    if (kind === 'moved-version')
      await h.platform.update(
        context(),
        { projectId: h.project.id },
        { ...profile, title: 'Moved profile', expectedVersion: 1 },
      );
    if (kind === 'wrong-hash') contentHash = 'f'.repeat(64);
    const draftBefore = await h.drafts.getOwned(
      context(),
      h.project.id,
      h.draft.draftId,
    );
    const proofsBefore = await database.db
      .select()
      .from(humanReviewProofs)
      .where(eq(humanReviewProofs.draftId, h.draft.draftId));
    const attempt =
      operation === 'edit'
        ? h.drafts.edit(context(), {
            ...key,
            contentHash,
            content: 'A change that must not be stored.',
          })
        : h.drafts.issueProof(context(), {
            ...key,
            expectedProjectVersion,
            contentHash,
          });
    await expect(attempt).rejects.toMatchObject({ code: 'APPROVAL_INVALID' });
    expect(
      await h.drafts.getOwned(context(), h.project.id, h.draft.draftId),
    ).toEqual(draftBefore);
    expect(
      await database.db
        .select()
        .from(humanReviewProofs)
        .where(eq(humanReviewProofs.draftId, h.draft.draftId)),
    ).toEqual(proofsBefore);
  },
);

it('issueProof refuses a stale expected project version without issuing a proof', async () => {
  const h = await setup();
  const before = await database.db
    .select()
    .from(humanReviewProofs)
    .where(eq(humanReviewProofs.draftId, h.draft.draftId));
  await expect(
    h.drafts.issueProof(context(), {
      projectId: h.project.id,
      draftId: h.draft.draftId,
      expectedProjectVersion: h.project.version + 1,
      contentHash: h.draft.contentHash,
    }),
  ).rejects.toMatchObject({ code: 'APPROVAL_INVALID' });
  expect(
    await database.db
      .select()
      .from(humanReviewProofs)
      .where(eq(humanReviewProofs.draftId, h.draft.draftId)),
  ).toEqual(before);
});

it.each([
  'expired-proof',
  'expired-draft',
  'mutated-content',
  'wrong-hash',
  'normal-credential',
  'profile-change',
] as const)('fails closed for %s without consuming the proof', async (kind) => {
  const h = await setup();
  const request = await proof(h);
  if (kind === 'expired-proof') now = new Date(now.getTime() + 16 * 60_000);
  if (kind === 'expired-draft') now = new Date(now.getTime() + 25 * 3600_000);
  if (kind === 'mutated-content')
    await database.db
      .update(replyDrafts)
      .set({ content: 'Tampered stored content' })
      .where(eq(replyDrafts.id, h.draft.draftId));
  if (kind === 'wrong-hash') request.contentHash = 'f'.repeat(64);
  if (kind === 'normal-credential') request.humanReviewToken = aliceToken;
  if (kind === 'profile-change')
    await h.platform.update(
      context(),
      { projectId: h.project.id },
      { ...profile, title: 'New profile', expectedVersion: 1 },
    );
  await expect(
    h.platform.run(context(), 'reviewDraft', request),
  ).rejects.toMatchObject({
    code: kind === 'profile-change' ? 'STALE_PROJECT' : 'APPROVAL_INVALID',
  });
  expect(
    (await h.drafts.getOwned(context(), h.project.id, h.draft.draftId))?.status,
  ).toBe('pending_review');
});

it('rejects foreign actor/project/email references before generation or review', async () => {
  const h = await setup();
  const request = await proof(h);
  expect(
    await h.drafts.getOwned(context(bob), h.project.id, h.draft.draftId),
  ).toBeUndefined();
  await expect(
    h.drafts.issueProof(context(bob), request),
  ).rejects.toMatchObject({ code: 'DRAFT_NOT_FOUND' });
  await expect(
    h.platform.run(context(bob), 'reviewDraft', request),
  ).rejects.toMatchObject({ code: 'PROJECT_NOT_FOUND' });
  const other = await h.platform.create(context(), profile);
  await expect(
    h.platform.run(context(), 'draftReply', {
      projectId: other.id,
      emailId: h.imported.email.id,
      expectedProjectVersion: 1,
      mode: 'offline_template',
    }),
  ).rejects.toMatchObject({ code: 'EMAIL_NOT_FOUND' });
  await expect(
    h.platform.run(context(), 'reviewDraft', {
      ...request,
      projectId: other.id,
    }),
  ).rejects.toMatchObject({ code: 'DRAFT_NOT_FOUND' });
});

it('persists configured pretrained output with measured usage and keeps unknown cost absent', async () => {
  const h = await setup({
    model: 'synthetic-model-double',
    async generate() {
      return {
        raw: JSON.stringify({ body: 'Synthetic model response' }),
        usage: { retries: 0, inputTokens: 12, outputTokens: 4 },
      };
    },
  });
  const draft = await h.platform.run(context(), 'draftReply', {
    projectId: h.project.id,
    emailId: h.imported.email.id,
    expectedProjectVersion: 1,
    mode: 'pretrained',
  });
  expect(draft.mode).toBe('pretrained');
  expect(draft.usage).toMatchObject({
    provider: 'pretrained',
    model: 'synthetic-model-double',
    inputTokens: 12,
    outputTokens: 4,
  });
  expect(draft.usage).not.toHaveProperty('costUsd');
});

it.each([
  'unconfigured',
  'outage',
  'invalid-json',
  'terminal-control',
  'invalid-usage',
] as const)(
  'does not silently fall back or persist a draft on model %s',
  async (kind) => {
    const model: DraftModel | undefined =
      kind === 'unconfigured'
        ? undefined
        : {
            model: 'synthetic-model-double',
            async generate() {
              if (kind === 'outage') throw new Error('PRIVATE_PROMPT_ERROR');
              return {
                raw:
                  kind === 'invalid-json'
                    ? 'not json'
                    : JSON.stringify({
                        body:
                          kind === 'terminal-control'
                            ? '\u001b[31mcontrol'
                            : 'Synthetic model response',
                      }),
                usage:
                  kind === 'invalid-usage'
                    ? { retries: 0, inputTokens: -1 }
                    : { retries: 0 },
              };
            },
          };
    const h = await setup(model);
    await expect(
      h.platform.run(context(), 'draftReply', {
        projectId: h.project.id,
        emailId: h.imported.email.id,
        expectedProjectVersion: 1,
        mode: 'pretrained',
      }),
    ).rejects.toMatchObject({
      code: ['unconfigured', 'outage'].includes(kind)
        ? 'PROVIDER_UNAVAILABLE'
        : 'OUTPUT_INVALID',
    });
    const rows = await database.db
      .select()
      .from(replyDrafts)
      .where(eq(replyDrafts.projectId, h.project.id));
    expect(rows).toHaveLength(1); // Only the explicitly requested offline draft from setup.
  },
);

it('refuses scripted/piped approval through the actual human CLI', () => {
  const child = spawnSync(
    process.execPath,
    ['--import', 'tsx', 'src/cli/review-draft.ts', randomUUID(), randomUUID()],
    { input: 'APPROVE\n', encoding: 'utf8', timeout: 10000, windowsHide: true },
  );
  expect(child.status).toBe(1);
  expect(child.stderr).toContain('APPROVAL_INVALID');
  expect(child.stdout).toBe('');
});

it('persists a pending draft and proof across a database pool restart', async () => {
  const h = await setup();
  const request = await proof(h);
  await database.close();
  database = createDatabase(container.getConnectionUri(), 2000, logger);
  const restarted = composition();
  const stored = await restarted.drafts.getOwned(
    context(),
    h.project.id,
    h.draft.draftId,
  );
  expect(stored).toMatchObject({
    contentHash: h.draft.contentHash,
    status: 'pending_review',
  });
  await expect(
    restarted.platform.run(context(), 'reviewDraft', request),
  ).resolves.toMatchObject({ status: 'approved' });
});

it('completes a review with an actor resolved from a separate review credential', async () => {
  const h = await setup();
  const reviewConfig = loadConfig({
    DATABASE_URL: container.getConnectionUri(),
    RAI_AUTH_TOKENS: JSON.stringify([{ ...alice, token: aliceToken }]),
    RAI_MCP_TOKEN: aliceToken,
    RAI_REVIEW_TOKEN: 'v'.repeat(43),
    RAI_REVIEW_TOKEN_SHA256: hashToken('v'.repeat(43)),
    RAI_REVIEW_SUBJECT: alice.subject,
  });
  const operator = {
    ...context(),
    actor: resolveReviewActor(reviewConfig),
  };
  const request = {
    projectId: h.project.id,
    draftId: h.draft.draftId,
    expectedProjectVersion: h.project.version,
    contentHash: h.draft.contentHash,
  };
  const token = await h.drafts.issueProof(operator, request);
  await expect(
    h.drafts.review(operator, {
      ...request,
      humanReviewToken: token,
      decisionId: randomUUID(),
      decision: 'approve',
    }),
  ).resolves.toMatchObject({ status: 'approved', delivery: 'internal_only' });
});

it('reissuing a proof invalidates its predecessor without consuming the fresh proof', async () => {
  const h = await setup();
  const first = await proof(h);
  const second = await proof(h);
  await expect(
    h.platform.run(context(), 'reviewDraft', first),
  ).rejects.toMatchObject({ code: 'APPROVAL_INVALID' });
  await expect(
    h.platform.run(context(), 'reviewDraft', second),
  ).resolves.toMatchObject({ status: 'approved' });
});

it('cancels a review waiting for a draft lock without consuming its proof', async () => {
  const h = await setup();
  const request = await proof(h);
  const blocker = await database.pool.connect();
  const controller = new AbortController();
  try {
    await blocker.query('begin');
    await blocker.query(
      'select id from reply_drafts where id = $1 for update',
      [h.draft.draftId],
    );
    const result = h.drafts
      .review({ ...context(), signal: controller.signal }, request)
      .catch((error: unknown) => error);
    // Wait for the real PostgreSQL lock wait, avoiding a timing-only race assertion.
    await expect
      .poll(
        async () => {
          const rows = await database.pool.query(
            "select count(*)::int as n from pg_stat_activity where wait_event_type = 'Lock' and query like '%reply_drafts%'",
          );
          return rows.rows[0].n;
        },
        { timeout: 1500 },
      )
      .toBeGreaterThan(0);
    controller.abort();
    await blocker.query('rollback');
    expect(await result).toMatchObject({ name: 'AbortError' });
    expect(
      (await h.drafts.getOwned(context(), h.project.id, h.draft.draftId))
        ?.status,
    ).toBe('pending_review');
    const [stored] = await database.db
      .select()
      .from(humanReviewProofs)
      .where(
        eq(humanReviewProofs.tokenHash, hashToken(request.humanReviewToken)),
      );
    expect(stored?.consumedAt).toBeNull();
    await expect(
      h.platform.run(context(), 'reviewDraft', request),
    ).resolves.toMatchObject({ status: 'approved' });
  } finally {
    await blocker.query('rollback');
    blocker.release();
  }
});
