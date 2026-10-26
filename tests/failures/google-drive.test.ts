import { expect, it, vi } from 'vitest';
import { GoogleDriveProvider } from '../../src/connectors/google-drive/index.js';
const input = {
  ownerId: 'owner',
  connectionId: 'connection',
  selectionId: 'selection',
  expectedEpoch: 1,
};
const authority = {
  authorize: async () => ({ fileId: 'file', epoch: 1, accessToken: 'token' }),
};
const options = () => ({
  signal: new AbortController().signal,
  budget: { maxBytes: 100_000, maxRequests: 8, deadlineMs: 1000 },
});
const meta = {
  id: 'file',
  name: 'name',
  mimeType: 'text/plain',
  version: '1',
  modifiedTime: '2026-10-26T00:00:00Z',
  trashed: false,
  capabilities: { canDownload: true },
};
it.each([
  [401, 'reconnect_required'],
  [403, 'permission_denied'],
  [404, 'unavailable'],
  [410, 'cursor_invalid'],
  [500, 'unavailable'],
])(
  'maps provider %s to safe %s without exposing response contents',
  async (status, code) => {
    const fetcher = vi.fn<typeof fetch>(
      async () =>
        new Response('secret provider details', { status: Number(status) }),
    );
    await expect(
      new GoogleDriveProvider(authority, fetcher).readSelected(
        input,
        options(),
      ),
    ).rejects.toMatchObject({ code, message: code });
  },
);
it('retries a short Retry-After and succeeds within the request budget', async () => {
  let calls = 0;
  const fetcher = vi.fn<typeof fetch>(async (url) => {
    if (++calls === 1)
      return new Response('', { status: 429, headers: { 'Retry-After': '0' } });
    return new URL(String(url)).searchParams.has('alt')
      ? new Response('text')
      : Response.json(meta);
  });
  expect(
    (
      await new GoogleDriveProvider(authority, fetcher).readSelected(
        input,
        options(),
      )
    ).status,
  ).toBe('ready');
  expect(calls).toBe(4);
});
it('refuses Retry-After that exceeds the remaining deadline', async () => {
  const fetcher = vi.fn<typeof fetch>(
    async () =>
      new Response('', { status: 429, headers: { 'Retry-After': '300' } }),
  );
  await expect(
    new GoogleDriveProvider(authority, fetcher).readSelected(input, options()),
  ).rejects.toMatchObject({ code: 'rate_limited' });
  expect(fetcher).toHaveBeenCalledTimes(1);
});
it('stops retries at the request ceiling', async () => {
  const fetcher = vi.fn<typeof fetch>(
    async () =>
      new Response('', { status: 503, headers: { 'Retry-After': '0' } }),
  );
  await expect(
    new GoogleDriveProvider(authority, fetcher).readSelected(input, {
      ...options(),
      budget: { ...options().budget, maxRequests: 1 },
    }),
  ).rejects.toMatchObject({ code: 'budget_exceeded' });
  expect(fetcher).toHaveBeenCalledTimes(1);
});
it('rejects overlarge streamed payload without trusting Content-Length', async () => {
  const fetcher = vi.fn<typeof fetch>(async (url) =>
    new URL(String(url)).searchParams.has('alt')
      ? new Response('x'.repeat(100_001))
      : Response.json(meta),
  );
  await expect(
    new GoogleDriveProvider(authority, fetcher).readSelected(input, options()),
  ).rejects.toMatchObject({ code: 'budget_exceeded' });
});
it('rejects a revision race without committing a checkpoint', async () => {
  let metadataCalls = 0;
  const fetcher = vi.fn<typeof fetch>(async (url) =>
    new URL(String(url)).searchParams.has('alt')
      ? new Response('text')
      : Response.json({ ...meta, version: String(++metadataCalls) }),
  );
  await expect(
    new GoogleDriveProvider(authority, fetcher).readSelected(input, options()),
  ).rejects.toMatchObject({ code: 'revision_changed' });
});
it('does not fetch a download-restricted document', async () => {
  const fetcher = vi.fn<typeof fetch>(async () =>
    Response.json({ ...meta, capabilities: { canDownload: false } }),
  );
  await expect(
    new GoogleDriveProvider(authority, fetcher).readSelected(input, options()),
  ).rejects.toMatchObject({ code: 'permission_denied' });
  expect(fetcher).toHaveBeenCalledTimes(1);
});
it('honors cancellation before reading authority or making a request', async () => {
  const controller = new AbortController();
  controller.abort();
  const fetcher = vi.fn<typeof fetch>();
  await expect(
    new GoogleDriveProvider(authority, fetcher).readSelected(input, {
      ...options(),
      signal: controller.signal,
    }),
  ).rejects.toMatchObject({ code: 'cancelled' });
  expect(fetcher).not.toHaveBeenCalled();
});
it('rejects malformed provider metadata and never fetches content', async () => {
  const fetcher = vi.fn<typeof fetch>(async () =>
    Response.json({ ...meta, id: 'foreign' }),
  );
  await expect(
    new GoogleDriveProvider(authority, fetcher).readSelected(input, options()),
  ).rejects.toMatchObject({ code: 'invalid_response' });
  expect(fetcher).toHaveBeenCalledTimes(1);
});

it('enforces the deadline when a response stream ignores cancellation', async () => {
  const fetcher = vi.fn<typeof fetch>(
    async () => new Response(new ReadableStream({ start() {}, cancel() {} })),
  );
  await expect(
    new GoogleDriveProvider(authority, fetcher).readSelected(input, {
      ...options(),
      budget: { ...options().budget, deadlineMs: 25 },
    }),
  ).rejects.toMatchObject({ code: 'deadline' });
});
it('enforces the deadline when an authority port never resolves', async () => {
  const fetcher = vi.fn<typeof fetch>();
  await expect(
    new GoogleDriveProvider(
      { authorize: () => new Promise(() => {}) },
      fetcher,
    ).readSelected(input, {
      ...options(),
      budget: { ...options().budget, deadlineMs: 25 },
    }),
  ).rejects.toMatchObject({ code: 'deadline' });
  expect(fetcher).not.toHaveBeenCalled();
});
it('cancels a pending download without returning its partial content', async () => {
  const controller = new AbortController();
  const fetcher = vi.fn<typeof fetch>(async (url) => {
    if (new URL(String(url)).searchParams.has('alt')) {
      setTimeout(() => controller.abort(), 10);
      return new Response(
        new ReadableStream({
          start(stream) {
            stream.enqueue(new TextEncoder().encode('partial'));
          },
          cancel() {},
        }),
      );
    }
    return Response.json(meta);
  });
  await expect(
    new GoogleDriveProvider(authority, fetcher).readSelected(input, {
      ...options(),
      signal: controller.signal,
    }),
  ).rejects.toMatchObject({ code: 'cancelled' });
});

it('recognizes Drive 403 quota separately from denied access', async () => {
  const fetcher = vi.fn<typeof fetch>(async () =>
    Response.json(
      { error: { errors: [{ reason: 'userRateLimitExceeded' }] } },
      { status: 403, headers: { 'Retry-After': '300' } },
    ),
  );
  await expect(
    new GoogleDriveProvider(authority, fetcher).readSelected(input, options()),
  ).rejects.toMatchObject({ code: 'rate_limited' });
  expect(fetcher).toHaveBeenCalledTimes(1);
});
it('does not follow provider redirects even with a hostile Location', async () => {
  const fetcher = vi.fn<typeof fetch>(
    async () =>
      new Response('', {
        status: 302,
        headers: { Location: 'http://127.0.0.1/private' },
      }),
  );
  await expect(
    new GoogleDriveProvider(authority, fetcher).readSelected(input, options()),
  ).rejects.toMatchObject({ code: 'unavailable' });
  expect(fetcher).toHaveBeenCalledTimes(1);
  expect(fetcher.mock.calls[0]?.[1]?.redirect).toBe('error');
});
