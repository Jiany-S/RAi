import Fastify from 'fastify';
import cookie from '@fastify/cookie';
import rateLimit from '@fastify/rate-limit';
import { describe, expect, it, vi } from 'vitest';
import { ZodError } from 'zod';
import type {
  ConnectionRecord,
  ConnectionStore,
  Provider,
} from '../../src/connections/contracts.js';
import { createConnectionService } from '../../src/connections/service.js';
import { DRIVE_FILE_SCOPE } from '../../src/connectors/google-drive/index.js';
import type { Actor } from '../../src/domain/context.js';
import { ApplicationError, errorStatus } from '../../src/domain/errors.js';
import type { DocumentRepository } from '../../src/documents/contracts.js';
import { getGooglePickerAccess } from '../../src/documents/picker-access.js';
import { registerSourceRoutes } from '../../src/documents/http.js';
import { createDocumentService } from '../../src/documents/service.js';
import { createLogger } from '../../src/observability/logger.js';
import { createSecretBox } from '../../src/security/secret-box.js';
import { identityHarness } from '../helpers/identity.js';

const owner = { subject: '11111111-1111-4111-8111-111111111111' };
const foreign = { subject: '22222222-2222-4222-8222-222222222222' };
const connectionId = '33333333-3333-4333-8333-333333333333';
const input = { connectionId, expectedEpoch: 2 };
const url =
  '/workspace-api/connections/' + connectionId + '/google-picker-token';
const freshSignal = () => new AbortController().signal;
const unexpected = async () => {
  throw new Error('UNEXPECTED_PORT_CALL');
};

/** Synthetic secrets and in-memory CAS store; never calls Google or a real database. */
function fixture(actor: Actor = owner) {
  const time = Date.now();
  const iso = (remaining: number) => new Date(time + remaining).toISOString();
  const box = createSecretBox('test', {
    test: Buffer.alloc(32, 7).toString('base64'),
  });
  const row: ConnectionRecord = {
    id: connectionId,
    ownerId: actor.subject,
    provider: 'google_drive',
    accountId: 'synthetic-account',
    scopes: [DRIVE_FILE_SCOPE],
    status: 'active',
    revision: 4,
    epoch: 2,
    encrypted: null,
    expiresAt: new Date(iso(1_200_000)),
    consentVersion: 'research-connections-v1',
    consentAt: new Date(time),
    leaseId: null,
    leaseUntil: null,
    revokePending: false,
    updatedAt: new Date(time),
  };
  row.encrypted = box.seal(
    JSON.stringify(['connection', actor.subject, connectionId, 'google_drive']),
    {
      accessToken: 'synthetic-access',
      refreshToken: 'synthetic-refresh-secret',
    },
  );
  const store: ConnectionStore = {
    create: unexpected,
    list: unexpected,
    saveTransaction: unexpected,
    consumeTransaction: unexpected,
    activate: unexpected,
    disconnect: unexpected,
    finishRevoke: unexpected,
    rotate: unexpected,
    remove: unexpected,
    get: vi.fn(async (subject, id) =>
      subject === row.ownerId && id === row.id
        ? structuredClone(row)
        : undefined,
    ),
    claimRefresh: vi.fn(async (subject, id, revision, epoch, lease) => {
      if (
        subject !== row.ownerId ||
        id !== row.id ||
        revision !== row.revision ||
        epoch !== row.epoch ||
        row.status !== 'active' ||
        row.leaseId
      )
        return false;
      row.leaseId = lease;
      return true;
    }),
    finishRefresh: vi.fn(
      async (subject, id, revision, epoch, lease, update) => {
        if (
          subject !== row.ownerId ||
          id !== row.id ||
          revision !== row.revision ||
          epoch !== row.epoch ||
          lease !== row.leaseId
        )
          return false;
        if (update) Object.assign(row, update);
        row.status = update ? 'active' : 'reconnect_required';
        row.revision++;
        row.leaseId = null;
        return true;
      },
    ),
  };
  const refresh = vi.fn(async () => ({
    credentials: {
      accessToken: 'synthetic-refreshed-access',
      refreshToken: 'synthetic-replacement-refresh',
    },
    expiresAt: iso(3_600_000),
    scopes: [DRIVE_FILE_SCOPE],
  }));
  const connections = createConnectionService({
    store,
    box,
    origin: 'https://rai.example',
    now: () => new Date(time),
    adapters: {
      google_drive: {
        authorizationOrigin: 'https://accounts.google.com',
        allowedScopes: new Set([DRIVE_FILE_SCOPE]),
        adapter: {
          begin: unexpected,
          complete: unexpected,
          refresh,
          revoke: unexpected,
        },
      },
    },
  });
  const acquire = connections.credential;
  const credential = vi.spyOn(connections, 'credential');
  const access = (
    signal = freshSignal(),
    actorInput = actor,
    raw: unknown = input,
  ) => getGooglePickerAccess(connections, actorInput, raw, signal, () => time);
  return { row, connections, credential, acquire, refresh, access, iso, time };
}

it('returns only the owned drive.file access token and unchanged provider expiry', async () => {
  const h = fixture();
  const output = await h.access();
  expect(output).toEqual({
    accessToken: 'synthetic-access',
    expiresAt: h.iso(1_200_000),
  });
  expect(Object.keys(output).sort()).toEqual(['accessToken', 'expiresAt']);
  expect(JSON.stringify(output)).not.toMatch(
    /refresh|encrypted|account|synthetic-refresh-secret/,
  );
  expect(h.credential).toHaveBeenCalledTimes(1);
});
it('rejects foreign and nonexistent connections before credential access', async () => {
  const h = fixture();
  await expect(h.access(freshSignal(), foreign)).rejects.toMatchObject({
    code: 'CONNECTION_NOT_FOUND',
  });
  await expect(
    h.access(freshSignal(), owner, { ...input, connectionId: foreign.subject }),
  ).rejects.toMatchObject({ code: 'CONNECTION_NOT_FOUND' });
  expect(h.credential).not.toHaveBeenCalled();
});
it.each<Provider>(['overleaf', 'microsoft365'])(
  'rejects provider %s before credential access',
  async (provider) => {
    const h = fixture();
    h.row.provider = provider;
    await expect(h.access()).rejects.toMatchObject({
      code: 'SOURCE_UNAVAILABLE',
    });
    expect(h.credential).not.toHaveBeenCalled();
  },
);
it.each([
  'revoked',
  'revoking',
  'reconnect_required',
  'pending',
  'error',
] as const)('rejects connection status %s', async (status) => {
  const h = fixture();
  h.row.status = status;
  await expect(h.access()).rejects.toMatchObject({
    code: 'SOURCE_UNAVAILABLE',
  });
  expect(h.credential).not.toHaveBeenCalled();
});
it.each([
  { scopes: [] },
  { scopes: ['https://www.googleapis.com/auth/drive'] },
  {
    scopes: [
      DRIVE_FILE_SCOPE,
      'https://www.googleapis.com/auth/drive.readonly',
    ],
  },
])('rejects missing or expanded scopes $scopes', async ({ scopes }) => {
  const h = fixture();
  h.row.scopes = scopes;
  await expect(h.access()).rejects.toMatchObject({
    code: 'SOURCE_UNAVAILABLE',
  });
  expect(h.credential).not.toHaveBeenCalled();
});
it('rejects an initial epoch mismatch before credential access', async () => {
  const h = fixture();
  h.row.epoch++;
  await expect(h.access()).rejects.toMatchObject({ code: 'AUTHORITY_CHANGED' });
  expect(h.credential).not.toHaveBeenCalled();
});
it('rejects the credential epoch changing during acquisition', async () => {
  const h = fixture();
  h.credential.mockResolvedValue({
    credentials: { accessToken: 'synthetic-access' },
    epoch: 3,
  });
  await expect(h.access()).rejects.toMatchObject({ code: 'AUTHORITY_CHANGED' });
});
it('rejects authority lost after credential acquisition', async () => {
  const h = fixture();
  h.credential.mockImplementation(async (...args) => {
    const grant = await h.acquire(...args);
    h.row.epoch++;
    return grant;
  });
  await expect(h.access()).rejects.toMatchObject({ code: 'AUTHORITY_CHANGED' });
});
it('fences the final epoch check immediately before returning', async () => {
  const h = fixture();
  const assert = h.connections.assertEpoch;
  vi.spyOn(h.connections, 'assertEpoch').mockImplementation(async (...args) => {
    h.row.status = 'revoked';
    h.row.epoch++;
    await assert(...args);
  });
  await expect(h.access()).rejects.toMatchObject({
    code: 'CONNECTION_CONFLICT',
  });
});
it('refreshes a computed-expired active grant and binds the refreshed token to its real expiry', async () => {
  const h = fixture();
  h.row.expiresAt = new Date(h.iso(-1));
  expect((await h.connections.get(owner, connectionId)).status).toBe('expired');
  await expect(h.access()).resolves.toEqual({
    accessToken: 'synthetic-refreshed-access',
    expiresAt: h.iso(3_600_000),
  });
  expect(h.refresh).toHaveBeenCalledTimes(1);
  expect(h.credential).toHaveBeenCalledTimes(2);
});
it('reacquires once when a concurrent refresh changes the metadata revision', async () => {
  const h = fixture();
  h.credential
    .mockImplementationOnce(async () => {
      h.row.revision++;
      h.row.expiresAt = new Date(h.iso(3_600_000));
      return {
        credentials: { accessToken: 'old-access', refreshToken: 'hidden' },
        epoch: 2,
      };
    })
    .mockResolvedValueOnce({
      credentials: { accessToken: 'new-access', refreshToken: 'hidden' },
      epoch: 2,
    });
  await expect(h.access()).resolves.toEqual({
    accessToken: 'new-access',
    expiresAt: h.iso(3_600_000),
  });
  expect(h.credential).toHaveBeenCalledTimes(2);
});
it('fails closed after one reacquisition when metadata keeps changing', async () => {
  const h = fixture();
  h.credential.mockImplementation(async () => {
    h.row.revision++;
    return { credentials: { accessToken: 'unstable-access' }, epoch: 2 };
  });
  await expect(h.access()).rejects.toMatchObject({ code: 'AUTHORITY_CHANGED' });
  expect(h.credential).toHaveBeenCalledTimes(2);
});
it.each([null, 7_200_000])(
  'rejects unknown or excessive remaining provider lifetime %s',
  async (remaining) => {
    const h = fixture();
    h.row.expiresAt = remaining === null ? null : new Date(h.iso(remaining));
    await expect(h.access()).rejects.toMatchObject({
      code: 'SOURCE_UNAVAILABLE',
    });
  },
);
it('rejects a refresh that returns an already expired provider token', async () => {
  const h = fixture();
  h.row.expiresAt = new Date(h.iso(-1));
  h.refresh.mockResolvedValueOnce({
    credentials: { accessToken: 'expired', refreshToken: 'hidden' },
    expiresAt: h.iso(-1),
    scopes: [DRIVE_FILE_SCOPE],
  });
  await expect(h.access()).rejects.toMatchObject({
    code: 'CREDENTIAL_UNAVAILABLE',
  });
});
it.each(['', '   ', 'a'.repeat(8193)])(
  'rejects empty, blank or oversized access tokens',
  async (accessToken) => {
    const h = fixture();
    h.credential.mockResolvedValue({
      credentials: { accessToken, refreshToken: 'hidden' },
      epoch: 2,
    });
    await expect(h.access()).rejects.toMatchObject({
      code: 'SOURCE_UNAVAILABLE',
    });
  },
);
it('rejects cancellation before and after ports that ignore the signal', async () => {
  const h = fixture();
  const controller = new AbortController();
  controller.abort();
  await expect(h.access(controller.signal)).rejects.toMatchObject({
    code: 'CANCELLED',
  });
  expect(h.credential).not.toHaveBeenCalled();
  const later = new AbortController();
  vi.spyOn(h.connections, 'assertEpoch').mockImplementation(async () => {
    later.abort();
  });
  await expect(h.access(later.signal)).rejects.toMatchObject({
    code: 'CANCELLED',
  });
});

async function routeFixture(enabled = true) {
  const identity = identityHarness();
  const session = await identity.login();
  const h = fixture(session.actor);
  const repository: DocumentRepository = {
    list: unexpected,
    select: unexpected,
    loadSelection: unexpected,
    loadSelectionForRefresh: unexpected,
    commit: unexpected,
    read: unexpected,
    checkpoint: unexpected,
    setUnavailable: unexpected,
    setExtractionUnavailable: unexpected,
    unselect: unexpected,
  };
  const documents = createDocumentService({
    repository,
    connections: h.connections,
    googleMode: 'fixture',
  });
  const app = Fastify({ loggerInstance: createLogger('silent') });
  await app.register(cookie);
  await app.register(rateLimit, { global: false });
  app.setErrorHandler((error, _request, reply) => {
    const code =
      error instanceof ApplicationError
        ? error.code
        : error instanceof ZodError
          ? 'INVALID_INPUT'
          : 'INTERNAL_ERROR';
    const status =
      error instanceof Error &&
      'statusCode' in error &&
      typeof error.statusCode === 'number' &&
      error.statusCode >= 400 &&
      error.statusCode < 500
        ? error.statusCode
        : errorStatus[code];
    return reply.code(status).send({ code });
  });
  registerSourceRoutes(app, {
    identity: identity.service,
    connections: h.connections,
    documents,
    enabled,
  });
  const headers = {
    cookie: '__Host-rai_session=' + session.session,
    origin: 'https://rai.example',
    'x-csrf-token': session.csrf,
  };
  return { app, identity, h, headers };
}

describe('browser Picker token route', () => {
  it('requires session, CSRF and same Origin; no bearer or forged owner fallback', async () => {
    const { app, h, headers } = await routeFixture();
    try {
      for (const [requestHeaders, status] of [
        [{}, 401],
        [{ authorization: 'Bearer synthetic-access' }, 401],
        [{ ...headers, 'x-csrf-token': '' }, 403],
        [{ ...headers, origin: 'https://evil.example' }, 403],
      ] as const) {
        const response = await app.inject({
          method: 'POST',
          url,
          headers: requestHeaders,
          payload: { expectedEpoch: 2 },
        });
        expect(response.statusCode).toBe(status);
        expect(response.headers['cache-control']).toBe('no-store');
        expect(response.headers['referrer-policy']).toBe('no-referrer');
      }
      expect(h.credential).not.toHaveBeenCalled();
    } finally {
      await app.close();
    }
  });
  it('uses the existing disabled-source gate before credential access', async () => {
    const { app, h, headers } = await routeFixture(false);
    try {
      const response = await app.inject({
        method: 'POST',
        url,
        headers,
        payload: { expectedEpoch: 2 },
      });
      expect(response.statusCode).toBe(409);
      expect(response.json()).toEqual({ code: 'SOURCE_UNAVAILABLE' });
      expect(h.credential).not.toHaveBeenCalled();
    } finally {
      await app.close();
    }
  });
  it('returns a noncached exact token response only to the owned session', async () => {
    const { app, h, headers, identity } = await routeFixture();
    try {
      const response = await app.inject({
        method: 'POST',
        url,
        headers,
        payload: { expectedEpoch: 2 },
      });
      expect(response.statusCode).toBe(200);
      expect(response.json()).toEqual({
        accessToken: 'synthetic-access',
        expiresAt: h.iso(1_200_000),
      });
      expect(response.headers['cache-control']).toBe('no-store');
      expect(response.headers['referrer-policy']).toBe('no-referrer');
      expect(response.body).not.toMatch(/refresh|account|encrypted/);
      identity.setSubject('auth0|bob');
      const other = await identity.login();
      const denied = await app.inject({
        method: 'POST',
        url,
        headers: {
          ...headers,
          cookie: '__Host-rai_session=' + other.session,
          'x-csrf-token': other.csrf,
        },
        payload: { expectedEpoch: 2 },
      });
      expect(denied.statusCode).toBe(404);
      expect(h.credential).toHaveBeenCalledTimes(1);
    } finally {
      await app.close();
    }
  });
  it('rejects malformed IDs, nonpositive epochs and unexpected body fields', async () => {
    const { app, h, headers } = await routeFixture();
    try {
      for (const payload of [
        { expectedEpoch: 0 },
        { expectedEpoch: 2, ownerId: owner.subject },
        { expectedEpoch: 2, accessToken: 'injected' },
        { expectedEpoch: 2, scope: DRIVE_FILE_SCOPE },
      ]) {
        expect(
          (await app.inject({ method: 'POST', url, headers, payload }))
            .statusCode,
        ).toBe(400);
      }
      expect(
        (
          await app.inject({
            method: 'POST',
            url: url.replace(connectionId, 'invalid'),
            headers,
            payload: { expectedEpoch: 2 },
          })
        ).statusCode,
      ).toBe(400);
      expect(h.credential).not.toHaveBeenCalled();
    } finally {
      await app.close();
    }
  });
  it('limits the token route to ten requests per minute', async () => {
    const { app, h, headers } = await routeFixture();
    try {
      for (let count = 0; count < 10; count++)
        expect(
          (
            await app.inject({
              method: 'POST',
              url,
              headers,
              payload: { expectedEpoch: 2 },
            })
          ).statusCode,
        ).toBe(200);
      const response = await app.inject({
        method: 'POST',
        url,
        headers,
        payload: { expectedEpoch: 2 },
      });
      expect(response.statusCode).toBe(429);
      expect(h.credential).toHaveBeenCalledTimes(10);
    } finally {
      await app.close();
    }
  });
});
