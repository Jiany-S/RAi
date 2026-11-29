import { randomUUID } from 'node:crypto';
import { PostgreSqlContainer } from '@testcontainers/postgresql';
import { migrate } from 'drizzle-orm/node-postgres/migrator';
import { Client } from '@modelcontextprotocol/sdk/client/index.js';
import { InMemoryTransport } from '@modelcontextprotocol/sdk/inMemory.js';
import { expect, it } from 'vitest';
import { createDatabase } from '../../src/db/client.js';
import { createLogger } from '../../src/observability/logger.js';
import { createIdentityStore } from '../../src/db/repositories/identity.js';
import { createIdentityService } from '../../src/identity/service.js';
import { createSecretBox } from '../../src/security/secret-box.js';
import { createCitationProjectApp } from '../../src/citation-projects/app.js';
import { createCitationProjectServer } from '../../src/citation-projects/mcp.js';
import { createPostgresCitationProjectRepository } from '../../src/citation-projects/postgres.js';
import { createCitationProjectService } from '../../src/citation-projects/service.js';
import { createCitationImportProcessor } from '../../src/citation-projects/processor.js';
import { createOwnedReviewBridge } from '../../src/citation-projects/review-composition.js';
import { createPostgresReviewJournal } from '../../src/citation-projects/review-journal-postgres.js';
import type { OwnedReviewSessions } from '../../src/citation-projects/owned-review.js';
import type { IntakeResult } from '../../src/citation-projects/contracts.js';
import type { ReviewSessions } from '../../src/review-ui/service.js';
import { createSyntheticDemoSessions } from '../../src/review-ui/demo.js';
import { sourceZip } from '../helpers/owned-review.js';

// Real PostgreSQL, browser session/CSRF and SDK. OIDC, draft, evidence and host
// judgments are declared synthetic fixtures, not actual-account or quality evidence.
it('connects owned upload, SDK evidence/preview, authenticated browser decision, saved report, restart and stale-draft rejection', async () => {
  const container = await new PostgreSqlContainer('postgres:17-alpine').start();
  const logger = createLogger('silent');
  const database = createDatabase(container.getConnectionUri(), 5000, logger);
  await migrate(database.db, { migrationsFolder: 'src/db/migrations' });
  const origin = 'https://rai.example',
    issuer = 'https://identity.example/';
  let subject = 'auth0|synthetic-journey-alice';
  const identity = createIdentityService({
    store: createIdentityStore(database.db),
    box: createSecretBox('v1', { v1: Buffer.alloc(32, 17).toString('base64') }),
    origin,
    provider: {
      async begin({ state }) {
        return {
          url: issuer + 'authorize?state=' + state,
          verifier: 'x'.repeat(43),
        };
      },
      async complete() {
        return { issuer, subject };
      },
      async logoutUrl() {
        return undefined;
      },
    },
  });
  const repository = createPostgresCitationProjectRepository(database.db);
  const service = createCitationProjectService(repository);
  const processor = createCitationImportProcessor({ repository });
  const journal = createPostgresReviewJournal(database.db);
  const synthetic = createSyntheticDemoSessions();
  const reviews = createOwnedReviewBridge(repository, {
    ...synthetic.options,
    journal,
  });
  const makeApp = (runs: OwnedReviewSessions) =>
    createCitationProjectApp({
      logger,
      readiness: database,
      identity,
      service,
      origin,
      reviews: runs,
      onImport: (actor, receipt) => processor.schedule(actor, receipt),
    });
  const app = makeApp(reviews);
  let restarted: ReturnType<typeof makeApp> | undefined;
  const client = new Client({ name: 'declared-journey-fixture', version: '1' });
  let server: ReturnType<typeof createCitationProjectServer> | undefined;
  async function login() {
    const start = await app.inject({
      url: '/auth/login',
      headers: { host: 'rai.example' },
    });
    const state = new URL(start.headers.location!).searchParams.get('state');
    const loginCookie = start.cookies
      .map((c) => c.name + '=' + c.value)
      .join('; ');
    const callback = await app.inject({
      url: '/auth/callback?state=' + state + '&code=synthetic',
      headers: { host: 'rai.example', cookie: loginCookie },
    });
    expect(callback.statusCode).toBe(302);
    const cookie = callback.cookies
      .map((c) => c.name + '=' + c.value)
      .join('; ');
    const session = await app.inject({
      url: '/auth/session',
      headers: { host: 'rai.example', cookie },
    });
    const value = session.json<{ userId: string; csrfToken: string }>();
    return {
      actor: { subject: value.userId },
      headers: {
        host: 'rai.example',
        origin,
        cookie,
        'x-csrf-token': value.csrfToken,
      },
    };
  }
  async function call<T>(
    name: string,
    args: Record<string, unknown>,
  ): Promise<T> {
    const reply = await client.callTool({ name, arguments: args });
    expect(reply.isError, JSON.stringify(reply.content)).not.toBe(true);
    return (reply.structuredContent as { result: T }).result;
  }
  try {
    const alice = await login();
    subject = 'auth0|synthetic-journey-bob';
    const bob = await login();
    const claim = 'Synthetic exposure improved recall.';
    const sources = {
      'main.tex':
        '\\documentclass{article}\n\\begin{document}\n' +
        claim +
        '\n\n\\bibliography{refs}\n\\end{document}',
      'refs.bib':
        '@article{synthetic,title={Synthetic exposure improves recall},author={Demo, Alex},year={2026},journal={Synthetic Fixture Journal},doi={10.0000/rai.synthetic.example}}',
    };
    const uploaded = await app.inject({
      method: 'POST',
      url: '/api/citation-projects/import',
      headers: alice.headers,
      payload: {
        input: { idempotencyKey: randomUUID(), filename: 'synthetic.zip' },
        contentBase64: sourceZip(sources).toString('base64'),
      },
    });
    expect(uploaded.statusCode).toBe(200);
    const made = uploaded.json<IntakeResult>();
    if (made.status === 'needs_target') throw Error('UNEXPECTED_TARGET');
    await processor.idle();
    server = createCitationProjectServer({
      service,
      reviews,
      origin,
      authorize: async () => alice.actor,
    });
    const [left, right] = InMemoryTransport.createLinkedPair();
    await server.connect(right);
    await client.connect(left);
    const opened = await call<
      Awaited<ReturnType<OwnedReviewSessions['open']>> & { reviewUrl: string }
    >('rai_project_review_open', {
      projectId: made.project.id,
      snapshotId: made.snapshot.id,
    });
    expect(opened.reviewUrl).toContain(
      origin + '/projects/' + made.project.id + '/review',
    );
    const ref = { reviewId: opened.reviewId, revision: opened.revision };
    const batch = (
      await call<Awaited<ReturnType<OwnedReviewSessions['nextBatch']>>>(
        'rai_project_review_next_batch',
        ref,
      )
    ).batch!;
    await call('rai_project_review_record_assessment', {
      ...ref,
      assessment: {
        batchId: batch.id,
        revision: ref.revision,
        attribution: { host: 'synthetic SDK fixture', model: 'no-inference' },
        paragraphs: batch.paragraphs.map((p) => ({
          paragraphId: p.id,
          findings: p.text.includes(claim)
            ? [
                {
                  claim,
                  kind: 'uncited-claim',
                  reason: 'Declared fixture citation gap.',
                  ambiguous: false,
                },
              ]
            : [],
        })),
      },
    });
    const base = '/api/citation-projects/' + made.project.id + '/reviews';
    const readView = () =>
      app.inject({
        method: 'POST',
        url: base + '/view',
        headers: alice.headers,
        payload: { ...ref, maxBytes: 128000 },
      });
    const initial = (await readView()).json<
      Awaited<ReturnType<OwnedReviewSessions['operatorView']>>
    >();
    const gap = initial.page.items[0]!.finding.gap;
    const evidence = (
      await call<Awaited<ReturnType<OwnedReviewSessions['inspectEvidence']>>>(
        'rai_project_review_inspect_evidence',
        { ...ref, claimId: gap.id, input: {} },
      )
    ).candidates.find((e) => e.identity === 'verified')!;
    expect(evidence.scope).toBe('abstract-only');
    await call('rai_project_review_record_evidence_assessment', {
      ...ref,
      claimId: gap.id,
      evidenceId: evidence.id,
      assessment: {
        attribution: { host: 'synthetic SDK fixture', model: 'no-inference' },
        answer: {
          label: 'supported',
          explanation: 'Declared exact-text engineering fixture.',
          sentenceQuotes: [{ text: claim }],
          abstractQuotes: [{ text: claim }],
        },
      },
    });
    const preview = await call<ReturnType<ReviewSessions['previewCitation']>>(
      'rai_project_review_preview_citation',
      {
        ...ref,
        claimId: gap.id,
        evidenceId: evidence.id,
        templateId: opened.template!.id,
      },
    );
    expect(preview.status).toBe('proposed');
    if (preview.status !== 'proposed') throw Error('NO_PREVIEW');
    const view = (await readView()).json<
      Awaited<ReturnType<OwnedReviewSessions['operatorView']>>
    >();
    expect(view.page.items[0]!.evidenceCount).toBeGreaterThan(0);
    const inspectedPage = await app.inject({
      method: 'POST',
      url: base + '/evidence',
      headers: alice.headers,
      payload: { ...ref, claimId: gap.id, maxBytes: 24000 },
    });
    expect(inspectedPage.statusCode, inspectedPage.body).toBe(200);
    expect(inspectedPage.json().page.items[0].inspectedText).toBe(claim);
    const decision = {
      ...ref,
      generation: view.generation,
      claimId: gap.id,
      evidenceId: evidence.id,
      previewId: preview.id,
      action: 'accept',
    };
    expect(
      (
        await app.inject({
          method: 'POST',
          url: base + '/decision',
          headers: {
            host: 'rai.example',
            origin,
            authorization: 'Bearer forged-model-token',
          },
          payload: decision,
        })
      ).statusCode,
    ).toBe(401);
    expect(
      (
        await app.inject({
          method: 'POST',
          url: base + '/decision',
          headers: { ...alice.headers, 'x-csrf-token': 'wrong' },
          payload: decision,
        })
      ).statusCode,
    ).toBe(403);
    expect(
      (
        await app.inject({
          method: 'POST',
          url: base + '/decision',
          headers: bob.headers,
          payload: decision,
        })
      ).statusCode,
    ).toBe(404);
    const accepted = await app.inject({
      method: 'POST',
      url: base + '/decision',
      headers: alice.headers,
      payload: decision,
    });
    expect(accepted.statusCode, accepted.body).toBe(200);
    expect(accepted.json().resolution.accepted).toBe(1);
    const browserEvidence = await app.inject({
      method: 'POST',
      url: base + '/evidence',
      headers: alice.headers,
      payload: { ...ref, claimId: decision.claimId, maxBytes: 24000 },
    });
    expect(browserEvidence.statusCode, browserEvidence.body).toBe(200);
    expect(browserEvidence.json().page.section).toBe('evidence');
    expect(browserEvidence.json().page.total).toBeGreaterThan(0);
    expect(
      (
        await app.inject({
          method: 'POST',
          url: base + '/evidence',
          headers: bob.headers,
          payload: { ...ref, claimId: decision.claimId },
        })
      ).statusCode,
    ).toBe(404);
    const saved = await reviews.readSaved(
      alice.actor,
      made.project.id,
      ref.reviewId,
      new AbortController().signal,
    );
    expect(saved.report.decisions[0]!.actor).toBe(alice.actor.subject);
    expect(saved.savedBy).toBe(alice.actor.subject);
    expect(saved.schemaVersion).toBe('rai-owned-review-checkpoint@2');
    expect(saved.sourceScopeAvailable).toBe(true);
    if (saved.schemaVersion !== 'rai-owned-review-checkpoint@2')
      throw Error('EXPECTED_CURRENT_CHECKPOINT');
    expect(saved.source.snapshotId).toBe(made.receipt.snapshotId);
    expect(saved.warnings).toContainEqual({
      origin: 'intake',
      message: 'SOURCE_LITERAL_ONLY',
    });
    const exported = await app.inject({
      method: 'POST',
      url: base + '/download',
      headers: alice.headers,
      payload: ref,
    });
    expect(exported.statusCode).toBe(200);
    expect(exported.json().proposedSources['main.tex']).toContain(
      '\\cite{synthetic}',
    );
    expect(exported.json().draft.sources['main.tex']).toBe(sources['main.tex']);
    reviews.close();
    const fresh = createOwnedReviewBridge(repository, {
      ...synthetic.options,
      journal,
    });
    restarted = makeApp(fresh);
    const restored = await restarted.inject({
      url: base,
      headers: alice.headers,
    });
    expect(restored.statusCode, restored.body).toBe(200);
    expect(restored.json().active).toEqual([]);
    expect(restored.json().saved).toHaveLength(1);
    const restoredReport = (
      await restarted.inject({
        url: base + '/saved/' + ref.reviewId,
        headers: alice.headers,
      })
    ).json();
    expect(restoredReport.resume).toBe('fresh-run-required-after-restart');
    expect(restoredReport.source).toEqual(saved.source);
    expect(restoredReport.warnings).toEqual(saved.warnings);
    const changed = await app.inject({
      method: 'POST',
      url: '/api/citation-projects/import',
      headers: alice.headers,
      payload: {
        input: {
          idempotencyKey: randomUUID(),
          filename: 'changed.zip',
          projectId: made.project.id,
          expectedVersion: made.project.version,
        },
        contentBase64: sourceZip({
          ...sources,
          'main.tex': sources['main.tex'] + '\nChanged draft.',
        }).toString('base64'),
      },
    });
    expect(changed.statusCode, changed.body).toBe(200);
    await processor.idle();
    expect(
      (
        await restarted.inject({
          url: base + '/saved/' + ref.reviewId,
          headers: alice.headers,
        })
      ).statusCode,
    ).toBe(404);
    expect(
      (await restarted.inject({ url: base, headers: alice.headers })).json()
        .saved[0].current,
    ).toBe(false);
    await service.delete(
      alice.actor,
      {
        projectId: made.project.id,
        expectedVersion: changed.json().project.version,
      },
      new AbortController().signal,
    );
    expect(
      (
        await database.pool.query(
          'select count(*)::int as n from citation_review_checkpoints',
        )
      ).rows[0].n,
    ).toBe(0);
  } finally {
    await client.close();
    await server?.close();
    await restarted?.close();
    await app.close();
    synthetic.close();
    await processor.close();
    await database.close();
    await container.stop();
  }
}, 120000);
