import { expect, it } from 'vitest';
import { createAuthenticator } from '../../src/security/auth.js';
import { loadConfig, ConfigurationError } from '../../src/security/config.js';
import { profileSchema } from '../../src/domain/project-profile/contracts.js';
import {
  harness,
  context,
  profile,
  alice,
  aliceToken,
} from '../helpers/platform.js';

it('requires source claims for every fact and rejects authority fields or unsafe source URLs', () => {
  expect(
    profileSchema.safeParse({ ...profile, ownerId: alice.subject }).success,
  ).toBe(false);
  expect(
    profileSchema.safeParse({ ...profile, aims: [{ text: 'No source' }] })
      .success,
  ).toBe(false);
  expect(
    profileSchema.safeParse({
      ...profile,
      aims: [
        {
          ...profile.aims[0],
          source: {
            kind: 'document',
            reference: 'x',
            recordedAt: '2026-10-10T00:00:00Z',
            url: 'https://user:password@example.org',
          },
        },
      ],
    }).success,
  ).toBe(false);
  expect(profileSchema.safeParse({ ...profile, keywords: [] }).success).toBe(
    false,
  );
});
it('creates, reads and updates source-backed versions with optimistic concurrency', async () => {
  const { platform } = harness();
  const created = await platform.create(context(), profile);
  expect(created.ownerId).toBe(alice.subject);
  expect(
    (await platform.get(context(), { projectId: created.id })).aims,
  ).toEqual(profile.aims);
  const updated = await platform.update(
    context(),
    { projectId: created.id },
    { ...profile, title: 'Revised', expectedVersion: 1 },
  );
  expect(updated.version).toBe(2);
  await expect(
    platform.update(
      context(),
      { projectId: created.id },
      { ...profile, expectedVersion: 1 },
    ),
  ).rejects.toMatchObject({ code: 'VERSION_CONFLICT' });
});
it('paginates owned projects without overlap and records safe execution metadata', async () => {
  const { platform, records } = harness();
  await platform.create(context(), profile);
  await platform.create(context(), profile);
  const first = await platform.list(context(), { limit: 1 });
  const second = await platform.list(context(), {
    limit: 1,
    after: first.nextCursor,
  });
  expect(first.projects).toHaveLength(1);
  expect(second.projects).toHaveLength(1);
  expect(first.projects[0]?.id).not.toBe(second.projects[0]?.id);
  expect(second.nextCursor).toBeUndefined();
  expect(records).toHaveLength(4);
  expect(
    records.every(
      (r) => r.durationMs >= 0 && r.runId && r.outcome === 'success',
    ),
  ).toBe(true);
  expect(JSON.stringify(records)).not.toContain(profile.title);
});
it('fails closed without tokens and binds configured credentials to a fixed actor', () => {
  expect(() =>
    createAuthenticator([]).authenticate('Bearer ' + aliceToken),
  ).toThrow('UNAUTHORIZED');
  const auth = createAuthenticator([{ ...alice, token: aliceToken }]);
  expect(auth.authenticate('Bearer ' + aliceToken)).toEqual(alice);
  for (const bad of [
    undefined,
    [],
    'Bearer short',
    'Bearer ' + 'c'.repeat(43),
    'Basic ' + aliceToken,
  ])
    expect(() => auth.authenticate(bad)).toThrow('UNAUTHORIZED');
});
it('rejects malformed, duplicate, or mismatched local launch credentials without exposing them', () => {
  for (const env of [
    { RAI_AUTH_TOKENS: 'not-json-secret' },
    {
      RAI_AUTH_TOKENS: JSON.stringify([
        { ...alice, token: aliceToken },
        { ...alice, token: aliceToken },
      ]),
    },
    { RAI_MCP_TOKEN: aliceToken },
  ]) {
    expect(() =>
      loadConfig({ DATABASE_URL: 'postgresql://localhost/rai', ...env }),
    ).toThrow(ConfigurationError);
    try {
      loadConfig({ DATABASE_URL: 'postgresql://localhost/rai', ...env });
    } catch (error) {
      expect(String(error)).not.toContain(aliceToken);
    }
  }
  expect(
    loadConfig({
      DATABASE_URL: 'postgresql://localhost/rai',
      RAI_AUTH_TOKENS: '',
    }).RAI_AUTH_TOKENS,
  ).toBeUndefined();
});
