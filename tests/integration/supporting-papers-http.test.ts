import { PostgreSqlContainer } from '@testcontainers/postgresql';
import type { StartedPostgreSqlContainer } from '@testcontainers/postgresql';
import { migrate } from 'drizzle-orm/node-postgres/migrator';
import { afterAll, beforeAll, expect, it } from 'vitest';
import { createDatabase } from '../../src/db/client.js';
import { createLogger } from '../../src/observability/logger.js';
import { createIdentityStore } from '../../src/db/repositories/identity.js';
import { createIdentityService, digest } from '../../src/identity/service.js';
import { createSecretBox } from '../../src/security/secret-box.js';
import { createPostgresCitationProjectRepository } from '../../src/citation-projects/postgres.js';
import { createCitationProjectService } from '../../src/citation-projects/service.js';
import { createCitationImportProcessor } from '../../src/citation-projects/processor.js';
import { createSupportingPaperService } from '../../src/citation-projects/supporting-papers.js';
import { createPostgresSupportingPapers } from '../../src/citation-projects/supporting-papers-postgres.js';
import { createCitationProjectApp } from '../../src/citation-projects/app.js';
import { sourceZip } from '../helpers/owned-review.js';
import { pdfFixture } from '../helpers/document-extract.js';
let container: StartedPostgreSqlContainer,
  database: ReturnType<typeof createDatabase>;
const logger = createLogger('silent'),
  origin = 'http://127.0.0.1:4035',
  signal = () => new AbortController().signal;
beforeAll(async () => {
  container = await new PostgreSqlContainer('postgres:17-alpine').start();
  database = createDatabase(container.getConnectionUri(), 5000, logger);
  await migrate(database.db, { migrationsFolder: 'src/db/migrations' });
});
afterAll(async () => {
  await database?.close();
  await container?.stop();
});
it('reauthenticates new paper responses and fences a source change after authentication or PDF extraction', async () => {
  const store = createIdentityStore(database.db),
    identity = createIdentityService({
      store,
      origin,
      box: createSecretBox('v1', {
        v1: Buffer.alloc(32, 7).toString('base64'),
      }),
      provider: {
        async begin({ state }) {
          return {
            url: 'https://fixture.invalid/?state=' + state,
            verifier: 'x'.repeat(43),
          };
        },
        async complete() {
          return {
            issuer: 'https://fixture.invalid/',
            subject: 'paper-http-owner',
          };
        },
        async logoutUrl() {
          return undefined;
        },
      },
    });
  let authCount = 0,
    intercept: ((count: number) => Promise<void>) | undefined;
  const guardedIdentity = {
    ...identity,
    async authenticate(...args: Parameters<typeof identity.authenticate>) {
      authCount++;
      await intercept?.(authCount);
      return identity.authenticate(...args);
    },
  };
  const repository = createPostgresCitationProjectRepository(database.db),
    projects = createCitationProjectService(repository),
    processor = createCitationImportProcessor({ repository }),
    papers = createSupportingPaperService({
      projects: repository,
      papers: createPostgresSupportingPapers(database.db),
    });
  const app = createCitationProjectApp({
    logger,
    origin,
    identity: guardedIdentity,
    service: projects,
    papers,
    readiness: database,
  });
  try {
    const start = await app.inject({
      url: '/auth/login',
      headers: { host: '127.0.0.1:4035' },
    });
    const state = new URL(start.headers.location!).searchParams.get('state');
    const callback = await app.inject({
      url: '/auth/callback?state=' + state + '&code=fixture',
      headers: {
        host: '127.0.0.1:4035',
        cookie: start.cookies.map((c) => c.name + '=' + c.value).join('; '),
      },
    });
    const cookie = callback.cookies
        .map((c) => c.name + '=' + c.value)
        .join('; '),
      session = (
        await app.inject({
          url: '/auth/session',
          headers: { host: '127.0.0.1:4035', cookie },
        })
      ).json<{ userId: string; csrfToken: string }>(),
      actor = { subject: session.userId };
    const headers = {
      host: '127.0.0.1:4035',
      origin,
      cookie,
      'x-csrf-token': session.csrfToken,
    };
    const imported = await projects.importFile(
      actor,
      { newProject: true, filename: 'draft.zip', idempotencyKey: 'http-draft' },
      sourceZip({
        'main.tex':
          '\\documentclass{article}\n\\begin{document}\nA synthetic borrowed claim.\n\n\\bibliography{refs}\n\\end{document}',
        'refs.bib':
          '@article{paper,title={Synthetic paper},author={Tester, Alex},year={2026},doi={10.5555/rai.synthetic.http}}',
      }),
      signal(),
    );
    if (imported.status === 'needs_target') throw Error('FIXTURE');
    processor.schedule(actor, imported.receipt);
    await processor.idle();
    const id = imported.project.id,
      base = '/api/citation-projects/' + id + '/papers';
    let context = await papers.context(actor, id, signal());
    const fence = () => ({
      snapshotId: context.snapshotId,
      expectedVersion: context.expectedVersion,
      sourceGeneration: context.sourceGeneration,
    });
    const contentBase64 = Buffer.from(
      pdfFixture(['Private permitted supporting passage.']),
    ).toString('base64');
    const upload = () => ({
      input: {
        ...fence(),
        filename: 'paper.pdf',
        permitted: true,
        bibliographyKey: 'paper',
      },
      contentBase64,
    });
    expect(
      (
        await app.inject({
          method: 'POST',
          url: base,
          headers: { host: headers.host, cookie },
          payload: upload(),
        })
      ).statusCode,
    ).toBe(403);
    expect(
      (
        await app.inject({
          method: 'POST',
          url: base,
          headers,
          payload: upload(),
        })
      ).statusCode,
    ).toBe(200);
    context = await papers.context(actor, id, signal());
    authCount = 0;
    intercept = async (count) => {
      if (count === 2)
        await papers.remove(
          actor,
          id,
          context.papers[0]!.id,
          fence(),
          signal(),
        );
    };
    const changed = await app.inject({ url: base, headers });
    expect(changed.statusCode).toBe(409);
    expect(changed.body).not.toContain('Private permitted supporting passage');
    intercept = undefined;
    context = await papers.context(actor, id, signal());
    expect(
      (
        await app.inject({
          method: 'POST',
          url: base,
          headers,
          payload: upload(),
        })
      ).statusCode,
    ).toBe(200);
    context = await papers.context(actor, id, signal());
    authCount = 0;
    intercept = async (count) => {
      if (count === 2)
        await papers.remove(
          actor,
          id,
          context.papers[0]!.id,
          fence(),
          signal(),
        );
    };
    const racedUpload = await app.inject({
      method: 'POST',
      url: base,
      headers,
      payload: upload(),
    });
    expect(racedUpload.statusCode).toBe(409);
    intercept = undefined;
    expect((await papers.context(actor, id, signal())).papers).toEqual([]);
    authCount = 0;
    intercept = async (count) => {
      if (count === 2)
        await store.revokeSession(
          digest(
            callback.cookies.find((c) => c.name === identity.sessionCookieName)!
              .value,
          ),
        );
    };
    const expired = await app.inject({ url: base, headers });
    expect(expired.statusCode).toBe(401);
    expect(expired.body).not.toContain('Synthetic paper');
  } finally {
    await app.close();
    await processor.close();
  }
});
