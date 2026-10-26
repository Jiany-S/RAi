import { expect, it } from 'vitest';
import { identityHarness } from '../helpers/identity.js';
import { createApp } from '../../src/app.js';
import { createLogger } from '../../src/observability/logger.js';
import { createAuthenticator } from '../../src/security/auth.js';
import { harness, aliceToken, alice, profile } from '../helpers/platform.js';
import { loadConfig } from '../../src/security/config.js';

it('rotates sessions, consumes callbacks once, and does not let wrong state/cookie select a user', async () => {
  const h = identityHarness(),
    flow = await h.service.begin(),
    callback = new URL(
      'https://rai.example/auth/callback?state=' +
        new URL(flow.url).searchParams.get('state'),
    );
  await expect(
    h.service.complete('x'.repeat(43), callback, undefined),
  ).rejects.toThrow('UNAUTHORIZED');
  const first = await h.service.complete(flow.cookie, callback, undefined);
  await expect(
    h.service.complete(flow.cookie, callback, undefined),
  ).rejects.toThrow('UNAUTHORIZED');
  const secondFlow = await h.service.begin();
  const second = await h.service.complete(
    secondFlow.cookie,
    new URL(
      'https://rai.example/auth/callback?state=' +
        new URL(secondFlow.url).searchParams.get('state'),
    ),
    first.session,
  );
  expect(second.actor).toEqual(first.actor);
  expect(second.session).not.toBe(first.session);
  await expect(
    h.service.authenticate({ session: first.session, method: 'GET' }),
  ).rejects.toThrow('UNAUTHORIZED');
});
it('enforces idle/absolute expiry, disabled accounts, logout and CSRF/Origin', async () => {
  const h = identityHarness(),
    session = await h.login();
  const input = {
    session: session.session,
    csrf: session.csrf,
    origin: 'https://rai.example',
    method: 'POST',
  };
  await expect(
    h.service.authenticate({ ...input, origin: 'https://evil.example' }),
  ).rejects.toThrow('FORBIDDEN');
  await expect(
    h.service.authenticate({ ...input, csrf: 'x'.repeat(43) }),
  ).rejects.toThrow('FORBIDDEN');
  expect(await h.service.authenticate(input)).toEqual(session.actor);
  h.disabled.add(session.actor.subject);
  await expect(h.service.authenticate(input)).rejects.toThrow('UNAUTHORIZED');
  h.disabled.clear();
  await h.service.logout(input);
  await expect(h.service.authenticate(input)).rejects.toThrow('UNAUTHORIZED');
  const next = await h.login();
  h.advance(31 * 60_000);
  await expect(
    h.service.authenticate({ session: next.session, method: 'GET' }),
  ).rejects.toThrow('UNAUTHORIZED');
});
it('keeps browser users isolated on real REST routes and rejects dev bearer fallback/actor forgery', async () => {
  const h = identityHarness(),
    { platform } = harness();
  const app = createApp({
    logger: createLogger('silent'),
    readiness: { async check() {} },
    platform,
    authenticator: createAuthenticator([{ ...alice, token: aliceToken }]),
    hosted: { identity: h.service, origin: 'https://rai.example' },
  });
  try {
    const a = await h.login();
    h.setSubject('auth0|bob');
    const b = await h.login();
    expect(a.actor).not.toEqual(b.actor);
    const headers = {
      cookie: '__Host-rai_session=' + a.session,
      origin: 'https://rai.example',
      'x-csrf-token': a.csrf,
    };
    const created = await app.inject({
      method: 'POST',
      url: '/v1/projects',
      headers,
      payload: profile,
    });
    expect(created.statusCode).toBe(201);
    const id = created.json<{ id: string }>().id;
    expect(
      (
        await app.inject({
          url: '/v1/projects/' + id,
          headers: { cookie: '__Host-rai_session=' + b.session },
        })
      ).statusCode,
    ).toBe(404);
    expect(
      (
        await app.inject({
          url: '/v1/projects/' + id,
          headers: { authorization: 'Bearer ' + aliceToken },
        })
      ).statusCode,
    ).toBe(401);
    expect(
      (
        await app.inject({
          method: 'POST',
          url: '/v1/projects',
          headers: { ...headers, origin: 'https://evil.example' },
          payload: profile,
        })
      ).statusCode,
    ).toBe(403);
    expect(
      (
        await app.inject({
          method: 'POST',
          url: '/v1/projects',
          headers,
          payload: { ...profile, ownerId: b.actor.subject },
        })
      ).statusCode,
    ).toBe(400);
    const response = await app.inject('/auth/login');
    expect(response.statusCode).toBe(302);
    expect(response.headers['set-cookie']).toContain('Secure');
    expect(response.headers['set-cookie']).toContain('HttpOnly');
    expect(
      (await app.inject('/auth/login?returnTo=https://evil.example'))
        .statusCode,
    ).toBe(400);
  } finally {
    await app.close();
  }
});
it('fails closed for hosted dev auth and insecure origins, accepts only explicit localhost development', () => {
  const base = { DATABASE_URL: 'postgresql://localhost/test' };
  expect(() => loadConfig({ ...base, NODE_ENV: 'production' })).toThrow(
    'RAI_DEPLOYMENT',
  );
  expect(() => loadConfig({ ...base, RAI_DEPLOYMENT: 'staging' })).toThrow(
    'RAI_AUTH_MODE',
  );
  expect(() => loadConfig({ ...base, RAI_AUTH_MODE: 'oidc' })).toThrow(
    'RAI_OIDC_CLIENT_SECRET',
  );
  const hosted = {
    ...base,
    RAI_AUTH_MODE: 'oidc',
    RAI_DEPLOYMENT: 'local',
    APP_BASE_URL: 'http://localhost:3000',
    AUTH0_DOMAIN: 'test.auth0.com',
    AUTH0_CLIENT_ID: 'public',
    AUTH0_CLIENT_SECRET: 's'.repeat(32),
    AUTH0_SECRET: 'a'.repeat(64),
  };
  expect(loadConfig(hosted).RAI_PUBLIC_ORIGIN).toBe('http://localhost:3000');
  expect(() => loadConfig({ ...hosted, RAI_DEPLOYMENT: 'staging' })).toThrow(
    'RAI_PUBLIC_ORIGIN',
  );
  expect(() =>
    loadConfig({
      ...hosted,
      RAI_AUTH_TOKENS: JSON.stringify([{ ...alice, token: aliceToken }]),
    }),
  ).toThrow('RAI_AUTH_TOKENS');
});
