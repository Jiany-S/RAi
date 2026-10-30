import { beforeAll, expect, it } from 'vitest';
import { mcpOAuthHarness } from '../helpers/mcp-oauth.js';
import { alice } from '../helpers/platform.js';
import { loadConfig } from '../../src/security/config.js';
import {
  generateKeyPair,
  exportJWK,
  createRemoteJWKSet,
  customFetch,
  SignJWT,
} from 'jose';
import { createMcpAuthorization } from '../../src/mcp/oauth.js';
let h: Awaited<ReturnType<typeof mcpOAuthHarness>>;
beforeAll(async () => {
  h = await mcpOAuthHarness();
});
it('accepts only the configured issuer/resource/client and resolves active immutable users', async () => {
  expect(
    await h.authorization.authenticate('Bearer ' + (await h.token())),
  ).toEqual(alice);
  await expect(
    h.authorization.authenticate(
      'Bearer ' + (await h.token({ sub: 'unknown' })),
    ),
  ).rejects.toMatchObject({ status: 401 });
  h.disabled.add(alice.subject);
  await expect(
    h.authorization.authenticate('Bearer ' + (await h.token())),
  ).rejects.toMatchObject({ status: 401 });
  h.disabled.clear();
});
it.each([
  { iss: 'https://attacker.example/' },
  { aud: 'browser-client' },
  { azp: 'unapproved-client' },
  { exp: Math.floor(Date.now() / 1000) - 1 },
  { iat: Math.floor(Date.now() / 1000) + 60 },
  { nbf: Math.floor(Date.now() / 1000) + 60 },
  { exp: Math.floor(Date.now() / 1000) + 3600 },
  { gty: 'client-credentials' },
  { sub: 'service@clients' },
  { nonce: 'id-token' },
  { client_id: 'other-client' },
])('rejects invalid or overlong-lived access tokens: %j', async (claims) => {
  await expect(
    h.authorization.authenticate('Bearer ' + (await h.token(claims))),
  ).rejects.toMatchObject({ status: 401 });
});
it('rejects insufficient scope, malformed bearer values and a forged signature with a discovery challenge', async () => {
  await expect(
    h.authorization.authenticate(
      'Bearer ' + (await h.token({ scope: 'rai:read' })),
      'rai:write',
    ),
  ).rejects.toMatchObject({
    status: 403,
    challenge: expect.stringContaining('insufficient_scope'),
  });
  for (const header of [
    undefined,
    'Basic abc',
    'Bearer not-a-jwt',
    'Bearer x\ny',
  ])
    await expect(h.authorization.authenticate(header)).rejects.toMatchObject({
      status: 401,
      challenge: expect.stringContaining('resource_metadata='),
    });
  const token = await h.token();
  const [head, body] = token.split('.');
  await expect(
    h.authorization.authenticate(`Bearer ${head}.${body}.${'a'.repeat(342)}`),
  ).rejects.toMatchObject({ status: 401 });
});
it('checks local authorization revocation on every request', async () => {
  const bearer = 'Bearer ' + (await h.token());
  await h.store.setEnabled(alice, 'mcp-test', false);
  await expect(h.authorization.authenticate(bearer)).rejects.toMatchObject({
    status: 401,
  });
  h.revoked.clear();
});
it('fails closed on missing or confused remote-client configuration', () => {
  const config = {
    DATABASE_URL: 'postgresql://localhost/synthetic',
    NODE_ENV: 'production',
    RAI_DEPLOYMENT: 'staging',
    RAI_AUTH_MODE: 'oidc',
    RAI_MCP_ENABLED: 'true',
    RAI_PUBLIC_ORIGIN: 'https://rai.example',
    AUTH0_DOMAIN: 'synthetic.auth0.com',
    AUTH0_CLIENT_ID: 'browser',
    AUTH0_CLIENT_SECRET: 's'.repeat(32),
    AUTH0_SECRET: 'a'.repeat(64),
    RAI_MCP_CLIENT_IDS: '["mcp-test"]',
  };
  expect(loadConfig(config).RAI_MCP_ENABLED).toBe(true);
  expect(() => loadConfig({ ...config, RAI_MCP_CLIENT_IDS: '[]' })).toThrow(
    'RAI_MCP_CLIENT_IDS',
  );
  expect(() =>
    loadConfig({ ...config, RAI_MCP_CLIENT_IDS: '["browser"]' }),
  ).toThrow('RAI_MCP_CLIENT_IDS');
  expect(() =>
    loadConfig({ ...config, RAI_PUBLIC_ORIGIN: 'http://rai.example' }),
  ).toThrow();
  expect(() => loadConfig({ ...config, RAI_AUTH_MODE: 'local' })).toThrow();
  expect(() => loadConfig({ ...config, RAI_TRUST_PROXY_HOPS: '3' })).toThrow();
});
it('refreshes issuer JWKS on signing-key rotation and rejects a retired key', async () => {
  const first = await generateKeyPair('RS256'),
    second = await generateKeyPair('RS256');
  let key = {
    ...(await exportJWK(first.publicKey)),
    kid: 'first',
    alg: 'RS256',
  };
  let fetches = 0;
  const jwks = createRemoteJWKSet(
    new URL('https://issuer.example/.well-known/jwks.json'),
    {
      cacheMaxAge: 0,
      cooldownDuration: 0,
      [customFetch]: async () => {
        fetches++;
        return Response.json({ keys: [key] });
      },
    },
  );
  const authorization = createMcpAuthorization({
    issuer: 'https://issuer.example/',
    resource: 'https://rai.example/mcp',
    clientIds: ['mcp-test'],
    store: h.store,
    key: jwks,
  });
  const claims = {
    iss: 'https://issuer.example/',
    aud: 'https://rai.example/mcp',
    sub: 'auth0|alice',
    azp: 'mcp-test',
    iat: Math.floor(Date.now() / 1000),
    exp: Math.floor(Date.now() / 1000) + 300,
    scope: 'rai:read',
  };
  const old = await new SignJWT(claims)
    .setProtectedHeader({ alg: 'RS256', kid: 'first' })
    .sign(first.privateKey);
  expect(await authorization.authenticate('Bearer ' + old)).toEqual(alice);
  key = { ...(await exportJWK(second.publicKey)), kid: 'second', alg: 'RS256' };
  const fresh = await new SignJWT(claims)
    .setProtectedHeader({ alg: 'RS256', kid: 'second' })
    .sign(second.privateKey);
  expect(await authorization.authenticate('Bearer ' + fresh)).toEqual(alice);
  await expect(
    authorization.authenticate('Bearer ' + old),
  ).rejects.toMatchObject({ status: 401 });
  expect(fetches).toBeGreaterThanOrEqual(3);
});
