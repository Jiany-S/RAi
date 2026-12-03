import { createHash, randomUUID } from 'node:crypto';
import { mkdir, writeFile } from 'node:fs/promises';
import { request } from 'node:http';
import { join, resolve } from 'node:path';
import { PostgreSqlContainer } from '@testcontainers/postgresql';
import { migrate } from 'drizzle-orm/node-postgres/migrator';
import { Client } from '@modelcontextprotocol/sdk/client/index.js';
import { StreamableHTTPClientTransport } from '@modelcontextprotocol/sdk/client/streamableHttp.js';
import type { Transport } from '@modelcontextprotocol/sdk/shared/transport.js';
import { createLocalJWKSet, exportJWK, generateKeyPair, SignJWT } from 'jose';
import { expect, it, vi } from 'vitest';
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
import type { ResolvedRecord } from '../../src/connectors/resolver.js';
import type { ReviewSessions } from '../../src/review-ui/service.js';
import { deterministicEvidencePort } from '../../src/review-ui/service.js';
import { candidateFromRecord } from '../../src/references/audit/evidence.js';
import { parse } from '../../src/references/bibtex/index.js';
import { locate } from '../../src/references/latex/index.js';
import { referenceFromBibtex } from '../../src/references/match/index.js';
import { sourceZip } from '../helpers/owned-review.js';
import { readManualProjectZip } from '../../src/connectors/overleaf-git/zip.js';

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
              chunks.length ? Uint8Array.from(Buffer.concat(chunks)) : null,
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
it('reviews a selected owned TeX section, records separate decisions and downloads linked source changes', async () => {
  const cache = 'One synthetic parser implements token caching';
  const tracing = 'A synthetic build tool emits dependency traces.';
  const recovery =
    'The same synthetic parser recovers from missing separators.';
  const rejectedClaim = 'A synthetic test runner groups cases by module.';
  const unresolved = 'such caches always halve build time.';
  const originalResult = 'Our own benchmark records runtime and heap usage.';
  const supportedClaims = [
    { claim: cache, searchTerms: 'parser' },
    { claim: tracing, searchTerms: 'build' },
    { claim: recovery, searchTerms: 'parser' },
    { claim: rejectedClaim, searchTerms: 'runner' },
  ];
  const commonMetadata = {
    authors: ['Demo, Alex'],
    year: 2026,
    type: 'journal-article',
    venue: 'Synthetic Fixture Journal',
    arxivId: null,
    source: 'synthetic-journey-fixture',
    retrievedAt: '2026-11-28T00:00:00Z',
  };
  const studies = new Map<string, ResolvedRecord>([
    [
      'parser',
      {
        ...commonMetadata,
        doi: '10.0000/rai.synthetic.parser',
        title: 'Synthetic token caching and separator recovery',
        sourceUrl: 'https://example.invalid/parser',
        abstract: cache + '. ' + recovery,
      },
    ],
    [
      'build',
      {
        ...commonMetadata,
        doi: '10.0000/rai.synthetic.build',
        title: 'Synthetic dependency tracing',
        sourceUrl: 'https://example.invalid/build',
        abstract: tracing,
      },
    ],
    [
      'runner',
      {
        ...commonMetadata,
        doi: '10.0000/rai.synthetic.runner',
        title: 'Synthetic test runner groups',
        sourceUrl: 'https://example.invalid/runner',
        abstract: rejectedClaim,
      },
    ],
  ]);
  const engineOptions = {
    evidence: deterministicEvidencePort({
      async discover(terms) {
        const record = studies.get(terms);
        return record ? [candidateFromRecord(record)] : [];
      },
      resolution: {
        resolvers: {
          crossref: {
            async lookupById({ doi }) {
              const record = [...studies.values()].find(
                (work) => work.doi === doi,
              );
              return record
                ? { status: 'found', records: [record] }
                : { status: 'not-found' };
            },
            async lookupByEntry() {
              return { status: 'not-found' };
            },
          },
        },
        cache: {
          async read() {
            return undefined;
          },
          async write() {},
        },
      },
    }),
    template: {
      id: 'synthetic-journey-template',
      citationCommand: 'cite',
      punctuation: 'before',
      required: ['authors', 'year', 'venue'],
    },
  } as const;
  const attribution = { host: 'synthetic SDK fixture', model: 'no-inference' };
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
  const reviews = createOwnedReviewBridge(repository, {
    ...engineOptions,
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
  const trace: object[] = [];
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
    const raw = Buffer.from(await response.arrayBuffer());
    const body = raw.toString('utf8');
    return {
      statusCode: response.status,
      body,
      raw,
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
    trace.push({
      channel: 'mcp',
      name,
      input: args,
      output: reply.structuredContent ?? reply.content,
    });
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
    const sectionFile = 'sections/background.tex';
    const selection = { file: sectionFile, startLine: 3, endLine: 12 };
    const sources = {
      'main.tex':
        '\\documentclass{article}\n\\begin{document}\n\\input{sections/background}\n\n' +
        '\\bibliographystyle{plain}\n\\bibliography{refs}\n\\end{document}\n',
      [sectionFile]: [
        '\ufeffWe study synthetic build systems.',
        '',
        '\\section{Background}',
        '',
        cache + '; ' + unresolved,
        '',
        tracing,
        '',
        recovery + '\r\n' + rejectedClaim,
        '',
        originalResult,
        '',
        'An outside-scope claim would need separate review.',
        '',
      ].join('\r\n'),
      'refs.bib': '',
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
    trace.push({
      channel: 'browser',
      name: 'upload',
      status: uploaded.statusCode,
      projectId: made.project.id,
      snapshotId: made.snapshot.id,
    });
    const projectRef = {
      projectId: made.project.id,
      snapshotId: made.snapshot.id,
    };
    for (const bad of [
      { ...selection, startLine: 10 },
      { ...selection, file: 'missing.tex' },
      { ...selection, endLine: 250 },
    ]) {
      const refused = await client.callTool({
        name: 'rai_project_review_open',
        arguments: { ...projectRef, selection: bad },
      });
      expect(refused.isError).toBe(true);
      expect(JSON.stringify(refused.content)).toMatch(
        /REVIEW_SELECTION_INVALID|invalid/i,
      );
    }
    const opened = await call<
      Awaited<ReturnType<OwnedReviewSessions['open']>> & { reviewUrl: string }
    >('rai_project_review_open', {
      ...projectRef,
      selection,
    });
    expect(opened.reviewUrl).toContain(
      origin + '/projects/' + made.project.id + '/review',
    );
    expect(opened.source).toMatchObject({ sourceFiles: 3, inspectedFiles: 3 });
    expect(opened.coverageScope).toBe('selected-paragraph-triage');
    expect(opened.selectedCoverage).toMatchObject({
      ...selection,
      unavailable: 0,
    });
    expect(opened.selectedCoverage!.outsideScope).toBeGreaterThanOrEqual(2);
    expect(opened.coverage).toMatchObject({
      assessed: 0,
      remaining: 5,
      total: 5,
    });
    const catalog = (await client.listTools()).tools.sort((a, b) =>
      a.name.localeCompare(b.name, 'en'),
    );
    expect(catalog).toHaveLength(15);
    expect(
      catalog.some((tool) => /accept|apply|decision/.test(tool.name)),
    ).toBe(false);
    const ref = { reviewId: opened.reviewId, revision: opened.revision };
    async function assessNext(maxParagraphs: number) {
      const batch = (
        await call<Awaited<ReturnType<OwnedReviewSessions['nextBatch']>>>(
          'rai_project_review_next_batch',
          { ...ref, maxParagraphs },
        )
      ).batch!;
      expect(
        batch.paragraphs.every(
          (p) => p.file === sectionFile && !p.citationKeys.length,
        ),
      ).toBe(true);
      const paragraphs = batch.paragraphs.map((paragraph) => ({
        paragraphId: paragraph.id,
        findings: [...supportedClaims.map(({ claim }) => claim), unresolved]
          .filter((claim) => paragraph.text.includes(claim))
          .map((claim) => ({
            claim,
            kind:
              claim === tracing || claim === rejectedClaim
                ? 'missing-credit'
                : 'uncited-claim',
            reason: 'Declared fixture citation gap.',
            ambiguous: false,
          })),
      }));
      const assessed = await call<
        Awaited<ReturnType<OwnedReviewSessions['recordAssessment']>>
      >('rai_project_review_record_assessment', {
        ...ref,
        assessment: {
          batchId: batch.id,
          revision: ref.revision,
          attribution,
          paragraphs,
        },
      });
      return { batch, assessed, paragraphs };
    }
    const partial = await assessNext(2);
    expect(partial.batch.paragraphs[0]?.context.before).toBe(
      'We study synthetic build systems.',
    );
    expect(partial.assessed.coverage).toMatchObject({
      status: 'partial',
      assessed: 2,
      remaining: 3,
    });
    expect(partial.assessed.reportPersistence.state).toBe('saved');
    const checkpoint = await reviews.readSaved(
      alice.actor,
      made.project.id,
      ref.reviewId,
      AbortSignal.timeout(5000),
    );
    expect(checkpoint.report.selectedCoverage).toEqual(opened.selectedCoverage);
    expect(checkpoint.report.coverage).toEqual(partial.assessed.coverage);
    trace.push({
      channel: 'journal',
      name: 'automatic-first-assessment',
      coverage: checkpoint.report.coverage,
      selection: checkpoint.report.selectedCoverage,
    });
    const { assessed, batch, paragraphs } = await assessNext(10);
    const control = batch.paragraphs.find((p) => p.text === originalResult)!;
    expect(paragraphs).toContainEqual({
      paragraphId: control.id,
      findings: [],
    });
    expect(control.context.after).toBe(
      'An outside-scope claim would need separate review.',
    );
    expect(assessed.coverage.status).toBe('complete');
    expect(
      (
        await call<Awaited<ReturnType<OwnedReviewSessions['nextBatch']>>>(
          'rai_project_review_next_batch',
          ref,
        )
      ).batch,
    ).toBeNull();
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
    expect(initial.page.items).toHaveLength(5);
    const unresolvedGap = initial.page.items.find(
      (item) => item.finding.gap.claim === unresolved,
    )!.finding.gap;
    const proposals = [];
    for (const { claim, searchTerms } of supportedClaims) {
      const gap = initial.page.items.find(
        (item) => item.finding.gap.claim === claim,
      )!.finding.gap;
      const evidence = (
        await call<Awaited<ReturnType<OwnedReviewSessions['inspectEvidence']>>>(
          'rai_project_review_inspect_evidence',
          { ...ref, claimId: gap.id, input: { searchTerms } },
        )
      ).candidates.find((candidate) => candidate.identity === 'verified')!;
      const work = studies.get(searchTerms)!;
      expect(evidence).toMatchObject({
        scope: 'abstract-only',
        inspectedText: work.abstract,
        record: { doi: work.doi },
      });
      await call('rai_project_review_record_evidence_assessment', {
        ...ref,
        claimId: gap.id,
        evidenceId: evidence.id,
        assessment: {
          attribution,
          answer: {
            label: 'supported',
            explanation:
              claim === cache
                ? 'This specific parser is a documented example of token caching.'
                : 'The abstract directly attributes this feature to the declared synthetic work.',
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
      if (preview.status !== 'proposed') throw Error(preview.reason);
      proposals.push({ claim, preview, work });
    }
    const first = proposals[0]!.preview;
    expect(first.key).not.toBe(proposals[1]!.preview.key);
    expect(first.evidenceId).not.toBe(proposals[2]!.preview.evidenceId);
    expect(first.key).toBe(proposals[2]!.preview.key);
    const limitedEvidence = (
      await call<Awaited<ReturnType<OwnedReviewSessions['inspectEvidence']>>>(
        'rai_project_review_inspect_evidence',
        { ...ref, claimId: unresolvedGap.id, input: { searchTerms: 'parser' } },
      )
    ).candidates.find((item) => item.identity === 'verified')!;
    await call('rai_project_review_record_evidence_assessment', {
      ...ref,
      claimId: unresolvedGap.id,
      evidenceId: limitedEvidence.id,
      assessment: {
        attribution,
        answer: {
          label: 'not-enough-evidence',
          explanation:
            'The inspected abstract describes one parser using a token cache. It does not report a benchmark or establish the claimed guarantee.',
          sentenceQuotes: [{ text: unresolved }],
          abstractQuotes: [{ text: cache }],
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
      payload: { ...ref, claimId: first.claimId, maxBytes: 24000 },
    });
    expect(inspectedPage.statusCode, inspectedPage.body).toBe(200);
    expect(
      inspectedPage.json<
        Awaited<ReturnType<OwnedReviewSessions['operatorEvidence']>>
      >().page.items[0]?.inspectedText,
    ).toBe(studies.get('parser')!.abstract);
    const accept = (preview: typeof first) => ({
      ...ref,
      generation: view.generation,
      claimId: preview.claimId,
      evidenceId: preview.evidenceId,
      previewId: preview.id,
      action: 'accept',
    });
    const decision = accept(first);
    const downloadSources = (headers: Record<string, string> = alice.headers) =>
      browser({
        method: 'POST',
        url: base + '/source-download',
        headers,
        payload: ref,
      });
    const download = async () => {
      const response = await browser({
        method: 'POST',
        url: base + '/download',
        headers: alice.headers,
        payload: ref,
      });
      expect(response.statusCode, response.body).toBe(200);
      return response.json<
        Awaited<ReturnType<OwnedReviewSessions['download']>>
      >();
    };
    const unapproved = await download();
    expect(unapproved.proposedSources).toEqual(sources);
    expect(unapproved.report.decisions).toEqual([]);
    expect(unapproved.report.resolution.accepted).toBe(0);
    expect(
      unapproved.report.findings
        .filter(({ gap }) => gap.kind === 'missing-credit')
        .map(({ gap }) => gap.claim),
    ).toEqual(expect.arrayContaining([tracing, rejectedClaim]));
    expect((await downloadSources()).json()).toMatchObject({
      code: 'REVIEW_NO_ACCEPTED_EDITS',
    });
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
    trace.push({
      channel: 'browser',
      name: 'decision',
      mode: 'scripted-fixture',
      input: decision,
      status: accepted.statusCode,
      output: accepted.json(),
    });
    expect(accepted.statusCode, accepted.body).toBe(200);
    expect(
      accepted.json<Awaited<ReturnType<OwnedReviewSessions['decide']>>>()
        .resolution,
    ).toMatchObject({
      accepted: 1,
      unresolved: 4,
    });
    const afterFirst = await download();
    expect(afterFirst.proposedSources[sectionFile]).toBe(
      sources[sectionFile].replace(
        cache + ';',
        cache + ' \\cite{' + first.key + '};',
      ),
    );
    const firstBibliography = parse(afterFirst.proposedSources['refs.bib']!);
    if (!firstBibliography.ok) throw Error('INVALID_PARTIAL_BIBLIOGRAPHY');
    expect(
      firstBibliography.document.entries.map((entry) => entry.key),
    ).toEqual([first.key]);
    const acceptedProposals = proposals.slice(0, 3);
    for (const { preview } of acceptedProposals.slice(1)) {
      const input = accept(preview);
      const nextAcceptance = await browser({
        method: 'POST',
        url: base + '/decision',
        headers: alice.headers,
        payload: input,
      });
      trace.push({
        channel: 'browser',
        name: 'decision',
        mode: 'scripted-fixture',
        input,
        status: nextAcceptance.statusCode,
        output: nextAcceptance.json(),
      });
      expect(nextAcceptance.statusCode, nextAcceptance.body).toBe(200);
    }
    const rejectPreview = proposals.at(-1)!.preview;
    const reject = { ...accept(rejectPreview), action: 'reject' };
    const rejected = await browser({
      method: 'POST',
      url: base + '/decision',
      headers: alice.headers,
      payload: reject,
    });
    expect(rejected.statusCode, rejected.body).toBe(200);
    trace.push({
      channel: 'browser',
      name: 'decision',
      mode: 'scripted-fixture',
      input: reject,
      status: rejected.statusCode,
      output: rejected.json(),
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
    expect(saved.report.decisions).toHaveLength(4);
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
    const artifact = await download();
    expect(artifact.draft.sources).toEqual(sources);
    expect(artifact.report.revision).toBe(ref.revision);
    expect(artifact.proposedSources['main.tex']).toBe(sources['main.tex']);
    const expectedSection = sources[sectionFile].replace(
      cache + ';',
      cache + ' \\cite{' + first.key + '};',
    );
    expect(artifact.proposedSources[sectionFile]).toBe(
      acceptedProposals
        .slice(1)
        .reduce(
          (tex, { claim, preview }) =>
            tex.replace(
              claim,
              claim.slice(0, -1) + ' \\cite{' + preview.key + '}.',
            ),
          expectedSection,
        ),
    );
    const proposedProject = locate(artifact.proposedSources);
    if (!proposedProject.ok) throw Error('INVALID_EXPORTED_PROJECT');
    expect(
      proposedProject.project.citations.map((citation) => citation.key),
    ).toEqual(acceptedProposals.map(({ preview }) => preview.key));
    const bibliography = parse(artifact.proposedSources['refs.bib']!);
    expect(bibliography.ok).toBe(true);
    if (!bibliography.ok) throw new Error('Invalid exported bibliography');
    expect(bibliography.document.warnings).toEqual([]);
    expect(bibliography.document.entries).toHaveLength(2);
    expect(
      Object.fromEntries(
        bibliography.document.entries.map((entry) => [
          entry.key,
          referenceFromBibtex(entry).doi,
        ]),
      ),
    ).toEqual(
      Object.fromEntries(
        acceptedProposals.map(({ preview, work }) => [preview.key, work.doi]),
      ),
    );
    expect(
      artifact.report.findings.map(({ gap: finding }) => finding.claim),
    ).toContain(unresolved);
    expect(artifact.report.resolution).toMatchObject({
      accepted: 3,
      rejected: 1,
      unresolved: 2,
    });
    expect(
      artifact.report.unresolvedFindings.map(({ gap }) => gap.claim),
    ).toEqual(expect.arrayContaining([rejectedClaim, unresolved]));
    expect(artifact.report.previews.map((item) => item.claimId)).toEqual(
      proposals.map(({ preview }) => preview.claimId),
    );
    const sourceDownload = await downloadSources();
    expect(sourceDownload.statusCode).toBe(200);
    expect(sourceDownload.headers.get('cache-control')).toBe(
      'private, no-store',
    );
    expect(sourceDownload.headers.get('content-type')).toBe('application/zip');
    const exported = await readManualProjectZip(sourceDownload.raw);
    expect(exported.files.map((entry) => entry.path).sort()).toEqual([
      'refs.bib',
      sectionFile,
    ]);
    for (const entry of exported.files)
      expect(Buffer.from(entry.bytes)).toEqual(
        Buffer.from(artifact.proposedSources[entry.path]!),
      );
    const archiveHash = createHash('sha256')
      .update(sourceDownload.raw)
      .digest('hex');
    trace.push({
      channel: 'browser',
      name: 'source-download',
      status: sourceDownload.statusCode,
      zipSha256: archiveHash,
      paths: exported.files.map((file) => file.path),
      final: {
        coverage: artifact.report.coverage,
        selection: artifact.report.selectedCoverage,
        resolution: artifact.report.resolution,
      },
    });
    const denied = await downloadSources(bob.headers);
    expect(denied.statusCode).toBe(404);
    expect(denied.headers.get('content-type')).not.toBe('application/zip');
    expect(
      (await downloadSources({ ...alice.headers, 'x-csrf-token': 'wrong' }))
        .statusCode,
    ).toBe(403);
    async function raceDownload(
      headers: Record<string, string>,
      duringFinalAuth: () => Promise<void>,
    ) {
      let prepared = false;
      const prepare = reviews.downloadSources.bind(reviews);
      const authenticate = identity.authenticate.bind(identity);
      const downloadSpy = vi
        .spyOn(reviews, 'downloadSources')
        .mockImplementationOnce(async (...args) => {
          const archive = await prepare(...args);
          prepared = true;
          return archive;
        });
      const authenticationSpy = vi
        .spyOn(identity, 'authenticate')
        .mockImplementation(async (...args) => {
          if (prepared) {
            prepared = false;
            await duringFinalAuth();
          }
          return authenticate(...args);
        });
      try {
        const response = await downloadSources(headers);
        expect(prepared).toBe(false);
        expect(response.headers.get('content-type')).not.toBe(
          'application/zip',
        );
        return response;
      } finally {
        authenticationSpy.mockRestore();
        downloadSpy.mockRestore();
      }
    }
    subject = aliceSubject;
    const secondAlice = await login();
    const revoked = await raceDownload(secondAlice.headers, async () => {
      const logout = await browser({
        method: 'POST',
        url: '/auth/logout',
        headers: secondAlice.headers,
      });
      expect(logout.statusCode).toBe(200);
    });
    expect(revoked.statusCode, revoked.body).toBe(401);
    trace.push({
      channel: 'browser',
      name: 'source-download-after-session-revocation',
      status: revoked.statusCode,
    });
    const fresh = createOwnedReviewBridge(repository, {
      ...engineOptions,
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
    expect(restored.json().saved[0]).toMatchObject({
      current: true,
      sourceDownloadAvailable: true,
    });
    const restoredReport = (
      await restarted.inject({
        url: base + '/saved/' + ref.reviewId,
        headers: alice.headers,
      })
    ).json();
    expect(restoredReport.resume).toBe('fresh-run-required-after-restart');
    expect(restoredReport.source).toEqual(saved.source);
    expect(restoredReport.warnings).toEqual(saved.warnings);
    const downloadRestoredSources = (
      headers: Record<string, string> = alice.headers,
      input = ref,
    ) =>
      restarted!.inject({
        method: 'POST',
        url: base + '/saved-source-download',
        headers,
        payload: input,
      });
    const restoredSourceDownload = await downloadRestoredSources();
    expect(restoredSourceDownload.statusCode, restoredSourceDownload.body).toBe(
      200,
    );
    expect(restoredSourceDownload.headers['content-type']).toBe(
      'application/zip',
    );
    expect(restoredSourceDownload.headers['cache-control']).toBe(
      'private, no-store',
    );
    expect(restoredSourceDownload.rawPayload).toEqual(sourceDownload.raw);
    trace.push({
      channel: 'browser',
      name: 'saved-source-download-after-restart',
      status: restoredSourceDownload.statusCode,
      zipSha256: archiveHash,
    });
    expect((await downloadRestoredSources(bob.headers)).statusCode).toBe(404);
    expect(
      (
        await downloadRestoredSources(alice.headers, {
          ...ref,
          revision: 'a'.repeat(64),
        })
      ).statusCode,
    ).toBe(409);
    expect(
      (
        await downloadRestoredSources({
          ...alice.headers,
          'x-csrf-token': 'wrong',
        })
      ).statusCode,
    ).toBe(403);
    const staleGeneration = structuredClone(saved);
    staleGeneration.report.decisions.find(
      ({ action }) => action === 'accept',
    )!.generation = 'stale';
    const changedPreview = structuredClone(saved);
    changedPreview.report.previews.find(
      ({ id }) => id === decision.previewId,
    )!.edits[0]!.after = ' altered ';
    for (const invalidCheckpoint of [staleGeneration, changedPreview]) {
      const checkpointSpy = vi
        .spyOn(journal, 'read')
        .mockResolvedValueOnce(invalidCheckpoint);
      try {
        const response = await downloadRestoredSources();
        expect(response.statusCode, response.body).toBe(503);
        expect(response.json()).toMatchObject({
          code: 'REVIEW_SOURCE_DOWNLOAD_UNAVAILABLE',
        });
        expect(response.headers['content-type']).not.toBe('application/zip');
      } finally {
        checkpointSpy.mockRestore();
      }
    }
    const thirdAlice = await login();
    const prepareSaved = fresh.downloadSavedSources.bind(fresh);
    const authSaved = identity.authenticate.bind(identity);
    let preparedSaved = false;
    let revokedSaved = false;
    const savedSourceSpy = vi
      .spyOn(fresh, 'downloadSavedSources')
      .mockImplementationOnce(async (...args) => {
        const result = await prepareSaved(...args);
        preparedSaved = true;
        return result;
      });
    const savedAuthSpy = vi
      .spyOn(identity, 'authenticate')
      .mockImplementation(async (...args) => {
        if (preparedSaved) {
          preparedSaved = false;
          const logout = await browser({
            method: 'POST',
            url: '/auth/logout',
            headers: thirdAlice.headers,
          });
          expect(logout.statusCode).toBe(200);
          revokedSaved = true;
        }
        return authSaved(...args);
      });
    try {
      const response = await downloadRestoredSources(thirdAlice.headers);
      expect(revokedSaved).toBe(true);
      expect(response.statusCode, response.body).toBe(401);
      expect(response.headers['content-type']).not.toBe('application/zip');
    } finally {
      savedAuthSpy.mockRestore();
      savedSourceSpy.mockRestore();
    }
    const replace = async (contentBase64: string, expectedVersion: number) => {
      const changed = await browser({
        method: 'POST',
        url: '/api/citation-projects/import',
        headers: alice.headers,
        payload: {
          input: {
            idempotencyKey: randomUUID(),
            filename: 'changed.zip',
            projectId: made.project.id,
            expectedVersion,
          },
          contentBase64,
        },
      });
      expect(changed.statusCode, changed.body).toBe(200);
      const revised = changed.json<IntakeResult>();
      if (revised.status === 'needs_target') throw Error('UNEXPECTED_TARGET');
      await processor.idle();
      return revised;
    };
    const changedInFlight = await (async () => {
      let replacement: Awaited<ReturnType<typeof replace>> | undefined;
      const raced = await raceDownload(alice.headers, async () => {
        replacement = await replace(
          sourceZip(artifact.proposedSources).toString('base64'),
          made.project.version,
        );
      });
      expect(raced.statusCode, raced.body).toBe(409);
      expect(raced.json()).toMatchObject({ code: 'OWNED_REVIEW_STALE' });
      trace.push({
        channel: 'browser',
        name: 'source-download-after-draft-replacement',
        status: raced.statusCode,
        output: raced.json(),
      });
      if (!replacement) throw Error('No draft replacement');
      return replacement;
    })();
    const revised = changedInFlight;
    expect((await downloadRestoredSources()).statusCode).toBe(404);
    const stale = await browser({
      method: 'POST',
      url: base + '/decision',
      headers: alice.headers,
      payload: decision,
    });
    expect(stale.statusCode, stale.body).toBe(404);
    expect(stale.json()).toMatchObject({ code: 'OWNED_REVIEW_NOT_FOUND' });
    trace.push({
      channel: 'browser',
      name: 'old-decision-after-draft-replacement',
      status: stale.statusCode,
      output: stale.json(),
    });
    const reopened = await call<
      Awaited<ReturnType<OwnedReviewSessions['open']>>
    >('rai_project_review_open', {
      projectId: made.project.id,
      snapshotId: revised.snapshot.id,
    });
    expect(reopened.revision).not.toBe(ref.revision);
    expect(reopened.coverage.assessed).toBe(0);
    expect(reopened.resolution.accepted).toBe(0);
    const revisedRef = {
      reviewId: reopened.reviewId,
      revision: reopened.revision,
    };
    const revisedBatch = (
      await call<Awaited<ReturnType<OwnedReviewSessions['nextBatch']>>>(
        'rai_project_review_next_batch',
        { ...revisedRef, maxParagraphs: 10 },
      )
    ).batch!;
    expect(
      revisedBatch.paragraphs.flatMap((paragraph) => paragraph.citationKeys),
    ).toEqual(acceptedProposals.map(({ preview }) => preview.key));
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
    // Repackage the exact original files in a different order to get a new
    // owned snapshot with the same semantic draft revision.
    const restoredBytes = sourceZip(
      Object.fromEntries(Object.entries(sources).reverse()),
    );
    const restoredDraft = await replace(
      restoredBytes.toString('base64'),
      revised.project.version,
    );
    const reopenedOriginal = await call<
      Awaited<ReturnType<OwnedReviewSessions['open']>>
    >('rai_project_review_open', {
      projectId: made.project.id,
      snapshotId: restoredDraft.snapshot.id,
      selection,
    });
    expect(reopenedOriginal.revision).toBe(ref.revision);
    expect(reopenedOriginal.reviewId).not.toBe(ref.reviewId);
    expect(reopenedOriginal.resolution.accepted).toBe(0);
    expect((await downloadSources()).statusCode).toBe(404);
    expect((await downloadRestoredSources()).statusCode).toBe(404);
    const staleAfterRestore = await browser({
      method: 'POST',
      url: base + '/decision',
      headers: alice.headers,
      payload: decision,
    });
    expect(staleAfterRestore.statusCode).toBe(404);
    trace.push({
      channel: 'browser',
      name: 'old-decision-after-exact-source-restore',
      status: staleAfterRestore.statusCode,
      output: staleAfterRestore.json(),
    });
    await service.delete(
      alice.actor,
      {
        projectId: made.project.id,
        expectedVersion: restoredDraft.project.version,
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
    const directory = process.env.RAI_RESEARCHER_SECTION_REHEARSAL_DIR;
    if (directory) {
      const output = resolve(directory);
      await mkdir(join(output, 'proposed', 'sections'), { recursive: true });
      await Promise.all([
        writeFile(
          join(output, 'original-synthetic-source.zip'),
          sourceZip(sources),
        ),
        writeFile(
          join(output, 'rai-accepted-source-changes.zip'),
          sourceDownload.raw,
        ),
        writeFile(
          join(output, 'rai-saved-accepted-source-changes.zip'),
          restoredSourceDownload.rawPayload,
        ),
        writeFile(
          join(output, 'rai-citation-review.json'),
          JSON.stringify(artifact, null, 2) + '\n',
        ),
        writeFile(
          join(output, 'partial-checkpoint.json'),
          JSON.stringify(checkpoint, null, 2) + '\n',
        ),
        writeFile(
          join(output, 'catalog.json'),
          JSON.stringify(catalog, null, 2) + '\n',
        ),
        writeFile(
          join(output, 'trace.jsonl'),
          trace.map((event) => JSON.stringify(event)).join('\n') + '\n',
        ),
        ...Object.entries(artifact.proposedSources).map(([file, source]) =>
          writeFile(join(output, 'proposed', file), source, 'utf8'),
        ),
      ]);
    }
  } finally {
    await client.close();
    await restarted?.close();
    await app.close();
    await processor.close();
    await database.close();
    await container.stop();
  }
}, 120000);
