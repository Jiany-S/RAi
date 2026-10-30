import { describe, expect, it, vi } from 'vitest';
import { createHash } from 'node:crypto';
import {
  DRIVE_FILE_SCOPE,
  GoogleDriveConnectionAdapter,
  GoogleDriveProvider,
  parseGooglePickerSelection,
} from '../../src/connectors/google-drive/index.js';

const signal = () => new AbortController().signal;
const input = {
  ownerId: 'owner',
  connectionId: 'connection',
  selectionId: 'selected',
  expectedEpoch: 2,
};
const options = () => ({
  signal: signal(),
  budget: { maxBytes: 100_000, maxRequests: 8, deadlineMs: 1000 },
});
const metadata = (extra = {}) => ({
  id: 'file_1',
  name: 'research',
  mimeType: 'text/plain',
  version: '3',
  modifiedTime: '2026-10-26T12:00:00Z',
  trashed: false,
  capabilities: { canDownload: true },
  ...extra,
});
const authority = () => ({
  authorize: vi.fn(async () => ({
    fileId: 'file_1',
    epoch: 2,
    accessToken: 'access',
  })),
});
function queued(...values: (Record<string, unknown> | string)[]) {
  return vi.fn<typeof fetch>(async () => {
    const value = values.shift();
    if (value === undefined) throw new Error('unexpected network call');
    return new Response(
      typeof value === 'string' ? value : JSON.stringify(value),
    );
  });
}
describe('selected Drive reads', () => {
  it('pins a canonical revision before and after bounded content fetch', async () => {
    const fetcher = queued(metadata(), 'source text', metadata()),
      auth = authority();
    const result = await new GoogleDriveProvider(auth, fetcher).readSelected(
      input,
      options(),
    );
    expect(result.status).toBe('ready');
    if (result.status !== 'ready') throw new Error();
    expect(Buffer.from(result.bytes).toString()).toBe('source text');
    expect(result.metadata).toMatchObject({
      canonicalId: 'file_1',
      revision: '3',
      modifiedAt: '2026-10-26T12:00:00Z',
    });
    expect(auth.authorize).toHaveBeenCalledTimes(5);
    expect(
      fetcher.mock.calls.map(([url]) => new URL(String(url)).hostname),
    ).toEqual([
      'www.googleapis.com',
      'www.googleapis.com',
      'www.googleapis.com',
    ]);
    expect(
      fetcher.mock.calls.every(
        ([, init]) => init?.method === undefined && init?.redirect === 'error',
      ),
    ).toBe(true);
  });
  it('exports Docs through text/plain, never through provider supplied URLs', async () => {
    const meta = metadata({
      mimeType: 'application/vnd.google-apps.document',
      exportLinks: { 'text/plain': 'http://127.0.0.1/secret' },
    });
    const fetcher = queued(meta, 'doc', meta);
    const result = await new GoogleDriveProvider(
      authority(),
      fetcher,
    ).readSelected(input, options());
    expect(result.status).toBe('ready');
    const content = new URL(String(fetcher.mock.calls[1]?.[0]));
    expect(content.pathname).toBe('/drive/v3/files/file_1/export');
    expect(content.searchParams.get('mimeType')).toBe('text/plain');
  });
  it('hands PDFs to the extractor as bytes without claiming extraction success', async () => {
    const meta = metadata({ mimeType: 'application/pdf' });
    const result = await new GoogleDriveProvider(
      authority(),
      queued(meta, '%PDF-payload', meta),
    ).readSelected(input, options());
    expect(result).toMatchObject({
      status: 'ready',
      mimeType: 'application/pdf',
      mode: 'selected_revision_polling',
    });
  });
  it('does not download an unchanged revision, but still checks current authority', async () => {
    const first = await new GoogleDriveProvider(
      authority(),
      queued(metadata(), 'v3', metadata()),
    ).readSelected(input, options());
    if (first.status !== 'ready') throw new Error();
    const fetcher = queued(metadata()),
      auth = authority();
    const next = await new GoogleDriveProvider(auth, fetcher).readSelected(
      input,
      { ...options(), checkpoint: first.checkpoint },
    );
    expect(next.status).toBe('unchanged');
    expect(fetcher).toHaveBeenCalledTimes(1);
    expect(auth.authorize).toHaveBeenCalledTimes(2);
  });
  it('observes a changed revision and emits a new checkpoint', async () => {
    const first = await new GoogleDriveProvider(
      authority(),
      queued(metadata(), 'v3', metadata()),
    ).readSelected(input, options());
    if (first.status !== 'ready') throw new Error();
    const nextMeta = metadata({ version: '4' });
    const next = await new GoogleDriveProvider(
      authority(),
      queued(nextMeta, 'v4', nextMeta),
    ).readSelected(input, { ...options(), checkpoint: first.checkpoint });
    expect(next.status).toBe('ready');
    if (next.status === 'ready')
      expect(next.checkpoint).not.toBe(first.checkpoint);
  });
  it('marks observed trash without returning content', async () => {
    const fetcher = queued(metadata({ trashed: true }));
    expect(
      await new GoogleDriveProvider(authority(), fetcher).readSelected(
        input,
        options(),
      ),
    ).toMatchObject({ status: 'deleted', canonicalId: 'file_1' });
    expect(fetcher).toHaveBeenCalledTimes(1);
  });
  it.each([
    [
      'application/vnd.google-apps.folder',
      'folder_requires_individual_selection',
    ],
    ['application/vnd.google-apps.shortcut', 'shortcut_not_followed'],
    ['image/png', 'unsupported_mime'],
  ])('does not traverse or fetch unsupported %s', async (mimeType, reason) => {
    const fetcher = queued(metadata({ mimeType }));
    expect(
      await new GoogleDriveProvider(authority(), fetcher).readSelected(
        input,
        options(),
      ),
    ).toMatchObject({ status: 'unsupported', reason });
    expect(fetcher).toHaveBeenCalledTimes(1);
  });
  it('deduplicates Picker candidates while keeping them separate from authority', () => {
    expect(
      parseGooglePickerSelection({
        action: 'picked',
        docs: [{ id: 'a' }, { id: 'a' }, { id: 'b' }],
      }),
    ).toEqual(['a', 'b']);
  });
});

describe('Google OAuth adapter contract', () => {
  const flow = { state: 's'.repeat(43), verifier: 'v'.repeat(43) };
  const config = {
    clientId: 'client',
    clientSecret: 'secret',
    redirectUri: 'https://rai.example/v1/connections/callback/google_drive',
  };
  const tokens = {
    access_token: 'access',
    refresh_token: 'refresh',
    token_type: 'Bearer',
    expires_in: 3600,
    scope: DRIVE_FILE_SCOPE,
  };
  it('requests only drive.file with S256, state, consent and offline access', async () => {
    const url = new URL(
      await new GoogleDriveConnectionAdapter(config).begin(flow, signal()),
    );
    expect(url.origin).toBe('https://accounts.google.com');
    expect(Object.fromEntries(url.searchParams)).toMatchObject({
      scope: DRIVE_FILE_SCOPE,
      state: flow.state,
      code_challenge_method: 'S256',
      code_challenge: createHash('sha256')
        .update(flow.verifier)
        .digest('base64url'),
      access_type: 'offline',
      prompt: 'consent',
      include_granted_scopes: 'false',
    });
  });
  it('exchanges code server-side and derives opaque account identity through Drive', async () => {
    const fetcher = queued(tokens, { user: { permissionId: 'account' } });
    const grant = await new GoogleDriveConnectionAdapter({
      ...config,
      fetch: fetcher,
    }).complete(
      new URL(config.redirectUri + '?state=' + flow.state + '&code=code'),
      flow,
      signal(),
    );
    expect(grant).toMatchObject({
      accountId: 'account',
      scopes: [DRIVE_FILE_SCOPE],
      credentials: { accessToken: 'access', refreshToken: 'refresh' },
    });
    expect(
      new URLSearchParams(String(fetcher.mock.calls[0]?.[1]?.body)).get(
        'code_verifier',
      ),
    ).toBe(flow.verifier);
    expect(String(fetcher.mock.calls[0]?.[0])).toBe(
      'https://oauth2.googleapis.com/token',
    );
  });
  it('preserves a refresh token omitted during refresh and reports expiry', async () => {
    const fetcher = queued({
      access_token: 'new',
      token_type: 'Bearer',
      expires_in: 3600,
    });
    const result = await new GoogleDriveConnectionAdapter({
      ...config,
      fetch: fetcher,
    }).refresh({ accessToken: 'old', refreshToken: 'keep' }, signal());
    expect(result.credentials).toEqual({
      accessToken: 'new',
      refreshToken: 'keep',
    });
    expect(Date.parse(result.expiresAt)).toBeGreaterThan(Date.now());
  });
  it('revokes the refresh token through a fixed POST endpoint', async () => {
    const fetcher = queued('');
    expect(
      await new GoogleDriveConnectionAdapter({
        ...config,
        fetch: fetcher,
      }).revoke({ accessToken: 'a', refreshToken: 'r' }, signal()),
    ).toBe('revoked');
    expect(
      new URLSearchParams(String(fetcher.mock.calls[0]?.[1]?.body)).get(
        'token',
      ),
    ).toBe('r');
    expect(fetcher.mock.calls[0]?.[1]?.method).toBe('POST');
  });
});
