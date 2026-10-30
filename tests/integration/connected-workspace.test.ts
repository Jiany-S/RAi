import { randomUUID } from 'node:crypto';
import { readFile } from 'node:fs/promises';
import { crc32 } from 'node:zlib';
import { afterAll, beforeAll, expect, it } from 'vitest';
import { migrate } from 'drizzle-orm/node-postgres/migrator';
import { syntheticDocumentPostgres } from '../helpers/selected-documents.js';
import { profile } from '../helpers/platform.js';
import { createDatabase } from '../../src/db/client.js';
import { createIdentityStore } from '../../src/db/repositories/identity.js';
import { createConnectionStore } from '../../src/db/repositories/connections.js';
import { createIdentityService, secret } from '../../src/identity/service.js';
import { createConnectionService } from '../../src/connections/service.js';
import { createSecretBox } from '../../src/security/secret-box.js';
import { loadConfig } from '../../src/security/config.js';
import { createLogger } from '../../src/observability/logger.js';
import { composeConnected } from '../../src/connected.js';
import { composePlatform } from '../../src/composition.js';
import { createLiveWorkspace } from '../../src/workspace/live.js';
import { createApp } from '../../src/app.js';
import { extractDocument } from '../../src/documents/extract.js';

let cluster: Awaited<ReturnType<typeof syntheticDocumentPostgres>>,
  database: ReturnType<typeof createDatabase>;
const origin = 'https://rai.example';
beforeAll(async () => {
  cluster = await syntheticDocumentPostgres();
  database = createDatabase(cluster.uri, 5000, createLogger('silent'));
  await migrate(database.db, { migrationsFolder: 'src/db/migrations' });
});
afterAll(async () => {
  await database?.close();
  await cluster?.stop();
});
function zip(text: string) {
  const name = Buffer.from('notes.md'),
    data = Buffer.from(text),
    local = Buffer.alloc(30),
    central = Buffer.alloc(46),
    end = Buffer.alloc(22);
  local.writeUInt32LE(0x04034b50);
  local.writeUInt16LE(20, 4);
  local.writeUInt32LE(crc32(data), 14);
  local.writeUInt32LE(data.length, 18);
  local.writeUInt32LE(data.length, 22);
  local.writeUInt16LE(name.length, 26);
  central.writeUInt32LE(0x02014b50);
  central.writeUInt16LE(20, 4);
  central.writeUInt16LE(20, 6);
  central.writeUInt32LE(crc32(data), 16);
  central.writeUInt32LE(data.length, 20);
  central.writeUInt32LE(data.length, 24);
  central.writeUInt16LE(name.length, 28);
  end.writeUInt32LE(0x06054b50);
  end.writeUInt16LE(1, 8);
  end.writeUInt16LE(1, 10);
  end.writeUInt32LE(central.length + name.length, 12);
  end.writeUInt32LE(local.length + name.length + data.length, 16);
  return Buffer.concat([local, name, data, central, name, end]).toString(
    'base64',
  );
}
async function setup(sourceAccess = true) {
  await database.pool.query(
    await readFile('deploy/database-roles.sql', 'utf8'),
  );
  const url = new URL(cluster.uri);
  url.searchParams.set('options', '-c role=rai_web_runtime');
  const runtime = createDatabase(url.href, 5000, createLogger('silent'));
  const logger = createLogger('silent'),
    box = createSecretBox('v1', { v1: Buffer.alloc(32, 4).toString('base64') }),
    store = createIdentityStore(runtime.db);
  const config = loadConfig({
    NODE_ENV: 'test',
    RAI_AUTH_MODE: 'oidc',
    RAI_DEPLOYMENT: 'local',
    DATABASE_URL: cluster.uri,
    RAI_PUBLIC_ORIGIN: origin,
    RAI_OIDC_ISSUER: 'https://id.example/',
    RAI_OIDC_CLIENT_ID: 'synthetic-browser',
    RAI_OIDC_CLIENT_SECRET: 'synthetic-confidential-client',
    RAI_ACTIVE_KEY_ID: 'v1',
    RAI_ENCRYPTION_KEYS: JSON.stringify({
      v1: Buffer.alloc(32, 4).toString('base64'),
    }),
    RAI_WORKSPACE_ENABLED: 'true',
    RAI_SOURCE_ACCESS_ENABLED: sourceAccess ? 'true' : 'false',
  });
  let subject = randomUUID();
  const identity = createIdentityService({
    store,
    box,
    origin,
    provider: {
      async begin(input) {
        return {
          url: 'https://id.example/authorize?state=' + input.state,
          verifier: secret(),
        };
      },
      async complete() {
        return { issuer: 'https://id.example/', subject };
      },
      async logoutUrl() {
        return 'https://id.example/logout';
      },
    },
  });
  const connections = createConnectionService({
    store: createConnectionStore(runtime.db),
    box,
    origin,
    adapters: {},
  });
  const hosted = {
    origin,
    identity,
    connections,
    mcp: undefined,
    trustProxyHops: 0,
    localDevelopment: false,
  };
  const connected = composeConnected(runtime, config, hosted),
    platform = composePlatform(runtime, config, logger, {
      memory: connected.memory,
    });
  const workspace = createLiveWorkspace({
    pool: runtime.pool,
    ...platform,
    identity,
    connections,
    ...connected,
    origin,
    sourceAccess,
  });
  const app = createApp({
    logger,
    readiness: runtime,
    ...platform,
    hosted,
    workspace,
    sources: { ...connected, enabled: sourceAccess },
  });
  app.addHook('onClose', async () => runtime.close());
  const login = async () => {
    subject = randomUUID();
    const begin = await app.inject({ url: '/auth/login' }),
      loginCookie = begin.cookies[0]!;
    const state = new URL(String(begin.headers.location)).searchParams.get(
      'state',
    );
    const completed = await app.inject({
      url: '/auth/callback?state=' + state,
      headers: { cookie: loginCookie.name + '=' + loginCookie.value },
    });
    expect(completed.headers.location).toBe('/workspace');
    const cookie = completed.cookies
      .filter(
        (c) => c.name === '__Host-rai_session' || c.name === '__Host-rai_csrf',
      )
      .map((c) => c.name + '=' + c.value)
      .join('; ');
    const response = await app.inject({
      url: '/workspace-api/session',
      headers: { cookie },
    });
    expect(response.statusCode).toBe(200);
    return {
      cookie,
      origin,
      'x-csrf-token': response.json<{ csrfToken: string }>().csrfToken,
    };
  };
  return { app, login, connected };
}
it('authenticates two real stored sessions, imports an owned ZIP, reviews facts, runs an offline workflow, and deletes the project', async () => {
  const f = await setup();
  try {
    const alice = await f.login(),
      bob = await f.login();
    const created = await f.app.inject({
      method: 'POST',
      url: '/workspace-api/projects',
      headers: alice,
      payload: profile,
    });
    expect(created.statusCode).toBe(200);
    const project = created.json<{ id: string }>(),
      path = '/workspace-api/projects/' + project.id;
    expect((await f.app.inject({ url: path, headers: bob })).statusCode).toBe(
      404,
    );
    expect(
      (
        await f.app.inject({
          method: 'POST',
          url: path + '/sources/manual',
          headers: { cookie: alice.cookie },
          payload: {
            expectedProjectVersion: 1,
            archive: zip('Aims: explicit synthetic objective'),
          },
        })
      ).statusCode,
    ).toBe(403);
    const imported = await f.app.inject({
      method: 'POST',
      url: path + '/sources/manual',
      headers: alice,
      payload: {
        expectedProjectVersion: 1,
        archive: zip(
          'Aims: explicit synthetic objective\nContext: bounded source context',
        ),
      },
    });
    expect(imported.statusCode).toBe(200);
    expect(imported.json()).toMatchObject({
      status: 'complete',
      mode: 'manual',
    });
    const doc = imported.json<{ documents: { id: string }[] }>().documents[0]!;
    const proposed = await f.app.inject({
      method: 'POST',
      url: path + '/ingest',
      headers: alice,
      payload: { documentId: doc.id, expectedProjectVersion: 1 },
    });
    expect(proposed.statusCode).toBe(200);
    const proposal = proposed.json<{ proposals: { id: string }[] }>()
      .proposals[0]!;
    const reviewed = await f.app.inject({
      method: 'POST',
      url: path + '/reviews',
      headers: alice,
      payload: {
        proposalId: proposal.id,
        decisionId: randomUUID(),
        expectedProjectVersion: 1,
        decision: 'accept',
      },
    });
    expect(reviewed.statusCode).toBe(200);
    const run = await f.app.inject({
      method: 'POST',
      url: path + '/run/radar',
      headers: alice,
      payload: { expectedProjectVersion: 2 },
    });
    expect(run.statusCode).toBe(200);
    expect(run.json()).toMatchObject({ mode: 'offline', projectVersion: 2 });
    const selections = (
      await f.app.inject({ url: path + '/documents', headers: alice })
    ).json<{ id: string; connectionId: null; available: boolean }[]>();
    expect(selections[0]).toMatchObject({
      id: doc.id,
      connectionId: null,
      available: true,
    });
    expect(
      (
        await f.app.inject({
          method: 'DELETE',
          url: path,
          headers: alice,
          payload: { expectedVersion: 1 },
        })
      ).statusCode,
    ).toBe(409);
    expect(
      (
        await f.app.inject({
          method: 'DELETE',
          url: path,
          headers: alice,
          payload: { expectedVersion: 2 },
        })
      ).statusCode,
    ).toBe(200);
    expect(
      (
        await database.pool.query(
          'SELECT id FROM memory_proposals WHERE project_id=$1',
          [project.id],
        )
      ).rows,
    ).toEqual([]);
    expect(
      (
        await database.pool.query(
          'SELECT id FROM selected_documents WHERE id=$1',
          [doc.id],
        )
      ).rows,
    ).toEqual([]);
    expect((await f.app.inject({ url: path, headers: alice })).statusCode).toBe(
      404,
    );
    const logout = await f.app.inject({
      method: 'POST',
      url: '/workspace-api/logout',
      headers: alice,
    });
    expect(logout.statusCode).toBe(200);
    expect(logout.json()).toEqual({
      loggedOut: true,
      redirect: 'https://id.example/logout',
    });
    expect(logout.headers['set-cookie']).toEqual(
      expect.arrayContaining([
        expect.stringMatching(
          /^__Host-rai_session=;.*Expires=.*HttpOnly; Secure; SameSite=Lax/,
        ),
        expect.stringMatching(
          /^__Host-rai_csrf=;.*Expires=.*Secure; SameSite=Strict/,
        ),
      ]),
    );
    const returned = await f.app.inject({ url: '/' });
    expect(returned.statusCode).toBe(302);
    expect(returned.headers.location).toBe('/workspace');
    expect(
      (await f.app.inject({ url: '/workspace-api/projects', headers: alice }))
        .statusCode,
    ).toBe(401);
  } finally {
    await f.app.close();
  }
});
it('fails closed when the source policy gate is off and rejects a replaced CSRF cookie', async () => {
  const f = await setup(false);
  try {
    const headers = await f.login();
    const project = (
      await f.app.inject({
        method: 'POST',
        url: '/workspace-api/projects',
        headers,
        payload: profile,
      })
    ).json<{ id: string }>();
    const input = {
      method: 'POST' as const,
      url: '/workspace-api/projects/' + project.id + '/sources/manual',
      headers,
      payload: { expectedProjectVersion: 1, archive: zip('Aims: synthetic') },
    };
    expect((await f.app.inject(input)).statusCode).toBe(409);
    const replaced = headers.cookie.replace(
      /__Host-rai_csrf=[^;]+/,
      '__Host-rai_csrf=' + secret(),
    );
    expect(
      (
        await f.app.inject({
          url: '/workspace-api/session',
          headers: { cookie: replaced },
        })
      ).statusCode,
    ).toBe(401);
    expect(
      (
        await database.pool.query(
          'SELECT id FROM document_selections WHERE project_id=$1',
          [project.id],
        )
      ).rows,
    ).toEqual([]);
  } finally {
    await f.app.close();
  }
});
it('deletes a revoked connection with its content and keeps former document facts blocked on REST workflows', async () => {
  const f = await setup();
  try {
    const headers = await f.login();
    const project = (
      await f.app.inject({
        method: 'POST',
        url: '/workspace-api/projects',
        headers,
        payload: profile,
      })
    ).json<{ id: string; ownerId: string }>();
    const connection = randomUUID(),
      actor = { subject: project.ownerId },
      signal = new AbortController().signal;
    await database.pool.query(
      "INSERT INTO research_connections(id,owner_id,provider,status,scopes,consent_version,consent_at) VALUES($1,$2,'google_drive','active',ARRAY['https://www.googleapis.com/auth/drive.file'],'research-connections-v1',now())",
      [connection, actor.subject],
    );
    const selected = await f.connected.repository.select(
      actor,
      {
        projectId: project.id,
        expectedProjectVersion: 1,
        connectionId: connection,
        provider: 'google_drive',
        providerItemId: 'synthetic-file',
        epoch: 1,
      },
      signal,
    );
    await f.connected.repository.commit(
      actor,
      selected,
      { revision: '1', observedAt: new Date().toISOString(), mode: 'fixture' },
      await extractDocument(
        {
          bytes: Buffer.from('Context: synthetic reviewed fact'),
          mediaType: 'text/plain',
        },
        { signal },
      ),
      null,
      signal,
    );
    const path = '/workspace-api/projects/' + project.id;
    const proposals = (
      await f.app.inject({
        method: 'POST',
        url: path + '/ingest',
        headers,
        payload: { documentId: selected.documentId, expectedProjectVersion: 1 },
      })
    ).json<{ proposals: { id: string }[] }>();
    expect(
      (
        await f.app.inject({
          method: 'POST',
          url: path + '/reviews',
          headers,
          payload: {
            proposalId: proposals.proposals[0]!.id,
            decisionId: randomUUID(),
            expectedProjectVersion: 1,
            decision: 'accept',
          },
        })
      ).statusCode,
    ).toBe(200);
    expect(
      (
        await f.app.inject({
          method: 'POST',
          url: '/v1/connections/' + connection + '/disconnect',
          headers,
        })
      ).statusCode,
    ).toBe(200);
    expect(
      (
        await f.app.inject({
          method: 'DELETE',
          url: '/v1/connections/' + connection,
          headers,
        })
      ).statusCode,
    ).toBe(200);
    expect(
      (
        await database.pool.query(
          'SELECT id FROM selected_documents WHERE id=$1',
          [selected.documentId],
        )
      ).rows,
    ).toEqual([]);
    const run = await f.app.inject({
      method: 'POST',
      url: '/v1/projects/' + project.id + '/radar',
      headers,
      payload: { mode: 'offline', limit: 1 },
    });
    expect(run.statusCode).toBe(409);
    expect(run.json()).toMatchObject({ code: 'REVIEW_REQUIRED' });
  } finally {
    await f.app.close();
  }
});
