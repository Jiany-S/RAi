import { expect, it, vi } from 'vitest';
import { createHostReviewBridge } from '../../src/chatgpt-review/host-bridge.js';
import type { ReviewHost } from '../../src/chatgpt-review/host-bridge.js';
import type { ReviewToolResult } from '../../src/chatgpt-review/client.js';
import type { ReviewPanel } from '../../src/chatgpt-review/contracts.js';

const handle = 'a'.repeat(48);
const panel = (version = 1): ReviewPanel => ({
  schemaVersion: 'rai-review-panel@1',
  ref: { handle, version },
  state: 'ready',
  manuscript: { name: 'ordinary.pdf', format: 'pdf' },
  progress: { assessed: 1, total: 1, unit: 'pages' },
  saved: { state: 'saved' },
  counts: { accepted: 0, rejected: 0, unresolved: 0, pending: 0 },
  findings: [],
  nextCursor: null,
  limitations: [],
  exports: [],
});
const hydrated = (version = 1): ReviewToolResult => ({
  _meta: {
    panel: panel(version),
    uiCapability: 'private-capability-' + version,
  },
});
function fixture(native = false) {
  let listener: (result: ReviewToolResult) => void = () => {};
  const callTool = vi.fn<ReviewHost['callTool']>(async () => hydrated(2));
  const host: ReviewHost = {
    subscribe(fn) {
      listener = fn;
    },
    connect: vi.fn(async () => {}),
    callTool,
    supportsDownloads: () => native,
    download: vi.fn(async () => ({})),
    openLink: vi.fn(async () => ({})),
    updateContext: vi.fn(async () => {}),
    sendMessage: vi.fn(async () => {}),
  };
  return {
    host,
    callTool,
    emit: (result: ReviewToolResult) => listener(result),
  };
}
it('keeps capabilities private, rejects missing authority and cannot downgrade a displayed version', async () => {
  const f = fixture(),
    bridge = createHostReviewBridge(f.host);
  await expect(
    bridge.callAction({ action: 'refresh', handle }),
  ).rejects.toThrow('UI_CAPABILITY_REQUIRED');
  expect(f.callTool).not.toHaveBeenCalled();
  f.emit(hydrated());
  await bridge.callAction({
    action: 'decision',
    handle,
    expectedVersion: 1,
    findingId: 'b'.repeat(64),
    decision: 'accept',
    idempotencyKey: 'test-attempt-1',
  });
  expect(f.callTool).toHaveBeenLastCalledWith(
    'rai_review_decide',
    expect.objectContaining({
      uiCapability: 'private-capability-1',
      expectedVersion: 1,
      action: 'accept',
    }),
  );
  f.emit(hydrated(1));
  await expect(
    bridge.callAction({
      action: 'decision',
      handle,
      expectedVersion: 1,
      findingId: 'b'.repeat(64),
      decision: 'accept',
      idempotencyKey: 'test-attempt-2',
    }),
  ).rejects.toThrow('REVIEW_VERSION_CONFLICT');
  await bridge.sendMessage?.('Continue this review.');
  expect(f.host.updateContext).toHaveBeenLastCalledWith({
    raiReview: { handle, version: 2 },
  });
  expect(
    JSON.stringify(vi.mocked(f.host.updateContext!).mock.calls),
  ).not.toContain('private-capability');
});
it.each([true, false])(
  'uses negotiated download support or explicit direct delivery (native=%s)',
  async (native) => {
    const f = fixture(native),
      bridge = createHostReviewBridge(f.host);
    f.emit(hydrated());
    const download = {
      filename: 'review.html',
      mimeType: 'text/html; charset=utf-8',
      url: 'https://rai.example/chatgpt/download/' + 'a'.repeat(43),
    };
    f.callTool.mockResolvedValueOnce({
      ...hydrated(),
      _meta: { ...hydrated()._meta, download },
    });
    const result = await bridge.callAction({
      action: 'export',
      handle,
      kind: 'review-report',
    });
    expect(result._meta?.downloadDelivery).toBe(native ? 'native' : 'direct');
    expect(f.host.download).toHaveBeenCalledTimes(native ? 1 : 0);
    expect(f.host.openLink).toHaveBeenCalledTimes(native ? 0 : 1);
  },
);
it('does not turn a declined native download into an unsolicited browser download', async () => {
  const f = fixture(true),
    bridge = createHostReviewBridge(f.host);
  f.emit(hydrated());
  vi.mocked(f.host.download!).mockResolvedValueOnce({ isError: true });
  f.callTool.mockResolvedValueOnce({
    _meta: {
      download: {
        filename: 'review.html',
        mimeType: 'text/html',
        url: 'https://rai.example/chatgpt/download/' + 'a'.repeat(43),
      },
    },
  });
  await expect(
    bridge.callAction({ action: 'export', handle, kind: 'review-report' }),
  ).rejects.toThrow('DOWNLOAD_UNAVAILABLE');
  expect(f.host.openLink).not.toHaveBeenCalled();
});
it('hands selected files to the native schema and continues without visible IDs or temporary URLs', async () => {
  const f = fixture();
  f.callTool.mockResolvedValue({
    structuredContent: {
      status: 'ok',
      result: {
        project: { id: 'private-project' },
        snapshot: { id: 'private-snapshot' },
        receipt: { id: 'private-import' },
      },
    },
  });
  const selected = vi.fn(async () => [
    {
      fileId: 'host-file',
      fileName: 'ordinary.pdf',
      mimeType: 'application/pdf',
    },
  ]);
  const bridge = createHostReviewBridge(f.host, {
    selectFiles: selected,
    getFileDownloadUrl: async () => ({
      downloadUrl: 'https://files.example/temporary-secret',
    }),
  });
  await bridge.selectManuscript?.();
  expect(f.callTool).toHaveBeenCalledWith('rai_review_import_file', {
    file: {
      file_id: 'host-file',
      download_url: 'https://files.example/temporary-secret',
      file_name: 'ordinary.pdf',
      mime_type: 'application/pdf',
    },
  });
  expect(f.host.updateContext).toHaveBeenCalledWith({
    raiIntake: {
      projectId: 'private-project',
      snapshotId: 'private-snapshot',
      importId: 'private-import',
    },
  });
  expect(JSON.stringify(vi.mocked(f.host.sendMessage!).mock.calls)).not.toMatch(
    /private-project|private-snapshot|temporary-secret/,
  );
  selected.mockResolvedValueOnce([]);
  expect(await bridge.selectManuscript?.()).toBeUndefined();
  expect(f.callTool).toHaveBeenCalledTimes(1);
});

it('hands only a private-access refusal to connected GitHub without publishing a stale intake error', async () => {
  const f = fixture(),
    bridge = createHostReviewBridge(f.host),
    seen: ReviewToolResult[] = [];
  bridge.subscribe((value) => seen.push(value));
  f.callTool.mockResolvedValue({
    isError: true,
    content: [
      {
        type: 'text',
        text: JSON.stringify({
          status: 'error',
          code: 'GITHUB_ACCESS_REQUIRED',
        }),
      },
    ],
  });
  const result = await bridge.importRepository?.(
    'https://github.com/example/private',
  );
  expect(result?.isError).not.toBe(true);
  expect(result?.structuredContent).toMatchObject({
    status: 'ok',
    result: { status: 'handoff_requested' },
  });
  expect(seen.every((value) => !value.isError)).toBe(true);
  expect(f.host.updateContext).toHaveBeenCalledWith({
    raiRepository: { url: 'https://github.com/example/private' },
  });
  expect(f.host.sendMessage).toHaveBeenCalledWith(
    expect.stringContaining('already-connected GitHub access'),
  );
  vi.mocked(f.host.sendMessage!).mockClear();
  f.callTool.mockResolvedValue({
    isError: true,
    content: [
      {
        type: 'text',
        text: JSON.stringify({ status: 'error', code: 'GITHUB_UNAVAILABLE' }),
      },
    ],
  });
  expect(
    (await bridge.importRepository?.('https://github.com/example/private'))
      ?.isError,
  ).toBe(true);
  expect(f.host.sendMessage).not.toHaveBeenCalled();
  const { sendMessage, ...withoutMessaging } = f.host;
  expect(sendMessage).toBeDefined();
  const noFallback = createHostReviewBridge(withoutMessaging);
  f.callTool.mockResolvedValue({
    isError: true,
    content: [
      {
        type: 'text',
        text: JSON.stringify({
          status: 'error',
          code: 'GITHUB_ACCESS_REQUIRED',
        }),
      },
    ],
  });
  expect(
    (await noFallback.importRepository?.('https://github.com/example/private'))
      ?.isError,
  ).toBe(true);
});
