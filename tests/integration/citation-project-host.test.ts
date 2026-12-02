import { afterAll, beforeAll, expect, it, vi } from 'vitest';
import { request as httpRequest } from 'node:http';
import { PostgreSqlContainer } from '@testcontainers/postgresql';
import type { StartedPostgreSqlContainer } from '@testcontainers/postgresql';
import { migrate } from 'drizzle-orm/node-postgres/migrator';
import { createLocalJWKSet, exportJWK, generateKeyPair, SignJWT } from 'jose';
import { createDatabase } from '../../src/db/client.js';
import { createLogger } from '../../src/observability/logger.js';
import { createIdentityStore } from '../../src/db/repositories/identity.js';
import { createMcpAuthorizationStore } from '../../src/db/repositories/mcp-authorizations.js';
import { createIdentityService } from '../../src/identity/service.js';
import { createSecretBox } from '../../src/security/secret-box.js';
import { createMcpAuthorization } from '../../src/mcp/oauth.js';
import { createPostgresCitationProjectRepository } from '../../src/citation-projects/postgres.js';
import { createCitationProjectService } from '../../src/citation-projects/service.js';
import { createCitationImportProcessor } from '../../src/citation-projects/processor.js';
import { createCitationProjectApp } from '../../src/citation-projects/app.js';
import { intakeResultSchema } from '../../src/citation-projects/contracts.js';
import { pdfFixture } from '../helpers/document-extract.js';

const logger = createLogger('silent');
let container: StartedPostgreSqlContainer;
let database: ReturnType<typeof createDatabase>;
beforeAll(async () => {
  container = await new PostgreSqlContainer('postgres:17-alpine').start();
  database = createDatabase(container.getConnectionUri(), 5000, logger);
  await migrate(database.db, { migrationsFolder: 'src/db/migrations' });
});
afterAll(async () => {
  await database?.close();
  await container?.stop();
});

/** Actual HTTP + real PostgreSQL/JWT/worker; provider login/download are explicit synthetic ports, not ChatGPT-host evidence. */
it('shares one stable account and durable imported version across HTTP MCP, portal, reconnect and restart', async () => {
  const keys = await generateKeyPair('RS256');
  const issuer = 'https://issuer.example/',
    origin = 'https://rai.example';
  const authorization = createMcpAuthorization({
    issuer,
    resource: origin + '/mcp',
    clientIds: ['mcp-test'],
    store: createMcpAuthorizationStore(database.db),
    key: createLocalJWKSet({
      keys: [
        { ...(await exportJWK(keys.publicKey)), kid: 'test', alg: 'RS256' },
      ],
    }),
  });
  async function token(subject: string, scope = 'rai:read rai:write') {
    return new SignJWT({ sub: subject, azp: 'mcp-test', scope })
      .setProtectedHeader({ alg: 'RS256', kid: 'test' })
      .setIssuer(issuer)
      .setAudience(origin + '/mcp')
      .setIssuedAt()
      .setExpirationTime('5m')
      .sign(keys.privateKey);
  }
  const identity = createIdentityService({
    store: createIdentityStore(database.db),
    box: createSecretBox('v1', { v1: Buffer.alloc(32, 5).toString('base64') }),
    origin,
    provider: {
      async begin({ state }) {
        return {
          url: issuer + 'authorize?state=' + state,
          verifier: 'x'.repeat(43),
        };
      },
      async complete() {
        return { issuer, subject: 'auth0|host-alice' };
      },
      async logoutUrl() {
        return undefined;
      },
    },
  });
  const repository = createPostgresCitationProjectRepository(database.db);
  const service = createCitationProjectService(repository);
  const processor = createCitationImportProcessor({ repository });
  const bytes = pdfFixture(['Prior work found a 20 percent improvement.']);
  const fileFetcher = vi.fn(async () => Buffer.from(bytes));
  const app = createCitationProjectApp({
    logger,
    readiness: database,
    identity,
    service,
    origin,
    authorization,
    fileFetcher,
    onImport: (actor, receipt) => processor.schedule(actor, receipt),
  });
  await app.listen({ host: '127.0.0.1', port: 0 });
  const address = app.server.address();
  if (!address || typeof address === 'string')
    throw new Error('Missing test address');
  const endpoint = 'http://127.0.0.1:' + address.port;
  let sequence = 0;
  type Rpc = {
    result?: {
      structuredContent?: Record<string, unknown>;
      content?: { type: string; text?: string }[];
      isError?: boolean;
      tools?: Record<string, unknown>[];
    };
    error?: unknown;
  };
  async function rpc(name: string, args: unknown, bearer: string) {
    return new Promise<{ response: { status: number }; body: Rpc }>(
      (resolve, reject) => {
        const request = httpRequest(
          endpoint + '/mcp',
          {
            method: 'POST',
            headers: {
              host: 'rai.example',
              origin: 'https://chatgpt.com',
              authorization: 'Bearer ' + bearer,
              'content-type': 'application/json',
              accept: 'application/json, text/event-stream',
              'mcp-protocol-version': '2025-03-26',
            },
          },
          (response) => {
            const parts: Buffer[] = [];
            response.on('data', (part: Buffer) => parts.push(part));
            response.on('end', () => {
              try {
                resolve({
                  response: { status: response.statusCode ?? 0 },
                  body: JSON.parse(
                    Buffer.concat(parts).toString('utf8'),
                  ) as Rpc,
                });
              } catch (error) {
                reject(error);
              }
            });
            response.on('error', reject);
          },
        );
        request.on('error', reject);
        request.end(
          JSON.stringify({
            jsonrpc: '2.0',
            id: ++sequence,
            method: 'tools/call',
            params: { name, arguments: args },
          }),
        );
      },
    );
  }
  try {
    const aliceToken = await token('auth0|host-alice');
    const first = await rpc('rai_profile', {}, aliceToken);
    expect(first.response.status, JSON.stringify(first.body)).toBe(200);
    const owner = first.body.result?.structuredContent?.id;
    expect(owner).toEqual(expect.any(String));
    const input = {
      file: {
        download_url: 'https://files.example/selected-synthetic.pdf',
        file_id: 'selected-fixture',
        file_name: 'draft.pdf',
        mime_type: 'application/pdf',
      },
      idempotencyKey: 'host-first',
    };
    const imported = await rpc('rai_project_import_file', input, aliceToken);
    const result = intakeResultSchema.parse(
      imported.body.result?.structuredContent,
    );
    if (result.status === 'needs_target')
      throw new Error('Unexpected target choice');
    expect(result.status).toBe('created');
    expect(result.project.ownerId).toBe(owner);
    await processor.idle();
    expect(
      (
        await service.getImport(
          { subject: String(owner) },
          result.receipt.id,
          new AbortController().signal,
        )
      ).state,
    ).toBe('partial');

    const login = await identity.begin();
    const session = await identity.complete(
      login.cookie,
      new URL(
        origin +
          '/auth/callback?state=' +
          new URL(login.url).searchParams.get('state'),
      ),
      undefined,
    );
    expect(session.actor.subject).toBe(owner);
    const headers = {
      host: 'rai.example',
      cookie: '__Host-rai_session=' + session.session,
    };
    const listed = await app.inject({ url: '/api/citation-projects', headers });
    expect(listed.statusCode).toBe(200);
    expect(
      listed
        .json<{ projects: { id: string }[] }>()
        .projects.map((project) => project.id),
    ).toEqual([result.project.id]);
    expect(
      (
        await app.inject({
          url: '/api/citation-projects/' + result.project.id,
          headers,
        })
      ).json(),
    ).toMatchObject({
      snapshots: [
        {
          importId: result.receipt.id,
          state: 'partial',
          limitations: ['PDF_TEXT_ONLY'],
        },
      ],
    });
    expect(
      (await rpc('rai_profile', {}, await token('auth0|host-alice'))).body
        .result?.structuredContent?.id,
    ).toBe(owner);
    const reused = intakeResultSchema.parse(
      (
        await rpc(
          'rai_project_import_file',
          {
            ...input,
            idempotencyKey: 'host-renamed',
            file: {
              ...input.file,
              file_id: 'different-file-id',
              file_name: 'renamed.pdf',
            },
          },
          aliceToken,
        )
      ).body.result?.structuredContent,
    );
    expect(reused).toMatchObject({
      status: 'reused',
      project: { id: result.project.id },
      snapshot: { id: result.snapshot.id },
    });

    const foreign = await rpc(
      'rai_project_get',
      { projectId: result.project.id },
      await token('auth0|host-bob'),
    );
    expect(foreign.body.result).toMatchObject({ isError: true });
    expect(JSON.stringify(foreign.body.result)).toContain('NOT_FOUND');
    expect(
      (
        await rpc(
          'rai_project_import_file',
          { ...input, idempotencyKey: 'must-not-write' },
          await token('auth0|host-alice', 'rai:read'),
        )
      ).response.status,
    ).toBe(403);
    expect(fileFetcher).toHaveBeenCalledTimes(2);
    expect(
      (
        await app.inject({
          url: '/api/citation-projects/' + result.project.id,
          headers: {
            host: 'rai.example',
            authorization: 'Bearer ' + aliceToken,
          },
        })
      ).statusCode,
    ).toBe(401);

    const freshDatabase = createDatabase(
      container.getConnectionUri(),
      5000,
      logger,
    );
    try {
      const freshService = createCitationProjectService(
        createPostgresCitationProjectRepository(freshDatabase.db),
      );
      expect(
        (
          await freshService.getSnapshot(
            session.actor,
            result.project.id,
            result.snapshot.id,
            new AbortController().signal,
          )
        ).extraction,
      ).toMatchObject({ format: 'pdf', limitations: ['PDF_TEXT_ONLY'] });
    } finally {
      await freshDatabase.close();
    }
    await authorization.store.setEnabled(session.actor, 'mcp-test', false);
    expect((await rpc('rai_profile', {}, aliceToken)).response.status).toBe(
      401,
    );
  } finally {
    await processor.close();
    await app.close();
  }
}, 30000);
