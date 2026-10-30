import { randomUUID } from 'node:crypto';
import {
  mkdtemp,
  mkdir,
  readFile,
  writeFile,
  copyFile,
  rm,
} from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterAll, beforeAll, expect, it } from 'vitest';
import {
  PostgreSqlContainer,
  type StartedPostgreSqlContainer,
} from '@testcontainers/postgresql';
import { migrate } from 'drizzle-orm/node-postgres/migrator';
import { eq } from 'drizzle-orm';
import { createDatabase } from '../../src/db/client.js';
import { createLogger } from '../../src/observability/logger.js';
import { createIdentityStore } from '../../src/db/repositories/identity.js';
import { createConnectionStore } from '../../src/db/repositories/connections.js';
import { createConnectionService } from '../../src/connections/service.js';
import { createSecretBox } from '../../src/security/secret-box.js';
import { users, browserSessions } from '../../src/db/schema/identity.js';
import {
  connectionConsents,
  connectionTransactions,
  connections,
} from '../../src/db/schema/connections.js';
import { createPostgresProjectRepository } from '../../src/db/repositories/projects.js';
import { profile } from '../helpers/platform.js';
import type { ConnectionAdapter } from '../../src/connections/contracts.js';
import { adoptLegacyOwner } from '../../src/identity/adopt-legacy.js';
import { createMcpAuthorizationStore } from '../../src/db/repositories/mcp-authorizations.js';

let container: StartedPostgreSqlContainer,
  db: ReturnType<typeof createDatabase>;
const upgradeOwner = randomUUID();
let upgradeProject: string;
beforeAll(async () => {
  container = await new PostgreSqlContainer('postgres:17-alpine').start();
  db = createDatabase(
    container.getConnectionUri(),
    5000,
    createLogger('silent'),
  );
  const baseline = await mkdtemp(join(tmpdir(), 'rai-upgrade-'));
  try {
    await mkdir(join(baseline, 'meta'));
    const journal = JSON.parse(
      await readFile('src/db/migrations/meta/_journal.json', 'utf8'),
    ) as { entries: { idx: number; tag: string }[] };
    journal.entries = journal.entries.filter((e) => e.idx <= 4);
    await writeFile(
      join(baseline, 'meta', '_journal.json'),
      JSON.stringify(journal),
    );
    for (const entry of journal.entries)
      await copyFile(
        'src/db/migrations/' + entry.tag + '.sql',
        join(baseline, entry.tag + '.sql'),
      );
    await migrate(db.db, { migrationsFolder: baseline });
    upgradeProject = (
      await createPostgresProjectRepository(db.db).create(upgradeOwner, profile)
    ).id;
  } finally {
    await rm(baseline, { recursive: true, force: true });
  }
  await migrate(db.db, { migrationsFolder: 'src/db/migrations' });
  await migrate(db.db, { migrationsFolder: 'src/db/migrations' });
});
afterAll(async () => {
  await db?.close();
  await container?.stop();
});
it('resolves concurrent first login to one UUID, preserves legacy ownership and blocks disabled sessions', async () => {
  expect(
    await createPostgresProjectRepository(db.db).get(
      upgradeOwner,
      upgradeProject,
    ),
  ).toMatchObject(profile);
  const store = createIdentityStore(db.db),
    identity = {
      issuer: 'https://synthetic.auth0.com/',
      subject: randomUUID(),
    };
  const [a, b] = await Promise.all([
    store.resolveIdentity(identity),
    store.resolveIdentity(identity),
  ]);
  expect(a).toEqual(b);
  const legacyOwner = randomUUID(),
    project = await createPostgresProjectRepository(db.db).create(
      legacyOwner,
      profile,
    );
  expect(
    await createPostgresProjectRepository(db.db).get(a.subject, project.id),
  ).toBeUndefined();
  expect(
    (await createPostgresProjectRepository(db.db).get(legacyOwner, project.id))
      ?.ownerId,
  ).toBe(legacyOwner);
  const digest = 'session-' + randomUUID();
  await store.createSession(
    digest,
    'csrf',
    a,
    new Date(Date.now() + 60000),
    new Date(Date.now() + 30000),
  );
  expect(
    await store.session(digest, new Date(), new Date(Date.now() + 30000)),
  ).toMatchObject({ subject: a.subject });
  await db.db
    .update(users)
    .set({ status: 'disabled' })
    .where(eq(users.id, a.subject));
  expect(
    await store.session(digest, new Date(), new Date(Date.now() + 30000)),
  ).toBeUndefined();
  await expect(store.resolveIdentity(identity)).rejects.toThrow('UNAUTHORIZED');
});
it('consumes login state atomically and enforces session deletion/expiry in PostgreSQL', async () => {
  const store = createIdentityStore(db.db),
    id = randomUUID(),
    expiry = new Date(Date.now() + 60000);
  await store.saveLogin(id, 'expected', 'encrypted-fixture', expiry);
  expect(await store.consumeLogin(id, 'wrong', new Date())).toBeUndefined();
  expect(
    (
      await Promise.all([
        store.consumeLogin(id, 'expected', new Date()),
        store.consumeLogin(id, 'expected', new Date()),
      ])
    ).filter(Boolean),
  ).toHaveLength(1);
  const actor = await store.resolveIdentity({
    issuer: 'https://synthetic.auth0.com/',
    subject: randomUUID(),
  });
  await store.createSession(id, 'csrf', actor, expiry, expiry);
  await store.revokeSession(id);
  expect(await store.session(id, new Date(), expiry)).toBeUndefined();
  expect(
    await db.db
      .select()
      .from(browserSessions)
      .where(eq(browserSessions.digest, id)),
  ).toEqual([]);
});
it('permits only explicit verified-identity adoption, preserves legacy projects and invalidates old sessions', async () => {
  const store = createIdentityStore(db.db),
    identity = {
      issuer: 'https://synthetic.auth0.com/',
      subject: randomUUID(),
    };
  const actor = await store.resolveIdentity(identity),
    legacyOwner = randomUUID();
  const project = await createPostgresProjectRepository(db.db).create(
    legacyOwner,
    profile,
  );
  await store.createSession(
    'adopt-' + actor.subject,
    'csrf',
    actor,
    new Date(Date.now() + 60000),
    new Date(Date.now() + 30000),
  );
  const input = {
    ...identity,
    currentUserId: actor.subject,
    legacyOwnerId: legacyOwner,
    confirmLegacyOwnerId: legacyOwner,
  };
  await expect(
    adoptLegacyOwner(db.db, { ...input, confirmLegacyOwnerId: randomUUID() }),
  ).rejects.toThrow('FORBIDDEN');
  await adoptLegacyOwner(db.db, input);
  expect(await store.resolveIdentity(identity)).toEqual({
    subject: legacyOwner,
  });
  expect(
    await createPostgresProjectRepository(db.db).get(legacyOwner, project.id),
  ).toMatchObject(profile);
  expect(
    await store.session(
      'adopt-' + actor.subject,
      new Date(),
      new Date(Date.now() + 30000),
    ),
  ).toBeUndefined();
  await expect(adoptLegacyOwner(db.db, input)).rejects.toThrow(
    'CONNECTION_CONFLICT',
  );
});
async function connectionFixture() {
  const identities = createIdentityStore(db.db),
    actor = await identities.resolveIdentity({
      issuer: 'https://synthetic.auth0.com/',
      subject: randomUUID(),
    }),
    other = await identities.resolveIdentity({
      issuer: 'https://synthetic.auth0.com/',
      subject: randomUUID(),
    });
  const store = createConnectionStore(db.db),
    box = createSecretBox('v1', { v1: Buffer.alloc(32, 1).toString('base64') });
  let expiry = new Date(Date.now() + 3600_000).toISOString(),
    refreshes = 0,
    revocationFails = false;
  let holdRefresh: (() => void) | undefined, started: (() => void) | undefined;
  const adapter: ConnectionAdapter = {
    async begin({ state }) {
      return 'https://provider.example/authorize?state=' + state;
    },
    async complete() {
      return {
        accountId: actor.subject,
        scopes: ['selected:read'],
        credentials: {
          accessToken: 'synthetic-access',
          refreshToken: 'synthetic-refresh',
        },
        expiresAt: expiry,
      };
    },
    async refresh() {
      refreshes++;
      if (started) {
        started();
        await new Promise<void>((resolve) => {
          holdRefresh = resolve;
        });
      }
      return {
        credentials: {
          accessToken: 'synthetic-rotated',
          refreshToken: 'synthetic-next-refresh',
        },
        expiresAt: new Date(Date.now() + 3600_000).toISOString(),
      };
    },
    async revoke() {
      if (revocationFails) throw Error('secret-provider-error');
      return 'revoked';
    },
  };
  const service = createConnectionService({
    store,
    box,
    origin: 'https://rai.example',
    adapters: {
      google_drive: {
        adapter,
        allowedScopes: new Set(['selected:read']),
        authorizationOrigin: 'https://provider.example',
      },
    },
  });
  const session = 'synthetic-browser-session',
    pending = await service.begin(actor, session, {
      provider: 'google_drive',
      consentVersion: 'research-connections-v1',
    });
  const callback = new URL(
    'https://rai.example/v1/connections/callback/google_drive?state=' +
      new URL(pending.authorizationUrl).searchParams.get('state'),
  );
  return {
    actor,
    other,
    store,
    box,
    service,
    session,
    pending,
    callback,
    adapter,
    setExpiry: (value: string) => {
      expiry = value;
    },
    setRevocationFailure: (value: boolean) => {
      revocationFails = value;
    },
    refreshCount: () => refreshes,
    pauseRefresh: () =>
      new Promise<void>((resolve) => {
        started = resolve;
      }),
    resume: () => holdRefresh?.(),
  };
}
it('binds OAuth callbacks to owner/session, prevents duplicate callbacks, and never exposes credentials', async () => {
  const h = await connectionFixture();
  await expect(
    h.service.complete(h.other, h.session, 'google_drive', h.callback),
  ).rejects.toThrow('UNAUTHORIZED');
  await expect(
    h.service.complete(h.actor, 'wrong-session', 'google_drive', h.callback),
  ).rejects.toThrow('UNAUTHORIZED');
  const result = await h.service.complete(
    h.actor,
    h.session,
    'google_drive',
    h.callback,
  );
  expect(result.status).toBe('active');
  expect(JSON.stringify(result)).not.toContain('synthetic-access');
  await expect(
    h.service.complete(h.actor, h.session, 'google_drive', h.callback),
  ).rejects.toThrow('UNAUTHORIZED');
  await expect(h.service.get(h.other, result.id)).rejects.toThrow(
    'CONNECTION_NOT_FOUND',
  );
  expect(await h.service.list(h.other)).toEqual([]);
  const row = await h.store.get(h.actor.subject, result.id);
  expect(row?.encrypted).not.toContain('synthetic-refresh');
  expect(
    (await h.service.credential(h.actor, result.id)).credentials.accessToken,
  ).toBe('synthetic-access');
  expect(
    (
      await db.db
        .select()
        .from(connectionConsents)
        .where(eq(connectionConsents.connectionId, result.id))
    ).length,
  ).toBe(1);
});
it('serializes refresh and makes disconnect win an in-flight refresh before deletion', async () => {
  const h = await connectionFixture();
  h.setExpiry(new Date(Date.now() + 15000).toISOString());
  const connection = await h.service.complete(
    h.actor,
    h.session,
    'google_drive',
    h.callback,
  );
  const started = h.pauseRefresh(),
    first = h.service.credential(h.actor, connection.id);
  await started;
  await expect(h.service.credential(h.actor, connection.id)).rejects.toThrow(
    'CONNECTION_CONFLICT',
  );
  expect(h.refreshCount()).toBe(1);
  const disconnected = await h.service.disconnect(h.actor, connection.id);
  expect(disconnected.localAccessEnabled).toBe(false);
  h.resume();
  await expect(first).rejects.toThrow('CONNECTION_CONFLICT');
  await expect(h.service.credential(h.actor, connection.id)).rejects.toThrow(
    'CREDENTIAL_UNAVAILABLE',
  );
  const row = await h.store.get(h.actor.subject, connection.id);
  expect(row?.encrypted).toBeNull();
  expect(row?.epoch).toBeGreaterThan(connection.epoch);
  await h.service.remove(h.actor, connection.id);
  expect(
    await db.db
      .select()
      .from(connectionConsents)
      .where(eq(connectionConsents.connectionId, connection.id)),
  ).toEqual([]);
});
it('retains only revoke-retry ciphertext on provider outage, rotates keys, and forbids unsafe deletion', async () => {
  const h = await connectionFixture(),
    connection = await h.service.complete(
      h.actor,
      h.session,
      'google_drive',
      h.callback,
    );
  const row = await h.store.get(h.actor.subject, connection.id);
  await h.service.rotate(h.actor, connection.id);
  expect(
    (await h.store.get(h.actor.subject, connection.id))?.encrypted,
  ).not.toBe(row?.encrypted);
  h.setRevocationFailure(true);
  expect(
    (await h.service.disconnect(h.actor, connection.id)).providerRevocation,
  ).toBe('pending');
  expect(
    (await h.store.get(h.actor.subject, connection.id))?.revokePending,
  ).toBe(true);
  await expect(h.service.remove(h.actor, connection.id)).rejects.toThrow(
    'CONNECTION_CONFLICT',
  );
  await expect(h.service.credential(h.actor, connection.id)).rejects.toThrow(
    'CREDENTIAL_UNAVAILABLE',
  );
  h.setRevocationFailure(false);
  expect((await h.service.disconnect(h.actor, connection.id)).status).toBe(
    'revoked',
  );
  expect(
    (
      await db.db
        .select()
        .from(connections)
        .where(eq(connections.id, connection.id))
    )[0]?.encrypted,
  ).toBeNull();
});
it('rejects mismatched owned foreign keys and reconnect callbacks invalidated by disconnect', async () => {
  const h = await connectionFixture();
  await expect(
    db.db.insert(connectionTransactions).values({
      digest: randomUUID(),
      ownerId: h.other.subject,
      connectionId: h.pending.connectionId,
      sessionDigest: 'synthetic-session',
      revision: 1,
      epoch: 1,
      encrypted: 'synthetic-ciphertext',
      expiresAt: new Date(Date.now() + 60000),
    }),
  ).rejects.toThrow();
  const original = await h.service.complete(
    h.actor,
    h.session,
    'google_drive',
    h.callback,
  );
  const reconnect = await h.service.begin(h.actor, h.session, {
    provider: 'google_drive',
    connectionId: original.id,
    consentVersion: 'research-connections-v1',
  });
  const callback = new URL(h.callback);
  callback.searchParams.set(
    'state',
    new URL(reconnect.authorizationUrl).searchParams.get('state')!,
  );
  await h.service.disconnect(h.actor, original.id);
  await expect(
    h.service.complete(h.actor, h.session, 'google_drive', callback),
  ).rejects.toThrow('UNAUTHORIZED');
  expect((await h.service.get(h.actor, original.id)).localAccessEnabled).toBe(
    false,
  );
});
it('rejects provider scope escalation without activating or persisting the grant', async () => {
  const h = await connectionFixture();
  h.adapter.complete = async () => ({
    accountId: h.actor.subject,
    scopes: ['unapproved:write'],
    credentials: { accessToken: 'synthetic-unapproved' },
    expiresAt: null,
  });
  await expect(
    h.service.complete(h.actor, h.session, 'google_drive', h.callback),
  ).rejects.toThrow('FORBIDDEN');
  const row = await h.store.get(h.actor.subject, h.pending.connectionId);
  expect(row?.status).toBe('pending');
  expect(row?.encrypted).toBeNull();
});
it('invalidates reconnects on a repeated disconnect of an already revoked connection', async () => {
  const h = await connectionFixture();
  const original = await h.service.complete(
    h.actor,
    h.session,
    'google_drive',
    h.callback,
  );
  await h.service.disconnect(h.actor, original.id);
  const before = await h.service.get(h.actor, original.id);
  const reconnect = await h.service.begin(h.actor, h.session, {
    provider: 'google_drive',
    connectionId: original.id,
    consentVersion: 'research-connections-v1',
  });
  const callback = new URL(h.callback);
  callback.searchParams.set(
    'state',
    new URL(reconnect.authorizationUrl).searchParams.get('state')!,
  );
  const disconnected = await h.service.disconnect(h.actor, original.id);
  expect(disconnected.epoch).toBeGreaterThan(before.epoch);
  await expect(
    h.service.complete(h.actor, h.session, 'google_drive', callback),
  ).rejects.toThrow('UNAUTHORIZED');
  expect((await h.service.get(h.actor, original.id)).localAccessEnabled).toBe(
    false,
  );
});
it('persists MCP revocation across requests, keeps owners isolated, and requires new token issuance on reauthorization', async () => {
  const identities = createIdentityStore(db.db),
    store = createMcpAuthorizationStore(db.db);
  const identity = {
    issuer: 'https://synthetic.auth0.com/',
    subject: randomUUID(),
  };
  const actor = await identities.resolveIdentity(identity);
  const other = await identities.resolveIdentity({
    ...identity,
    subject: randomUUID(),
  });
  const issuedAt = new Date(Date.now() - 5000);
  const results = await Promise.all(
    Array.from({ length: 4 }, () =>
      store.authorize(identity, 'mcp-test', issuedAt),
    ),
  );
  expect(results).toEqual([actor, actor, actor, actor]);
  expect(await store.list(other)).toEqual([]);
  await store.setEnabled(actor, 'mcp-test', false);
  expect(await store.authorize(identity, 'mcp-test', issuedAt)).toBeUndefined();
  await store.setEnabled(actor, 'mcp-test', true);
  expect(await store.authorize(identity, 'mcp-test', issuedAt)).toBeUndefined();
  expect(
    await store.authorize(identity, 'mcp-test', new Date(Date.now() + 2000)),
  ).toEqual(actor);
  await db.db
    .update(users)
    .set({ status: 'disabled' })
    .where(eq(users.id, actor.subject));
  expect(
    await store.authorize(identity, 'mcp-test', new Date(Date.now() + 2000)),
  ).toBeUndefined();
});
it('keeps web/worker roles from issuing review proofs or schema changes, with a separate reviewer role', async () => {
  const policy = await readFile('deploy/database-roles.sql', 'utf8');
  await db.pool.query(policy);
  await db.pool.query(policy);
  for (const role of ['rai_web_runtime', 'rai_sync_runtime']) {
    const client = await db.pool.connect();
    try {
      await client.query('BEGIN');
      await client.query('SET LOCAL ROLE ' + role);
      const result = await client.query(
        "select has_table_privilege(current_user,'public.human_review_proofs','INSERT') as mint, has_schema_privilege(current_user,'public','CREATE') as ddl",
      );
      expect(result.rows[0]).toEqual({ mint: false, ddl: false });
      await expect(
        client.query('INSERT INTO human_review_proofs DEFAULT VALUES'),
      ).rejects.toMatchObject({ code: '42501' });
      await client.query('ROLLBACK');
    } finally {
      await client.query('ROLLBACK');
      client.release();
    }
  }
  const client = await db.pool.connect();
  try {
    await client.query('BEGIN');
    await client.query('SET LOCAL ROLE rai_review_runtime');
    const result = await client.query(
      "select has_table_privilege(current_user,'public.human_review_proofs','INSERT') as mint",
    );
    expect(result.rows[0]?.mint).toBe(true);
    await client.query('ROLLBACK');
  } finally {
    await client.query('ROLLBACK');
    client.release();
  }
});
