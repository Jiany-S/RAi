import { randomUUID } from 'node:crypto';
import { PostgreSqlContainer } from '@testcontainers/postgresql';
import type { StartedPostgreSqlContainer } from '@testcontainers/postgresql';
import { migrate } from 'drizzle-orm/node-postgres/migrator';
import { createLocalJWKSet, exportJWK, generateKeyPair, SignJWT } from 'jose';
import { afterAll, afterEach, beforeAll, expect, it, vi } from 'vitest';
import { createDatabase } from '../../src/db/client.js';
import { createMcpAuthorizationStore } from '../../src/db/repositories/mcp-authorizations.js';
import { createLogger } from '../../src/observability/logger.js';
import {
  createMcpAuthorization,
  MCP_CLOCK_TOLERANCE_SECONDS,
} from '../../src/mcp/oauth.js';

let container: StartedPostgreSqlContainer;
let database: ReturnType<typeof createDatabase>;
let keys: Awaited<ReturnType<typeof generateKeyPair>>;
let key: ReturnType<typeof createLocalJWKSet>;
const issuer = 'https://issuer.example/',
  resource = 'https://rai.example/mcp',
  clientId = 'mcp-local-regression';
const base = Date.UTC(2026, 10, 28, 12, 0, 0, 250);
beforeAll(async () => {
  container = await new PostgreSqlContainer('postgres:17-alpine').start();
  database = createDatabase(
    container.getConnectionUri(),
    5000,
    createLogger('silent'),
  );
  await migrate(database.db, { migrationsFolder: 'src/db/migrations' });
  keys = await generateKeyPair('RS256');
  key = createLocalJWKSet({
    keys: [
      {
        ...(await exportJWK(keys.publicKey)),
        kid: 'local-regression',
        alg: 'RS256',
      },
    ],
  });
});
afterEach(() => {
  vi.restoreAllMocks();
});
afterAll(async () => {
  try {
    await database?.close();
  } finally {
    await container?.stop();
  }
});
function harness() {
  const store = createMcpAuthorizationStore(database.db),
    subject = 'synthetic|' + randomUUID();
  let verifierNow = base;
  const authorization = createMcpAuthorization({
    issuer,
    resource,
    clientIds: [clientId, 'mcp-other'],
    store,
    key,
    now: () => new Date(verifierNow),
  });
  async function token(
    iat: number,
    scope = 'rai:read rai:write',
    client = clientId,
  ) {
    const signed = await new SignJWT({
      iss: issuer,
      aud: resource,
      sub: subject,
      azp: client,
      iat,
      exp: iat + 300,
      scope,
    })
      .setProtectedHeader({ alg: 'RS256', kid: 'local-regression' })
      .sign(keys.privateKey);
    return 'Bearer ' + signed;
  }
  return {
    store,
    authorization,
    token,
    setVerifierNow: (value: number) => {
      verifierNow = value;
    },
  };
}

it.each([4, MCP_CLOCK_TOLERANCE_SECONDS])(
  'never resurrects an accepted JWT with iat now+%is after disable/re-enable, even after time catches up',
  async (offset) => {
    // Real SQL store and real signature verification; only clocks/issuer keys are local fixtures.
    vi.spyOn(Date, 'now').mockReturnValue(base);
    const h = harness(),
      old = await h.token(Math.floor(base / 1000) + offset);
    const actor = await h.authorization.authenticate(old);
    await h.store.setEnabled(actor, clientId, false);
    await expect(h.authorization.authenticate(old)).rejects.toMatchObject({
      status: 401,
    });
    await h.store.setEnabled(actor, clientId, true);
    const [grant] = await h.store.list(actor);
    expect(grant).toMatchObject({ clientId, enabled: true });
    const cutoff = Date.parse(grant!.notBefore);
    expect(cutoff).toBe(
      (Math.floor(base / 1000) + MCP_CLOCK_TOLERANCE_SECONDS + 1) * 1000,
    );
    await expect(h.authorization.authenticate(old)).rejects.toMatchObject({
      status: 401,
    });
    h.setVerifierNow(base + offset * 1000);
    await expect(h.authorization.authenticate(old)).rejects.toMatchObject({
      status: 401,
    });
    const freshIat = Math.floor(cutoff / 1000) + 1;
    h.setVerifierNow(freshIat * 1000 + 100);
    await expect(h.authorization.authenticate(old)).rejects.toMatchObject({
      status: 401,
    });
    expect(await h.authorization.authenticate(await h.token(freshIat))).toEqual(
      actor,
    );
    await expect(
      h.authorization.authenticate(
        await h.token(freshIat, 'rai:read'),
        'rai:write',
      ),
    ).rejects.toMatchObject({ status: 403 });
    expect(
      await h.authorization.authenticate(
        await h.token(freshIat, 'rai:read', 'mcp-other'),
      ),
    ).toEqual(actor);
  },
);

it('never lowers the persisted cutoff on repeated enable or server-clock rollback', async () => {
  const clock = vi.spyOn(Date, 'now').mockReturnValue(base);
  const h = harness(),
    actor = await h.authorization.authenticate(
      await h.token(Math.floor(base / 1000)),
    );
  clock.mockReturnValue(base + 20000);
  await h.store.setEnabled(actor, clientId, false);
  const initial = (await h.store.list(actor))[0]!.notBefore;
  for (const [now, enabled] of [
    [base - 15000, true],
    [base - 30000, false],
    [base + 1000, true],
  ] as const) {
    clock.mockReturnValue(now);
    await h.store.setEnabled(actor, clientId, enabled);
    expect((await h.store.list(actor))[0]).toMatchObject({
      notBefore: initial,
      enabled,
    });
  }
  clock.mockReturnValue(base + 40000);
  await h.store.setEnabled(actor, clientId, true);
  const later = Date.parse((await h.store.list(actor))[0]!.notBefore);
  expect(later).toBeGreaterThan(Date.parse(initial));
  expect(later).toBe(
    (Math.floor((base + 40000) / 1000) + MCP_CLOCK_TOLERANCE_SECONDS + 1) *
      1000,
  );
});
