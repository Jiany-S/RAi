import { randomUUID } from 'node:crypto';
import { request } from 'node:http';
import { PostgreSqlContainer } from '@testcontainers/postgresql';
import { migrate } from 'drizzle-orm/node-postgres/migrator';
import { Client } from '@modelcontextprotocol/sdk/client/index.js';
import { StreamableHTTPClientTransport } from '@modelcontextprotocol/sdk/client/streamableHttp.js';
import type { Transport } from '@modelcontextprotocol/sdk/shared/transport.js';
import { createLocalJWKSet, exportJWK, generateKeyPair, SignJWT } from 'jose';
import { expect, it } from 'vitest';
import { createDatabase } from '../../src/db/client.js';
import { createLogger } from '../../src/observability/logger.js';
import { createIdentityStore } from '../../src/db/repositories/identity.js';
import { createMcpAuthorizationStore } from '../../src/db/repositories/mcp-authorizations.js';
import { createIdentityService } from '../../src/identity/service.js';
import { createMcpAuthorization } from '../../src/mcp/oauth.js';
import { createSecretBox } from '../../src/security/secret-box.js';
import { createCitationProjectApp } from '../../src/citation-projects/app.js';
import { createPostgresCitationProjectRepository } from '../../src/citation-projects/postgres.js';
import { createCitationProjectService } from '../../src/citation-projects/service.js';
import { createCitationImportProcessor } from '../../src/citation-projects/processor.js';
import { createOwnedReviewBridge } from '../../src/citation-projects/review-composition.js';
import { createPostgresReviewJournal } from '../../src/citation-projects/review-journal-postgres.js';
import type { OwnedReviewSessions } from '../../src/citation-projects/owned-review.js';
import type { IntakeResult } from '../../src/citation-projects/contracts.js';
import type { ReviewSessions } from '../../src/review-ui/service.js';
import { createSyntheticDemoSessions } from '../../src/review-ui/demo.js';
import { parse } from '../../src/references/bibtex/index.js';
import { sourceZip } from '../helpers/owned-review.js';

// Use the actual HTTP socket while retaining the configured Host of the local fixture.
async function requestOverHttp(url: URL, init: RequestInit = {}) {
  const body = init.body;
  if (body != null && typeof body !== 'string')
    throw new Error('Expected a JSON request');
  return new Promise<Response>((resolve, reject) => {
    const wire = request(
      url,
      {
        method: init.method ?? 'GET',
        headers: Object.fromEntries(new Headers(init.headers)),
        ...(init.signal ? { signal: init.signal } : {}),
      },
      (response) => {
        const chunks: Buffer[] = [];
        response.on('data', (chunk: Buffer) => chunks.push(chunk));
        response.on('error', reject);
        response.on('end', () => {
          const headers = new Headers();
          for (let offset = 0; offset < response.rawHeaders.length; offset += 2)
            headers.append(
              response.rawHeaders[offset]!,
              response.rawHeaders[offset + 1]!,
            );
          resolve(
            new Response(
              chunks.length ? Buffer.concat(chunks).toString('utf8') : null,
              {
                status: response.statusCode ?? 500,
                headers,
              },
            ),
          );
        });
      },
    );
    wire.on('error', reject);
    wire.end(body ?? undefined);
  });
}

// Real PostgreSQL, signed JWT, HTTP SDK and browser session/CSRF. OIDC, draft,
// evidence and host judgments are synthetic fixtures.
it('connects owned upload, HTTP MCP evidence and preview, browser decision, usable export, restart and stale-draft rejection', async () => {
  const container = await new PostgreSqlContainer('postgres:17-alpine').start();
  const logger = createLogger('silent');
  const database = createDatabase(container.getConnectionUri(), 5000, logger);
  await migrate(database.db, { migrationsFolder: 'src/db/migrations' });
  const origin = 'https://rai.example',
    issuer = 'https://identity.example/';
  const aliceSubject = 'auth0|synthetic-journey-alice';
  let subject = aliceSubject;
  const keys = await generateKeyPair('RS256');
  const authorization = createMcpAuthorization({
    issuer,
    resource: origin + '/mcp',
    clientIds: ['mcp-test'],
    key: createLocalJWKSet({
      keys: [
        { ...(await exportJWK(keys.publicKey)), kid: 'journey', alg: 'RS256' },
      ],
    }),
    store: createMcpAuthorizationStore(database.db),
  });
  const aliceToken = await new SignJWT({
    azp: 'mcp-test',
    scope: 'rai:read rai:write',
  })
    .setProtectedHeader({ alg: 'RS256', kid: 'journey' })
    .setIssuer(issuer)
    .setAudience(origin + '/mcp')
    .setSubject(aliceSubject)
    .setIssuedAt()
    .setExpirationTime('5m')
    .sign(keys.privateKey);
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
      authorization,
      reviews: runs,
      onImport: (actor, receipt) => processor.schedule(actor, receipt),
    });
  const app = makeApp(reviews);
  let restarted: ReturnType<typeof makeApp> | undefined;
  const client = new Client({ name: 'declared-journey-fixture', version: '1' });
  const endpoint = await app.listen({ host: '127.0.0.1', port: 0 });
  async function browser(input: {
    url: string;
    method?: 'POST';
    headers: Record<string, string>;
    payload?: unknown;
  }) {
    const response = await requestOverHttp(new URL(input.url, endpoint), {
      method: input.method ?? 'GET',
      headers: {
        ...input.headers,
        ...(input.payload === undefined
          ? {}
          : { 'content-type': 'application/json' }),
      },
      body: input.payload === undefined ? null : JSON.stringify(input.payload),
    });
    const body = await response.text();
    return {
      statusCode: response.status,
      body,
      headers: response.headers,
      cookie: response.headers
        .getSetCookie()
        .map((value) => value.split(';')[0]!)
        .join('; '),
      json<T = unknown>(): T {
        return JSON.parse(body) as T;
      },
    };
  }
  async function login() {
    const start = await browser({
      url: '/auth/login',
      headers: { host: 'rai.example' },
    });
    const state = new URL(start.headers.get('location')!).searchParams.get(
      'state',
    );
    const callback = await browser({
      url: '/auth/callback?state=' + state + '&code=synthetic',
      headers: { host: 'rai.example', cookie: start.cookie },
    });
    expect(callback.statusCode).toBe(302);
    const cookie = callback.cookie;
    const session = await browser({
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
    const transport = new StreamableHTTPClientTransport(
      new URL('/mcp', endpoint),
      {
        requestInit: {
          headers: {
            host: 'rai.example',
            origin: 'https://chatgpt.com',
            authorization: 'Bearer ' + aliceToken,
          },
        },
        fetch: async (url, init) => requestOverHttp(new URL(String(url)), init),
      },
    );
    // The SDK class's sessionId getter can return undefined for stateless HTTP.
    await client.connect(transport as Transport);
    const profile = await client.callTool({
      name: 'rai_profile',
      arguments: {},
    });
    expect(profile.structuredContent).toMatchObject({
      id: alice.actor.subject,
    });
    const claim = 'Synthetic exposure improved recall.';
    const unresolved = 'Synthetic exposure doubled reading speed.';
    const sources = {
      'main.tex':
        '\\documentclass{article}\n\\begin{document}\n' +
        claim +
        '\n\n' +
        unresolved +
        '\n\n\\bibliographystyle{plain}\n\\bibliography{refs}\n\\end{document}',
      'refs.bib':
        '@article{synthetic,title={Synthetic exposure improves recall},author={Demo, Alex},year={2026},journal={Synthetic Fixture Journal},doi={10.0000/rai.synthetic.example}}',
    };
    const uploaded = await browser({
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
          findings: [claim, unresolved]
            .filter((text) => p.text.includes(text))
            .map((text) => ({
              claim: text,
              kind: 'uncited-claim',
              reason: 'Declared fixture citation gap.',
              ambiguous: false,
            })),
        })),
      },
    });
    const base = '/api/citation-projects/' + made.project.id + '/reviews';
    const readView = () =>
      browser({
        method: 'POST',
        url: base + '/view',
        headers: alice.headers,
        payload: { ...ref, maxBytes: 128000 },
      });
    const initial = (await readView()).json<
      Awaited<ReturnType<OwnedReviewSessions['operatorView']>>
    >();
    const gap = initial.page.items.find(
      (item) => item.finding.gap.claim === claim,
    )!.finding.gap;
    const unresolvedGap = initial.page.items.find(
      (item) => item.finding.gap.claim === unresolved,
    )!.finding.gap;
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
    const limitedEvidence = (
      await call<Awaited<ReturnType<OwnedReviewSessions['inspectEvidence']>>>(
        'rai_project_review_inspect_evidence',
        { ...ref, claimId: unresolvedGap.id, input: {} },
      )
    ).candidates.find((item) => item.identity === 'verified')!;
    await call('rai_project_review_record_evidence_assessment', {
      ...ref,
      claimId: unresolvedGap.id,
      evidenceId: limitedEvidence.id,
      assessment: {
        attribution: { host: 'synthetic SDK fixture', model: 'no-inference' },
        answer: {
          label: 'not-enough-evidence',
          explanation:
            'The abstract mentions recall and gives no reading-speed result.',
          sentenceQuotes: [{ text: unresolved }],
          abstractQuotes: [{ text: claim }],
        },
      },
    });
    const unavailablePreview = await call<
      ReturnType<ReviewSessions['previewCitation']>
    >('rai_project_review_preview_citation', {
      ...ref,
      claimId: unresolvedGap.id,
      evidenceId: limitedEvidence.id,
      templateId: opened.template!.id,
    });
    expect(unavailablePreview.status).toBe('review-needed');
    const view = (await readView()).json<
      Awaited<ReturnType<OwnedReviewSessions['operatorView']>>
    >();
    expect(view.page.items[0]!.evidenceCount).toBeGreaterThan(0);
    const inspectedPage = await browser({
      method: 'POST',
      url: base + '/evidence',
      headers: alice.headers,
      payload: { ...ref, claimId: gap.id, maxBytes: 24000 },
    });
    expect(inspectedPage.statusCode, inspectedPage.body).toBe(200);
    expect(
      inspectedPage.json<
        Awaited<ReturnType<OwnedReviewSessions['operatorEvidence']>>
      >().page.items[0]?.inspectedText,
    ).toBe(claim);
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
        await browser({
          method: 'POST',
          url: base + '/decision',
          headers: {
            host: 'rai.example',
            origin,
            authorization: 'Bearer ' + aliceToken,
          },
          payload: decision,
        })
      ).statusCode,
    ).toBe(401);
    expect(
      (
        await browser({
          method: 'POST',
          url: base + '/decision',
          headers: { ...alice.headers, 'x-csrf-token': 'wrong' },
          payload: decision,
        })
      ).statusCode,
    ).toBe(403);
    expect(
      (
        await browser({
          method: 'POST',
          url: base + '/decision',
          headers: bob.headers,
          payload: decision,
        })
      ).statusCode,
    ).toBe(404);
    const accepted = await browser({
      method: 'POST',
      url: base + '/decision',
      headers: alice.headers,
      payload: decision,
    });
    expect(accepted.statusCode, accepted.body).toBe(200);
    expect(
      accepted.json<Awaited<ReturnType<OwnedReviewSessions['decide']>>>()
        .resolution,
    ).toMatchObject({
      accepted: 1,
      unresolved: 1,
    });
    const browserEvidence = await browser({
      method: 'POST',
      url: base + '/evidence',
      headers: alice.headers,
      payload: { ...ref, claimId: decision.claimId, maxBytes: 24000 },
    });
    expect(browserEvidence.statusCode, browserEvidence.body).toBe(200);
    const evidencePage =
      browserEvidence.json<
        Awaited<ReturnType<OwnedReviewSessions['operatorEvidence']>>
      >().page;
    expect(evidencePage.section).toBe('evidence');
    expect(evidencePage.total).toBeGreaterThan(0);
    expect(
      (
        await browser({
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
    const exported = await browser({
      method: 'POST',
      url: base + '/download',
      headers: alice.headers,
      payload: ref,
    });
    expect(exported.statusCode).toBe(200);
    const artifact =
      exported.json<Awaited<ReturnType<OwnedReviewSessions['download']>>>();
    expect(artifact.draft.sources).toEqual(sources);
    expect(artifact.proposedSources['main.tex']).toBe(
      sources['main.tex'].replace(
        claim,
        'Synthetic exposure improved recall \\cite{synthetic}.',
      ),
    );
    const bibliography = parse(artifact.proposedSources['refs.bib']!);
    expect(bibliography.ok).toBe(true);
    if (!bibliography.ok) throw new Error('Invalid exported bibliography');
    expect(bibliography.document.entries.map((entry) => entry.key)).toEqual([
      'synthetic',
    ]);
    expect(
      artifact.report.findings.map(({ gap: finding }) => finding.claim),
    ).toContain(unresolved);
    expect(artifact.report.resolution.unresolved).toBe(1);
    expect(artifact.report.previews.map((item) => item.claimId)).toEqual([
      gap.id,
    ]);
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
    const changed = await browser({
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
          'main.tex': sources['main.tex'].replace(
            unresolved,
            'Reading speed requires further study.',
          ),
        }).toString('base64'),
      },
    });
    expect(changed.statusCode, changed.body).toBe(200);
    const revised = changed.json<IntakeResult>();
    if (revised.status === 'needs_target') throw Error('UNEXPECTED_TARGET');
    await processor.idle();
    const stale = await browser({
      method: 'POST',
      url: base + '/decision',
      headers: alice.headers,
      payload: decision,
    });
    expect(stale.statusCode, stale.body).toBe(409);
    expect(stale.json()).toMatchObject({ code: 'OWNED_REVIEW_STALE' });
    const reopened = await call<
      Awaited<ReturnType<OwnedReviewSessions['open']>>
    >('rai_project_review_open', {
      projectId: made.project.id,
      snapshotId: revised.snapshot.id,
    });
    expect(reopened.revision).not.toBe(ref.revision);
    expect(reopened.coverage.assessed).toBe(0);
    expect(reopened.resolution.accepted).toBe(0);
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
        expectedVersion: revised.project.version,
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
    await restarted?.close();
    await app.close();
    synthetic.close();
    await processor.close();
    await database.close();
    await container.stop();
  }
}, 120000);
