import Fastify from 'fastify';
import cookie from '@fastify/cookie';
import { Client } from '@modelcontextprotocol/sdk/client/index.js';
import { InMemoryTransport } from '@modelcontextprotocol/sdk/inMemory.js';
import { describe, expect, it, vi } from 'vitest';
import { createHash } from 'node:crypto';
import { Script } from 'node:vm';
import type { CitationProjectRepository } from '../../src/citation-projects/repository.js';
import {
  CitationProjectError,
  MAX_UPLOAD_BYTES,
} from '../../src/citation-projects/contracts.js';
import type {
  CitationProject,
  ImportReceipt,
  SnapshotMetadata,
} from '../../src/citation-projects/contracts.js';
import { createCitationProjectService } from '../../src/citation-projects/service.js';
import { createCitationProjectServer } from '../../src/citation-projects/mcp.js';
import type { CitationProjectToolDependencies } from '../../src/citation-projects/mcp.js';
import {
  decodeProjectUpload,
  registerCitationProjectRoutes,
} from '../../src/citation-projects/http.js';
import { projectPageScript } from '../../src/citation-projects/view.js';
import { createCitationProjectApp } from '../../src/citation-projects/app.js';
import { createOwnedReviewBridge } from '../../src/citation-projects/review-composition.js';
import { createLogger } from '../../src/observability/logger.js';
import { McpAuthorizationError } from '../../src/mcp/authorization-error.js';
import { registerIdentityRoutes } from '../../src/identity/http.js';
import { identityHarness } from '../helpers/identity.js';

const owner = '10000000-0000-4000-8000-000000000001';
const foreign = '10000000-0000-4000-8000-000000000002';
const projectId = '20000000-0000-4000-8000-000000000001';
const importId = '50000000-0000-4000-8000-000000000001';
const bytes = Buffer.from('%PDF-1.7\nPrivate synthetic manuscript text');
const rawHash = createHash('sha256').update(bytes).digest('hex');
const origin = 'https://rai.example';
function toolError(result: Awaited<ReturnType<Client['callTool']>>) {
  expect(result.isError).toBe(true);
  expect(result.structuredContent).toBeUndefined();
  const content = result.content as { type: string; text?: string }[];
  return JSON.parse(content[0]!.text!);
}
function fixture(ownerId = owner) {
  let project: CitationProject = {
    id: projectId,
    ownerId,
    documentId: '30000000-0000-4000-8000-000000000001',
    title: '<img src=x onerror=alert(1)>',
    version: 1,
    activeSnapshotId: '40000000-0000-4000-8000-000000000001',
    createdAt: '2026-11-28T00:00:00Z',
    updatedAt: '2026-11-28T00:00:00Z',
  };
  let deleted = false;
  const snapshot: SnapshotMetadata = {
    id: project.activeSnapshotId!,
    importId,
    projectId,
    documentId: project.documentId,
    role: 'draft',
    rawHash,
    byteLength: bytes.length,
    mediaType: 'application/pdf',
    filename: 'private.pdf',
    state: 'received',
    createdAt: project.createdAt,
    derivedHash: null,
    extractorVersion: null,
    limitations: ['PDF_TEXT_ONLY'],
  };
  const receipt: ImportReceipt = {
    id: importId,
    projectId,
    documentId: project.documentId,
    snapshotId: snapshot.id,
    state: 'received',
    createdAt: project.createdAt,
    updatedAt: project.updatedAt,
    errorCode: null,
  };
  const owned = (actor: string) => actor === ownerId && !deleted;
  const repository = {
    importFile: vi.fn<CitationProjectRepository['importFile']>(
      async (actor, upload) => {
        if (
          !owned(actor) ||
          (upload.projectId && upload.projectId !== projectId)
        )
          throw new CitationProjectError('NOT_FOUND');
        return {
          status: 'created',
          project,
          snapshot: {
            ...snapshot,
            rawHash: upload.rawHash,
            byteLength: upload.byteLength,
            mediaType: upload.mediaType,
          },
          receipt,
        };
      },
    ),
    list: vi.fn<CitationProjectRepository['list']>(async (actor) => ({
      projects: owned(actor) ? [project] : [],
    })),
    get: vi.fn<CitationProjectRepository['get']>(async (actor, id) =>
      owned(actor) && id === projectId
        ? { project, snapshots: [snapshot] }
        : undefined,
    ),
    rename: vi.fn<CitationProjectRepository['rename']>(async (actor, input) => {
      if (!owned(actor) || input.projectId !== projectId) return undefined;
      if (input.expectedVersion !== project.version)
        throw new CitationProjectError('VERSION_CONFLICT');
      project = {
        ...project,
        title: input.title,
        version: project.version + 1,
      };
      return project;
    }),
    delete: vi.fn<CitationProjectRepository['delete']>(async (actor, input) => {
      if (!owned(actor) || input.projectId !== projectId) return false;
      if (input.expectedVersion !== project.version)
        throw new CitationProjectError('VERSION_CONFLICT');
      deleted = true;
      return true;
    }),
    getImport: vi.fn<CitationProjectRepository['getImport']>(
      async (actor, id) =>
        owned(actor) && id === importId ? receipt : undefined,
    ),
    getSnapshot: vi.fn<CitationProjectRepository['getSnapshot']>(
      async () => undefined,
    ),
  } satisfies CitationProjectRepository;
  return {
    repository,
    service: createCitationProjectService(repository),
    snapshot,
    receipt,
  };
}
async function mcp(options: Partial<CitationProjectToolDependencies> = {}) {
  const data = fixture(),
    authorize = vi.fn(async () => ({ subject: owner }));
  const server = createCitationProjectServer({
    service: data.service,
    authorize,
    ...options,
  });
  const client = new Client({ name: 'project-transport-test', version: '1' });
  const [left, right] = InMemoryTransport.createLinkedPair();
  await server.connect(right);
  await client.connect(left);
  await client.listTools();
  return {
    ...data,
    client,
    authorize,
    close: async () => {
      await client.close();
      await server.close();
    },
  };
}
async function http(onImport?: CitationProjectToolDependencies['onImport']) {
  const identity = identityHarness(origin),
    login = await identity.login(),
    data = fixture(login.actor.subject),
    app = Fastify();
  await app.register(cookie);
  registerIdentityRoutes(app, identity.service, origin, '/projects');
  registerCitationProjectRoutes(app, {
    service: data.service,
    identity: identity.service,
    origin,
    ...(onImport ? { onImport } : {}),
  });
  await app.ready();
  const headers = {
    cookie:
      identity.service.sessionCookieName +
      '=' +
      login.session +
      '; __Host-rai_csrf=' +
      login.csrf,
    origin,
    'x-csrf-token': login.csrf,
  };
  return { ...data, app, identity, login, headers };
}
const native = {
  file: {
    download_url: 'https://files.example/temporary?secret=never-persist',
    file_id: 'host-selected-17',
    file_name: 'renamed.pdf',
    mime_type: 'application/pdf',
  },
  idempotencyKey: 'native-1',
  newProject: true,
};
const upload = {
  input: {
    idempotencyKey: 'browser-1',
    newProject: true,
    filename: 'draft.pdf',
  },
  contentBase64: bytes.toString('base64'),
};
describe('owned project MCP SDK interface', () => {
  it('publicly discovers six bounded tools and the current stable-profile/native-file metadata without authenticating', async () => {
    const auth = vi.fn(async () => {
      throw new McpAuthorizationError(
        401,
        'Bearer resource_metadata="https://rai.example/.well-known/oauth-protected-resource"',
      );
    });
    const h = await mcp({ authorize: auth });
    try {
      const tools = (await h.client.listTools()).tools;
      expect(tools.map((t) => t.name)).toEqual([
        'rai_profile',
        'rai_project_list',
        'rai_project_get',
        'rai_project_read_text',
        'rai_project_import_file',
        'rai_project_import_status',
      ]);
      expect(auth).not.toHaveBeenCalled();
      const profile = tools[0]!;
      expect(profile._meta?.['openai/profile']).toBe(true);
      expect(profile.outputSchema?.required).toEqual(['id']);
      expect(profile._meta?.securitySchemes).toEqual([
        { type: 'oauth2', scopes: ['rai:read'] },
      ]);
      const tool = tools.find((t) => t.name === 'rai_project_import_file')!;
      expect(tool._meta?.['openai/fileParams']).toEqual(['file']);
      const file = tool.inputSchema.properties!.file as {
        properties: Record<string, unknown>;
        required: string[];
      };
      expect(Object.keys(file.properties)).toEqual([
        'download_url',
        'file_id',
        'mime_type',
        'file_name',
      ]);
      expect(file.required).toEqual(['download_url', 'file_id']);
      const failed = await h.client.callTool({
        name: 'rai_profile',
        arguments: {},
      });
      expect(failed.isError).toBe(true);
      expect(failed._meta?.['mcp/www_authenticate']).toEqual([
        'Bearer resource_metadata="https://rai.example/.well-known/oauth-protected-resource"',
      ]);
      expect(failed.structuredContent).toBeUndefined();
    } finally {
      await h.close();
    }
  });
  it('returns the same opaque account id with no fabricated profile facts and only owned metadata', async () => {
    const h = await mcp();
    try {
      expect(
        (await h.client.callTool({ name: 'rai_profile', arguments: {} }))
          .structuredContent,
      ).toEqual({ id: owner });
      const listed = await h.client.callTool({
        name: 'rai_project_list',
        arguments: { limit: 1 },
      });
      expect(listed.isError).not.toBe(true);
      expect(h.repository.list.mock.calls[0]?.[0]).toBe(owner);
      const got = await h.client.callTool({
        name: 'rai_project_get',
        arguments: { projectId },
      });
      expect(JSON.stringify(got)).not.toContain('Private synthetic manuscript');
      expect(h.authorize.mock.calls).toEqual([
        ['rai:read'],
        ['rai:read'],
        ['rai:read'],
      ]);
    } finally {
      await h.close();
    }
  });
  it('imports selected bytes through the real service, discards temporary URLs/host IDs and preserves a committed receipt when scheduling throws', async () => {
    const fetcher = vi.fn(async () => bytes),
      schedule = vi.fn(() => {
        throw Error('private worker token');
      }),
      h = await mcp({ fileFetcher: fetcher, onImport: schedule });
    try {
      const result = await h.client.callTool({
        name: 'rai_project_import_file',
        arguments: native,
      });
      expect(result.isError).not.toBe(true);
      expect(result.structuredContent).toMatchObject({
        status: 'created',
        receipt: { state: 'received' },
      });
      expect(fetcher.mock.calls).toHaveLength(1);
      expect(h.authorize).toHaveBeenCalledWith('rai:write');
      expect(schedule).toHaveBeenCalledOnce();
      h.receipt.state = 'ready';
      expect(
        (
          await h.client.callTool({
            name: 'rai_project_import_status',
            arguments: { importId },
          })
        ).structuredContent,
      ).toMatchObject({ state: 'ready' });
      expect(schedule).toHaveBeenCalledOnce();
      const prepared = h.repository.importFile.mock.calls[0]![1];
      expect(prepared).toMatchObject({
        filename: 'renamed.pdf',
        rawHash,
        role: 'draft',
      });
      expect(Buffer.from(prepared.bytes)).toEqual(bytes);
      expect(JSON.stringify(prepared)).not.toMatch(
        /download_url|file_id|temporary|never-persist/,
      );
      expect(JSON.stringify(result)).not.toMatch(
        /never-persist|worker token|Private synthetic/,
      );
    } finally {
      await h.close();
    }
  });
  it('rejects owner/approval/header/path fields through SDK schema before network access and hides foreign targets', async () => {
    const fetcher = vi.fn(async () => bytes),
      h = await mcp({ fileFetcher: fetcher });
    try {
      for (const file of [
        'file_PRIVATE_REFERENCE',
        { ...native.file, download_url: 'file_PRIVATE_REFERENCE' },
      ]) {
        const rejected = await h.client.callTool({
          name: 'rai_project_import_file',
          arguments: { ...native, file },
        });
        expect(rejected.isError).toBe(true);
        expect(JSON.stringify(rejected)).not.toContain(
          'file_PRIVATE_REFERENCE',
        );
      }
      for (const extra of [
        { ownerId: foreign },
        { approved: true },
        { headers: { Authorization: 'secret' } },
        { serverPath: 'C:/private.pdf' },
      ])
        expect(
          (
            await h.client.callTool({
              name: 'rai_project_import_file',
              arguments: { ...native, ...extra },
            })
          ).isError,
        ).toBe(true);
      const denied = await h.client.callTool({
        name: 'rai_project_import_file',
        arguments: {
          ...native,
          newProject: false,
          projectId: '20000000-0000-4000-8000-000000000099',
        },
      });
      expect(toolError(denied)).toEqual({
        status: 'error',
        code: 'NOT_FOUND',
      });
      expect(fetcher).not.toHaveBeenCalled();
      expect(h.repository.importFile).not.toHaveBeenCalled();
    } finally {
      await h.close();
    }
  });
  it('fails closed when file handoff is disabled, and joins outer request cancellation', async () => {
    const h = await mcp();
    try {
      const result = await h.client.callTool({
        name: 'rai_project_import_file',
        arguments: native,
      });
      const hostname = new URL(native.file.download_url).hostname;
      expect(toolError(result)).toEqual({
        status: 'error',
        code: 'FILE_HOST_DENIED',
        fileTransfer: { contract: 'provided-file-https@1', hostname },
      });
      expect(result._meta).toEqual({
        'rai/fileTransfer': { contract: 'provided-file-https@1', hostname },
      });
      expect(JSON.stringify(result)).not.toContain(native.file.download_url);
      expect(JSON.stringify(result)).not.toContain(native.file.file_id);
      expect(h.repository.importFile).not.toHaveBeenCalled();
    } finally {
      await h.close();
    }
    const controller = new AbortController(),
      fetcher = vi.fn(async () => bytes),
      cancelled = await mcp({
        signal: controller.signal,
        fileFetcher: fetcher,
      });
    controller.abort();
    try {
      expect(
        toolError(
          await cancelled.client.callTool({
            name: 'rai_project_import_file',
            arguments: native,
          }),
        ),
      ).toEqual({ status: 'error', code: 'CANCELLED' });
      expect(fetcher).not.toHaveBeenCalled();
    } finally {
      await cancelled.close();
    }
  });
  it('polls only owned receipts and schedules pending work with consumed observer rejections', async () => {
    const schedule = vi.fn(async () => {
        throw Error('worker secret');
      }),
      h = await mcp({ onImport: schedule });
    try {
      expect(
        (
          await h.client.callTool({
            name: 'rai_project_import_status',
            arguments: { importId },
          })
        ).structuredContent,
      ).toMatchObject({ state: 'received' });
      expect(schedule).toHaveBeenCalledOnce();
      const denied = await h.client.callTool({
        name: 'rai_project_import_status',
        arguments: { importId: '50000000-0000-4000-8000-000000000099' },
      });
      expect(toolError(denied)).toEqual({
        status: 'error',
        code: 'NOT_FOUND',
      });
    } finally {
      await h.close();
    }
  });
});
describe('authenticated project portal HTTP interface', () => {
  it('returns an expired portal session to the original owned review through the normal login callback', async () => {
    const identity = identityHarness(origin);
    const active = await identity.login();
    const data = fixture(active.actor.subject);
    const app = createCitationProjectApp({
      origin,
      logger: createLogger('error'),
      readiness: { check: async () => {} },
      identity: identity.service,
      service: data.service,
      reviews: createOwnedReviewBridge({
        getCurrentReviewSnapshot: async () => undefined,
      }),
    });
    const expired = {
      host: 'rai.example',
      cookie: '__Host-rai_session=' + active.session,
    };
    const path =
      '/projects/' +
      projectId +
      '/review?reviewId=' +
      'a'.repeat(32) +
      '&revision=' +
      'b'.repeat(64);
    const nativePath = path + '&utm_source=chatgpt.com';
    try {
      expect(
        (await app.inject({ url: nativePath, headers: expired })).statusCode,
      ).toBe(200);
      identity.advance(31 * 60_000);
      const expiredWrite = await app.inject({
        method: 'POST',
        url: '/api/citation-projects/' + projectId + '/reviews/decision',
        headers: { ...expired, origin, 'x-csrf-token': active.csrf },
        payload: { action: 'accept' },
      });
      expect(expiredWrite.statusCode).toBe(401);
      expect(expiredWrite.headers.location).toBeUndefined();
      const landing = await app.inject({ url: nativePath, headers: expired });
      expect(landing.headers.location).toBe(
        '/auth/login?returnTo=' + encodeURIComponent(path),
      );
      const signIn = await app.inject({
        url: landing.headers.location!,
        headers: expired,
      });
      const state = new URL(signIn.headers.location!).searchParams.get('state');
      expect(signIn.headers.location).not.toContain('returnTo');
      const loginCookie = signIn.cookies.find(
        (c) => c.name === '__Host-rai_login',
      )!;
      const callbackHeaders = {
        ...expired,
        cookie:
          expired.cookie + '; ' + loginCookie.name + '=' + loginCookie.value,
      };
      const callback = await app.inject({
        url:
          '/auth/callback?state=' +
          state +
          '&returnTo=https%3A%2F%2Fother.example',
        headers: callbackHeaders,
      });
      expect(callback.statusCode, callback.body).toBe(302);
      expect(callback.headers.location).toBe(path);
      const session = callback.cookies.find(
        (c) => c.name === '__Host-rai_session',
      )!;
      const returned = await app.inject({
        url: callback.headers.location!,
        headers: {
          host: 'rai.example',
          cookie: session.name + '=' + session.value,
        },
      });
      expect(returned.statusCode).toBe(200);
      expect(returned.body).toContain('Citation review');
      expect(
        (
          await app.inject({
            url: '/auth/callback?state=' + state,
            headers: callbackHeaders,
          })
        ).statusCode,
      ).toBe(401);
      expect(
        (
          await app.inject({
            url: path + '&returnTo=https%3A%2F%2Fother.example',
            headers: expired,
          })
        ).headers.location,
      ).toBe('/auth/login');
      for (const target of [
        'https://other.example' + path,
        '//other.example' + path,
        '/\\other.example/' + projectId,
        '/%2f%2fother.example',
        '/api/citation-projects/' + projectId + '/reviews/decision',
        path + '#fragment',
        path + '&revision=' + 'c'.repeat(64),
        path + '\r\nLocation: https://other.example',
      ]) {
        const rejected = await app.inject({
          url: '/auth/login?returnTo=' + encodeURIComponent(target),
          headers: expired,
        });
        expect(rejected.statusCode, target).toBe(400);
        expect(rejected.headers.location).toBeUndefined();
      }
    } finally {
      await app.close();
    }
  });

  it('requires the existing browser session, exposes the same account id and serves strict external assets', async () => {
    const h = await http();
    try {
      expect((await h.app.inject('/projects')).headers.location).toBe(
        '/auth/login',
      );
      expect((await h.app.inject('/api/citation-projects')).statusCode).toBe(
        401,
      );
      const account = await h.app.inject({
        url: '/api/citation-account',
        headers: h.headers,
      });
      expect(account.json()).toEqual({ id: h.login.actor.subject });
      const shell = await h.app.inject({
        url: '/projects',
        headers: h.headers,
      });
      expect(shell.statusCode).toBe(200);
      expect(shell.body).not.toContain('<img src=x');
      expect(shell.headers['content-security-policy']).toContain(
        "script-src 'self'",
      );
      expect(shell.headers['content-security-policy']).not.toContain(
        'unsafe-inline',
      );
      expect(shell.headers['cache-control']).toBe('no-store');
      const session = await h.app.inject({
        url: '/auth/session',
        headers: h.headers,
      });
      expect(session.json().csrfToken).toBe(h.login.csrf);
      new Script(projectPageScript);
      expect(projectPageScript).not.toMatch(/innerHTML|insertAdjacentHTML/);
      expect(projectPageScript).toContain(
        'snapshot.limitations.map(limitLabel)',
      );
      expect(projectPageScript).toContain("partial:'Text ready with limits'");
    } finally {
      await h.app.close();
    }
  });
  it('rejects missing CSRF/foreign origin and private selector injection before domain mutation', async () => {
    const h = await http();
    try {
      for (const headers of [
        { cookie: h.headers.cookie },
        { ...h.headers, origin: 'https://attacker.example' },
      ])
        expect(
          (
            await h.app.inject({
              method: 'POST',
              url: '/api/citation-projects/import',
              headers,
              payload: upload,
            })
          ).statusCode,
        ).toBe(403);
      expect(
        (
          await h.app.inject({
            method: 'POST',
            url: '/api/citation-projects/import',
            headers: h.headers,
            payload: {
              ...upload,
              input: { ...upload.input, ownerId: foreign },
            },
          })
        ).statusCode,
      ).toBe(400);
      expect(h.repository.importFile).not.toHaveBeenCalled();
    } finally {
      await h.app.close();
    }
  });
  it('uploads through existing identity and domain service, reports received honestly, and reads bounded detail/status without bytes', async () => {
    const schedule = vi.fn(() => {
        throw Error('untrusted worker detail');
      }),
      h = await http(schedule);
    try {
      const result = await h.app.inject({
        method: 'POST',
        url: '/api/citation-projects/import',
        headers: h.headers,
        payload: upload,
      });
      expect(result.statusCode).toBe(200);
      expect(result.json()).toMatchObject({
        status: 'created',
        receipt: { state: 'received' },
      });
      expect(h.repository.importFile.mock.calls[0]?.[0]).toBe(
        h.login.actor.subject,
      );
      const detail = await h.app.inject({
        url: '/api/citation-projects/' + projectId,
        headers: h.headers,
      });
      expect(detail.json().snapshots[0]).toMatchObject({
        importId,
        limitations: ['PDF_TEXT_ONLY'],
      });
      const status = await h.app.inject({
        url: '/api/citation-imports/' + importId,
        headers: h.headers,
      });
      expect(status.json().state).toBe('received');
      expect(schedule).toHaveBeenCalledTimes(2);
      expect(result.body + detail.body + status.body).not.toMatch(
        /Private synthetic|untrusted worker detail|contentBase64/,
      );
    } finally {
      await h.app.close();
    }
  });
  it('applies version-bound rename/delete and keeps foreign account detail/receipt/delete indistinguishable from absence', async () => {
    const h = await http();
    try {
      const base = '/api/citation-projects/' + projectId;
      expect(
        (
          await h.app.inject({
            method: 'PATCH',
            url: base,
            headers: h.headers,
            payload: { title: 'Renamed', expectedVersion: 1 },
          })
        ).json(),
      ).toMatchObject({ title: 'Renamed', version: 2 });
      expect(
        (
          await h.app.inject({
            method: 'DELETE',
            url: base,
            headers: h.headers,
            payload: { expectedVersion: 1 },
          })
        ).statusCode,
      ).toBe(409);
      h.identity.setSubject('auth0|bob');
      const other = await h.identity.login(),
        headers = {
          ...h.headers,
          cookie: h.identity.service.sessionCookieName + '=' + other.session,
          'x-csrf-token': other.csrf,
        };
      for (const url of [base, '/api/citation-imports/' + importId])
        expect((await h.app.inject({ url, headers })).statusCode).toBe(404);
      expect(
        (
          await h.app.inject({
            method: 'DELETE',
            url: base,
            headers,
            payload: { expectedVersion: 2 },
          })
        ).statusCode,
      ).toBe(404);
      expect(
        (
          await h.app.inject({
            method: 'DELETE',
            url: base,
            headers: h.headers,
            payload: { expectedVersion: 2 },
          })
        ).json(),
      ).toEqual({ deleted: true });
      expect(
        (await h.app.inject({ url: base, headers: h.headers })).statusCode,
      ).toBe(404);
    } finally {
      await h.app.close();
    }
  });
  it('rejects invalid base64 before decoding, caps route bodies, and sanitizes unexpected failures as server errors', async () => {
    const h = await http();
    try {
      for (const text of ['%%%%', 'YQ=', 'YR==', 'AA==\n'])
        expect(
          (
            await h.app.inject({
              method: 'POST',
              url: '/api/citation-projects/import',
              headers: h.headers,
              payload: { ...upload, contentBase64: text },
            })
          ).json(),
        ).toEqual({ status: 'error', code: 'INVALID_INPUT' });
      expect(() =>
        decodeProjectUpload({
          ...upload,
          contentBase64: 'A'.repeat(4 * Math.ceil(MAX_UPLOAD_BYTES / 3) + 4),
        }),
      ).toThrow('INVALID_INPUT');
      const malformed = await h.app.inject({
        method: 'POST',
        url: '/api/citation-projects/import',
        headers: { ...h.headers, 'content-type': 'application/json' },
        payload: '{broken',
      });
      expect(malformed.statusCode).toBe(400);
      const oversized = await h.app.inject({
        method: 'POST',
        url: '/api/citation-projects/import',
        headers: { ...h.headers, 'content-type': 'application/json' },
        payload: Buffer.alloc(Math.ceil((MAX_UPLOAD_BYTES * 4) / 3) + 8193, 32),
      });
      expect(oversized.statusCode).toBe(413);
      expect(oversized.json()).toEqual({
        status: 'error',
        code: 'UPLOAD_TOO_LARGE',
      });
      h.repository.list.mockRejectedValueOnce(
        Error('postgres secret credentials'),
      );
      const failed = await h.app.inject({
        url: '/api/citation-projects',
        headers: h.headers,
      });
      expect(failed.statusCode).toBe(503);
      expect(failed.json()).toEqual({
        status: 'error',
        code: 'STORAGE_UNAVAILABLE',
      });
      vi.spyOn(h.identity.service, 'authenticate').mockRejectedValueOnce(
        Error('private auth secret'),
      );
      const auth = await h.app.inject({
        url: '/api/citation-account',
        headers: h.headers,
      });
      expect(auth.statusCode).toBe(500);
      expect(auth.json()).toEqual({
        status: 'error',
        code: 'PROJECT_OPERATION_FAILED',
      });
    } finally {
      await h.app.close();
    }
  });
});
