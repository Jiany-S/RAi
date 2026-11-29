import { expect, it } from 'vitest';
import { identityHarness } from '../helpers/identity.js';

it('maps reconnects to one stable actor, consumes callbacks once, and rotates sessions', async () => {
  const h = identityHarness();
  const flow = await h.service.begin();
  const callback = new URL(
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
  const next = await h.service.begin();
  const second = await h.service.complete(
    next.cookie,
    new URL(
      'https://rai.example/auth/callback?state=' +
        new URL(next.url).searchParams.get('state'),
    ),
    first.session,
  );
  expect(second.actor).toEqual(first.actor);
  expect(second.session).not.toBe(first.session);
  await expect(
    h.service.authenticate({ session: first.session, method: 'GET' }),
  ).rejects.toThrow('UNAUTHORIZED');
});

it('isolates identities and enforces session expiry, logout, disabled accounts and write CSRF', async () => {
  const h = identityHarness();
  const a = await h.login();
  h.setSubject('auth0|bob');
  const b = await h.login();
  expect(a.actor).not.toEqual(b.actor);
  const input = {
    session: a.session,
    csrf: a.csrf,
    origin: 'https://rai.example',
    method: 'POST',
  };
  await expect(
    h.service.authenticate({ ...input, origin: 'https://evil.example' }),
  ).rejects.toThrow('FORBIDDEN');
  await expect(
    h.service.authenticate({ ...input, csrf: 'x'.repeat(43) }),
  ).rejects.toThrow('FORBIDDEN');
  expect(await h.service.authenticate(input)).toEqual(a.actor);
  h.disabled.add(a.actor.subject);
  await expect(h.service.authenticate(input)).rejects.toThrow('UNAUTHORIZED');
  h.disabled.clear();
  await h.service.logout(input);
  await expect(h.service.authenticate(input)).rejects.toThrow('UNAUTHORIZED');
  h.advance(31 * 60_000);
  await expect(
    h.service.authenticate({ session: b.session, method: 'GET' }),
  ).rejects.toThrow('UNAUTHORIZED');
});
