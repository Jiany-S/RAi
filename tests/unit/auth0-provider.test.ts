import { afterEach, expect, it } from 'vitest';
import nock from 'nock';
import { exportJWK, generateKeyPair, SignJWT } from 'jose';
import { createOidcProvider } from '../../src/identity/oidc.js';
import { secret } from '../../src/identity/service.js';
afterEach(() => {
  nock.cleanAll();
  nock.enableNetConnect();
});

/** Real official SDK and JOSE validation; synthetic HTTPS provider responses only. */
async function fixture(
  overrides: Record<string, unknown> = {},
  badSignature = false,
) {
  const keys = await generateKeyPair('RS256'),
    wrong = await generateKeyPair('RS256');
  const nonce = secret(),
    state = secret(),
    posts: string[] = [];
  const issuer = 'https://offline-test.auth0.com/',
    clientId = 'synthetic-public-client';
  const token = await new SignJWT({
    sub: 'auth0|synthetic',
    nonce,
    ...overrides,
  })
    .setProtectedHeader({ alg: 'RS256', kid: 'test' })
    .setIssuer(typeof overrides.iss === 'string' ? overrides.iss : issuer)
    .setAudience(typeof overrides.aud === 'string' ? overrides.aud : clientId)
    .setIssuedAt()
    .setExpirationTime(
      typeof overrides.exp === 'number'
        ? overrides.exp
        : Math.floor(Date.now() / 1000) + 300,
    )
    .sign(badSignature ? wrong.privateKey : keys.privateKey);
  const customFetch: typeof fetch = async (input, init) => {
    const url = new URL(
      typeof input === 'string'
        ? input
        : input instanceof URL
          ? input.href
          : input.url,
    );
    if (url.pathname.includes('openid-configuration'))
      return Response.json({
        issuer,
        authorization_endpoint: issuer + 'authorize',
        token_endpoint: issuer + 'oauth/token',
        jwks_uri: issuer + '.well-known/jwks.json',
        end_session_endpoint: issuer + 'oidc/logout',
        response_types_supported: ['code'],
        subject_types_supported: ['public'],
        id_token_signing_alg_values_supported: ['RS256'],
        token_endpoint_auth_methods_supported: ['client_secret_post'],
        code_challenge_methods_supported: ['S256'],
      });
    if (url.pathname.endsWith('jwks.json'))
      return Response.json({
        keys: [
          {
            ...(await exportJWK(keys.publicKey)),
            kid: 'test',
            alg: 'RS256',
            use: 'sig',
          },
        ],
      });
    if (url.pathname === '/oauth/token') {
      posts.push(String(init?.body));
      return Response.json({
        access_token: 'synthetic-access',
        token_type: 'Bearer',
        expires_in: 300,
        id_token: token,
      });
    }
    throw Error('UNEXPECTED_OFFLINE_REQUEST');
  };
  nock.disableNetConnect();
  nock(issuer)
    .get('/.well-known/jwks.json')
    .reply(200, {
      keys: [
        {
          ...(await exportJWK(keys.publicKey)),
          kid: 'test',
          alg: 'RS256',
          use: 'sig',
        },
      ],
    });
  const provider = createOidcProvider({
    issuer,
    clientId,
    clientSecret: 'synthetic-secret-not-real',
    origin: 'https://rai.example',
    customFetch,
  });
  return {
    provider,
    nonce,
    state,
    posts,
    callback: new URL(
      'https://rai.example/auth/callback?code=synthetic-code&state=' + state,
    ),
  };
}
it('uses official SDK PKCE/client_secret_post with a fixed callback, validates signed ID token and nonce', async () => {
  const h = await fixture(),
    start = await h.provider.begin({
      state: h.state,
      nonce: h.nonce,
      signup: true,
    });
  const url = new URL(start.url);
  expect(url.searchParams.get('state')).toBe(h.state);
  expect(url.searchParams.get('nonce')).toBe(h.nonce);
  expect(url.searchParams.get('code_challenge_method')).toBe('S256');
  expect(url.searchParams.get('screen_hint')).toBe('signup');
  expect(
    await h.provider.complete(h.callback, {
      state: h.state,
      nonce: h.nonce,
      verifier: start.verifier,
    }),
  ).toEqual({
    issuer: 'https://offline-test.auth0.com/',
    subject: 'auth0|synthetic',
  });
  const body = new URLSearchParams(h.posts[0]);
  expect(body.get('code_verifier')).toBe(start.verifier);
  expect(body.get('client_secret')).toBe('synthetic-secret-not-real');
});
it.each([
  { aud: 'wrong-audience' },
  { iss: 'https://wrong.example/' },
  { exp: 1 },
  { nonce: 'wrong-nonce' },
])('rejects invalid token claims %j', async (overrides) => {
  const h = await fixture(overrides),
    start = await h.provider.begin({
      state: h.state,
      nonce: h.nonce,
      signup: false,
    });
  await expect(
    h.provider.complete(h.callback, {
      state: h.state,
      nonce: h.nonce,
      verifier: start.verifier,
    }),
  ).rejects.toThrow();
});
it('rejects bad signatures and duplicate state without a real provider call', async () => {
  const h = await fixture({}, true),
    start = await h.provider.begin({
      state: h.state,
      nonce: h.nonce,
      signup: false,
    });
  await expect(
    h.provider.complete(h.callback, {
      state: h.state,
      nonce: h.nonce,
      verifier: start.verifier,
    }),
  ).rejects.toThrow();
  h.callback.searchParams.append('state', h.state);
  await expect(
    h.provider.complete(h.callback, {
      state: h.state,
      nonce: h.nonce,
      verifier: start.verifier,
    }),
  ).rejects.toThrow('UNAUTHORIZED');
});
