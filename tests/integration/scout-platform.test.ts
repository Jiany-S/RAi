import { randomUUID } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { afterAll, beforeAll, expect, it, vi } from 'vitest';
import {
  PostgreSqlContainer,
  type StartedPostgreSqlContainer,
} from '@testcontainers/postgresql';
import { migrate } from 'drizzle-orm/node-postgres/migrator';
import { and, eq } from 'drizzle-orm';
import { Client } from '@modelcontextprotocol/sdk/client/index.js';
import { InMemoryTransport } from '@modelcontextprotocol/sdk/inMemory.js';
import { createDatabase } from '../../src/db/client.js';
import { composePlatform } from '../../src/composition.js';
import { createScoutWorkflow } from '../../src/scout/service.js';
import { createOfflineResearcherProvider } from '../../src/connectors/openalex/researcher-offline.js';
import { createBedrockScoutModel } from '../../src/workflows/collaborator-scout/model.js';
import { createLogger } from '../../src/observability/logger.js';
import { loadConfig } from '../../src/security/config.js';
import { createApp } from '../../src/app.js';
import { createMcpServer } from '../../src/mcp/server.js';
import {
  recommendationSetHash,
  scoutOutputSchema,
} from '../../src/scout/contracts.js';
import {
  scoutRuns,
  scoutSteps,
  scoutExposures,
  scoutFeedback,
  scoutOutcomes,
  scoutRecommendations,
  scoutExposureItems,
} from '../../src/db/schema/scout.js';
import { alice, bob, aliceToken, context } from '../helpers/platform.js';
import type { ProjectProfile } from '../../src/domain/project-profile/contracts.js';
import { ApplicationError } from '../../src/domain/errors.js';

const logger = createLogger('silent');
const profile = JSON.parse(
  readFileSync('evals/fixtures/scout-demo-profile.json', 'utf8'),
) as ProjectProfile;
const rawFixture = JSON.parse(
  readFileSync('evals/fixtures/scout-demo-researchers.json', 'utf8'),
);
let container: StartedPostgreSqlContainer,
  database: ReturnType<typeof createDatabase>;
const config = () =>
  loadConfig({
    DATABASE_URL: container.getConnectionUri(),
    RAI_AUTH_TOKENS: JSON.stringify([{ ...alice, token: aliceToken }]),
    SCOUT_REPLAY_FILE: 'evals/fixtures/scout-demo-replay.jsonl',
  });
const compose = () => composePlatform(database, config(), logger);
const request = (
  projectId: string,
  strategy: 'pretrained' | 'deterministic' = 'pretrained',
) => ({
  projectId,
  expectedProjectVersion: 1,
  mode: 'offline' as const,
  strategy,
  limit: 1,
});
async function setup(strategy: 'pretrained' | 'deterministic' = 'pretrained') {
  const c = compose(),
    project = await c.platform.create(context(), profile),
    ctx = context();
  const output = await c.platform.run(
    ctx,
    'scout',
    request(project.id, strategy),
  );
  return {
    ...c,
    project,
    ctx,
    output,
    ref: { projectId: project.id, runId: output.runId },
  };
}
beforeAll(async () => {
  container = await new PostgreSqlContainer('postgres:17-alpine').start();
  database = createDatabase(container.getConnectionUri(), 2000, logger);
  await migrate(database.db, { migrationsFolder: 'src/db/migrations' });
  await migrate(database.db, { migrationsFolder: 'src/db/migrations' });
});
afterAll(async () => {
  await database?.close();
  await container?.stop();
});

it('persists source-backed deterministic/adaptive outcomes, separate response records and per-attempt synthetic usage', async () => {
  const a = await setup(),
    b = await setup('deterministic');
  expect(a.output.status).toBe('completed');
  expect(
    scoutOutputSchema.safeParse({ ...a.output, status: 'failed' }).success,
  ).toBe(false);
  expect(
    scoutOutputSchema.safeParse({ ...a.output, considered: [] }).success,
  ).toBe(false);
  expect(
    scoutOutputSchema.safeParse({ ...a.output, evidence: [] }).success,
  ).toBe(false);
  expect(a.output.executionMode).toBe('offline_replay');
  const scientific = (output: typeof a.output) =>
    output.recommendations.map(
      ({ researcherId, rank, score, fit, priorContact, uncertainty }) => ({
        researcherId,
        rank,
        score,
        fit,
        priorContact,
        uncertainty,
      }),
    );
  expect(scientific(a.output)).toEqual(scientific(b.output));
  for (const output of [a.output, b.output])
    expect(
      output.recommendations.every((r) =>
        r.evidenceIds.every((id) => output.evidence.some((e) => e.id === id)),
      ),
    ).toBe(true);
  expect(a.output.usage).toMatchObject({
    httpAttempts: 3,
    modelAttempts: 3,
    totals: {
      inputTokens: { value: 300, provenance: 'synthetic' },
      outputTokens: { value: 60 },
      costUsd: { value: 0 },
    },
  });
  expect(
    a.output.usage.attempts.every(
      (x) => x.networkRequests === 0 && x.outcome === 'success',
    ),
  ).toBe(true);
  const run = await a.platform.scoutGet(context(), a.ref);
  expect(run.steps).toHaveLength(3);
  expect(run.responses).toHaveLength(1);
  expect(run.exposures).toEqual([]);
  expect(run.feedback).toEqual([]);
  expect(run.outcomes).toEqual([]);
  expect(run.responses[0]).toMatchObject({
    status: 'prepared',
    transport: 'internal',
  });
  expect(
    run.steps.every(
      (s) => s.selectionPropensity === null && s.selectionPolicy === null,
    ),
  ).toBe(true);
  await expect(
    a.scoutRepository.finish(
      context(),
      { ...a.output, status: 'partial' },
      'internal',
    ),
  ).rejects.toMatchObject({ code: 'SCOUT_EVENT_CONFLICT' });
});

it('rereads immutable runs, explicit presentation, feedback and separate verified outcomes after reconnect', async () => {
  const h = await setup(),
    eventId = randomUUID();
  const presentation = {
    ...h.ref,
    eventId,
    expectedProjectVersion: 1,
    recommendationIds: ['R-1'],
    contentHash: h.output.contentHash,
    acknowledged: true as const,
    provenance: 'synthetic_fixture' as const,
  };
  await Promise.all([
    h.platform.scoutPresent(context(), presentation),
    h.platform.scoutPresent(context(), presentation),
  ]);
  const feedback = {
    ...h.ref,
    eventId: randomUUID(),
    expectedProjectVersion: 1,
    exposureId: eventId,
    recommendationId: 'R-1',
    kind: 'rating' as const,
    rating: 4,
    rubricVersion: 'synthetic-rubric-v1',
    provenance: 'synthetic_fixture' as const,
  };
  await h.platform.scoutFeedback(context(), feedback);
  await h.platform.scoutFeedback(context(), feedback);
  await expect(
    h.platform.scoutFeedback(context(), { ...feedback, rating: 3 }),
  ).rejects.toMatchObject({ code: 'SCOUT_EVENT_CONFLICT' });
  expect((await h.platform.scoutGet(context(), h.ref)).outcomes).toHaveLength(
    0,
  );
  await h.scoutRepository.outcome(context(), {
    ...h.ref,
    eventId: randomUUID(),
    taskVersion: 'synthetic-task-v1',
    result: 'succeeded',
    evidenceReferences: ['fixture:independently-checked-outcome'],
    verifierType: 'synthetic_fixture',
  });
  await database.close();
  database = createDatabase(container.getConnectionUri(), 2000, logger);
  const run = await compose().platform.scoutGet(context(), h.ref);
  expect(run.output).toEqual(h.output);
  expect(run.exposures).toHaveLength(1);
  expect(run.feedback).toHaveLength(1);
  expect(run.outcomes).toHaveLength(1);
  expect(run.outcomes[0]).toMatchObject({
    verifierId: alice.subject,
    verificationStatus: 'verified',
    verifierType: 'synthetic_fixture',
  });
});

it('uses real REST/MCP operations with equivalent rankings and owned reads, presentation and feedback', async () => {
  const c = compose(),
    app = createApp({ logger, readiness: database, ...c }),
    server = createMcpServer({ platform: c.platform, actor: alice });
  const client = new Client({ name: 'scout-platform-fixture', version: '1' }),
    [ct, st] = InMemoryTransport.createLinkedPair();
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
    const project = created.json();
    const rest = await app.inject({
      method: 'POST',
      url: `/v1/projects/${project.id}/scout`,
      headers,
      payload: {
        expectedProjectVersion: 1,
        mode: 'offline',
        strategy: 'pretrained',
        limit: 1,
      },
    });
    expect(rest.statusCode).toBe(200);
    const output = scoutOutputSchema.parse(rest.json());
    const mcp = await client.callTool({
      name: 'rai_collaborator_scout',
      arguments: request(project.id),
    });
    expect(mcp.isError).not.toBe(true);
    const other = scoutOutputSchema.parse(mcp.structuredContent);
    expect(output.recommendations).toEqual(other.recommendations);
    expect(output.status).toBe(other.status);
    expect(output.evidence).toEqual(other.evidence);
    const shown = await client.callTool({
      name: 'rai_scout_present',
      arguments: {
        projectId: project.id,
        runId: output.runId,
        eventId: randomUUID(),
        expectedProjectVersion: 1,
        recommendationIds: ['R-1'],
        contentHash: output.contentHash,
        acknowledged: true,
        provenance: 'synthetic_fixture',
      },
    });
    expect(shown.isError).not.toBe(true);
    const read = await app.inject({
      method: 'GET',
      url: `/v1/projects/${project.id}/scout/runs/${output.runId}`,
      headers,
    });
    expect(read.statusCode).toBe(200);
    expect(read.json().responses[0].transport).toBe('rest');
    expect(read.json().exposures).toHaveLength(1);
    const tools = (await client.listTools()).tools;
    expect(tools.some((t) => /send|proof|verify_outcome/.test(t.name))).toBe(
      false,
    );
  } finally {
    await client.close();
    await server.close();
    await app.close();
  }
});

it('rejects foreign owners, forged IDs, stale versions, widened budgets and expanded queries before dispatch', async () => {
  const c = compose(),
    project = await c.platform.create(context(), profile);
  const provider = createOfflineResearcherProvider(rawFixture),
    search = vi.spyOn(provider, 'searchAuthors');
  const tested = composePlatform(database, config(), logger, {
    researchers: { offline: provider, live: provider },
  });
  await expect(
    tested.platform.run(context(bob), 'scout', request(project.id)),
  ).rejects.toMatchObject({ code: 'PROJECT_NOT_FOUND' });
  for (const extra of [
    { ownerId: bob.subject },
    { query: 'PRIVATE_MODEL_QUERY' },
    { budgets: { httpAttempts: 11 } },
  ])
    await expect(
      tested.platform.run(context(), 'scout', {
        ...request(project.id),
        ...extra,
      }),
    ).rejects.toMatchObject({ code: 'INVALID_INPUT' });
  await expect(
    tested.platform.run(context(), 'scout', {
      ...request(project.id),
      expectedProjectVersion: 2,
    }),
  ).rejects.toMatchObject({ code: 'STALE_PROJECT' });
  expect(search).not.toHaveBeenCalled();
  const app = createApp({ logger, readiness: database, ...tested });
  try {
    const response = await app.inject({
      method: 'POST',
      url: `/v1/projects/${project.id}/scout`,
      payload: request(project.id),
    });
    expect(response.statusCode).toBe(401);
  } finally {
    await app.close();
  }
  const h = await setup();
  await expect(h.platform.scoutGet(context(bob), h.ref)).rejects.toMatchObject({
    code: 'SCOUT_RUN_NOT_FOUND',
  });
  await expect(
    h.platform.scoutPresent(context(bob), {
      ...h.ref,
      eventId: randomUUID(),
      expectedProjectVersion: 1,
      recommendationIds: ['R-1'],
      contentHash: h.output.contentHash,
      acknowledged: true,
      provenance: 'synthetic_fixture',
    }),
  ).rejects.toMatchObject({ code: 'SCOUT_RUN_NOT_FOUND' });
});

it('enforces composite owner/run/recommendation/exposure keys even for direct SQL writes', async () => {
  const h = await setup();
  await expect(
    database.db.insert(scoutExposures).values({
      ownerId: bob.subject,
      ...h.ref,
      id: randomUUID(),
      actorId: bob.subject,
      createdAt: new Date(),
      payload: { schemaVersion: 1, provenance: 'synthetic_fixture' },
    }),
  ).rejects.toThrow();
  const id = randomUUID();
  await h.platform.scoutPresent(context(), {
    ...h.ref,
    eventId: id,
    expectedProjectVersion: 1,
    recommendationIds: ['R-1'],
    contentHash: h.output.contentHash,
    acknowledged: true,
    provenance: 'synthetic_fixture',
  });
  const other = await setup();
  await expect(
    database.db.insert(scoutFeedback).values({
      ownerId: alice.subject,
      ...other.ref,
      id: randomUUID(),
      exposureId: id,
      recommendationId: 'R-1',
      actorId: alice.subject,
      createdAt: new Date(),
      payload: { schemaVersion: 1, kind: 'rating' },
    }),
  ).rejects.toThrow();
  await expect(
    database.db.insert(scoutExposureItems).values({
      ownerId: alice.subject,
      ...h.ref,
      exposureId: id,
      recommendationId: 'R-2',
      ordinal: 2,
    }),
  ).rejects.toThrow();
});

it('rejects mismatched presentation content/order and feedback for unseen recommendations', async () => {
  const h = await setup();
  const presentation = {
    ...h.ref,
    eventId: randomUUID(),
    expectedProjectVersion: 1,
    recommendationIds: ['R-1'],
    contentHash: 'a'.repeat(64),
    acknowledged: true as const,
    provenance: 'synthetic_fixture' as const,
  };
  await expect(
    h.platform.scoutPresent(context(), presentation),
  ).rejects.toMatchObject({ code: 'INVALID_INPUT' });
  await expect(
    h.platform.scoutPresent(context(), {
      ...presentation,
      contentHash: h.output.contentHash,
      recommendationIds: ['R-1', 'R-1'],
    }),
  ).rejects.toMatchObject({ code: 'INVALID_INPUT' });
  await expect(
    h.platform.scoutFeedback(context(), {
      ...h.ref,
      eventId: randomUUID(),
      exposureId: randomUUID(),
      expectedProjectVersion: 1,
      recommendationId: 'R-1',
      kind: 'rating',
      rating: 4,
      rubricVersion: 'v1',
      provenance: 'synthetic_fixture',
    }),
  ).rejects.toMatchObject({ code: 'INVALID_INPUT' });
  expect(recommendationSetHash(h.output.recommendations)).toBe(
    h.output.contentHash,
  );
});

it('atomically detects a project change before final commit and preserves historical stale reads afterward', async () => {
  const c = compose(),
    project = await c.platform.create(context(), profile),
    repo = c.scoutRepository;
  const workflow = createScoutWorkflow({
    repository: {
      ...repo,
      finish: async (ctx, output, transport) => {
        await c.platform.update(
          context(),
          { projectId: project.id },
          { ...profile, expectedVersion: 1, title: 'Changed before commit' },
        );
        return repo.finish(ctx, output, transport);
      },
    },
    researchers: {
      offline: createOfflineResearcherProvider(rawFixture),
      live: createOfflineResearcherProvider(rawFixture),
    },
    offlineAsOf: '2026-10-21',
  });
  const ctx = context();
  await expect(
    workflow(ctx, project, request(project.id, 'deterministic')),
  ).rejects.toMatchObject({ code: 'STALE_PROJECT' });
  const stale = await repo.get(context(), {
    projectId: project.id,
    runId: ctx.runId,
  });
  expect(stale.status).toBe('stale_project');
  expect(stale.output?.recommendations).toEqual([]);
  const h = await setup();
  await h.platform.update(
    context(),
    { projectId: h.project.id },
    { ...profile, expectedVersion: 1, title: 'Changed afterward' },
  );
  const historical = await h.platform.scoutGet(context(), h.ref);
  expect(historical.status).toBe('completed');
  expect(historical.stale).toBe(true);
  expect(historical.output?.projectVersion).toBe(1);
  await expect(
    h.platform.scoutPresent(context(), {
      ...h.ref,
      eventId: randomUUID(),
      expectedProjectVersion: 2,
      recommendationIds: ['R-1'],
      contentHash: h.output.contentHash,
      acknowledged: true,
      provenance: 'synthetic_fixture',
    }),
  ).rejects.toMatchObject({ code: 'STALE_PROJECT' });
});

it('persists cancellation with unknown model usage without waiting for noncooperative transport', async () => {
  const c = compose(),
    project = await c.platform.create(context(), profile),
    controller = new AbortController(),
    ctx = { ...context(), signal: controller.signal };
  const workflow = createScoutWorkflow({
    repository: c.scoutRepository,
    researchers: {
      offline: createOfflineResearcherProvider(rawFixture),
      live: createOfflineResearcherProvider(rawFixture),
    },
    offlineAsOf: '2026-10-21',
    modelExecutionMode: 'live',
    rates: {
      version: 'injected-test-rate',
      sha256: 'a'.repeat(64),
      model: {
        modelId: 'injected-model',
        inputTokenBound: 'utf8-bytes-plus-128@1',
        inputUsdPerMillionTokens: 1,
        outputUsdPerMillionTokens: 1,
      },
    },
    model: () =>
      createBedrockScoutModel({
        modelId: 'injected-model',
        client: {
          send: () => {
            queueMicrotask(() => controller.abort());
            return new Promise(() => {});
          },
        },
      }),
  });
  await expect(
    workflow(ctx, project, request(project.id)),
  ).rejects.toMatchObject({ code: 'OPERATION_CANCELLED' });
  const run = await c.scoutRepository.get(context(), {
    projectId: project.id,
    runId: ctx.runId,
  });
  expect(run.status).toBe('cancelled');
  expect(run.output?.usage.modelAttempts).toBe(1);
  expect(run.output?.usage.attempts[0]?.outcome).toBe('cancelled');
  expect(run.output?.usage.totals.costUsd.value).toBeUndefined();
  expect(run.output?.usage.reservedBudget.tokens).toBeGreaterThan(0);
});

it('records unavailable models and exhausted budgets as typed failures, never successful partial output', async () => {
  const c = composePlatform(
      database,
      loadConfig({ DATABASE_URL: container.getConnectionUri() }),
      logger,
    ),
    project = await c.platform.create(context(), profile),
    ctx = context();
  await expect(
    c.platform.run(ctx, 'scout', request(project.id)),
  ).rejects.toMatchObject({ code: 'PROVIDER_UNAVAILABLE' });
  expect(
    (
      await c.platform.scoutGet(context(), {
        projectId: project.id,
        runId: ctx.runId,
      })
    ).status,
  ).toBe('failed');
  const bounded = context();
  await expect(
    c.platform.run(bounded, 'scout', {
      ...request(project.id, 'deterministic'),
      budgets: { httpAttempts: 0 },
    }),
  ).rejects.toMatchObject({ code: 'BUDGET_EXHAUSTED' });
  expect(
    (
      await c.platform.scoutGet(context(), {
        projectId: project.id,
        runId: bounded.runId,
      })
    ).output?.recommendations,
  ).toEqual([]);
});

it('fails closed on durable writer errors and reconciles abandoned runs without inventing usage', async () => {
  const c = compose(),
    project = await c.platform.create(context(), profile),
    ctx = context();
  const workflow = createScoutWorkflow({
    repository: {
      ...c.scoutRepository,
      step: async () => {
        throw new Error('PRIVATE_STORAGE_ERROR');
      },
    },
    researchers: {
      offline: createOfflineResearcherProvider(rawFixture),
      live: createOfflineResearcherProvider(rawFixture),
    },
    offlineAsOf: '2026-10-21',
  });
  await expect(
    workflow(ctx, project, request(project.id, 'deterministic')),
  ).rejects.toMatchObject({ code: 'STORAGE_UNAVAILABLE' });
  await database.db
    .update(scoutRuns)
    .set({
      startedAt: new Date(Date.now() - 60000),
      deadlineAt: new Date(Date.now() - 10000),
    })
    .where(eq(scoutRuns.id, ctx.runId));
  const run = await c.scoutRepository.get(context(), {
    projectId: project.id,
    runId: ctx.runId,
  });
  expect(run.status).toBe('timed_out');
  expect(run.output).toBeNull();
  expect(JSON.stringify(run)).not.toContain('PRIVATE_STORAGE_ERROR');
});

it('minimizes persisted telemetry and supports owner deletion and bounded retention cleanup', async () => {
  const c = compose(),
    project = await c.platform.create(context(), {
      ...profile,
      title: 'PRIVATE_PROJECT_SENTINEL',
      context: [{ ...profile.aims[0]!, text: 'PRIVATE_CONTEXT_SENTINEL' }],
    });
  const ctx = context();
  await c.platform.run(ctx, 'scout', request(project.id, 'deterministic'));
  const ref = { projectId: project.id, runId: ctx.runId };
  const run = await c.platform.scoutGet(context(), ref);
  expect(JSON.stringify(run)).not.toMatch(
    /PRIVATE_PROJECT_SENTINEL|PRIVATE_CONTEXT_SENTINEL|rationale|chain.of.thought/,
  );
  await expect(c.platform.scoutDelete(context(bob), ref)).rejects.toMatchObject(
    { code: 'SCOUT_RUN_NOT_FOUND' },
  );
  await c.platform.scoutDelete(context(), ref);
  await expect(c.platform.scoutGet(context(), ref)).rejects.toMatchObject({
    code: 'SCOUT_RUN_NOT_FOUND',
  });
  expect(
    await database.db
      .select()
      .from(scoutSteps)
      .where(eq(scoutSteps.runId, ctx.runId)),
  ).toEqual([]);
  const expired = await setup();
  const now = Date.now();
  await database.db
    .update(scoutRuns)
    .set({
      startedAt: new Date(now - 92 * 86400000),
      deadlineAt: new Date(now - 91 * 86400000),
      expiresAt: new Date(now - 86400000),
    })
    .where(eq(scoutRuns.id, expired.output.runId));
  expect(await c.scoutRepository.purgeExpired(context(bob))).toBe(0);
  expect(await c.scoutRepository.purgeExpired(context())).toBe(1);
  expect(
    await database.db
      .select()
      .from(scoutRecommendations)
      .where(
        and(
          eq(scoutRecommendations.ownerId, alice.subject),
          eq(scoutRecommendations.runId, expired.output.runId),
        ),
      ),
  ).toEqual([]);
  expect(
    await database.db
      .select()
      .from(scoutOutcomes)
      .where(eq(scoutOutcomes.runId, expired.output.runId)),
  ).toEqual([]);
});

it('does not hide arbitrary provider/storage exception messages in public transport errors', async () => {
  const c = compose(),
    app = createApp({ logger, readiness: database, ...c });
  try {
    const response = await app.inject({
      method: 'POST',
      url: '/v1/projects/' + randomUUID() + '/scout',
      headers: { authorization: 'Bearer ' + aliceToken },
      payload: {
        expectedProjectVersion: 1,
        mode: 'offline',
        strategy: 'deterministic',
        ownerId: alice.subject,
      },
    });
    expect(response.statusCode).toBe(400);
    expect(response.json()).toEqual({ status: 'error', code: 'INVALID_INPUT' });
  } finally {
    await app.close();
  }
  expect(new ApplicationError('STORAGE_UNAVAILABLE').message).toBe(
    'STORAGE_UNAVAILABLE',
  );
});
