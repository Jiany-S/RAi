import { expect, it } from 'vitest';
import { createWorkspaceFixture } from '../../src/workspace/fixture.js';
import { registerWorkspaceRoutes } from '../../src/workspace/routes.js';
import Fastify from 'fastify';
import { randomUUID } from 'node:crypto';
import { hashMemory } from '../../src/domain/project-memory/extract.js';
import type { FactProposal } from '../../src/domain/project-memory/contracts.js';
const origin = 'http://127.0.0.1:4317';
it('accepts an explicit stale-fact replacement through the strict workspace review route', async () => {
  const f = await signedIn();
  try {
    const owner = '10000000-0000-4000-8000-000000000001';
    const project = f.fixture.projects(owner)[0]!;
    const document = f.fixture.documents(owner, project.id)[0]!;
    await f.fixture.setDocument({
      ...document,
      selected: true,
      available: true,
    });
    const base = '/workspace-api/projects/' + project.id;
    const post = (path: string, payload: Record<string, unknown>) =>
      f.app.inject({
        method: 'POST',
        url: base + path,
        headers: f.headers,
        payload,
      });
    const first = (
      await post('/ingest', {
        documentId: document.id,
        expectedProjectVersion: 1,
      })
    ).json<{ proposals: FactProposal[] }>().proposals[0]!;
    expect(
      (
        await post('/reviews', {
          proposalId: first.id,
          decisionId: randomUUID(),
          expectedProjectVersion: 1,
          decision: 'accept',
        })
      ).statusCode,
    ).toBe(200);
    const content = document.content.replace(
      'Map microscopy changes',
      'Measure updated microscopy',
    );
    await f.fixture.setDocument({
      ...document,
      selected: true,
      available: true,
      revision: 'r2',
      content,
      contentHash: hashMemory(content),
    });
    const next = (
      await post('/ingest', {
        documentId: document.id,
        expectedProjectVersion: 2,
      })
    ).json<{ proposals: FactProposal[] }>().proposals[0]!;
    const response = await post('/reviews', {
      proposalId: next.id,
      decisionId: randomUUID(),
      expectedProjectVersion: 2,
      decision: 'accept',
      replaces: [first.id],
    });
    expect(response.statusCode).toBe(200);
    expect(
      f.fixture
        .project(project.id)!
        .aims.filter((fact) => fact.source.kind === 'document'),
    ).toEqual([{ text: next.text, source: next.source }]);
  } finally {
    await f.app.close();
  }
});
it('does not serialize accidental secret fields from an injected backend adapter', async () => {
  const f = await signedIn();
  try {
    const original = f.backend.connections.bind(f.backend);
    f.backend.connections = async (ctx) =>
      (await original(ctx)).map((connection) => ({
        ...connection,
        refresh_token: 'NEVER_SERIALIZE_THIS',
      }));
    const response = await f.app.inject({
      url: '/workspace-api/connections',
      headers: f.headers,
    });
    expect(response.statusCode).toBe(502);
    expect(response.json()).toEqual({ code: 'OUTPUT_INVALID' });
    expect(response.body).not.toContain('NEVER_SERIALIZE_THIS');
  } finally {
    await f.app.close();
  }
});
async function signedIn(user: 'alice' | 'bob' = 'alice') {
  const f = createWorkspaceFixture(
    origin,
    new URL('../../web/', import.meta.url),
  );
  const login = await f.app.inject({
    method: 'POST',
    url: '/fixture/session',
    headers: { origin },
    payload: { user },
  });
  const cookie = String(login.headers['set-cookie']).split(';')[0]!;
  const session = (
    await f.app.inject({ url: '/workspace-api/session', headers: { cookie } })
  ).json<{ csrfToken: string }>();
  return {
    ...f,
    cookie,
    headers: { cookie, origin, 'x-csrf-token': session.csrfToken },
  };
}
it('requires a session, exact Origin, CSRF and strict DTOs without exposing credentials', async () => {
  const f = await signedIn();
  try {
    expect(
      (await f.app.inject({ url: '/workspace-api/projects' })).statusCode,
    ).toBe(401);
    expect(
      (
        await f.app.inject({
          method: 'POST',
          url: '/workspace-api/logout',
          headers: { cookie: f.cookie },
        })
      ).statusCode,
    ).toBe(403);
    expect(
      (
        await f.app.inject({
          method: 'POST',
          url: '/workspace-api/logout',
          headers: { ...f.headers, origin: 'https://attacker.invalid' },
        })
      ).statusCode,
    ).toBe(403);
    expect(
      (
        await f.app.inject({
          method: 'POST',
          url: '/workspace-api/logout',
          headers: { ...f.headers, 'x-csrf-token': 'é'.repeat(43) },
        })
      ).statusCode,
    ).toBe(403);
    const connections = await f.app.inject({
      url: '/workspace-api/connections',
      headers: f.headers,
    });
    expect(connections.body).not.toMatch(
      /ciphertext|access_token|refresh_token|secret/,
    );
    expect(
      (
        await f.app.inject({
          method: 'POST',
          url: '/workspace-api/projects',
          headers: f.headers,
          payload: { ownerId: 'forged' },
        })
      ).statusCode,
    ).toBe(400);
  } finally {
    await f.app.close();
  }
});
it('uses owner-scoped project CRUD, rejects stale edits and invalidates logout server-side', async () => {
  const f = await signedIn();
  try {
    const projects = (
      await f.app.inject({ url: '/workspace-api/projects', headers: f.headers })
    ).json<{ id: string; version: number }[]>();
    expect(projects).toHaveLength(1);
    const foreign = f.fixture.projects(
      '10000000-0000-4000-8000-000000000002',
    )[0]!;
    expect(
      (
        await f.app.inject({
          url: '/workspace-api/projects/' + foreign.id,
          headers: f.headers,
        })
      ).statusCode,
    ).toBe(404);
    expect(
      (
        await f.app.inject({
          method: 'DELETE',
          url: '/workspace-api/projects/' + foreign.id,
          headers: f.headers,
          payload: { expectedVersion: 1 },
        })
      ).statusCode,
    ).toBe(404);
    expect(
      (
        await f.app.inject({
          method: 'DELETE',
          url: '/workspace-api/projects/' + projects[0]!.id,
          headers: f.headers,
          payload: { expectedVersion: 2 },
        })
      ).statusCode,
    ).toBe(409);
    expect(
      (
        await f.app.inject({
          method: 'POST',
          url: '/workspace-api/logout',
          headers: f.headers,
          payload: {},
        })
      ).statusCode,
    ).toBe(200);
    expect(
      (
        await f.app.inject({
          url: '/workspace-api/projects',
          headers: f.headers,
        })
      ).statusCode,
    ).toBe(401);
  } finally {
    await f.app.close();
  }
});
it('does not treat fixture access as real sign-in and rejects expired or cross-origin login', async () => {
  const f = await signedIn();
  try {
    for (const session of f.sessions.values())
      session.expiresAt = '2020-01-01T00:00:00Z';
    expect(
      (
        await f.app.inject({
          url: '/workspace-api/projects',
          headers: f.headers,
        })
      ).statusCode,
    ).toBe(401);
    expect(
      (
        await f.app.inject({
          method: 'POST',
          url: '/fixture/session',
          headers: { origin: 'https://attacker.invalid' },
          payload: { user: 'alice' },
        })
      ).statusCode,
    ).toBe(403);
    expect(
      (await f.app.inject({ url: '/workspace-api/bootstrap' })).json(),
    ).toEqual({ mode: 'fixture', loginPath: null });
    expect(() => createWorkspaceFixture('https://public.example')).toThrow(
      'FIXTURE_LOOPBACK_REQUIRED',
    );
  } finally {
    await f.app.close();
  }
});
it('serves a restrictive CSP and never enables a fixture or workspace in production composition', async () => {
  const f = await signedIn();
  try {
    const response = await f.app.inject({ url: '/workspace' });
    expect(response.statusCode).toBe(200);
    expect(response.headers['content-security-policy']).toContain(
      "script-src 'self'",
    );
    expect(response.headers['content-security-policy']).not.toMatch(
      /unsafe-inline|unsafe-eval/,
    );
    expect(response.headers['cache-control']).toBe('no-store');
    // View paths return the identical static shell with the same headers (this fixture serves
    // web/ sources, so the compiled modules are exercised by the browser suite instead).
    for (const url of [
      '/workspace/connections',
      '/workspace/chatgpt',
      '/workspace/evaluation',
      '/workspace/projects/' + randomUUID(),
    ]) {
      const view = await f.app.inject({ url });
      expect(view.statusCode, url).toBe(200);
      for (const header of [
        'content-security-policy',
        'cache-control',
        'x-content-type-options',
        'referrer-policy',
      ])
        expect(view.headers[header], url + ' ' + header).toBe(
          response.headers[header],
        );
      expect(view.body).toBe(response.body);
    }
    expect((await f.app.inject({ url: '/workspace/other' })).statusCode).toBe(
      404,
    );
    const app = Fastify();
    try {
      expect(() =>
        registerWorkspaceRoutes(
          app,
          { ...f.backend, mode: 'live' },
          'http://public.invalid',
        ),
      ).toThrow('INVALID_WORKSPACE_ORIGIN');
    } finally {
      await app.close();
    }
  } finally {
    await f.app.close();
  }
});
it('preserves typed asynchronous backend failures and hides raw exception strings', async () => {
  const f = await signedIn();
  try {
    f.backend.projects = async () => {
      throw new Error('DO_NOT_EXPOSE_PROVIDER_EXCEPTION');
    };
    const response = await f.app.inject({
      url: '/workspace-api/projects',
      headers: f.headers,
    });
    expect(response.statusCode).toBe(503);
    expect(response.json()).toEqual({ code: 'WORKSPACE_UNAVAILABLE' });
  } finally {
    await f.app.close();
  }
});
