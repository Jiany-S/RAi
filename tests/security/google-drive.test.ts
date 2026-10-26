import { expect, it, vi } from 'vitest';
import type { DriveConnectionAuthority } from '../../src/connectors/google-drive/index.js';
import {
  DRIVE_FILE_SCOPE,
  GoogleDriveConnectionAdapter,
  GoogleDriveProvider,
  GoogleDriveCandidateVerifier,
  parseGooglePickerSelection,
} from '../../src/connectors/google-drive/index.js';
const input = {
  ownerId: 'alice',
  connectionId: 'connection',
  selectionId: 'selection',
  expectedEpoch: 1,
};
const options = () => ({
  signal: new AbortController().signal,
  budget: { maxBytes: 100_000, maxRequests: 6, deadlineMs: 1000 },
});
const meta = {
  id: 'file',
  name: '<script>alert(1)</script>',
  mimeType: 'text/plain',
  version: '1',
  modifiedTime: '2026-10-26T00:00:00Z',
  trashed: false,
  capabilities: { canDownload: true },
};
it('foreign or unselected ownership is rejected before network access', async () => {
  const fetcher = vi.fn<typeof fetch>();
  const authority = {
    authorize: vi.fn(async (request: typeof input) => {
      if (request.ownerId !== 'bob') throw new Error('denied');
      return { fileId: 'file', epoch: 1, accessToken: 'a' };
    }),
  };
  await expect(
    new GoogleDriveProvider(authority, fetcher).readSelected(input, options()),
  ).rejects.toMatchObject({ code: 'permission_denied' });
  expect(fetcher).not.toHaveBeenCalled();
});
it('revocation during download discards content and returns no result', async () => {
  let revoked = false;
  const authority = {
    authorize: vi.fn(async () => {
      if (revoked) throw new Error('revoked');
      return { fileId: 'file', epoch: 1, accessToken: 'a' };
    }),
  };
  const fetcher = vi.fn<typeof fetch>(async (url) => {
    if (new URL(String(url)).searchParams.get('alt') === 'media') {
      revoked = true;
      return new Response('private');
    }
    return Response.json(meta);
  });
  await expect(
    new GoogleDriveProvider(authority, fetcher).readSelected(input, options()),
  ).rejects.toMatchObject({ code: 'permission_denied' });
});
it.each([
  'https://evil.example/file',
  '../secret',
  'a?alt=media',
  'a%2Fb',
  'a/b',
  'a\\b',
])('rejects hostile canonical ID %s before fetch', async (fileId) => {
  const fetcher = vi.fn<typeof fetch>();
  await expect(
    new GoogleDriveProvider(
      { authorize: async () => ({ fileId, epoch: 1, accessToken: 'a' }) },
      fetcher,
    ).readSelected(input, options()),
  ).rejects.toMatchObject({ code: 'invalid_input' });
  expect(fetcher).not.toHaveBeenCalled();
});
it.each([
  {},
  { action: 'picked', docs: [{ id: 'https://evil.example' }] },
  { action: 'picked', docs: [] },
  { action: 'picked', docs: Array(21).fill({ id: 'a' }) },
  { action: 'cancel', docs: [{ id: 'a' }] },
])('rejects malformed Picker candidates', (value) => {
  expect(() => parseGooglePickerSelection(value)).toThrow('invalid_input');
});
it('rejects foreign selection checkpoints without a provider call', async () => {
  const authority = {
    authorize: async () => ({ fileId: 'file', epoch: 1, accessToken: 'a' }),
  };
  const fetcher = vi.fn<typeof fetch>(async (url) =>
    new URL(String(url)).searchParams.has('alt')
      ? new Response('text')
      : Response.json(meta),
  );
  const provider = new GoogleDriveProvider(authority, fetcher),
    first = await provider.readSelected(input, options());
  if (first.status !== 'ready') throw new Error();
  fetcher.mockClear();
  await expect(
    provider.readSelected(
      { ...input, selectionId: 'other' },
      { ...options(), checkpoint: first.checkpoint },
    ),
  ).rejects.toMatchObject({ code: 'cursor_invalid' });
  expect(fetcher).not.toHaveBeenCalled();
});
it('rejects mismatched/duplicate OAuth state, wrong callbacks and error callbacks before token exchange', async () => {
  const fetcher = vi.fn<typeof fetch>(),
    base = 'https://rai.example/callback';
  const adapter = new GoogleDriveConnectionAdapter({
    clientId: 'c',
    clientSecret: 's',
    redirectUri: base,
    fetch: fetcher,
  });
  const flow = { state: 's'.repeat(43), verifier: 'v'.repeat(43) };
  for (const url of [
    base + '?state=bad&code=x',
    base + '?state=' + flow.state + '&state=' + flow.state + '&code=x',
    'https://evil.example/callback?state=' + flow.state + '&code=x',
    base + '?state=' + flow.state + '&code=x&error=denied',
  ])
    await expect(
      adapter.complete(new URL(url), flow, options().signal),
    ).rejects.toMatchObject({ code: 'invalid_input' });
  expect(fetcher).not.toHaveBeenCalled();
});
it('fails closed on expanded or missing consent scope', async () => {
  for (const scope of [
    undefined,
    DRIVE_FILE_SCOPE + ' https://www.googleapis.com/auth/drive',
    'https://www.googleapis.com/auth/drive.readonly',
  ]) {
    const fetcher = vi.fn<typeof fetch>(async () =>
      Response.json({
        access_token: 'a',
        token_type: 'Bearer',
        expires_in: 3600,
        scope,
      }),
    );
    const adapter = new GoogleDriveConnectionAdapter({
      clientId: 'c',
      clientSecret: 's',
      redirectUri: 'https://rai.example/callback',
      fetch: fetcher,
    });
    await expect(
      adapter.complete(
        new URL(
          'https://rai.example/callback?state=' + 's'.repeat(43) + '&code=x',
        ),
        { state: 's'.repeat(43), verifier: 'v'.repeat(43) },
        options().signal,
      ),
    ).rejects.toThrow();
  }
});

it('verifies Picker app grant via metadata only through separate connection authority', async () => {
  const authority = {
    authorize: vi.fn<DriveConnectionAuthority['authorize']>(async () => ({
      epoch: 1,
      accessToken: 'a',
    })),
  };
  const fetcher = vi.fn<typeof fetch>(async () =>
    Response.json({ ...meta, isAppAuthorized: true }),
  );
  const verifier = new GoogleDriveCandidateVerifier(authority, fetcher);
  const result = await verifier.verifyPickerCandidate(
    {
      ownerId: 'alice',
      connectionId: 'connection',
      expectedEpoch: 1,
      candidateFileId: 'file',
    },
    options(),
  );
  expect(result).toMatchObject({
    status: 'verified',
    metadata: { canonicalId: 'file' },
  });
  expect(result).not.toHaveProperty('bytes');
  expect(fetcher).toHaveBeenCalledTimes(1);
  expect(authority.authorize).toHaveBeenCalledTimes(2);
  const url = new URL(String(fetcher.mock.calls[0]?.[0]));
  expect(url.searchParams.has('alt')).toBe(false);
  expect(url.pathname).toBe('/drive/v3/files/file');
  expect(authority.authorize.mock.calls[0]?.[0]).not.toHaveProperty(
    'candidateFileId',
  );
});
it.each([
  { isAppAuthorized: false },
  { isAppAuthorized: undefined },
  { capabilities: { canDownload: false } },
  { trashed: true },
  { id: 'foreign' },
])(
  'rejects Picker candidates without current app grant, identity or download authority',
  async (extra) => {
    const fetcher = vi.fn<typeof fetch>(async () =>
      Response.json({ ...meta, isAppAuthorized: true, ...extra }),
    );
    await expect(
      new GoogleDriveCandidateVerifier(
        { authorize: async () => ({ epoch: 1, accessToken: 'a' }) },
        fetcher,
      ).verifyPickerCandidate({ ...input, candidateFileId: 'file' }, options()),
    ).rejects.toThrow();
    expect(fetcher).toHaveBeenCalledTimes(1);
  },
);
it('rechecks connection epoch after Picker verification and suppresses stale metadata', async () => {
  let epoch = 1;
  const fetcher = vi.fn<typeof fetch>(async () => {
    epoch++;
    return Response.json({ ...meta, isAppAuthorized: true });
  });
  await expect(
    new GoogleDriveCandidateVerifier(
      { authorize: async () => ({ epoch, accessToken: 'a' }) },
      fetcher,
    ).verifyPickerCandidate({ ...input, candidateFileId: 'file' }, options()),
  ).rejects.toMatchObject({ code: 'reconnect_required' });
});
