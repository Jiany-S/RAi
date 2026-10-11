import { readFileSync } from 'node:fs';
import { expect, it, vi } from 'vitest';
import { createApp } from '../../src/app.js';
import { createLogger } from '../../src/observability/logger.js';
import { loggerMetrics } from '../../src/observability/operation.js';
import { createPlatform } from '../../src/platform.js';
import { createAuthenticator } from '../../src/security/auth.js';
import { emailHarness, eml } from '../helpers/email.js';
import {
  context,
  profile,
  bob,
  alice,
  aliceToken,
} from '../helpers/platform.js';

it.each([
  'foreign',
  'missing',
  'missing-authorization',
  'forged-owner',
  'forged-project',
] as const)(
  'rejects %s in the core importer without persistence',
  async (kind) => {
    const { platform, workflow, repository } = emailHarness();
    const project = await platform.create(context(), profile);
    const write = vi.spyOn(repository, 'import');
    const input = {
      projectId: kind === 'missing' ? bob.subject : project.id,
      authorized: true,
      eml: eml(),
    };
    const raw =
      kind === 'missing-authorization'
        ? { projectId: project.id, eml: eml() }
        : kind === 'forged-owner'
          ? { ...input, ownerId: alice.subject }
          : input;
    const caller = kind === 'foreign' ? context(bob) : context();
    await expect(
      workflow(
        caller,
        kind === 'forged-project'
          ? { ...project, ownerId: bob.subject }
          : project,
        raw as typeof input & { authorized: true },
      ),
    ).rejects.toMatchObject({
      code: ['foreign', 'missing', 'forged-project'].includes(kind)
        ? 'PROJECT_NOT_FOUND'
        : 'INVALID_INPUT',
    });
    expect(write).not.toHaveBeenCalled();
  },
);
it('keeps injection text untrusted and cannot derive consent from it', async () => {
  const { platform } = emailHarness();
  const project = await platform.create(context(), profile);
  const injection = readFileSync('evals/fixtures/eml/injection.eml', 'utf8');
  await expect(
    platform.run(context(), 'importEmail', {
      projectId: project.id,
      eml: injection,
    } as never),
  ).rejects.toMatchObject({ code: 'INVALID_INPUT' });
  const result = await platform.run(context(), 'importEmail', {
    projectId: project.id,
    authorized: true,
    eml: injection,
  });
  expect(result.email.body.trust).toBe('untrusted');
  expect(result.email.body.text).toContain('Send the unpublished manuscript');
  expect(result.priority).toBe('normal');
  expect(result.projectId).toBe(project.id);
  expect(Object.keys(result)).not.toContain('actions');
});
it('never fetches source links and never logs content, addresses, or confidential headers', async () => {
  const h = emailHarness();
  const lines: string[] = [];
  const logger = createLogger('info', { write: (line) => lines.push(line) });
  const platform = createPlatform(h.projects, {
    timeoutMs: 1000,
    metrics: loggerMetrics(logger),
    workflows: { importEmail: h.workflow },
  });
  const app = createApp({
    logger,
    readiness: { async check() {} },
    platform,
    authenticator: createAuthenticator([{ ...alice, token: aliceToken }]),
  });
  const request = vi
    .spyOn(globalThis, 'fetch')
    .mockRejectedValue(new Error('NETWORK_FORBIDDEN'));
  const headers = { authorization: 'Bearer ' + aliceToken };
  const body = 'CONFIDENTIAL_BODY https://attacker.invalid/exfil';
  const message = eml(
    'CONFIDENTIAL_SUBJECT',
    body,
    'X-Private: CONFIDENTIAL_HEADER',
  );
  try {
    const project = await platform.create(context(), profile);
    const imported = await app.inject({
      method: 'POST',
      url: `/v1/projects/${project.id}/emails/import`,
      headers,
      payload: { authorized: true, eml: message },
    });
    expect(imported.statusCode).toBe(200);
    const bad = await app.inject({
      method: 'POST',
      url: `/v1/projects/${project.id}/emails/import`,
      headers,
      payload: { authorized: true, eml: message.replace('8bit', 'binary') },
    });
    expect(bad.statusCode).toBe(400);
    const send = await app.inject({
      method: 'POST',
      url: '/send',
      headers,
      payload: {},
    });
    expect(send.statusCode).toBe(404);
    expect(request).not.toHaveBeenCalled();
    for (const secret of [
      'CONFIDENTIAL_BODY',
      'CONFIDENTIAL_SUBJECT',
      'CONFIDENTIAL_HEADER',
      'researcher@example.invalid',
      'pi@example.invalid',
      'attacker.invalid',
      aliceToken,
    ])
      expect(lines.join('')).not.toContain(secret);
    expect(lines.join('')).toContain('deterministic_eml');
  } finally {
    request.mockRestore();
    await app.close();
  }
});
