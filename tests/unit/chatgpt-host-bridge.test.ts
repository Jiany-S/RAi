import { expect, it, vi } from 'vitest';
import { createHostReviewBridge } from '../../src/chatgpt-review/host-bridge.js';
import { openReviewArtifactLink } from '../../src/chatgpt-review/artifact-links.js';
import type { ReviewHost } from '../../src/chatgpt-review/host-bridge.js';
import type { ReviewToolResult } from '../../src/chatgpt-review/client.js';
import type { ReviewEnvironment } from '../../src/chatgpt-review/client.js';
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
const downloadReceipt = (letter = 'a'): ReviewToolResult => ({
  _meta: {
    download: {
      filename: 'review.html',
      mimeType: 'text/html',
      url: 'https://rai.example/chatgpt/download/' + letter.repeat(43),
    },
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
  ).rejects.toThrow('DOWNLOAD_NATIVE_REJECTED');
  expect(f.host.openLink).not.toHaveBeenCalled();
});

it('uses the trusted ChatGPT direct preference on the first click even when native download is advertised', async () => {
  const f = fixture(true);
  f.host.supportsLinks = () => true;
  f.host.preferredDownloadDelivery = () => 'direct';
  const openExternal = vi.fn(async () => undefined);
  const openStandardLink = vi.fn(async () => ({}));
  f.host.openLink = vi.fn((url) =>
    openReviewArtifactLink(url, { openExternal, openStandardLink }),
  );
  const bridge = createHostReviewBridge(f.host);
  f.emit(hydrated());
  f.callTool.mockResolvedValueOnce(downloadReceipt());
  const result = await bridge.callAction({
    action: 'export',
    handle,
    kind: 'review-report',
  });
  expect(result._meta?.downloadDelivery).toBe('direct');
  expect(f.callTool).toHaveBeenCalledExactlyOnceWith('rai_review_download', {
    handle,
    kind: 'review-report',
    uiCapability: 'private-capability-1',
  });
  expect(openExternal).toHaveBeenCalledExactlyOnceWith({
    href: 'https://rai.example/chatgpt/download/' + 'a'.repeat(43),
    redirectUrl: false,
  });
  expect(f.host.download).not.toHaveBeenCalled();
  expect(openStandardLink).not.toHaveBeenCalled();
  expect(bridge.getDiagnostic?.()).toMatchObject({
    stage: 'direct-download',
    outcome: 'complete',
    nativeAdvertised: true,
  });
  expect(JSON.stringify(bridge.getDiagnostic?.())).not.toMatch(
    /https|capability|ticket/,
  );
});

it.each(['error', 'isError'] as const)(
  'does not attempt native delivery after a preferred direct %s and obtains a fresh receipt only on an explicit retry',
  async (failure) => {
    const f = fixture(true);
    f.host.preferredDownloadDelivery = () => 'direct';
    const bridge = createHostReviewBridge(f.host);
    f.emit(hydrated());
    f.callTool
      .mockResolvedValueOnce(downloadReceipt('a'))
      .mockResolvedValueOnce(downloadReceipt('b'));
    if (failure === 'error')
      vi.mocked(f.host.openLink!).mockRejectedValueOnce(
        Error('private-provider-message https://secret.example/ticket'),
      );
    else vi.mocked(f.host.openLink!).mockResolvedValueOnce({ isError: true });
    await expect(
      bridge.callAction({ action: 'export', handle, kind: 'review-report' }),
    ).rejects.toThrow(
      failure === 'error'
        ? 'DOWNLOAD_DIRECT_FAILED'
        : 'DOWNLOAD_DIRECT_REJECTED',
    );
    expect(f.callTool).toHaveBeenCalledOnce();
    expect(f.host.openLink).toHaveBeenCalledExactlyOnceWith(
      'https://rai.example/chatgpt/download/' + 'a'.repeat(43),
    );
    expect(f.host.download).not.toHaveBeenCalled();
    expect(JSON.stringify(bridge.getDiagnostic?.())).not.toMatch(
      /https|secret|ticket|capability/,
    );
    // A second user action re-enters the receipt operation; the first URL is not reused.
    const retried = await bridge.callAction({
      action: 'export',
      handle,
      kind: 'review-report',
    });
    expect(retried._meta?.downloadDelivery).toBe('direct');
    expect(f.callTool).toHaveBeenCalledTimes(2);
    expect(f.host.openLink).toHaveBeenNthCalledWith(
      2,
      'https://rai.example/chatgpt/download/' + 'b'.repeat(43),
    );
    expect(f.host.download).not.toHaveBeenCalled();
  },
);

it('keeps generic hosts native-first after failure and ignores a preference supplied in tool metadata', async () => {
  const f = fixture(true),
    bridge = createHostReviewBridge(f.host);
  f.emit(hydrated());
  const toolPreference = downloadReceipt('b');
  toolPreference._meta!.preferredDownloadDelivery = 'direct';
  f.callTool
    .mockResolvedValueOnce(downloadReceipt('a'))
    .mockResolvedValueOnce(toolPreference);
  vi.mocked(f.host.download!).mockResolvedValueOnce({ isError: true });
  await expect(
    bridge.callAction({ action: 'export', handle, kind: 'review-report' }),
  ).rejects.toThrow('DOWNLOAD_NATIVE_REJECTED');
  const retried = await bridge.callAction({
    action: 'export',
    handle,
    kind: 'review-report',
  });
  expect(retried._meta?.downloadDelivery).toBe('native');
  expect(f.host.download).toHaveBeenCalledTimes(2);
  expect(f.host.openLink).not.toHaveBeenCalled();
});

it('does not use a direct preference when ordinary link delivery is unavailable', async () => {
  const f = fixture(true);
  f.host.preferredDownloadDelivery = () => 'direct';
  f.host.supportsLinks = () => false;
  const bridge = createHostReviewBridge(f.host);
  f.emit(hydrated());
  f.callTool.mockResolvedValueOnce(downloadReceipt());
  expect(
    (
      await bridge.callAction({
        action: 'export',
        handle,
        kind: 'review-report',
      })
    )._meta?.downloadDelivery,
  ).toBe('native');
  expect(f.host.download).toHaveBeenCalledOnce();
  expect(f.host.openLink).not.toHaveBeenCalled();
});

it('rejects a malformed receipt before either advertised delivery method under the direct preference', async () => {
  const f = fixture(true);
  f.host.preferredDownloadDelivery = () => 'direct';
  const bridge = createHostReviewBridge(f.host);
  f.emit(hydrated());
  const malformed = downloadReceipt();
  (malformed._meta!.download as { url: string }).url +=
    '?return=private-secret';
  f.callTool.mockResolvedValueOnce(malformed);
  await expect(
    bridge.callAction({ action: 'export', handle, kind: 'review-report' }),
  ).rejects.toThrow('DOWNLOAD_RECEIPT_INVALID');
  expect(f.host.openLink).not.toHaveBeenCalled();
  expect(f.host.download).not.toHaveBeenCalled();
  expect(JSON.stringify(bridge.getDiagnostic?.())).not.toContain(
    'private-secret',
  );
});

it('rejects an old review download after another review opens while its receipt is pending', async () => {
  const f = fixture(true);
  f.host.preferredDownloadDelivery = () => 'direct';
  const bridge = createHostReviewBridge(f.host);
  f.emit(hydrated());
  let finish!: (result: ReviewToolResult) => void;
  f.callTool.mockImplementationOnce(
    () =>
      new Promise((resolve) => {
        finish = resolve;
      }),
  );
  const pending = bridge.callAction({
    action: 'export',
    handle,
    kind: 'review-report',
  });
  const other = panel();
  other.ref.handle = 'c'.repeat(48);
  f.emit({ _meta: { panel: other, uiCapability: 'other-private-capability' } });
  finish(downloadReceipt());
  await expect(pending).rejects.toThrow('REVIEW_VERSION_CONFLICT');
  expect(f.host.openLink).not.toHaveBeenCalled();
  expect(f.host.download).not.toHaveBeenCalled();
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

it('publishes host presentation context after connection and merges live changes without model-context writes', async () => {
  const f = fixture();
  let value: ReviewEnvironment | undefined;
  let notify: ((next: ReviewEnvironment) => void) | undefined;
  f.host.getEnvironment = () => value;
  f.host.subscribeEnvironment = (listener) => {
    notify = listener;
  };
  f.host.connect = async () => {
    value = {
      theme: 'light',
      styles: { variables: { '--font-sans': 'system-ui' } },
    };
  };
  const bridge = createHostReviewBridge(f.host);
  const seen: ReviewEnvironment[] = [];
  const stop = bridge.subscribeEnvironment?.((next) => seen.push(next));
  await bridge.connect?.();
  expect(bridge.getEnvironment?.()?.theme).toBe('light');
  notify?.({
    theme: 'dark',
    styles: { variables: { '--color-background-primary': '#212121' } },
  });
  expect(bridge.getEnvironment?.()).toMatchObject({
    theme: 'dark',
    styles: {
      variables: {
        '--font-sans': 'system-ui',
        '--color-background-primary': '#212121',
      },
    },
  });
  expect(seen).toHaveLength(2);
  expect(f.host.updateContext).not.toHaveBeenCalled();
  stop?.();
  notify?.({ theme: 'light' });
  expect(seen).toHaveLength(2);
});

it('does not publish an old operation over a newly opened review or replay an older version to new subscribers', async () => {
  const f = fixture();
  const bridge = createHostReviewBridge(f.host);
  f.emit(hydrated(3));
  f.emit(hydrated(1));
  const seen: ReviewToolResult[] = [];
  bridge.subscribe((value) => seen.push(value));
  expect((seen[0]?._meta?.panel as ReviewPanel).ref.version).toBe(3);
  let finish!: (value: ReviewToolResult) => void;
  f.callTool.mockImplementationOnce(
    () =>
      new Promise((resolve) => {
        finish = resolve;
      }),
  );
  const old = bridge.callAction({ action: 'refresh', handle });
  const other = panel(1);
  other.ref.handle = 'c'.repeat(48);
  f.emit({ _meta: { panel: other, uiCapability: 'other-private-capability' } });
  finish(hydrated(4));
  await old;
  expect((seen.at(-1)?._meta?.panel as ReviewPanel).ref.handle).toBe(
    other.ref.handle,
  );
  await bridge.sendMessage?.('Continue the review shown here.');
  expect(f.host.updateContext).toHaveBeenLastCalledWith({
    raiReview: other.ref,
  });
});

it('imports a TeX file set, refreshes temporary URLs on retry, and never uploads the same File objects twice', async () => {
  const f = fixture();
  f.callTool.mockResolvedValueOnce({
    isError: true,
    structuredContent: { code: 'FILE_HOST_DENIED' },
  });
  f.callTool.mockResolvedValueOnce({
    structuredContent: {
      status: 'ok',
      result: {
        project: { id: 'project' },
        snapshot: { id: 'snapshot' },
        receipt: { id: 'receipt' },
      },
    },
  });
  let sequence = 0;
  const upload = vi.fn(async (file: File) => ({ fileId: 'file-' + file.name }));
  const getUrl = vi.fn(async () => ({
    downloadUrl: 'https://files.example/temporary-' + ++sequence,
  }));
  const bridge = createHostReviewBridge(f.host, {
    uploadFile: upload,
    getFileDownloadUrl: getUrl,
  });
  const tex = new File(['unchanged TeX'], 'main.tex', { type: 'text/plain' });
  const bib = new File(['unchanged BibTeX'], 'references.bib', {
    type: 'text/plain',
  });
  expect((await bridge.uploadManuscriptFiles?.([tex, bib]))?.isError).toBe(
    true,
  );
  expect(bridge.getPendingIntake?.()).toEqual({
    filenames: ['main.tex', 'references.bib'],
  });
  expect(f.host.sendMessage).not.toHaveBeenCalled();
  await bridge.uploadManuscriptFiles?.([tex, bib]);
  expect(upload).toHaveBeenCalledTimes(2);
  expect(getUrl).toHaveBeenCalledTimes(4);
  expect(f.callTool).toHaveBeenNthCalledWith(
    1,
    'rai_review_import_files',
    expect.objectContaining({
      files: expect.arrayContaining([
        expect.objectContaining({
          file_name: 'main.tex',
          download_url: 'https://files.example/temporary-1',
        }),
      ]),
    }),
  );
  expect(f.callTool).toHaveBeenNthCalledWith(
    2,
    'rai_review_import_files',
    expect.objectContaining({
      files: expect.arrayContaining([
        expect.objectContaining({
          file_name: 'main.tex',
          download_url: 'https://files.example/temporary-3',
        }),
      ]),
    }),
  );
  expect(bridge.getPendingIntake?.()).toBeUndefined();
  expect(
    JSON.stringify(vi.mocked(f.host.updateContext!).mock.calls),
  ).not.toMatch(/temporary-|file-main|file-references/);
});

it('retains selected library files for retry and requests missing originals instead of unconditional review', async () => {
  const f = fixture();
  const selection = vi.fn(async () => [
    { fileId: 'private-file', fileName: 'main.tex', mimeType: 'text/plain' },
  ]);
  f.callTool.mockResolvedValue({
    structuredContent: {
      status: 'ok',
      result: {
        project: { id: 'project' },
        snapshot: { id: 'snapshot' },
        receipt: { id: 'receipt' },
        preparation: {
          state: 'needs-input',
          issues: [
            {
              code: 'MISSING_ROOT',
              message: 'Select the original root manuscript.',
            },
          ],
        },
      },
    },
  });
  const bridge = createHostReviewBridge(f.host, {
    selectFiles: selection,
    getFileDownloadUrl: async () => ({
      downloadUrl: 'https://files.example/private-url',
    }),
  });
  await bridge.selectManuscript?.();
  expect(f.callTool).toHaveBeenLastCalledWith(
    'rai_review_import_files',
    expect.any(Object),
  );
  expect(f.host.sendMessage).toHaveBeenLastCalledWith(
    'Help me complete this manuscript upload with the missing source files or original project ZIP.',
  );
  expect(bridge.getPendingIntake?.()).toEqual({ filenames: ['main.tex'] });
  await bridge.retryIntake?.();
  expect(selection).toHaveBeenCalledOnce();
  expect(f.callTool).toHaveBeenCalledTimes(2);
  expect(JSON.stringify(vi.mocked(f.host.sendMessage!).mock.calls)).not.toMatch(
    /private-file|private-url/,
  );
});

it('uses the equivalent legacy tool bridge only for method-not-found and keeps safe transport diagnostics', async () => {
  const f = fixture();
  f.callTool.mockRejectedValueOnce(
    Object.assign(new Error('private URL https://secret.example/ticket'), {
      code: -32601,
    }),
  );
  const legacy = vi.fn(async () => hydrated(2));
  f.host.callToolLegacy = legacy;
  const bridge = createHostReviewBridge(f.host);
  f.emit(hydrated());
  await bridge.callAction({ action: 'refresh', handle });
  expect(legacy).toHaveBeenCalledWith('rai_review_panel_read', {
    handle,
    uiCapability: 'private-capability-1',
  });
  expect(bridge.getDiagnostic?.()).toMatchObject({
    operation: 'refresh',
    stage: 'server',
    outcome: 'complete',
    transport: 'legacy',
    rpcCode: -32601,
  });
  expect(JSON.stringify(bridge.getDiagnostic?.())).not.toMatch(
    /secret|ticket|capability|https/,
  );
  f.callTool.mockRejectedValueOnce(
    Object.assign(new Error('private provider data'), { code: -32602 }),
  );
  await expect(
    bridge.callAction({ action: 'refresh', handle }),
  ).rejects.toThrow('UI_TOOL_CALL_FAILED');
  expect(legacy).toHaveBeenCalledOnce();
  expect(bridge.getDiagnostic?.()).toMatchObject({
    stage: 'host-tool',
    outcome: 'error',
    transport: 'mcp',
    rpcCode: -32602,
  });
});

it('preserves an expired server capability error without retrying through another tool transport', async () => {
  const f = fixture();
  f.host.callToolLegacy = vi.fn(async () => hydrated());
  f.callTool.mockResolvedValueOnce({
    isError: true,
    structuredContent: { code: 'UI_CAPABILITY_EXPIRED' },
  });
  const bridge = createHostReviewBridge(f.host);
  f.emit(hydrated());
  expect((await bridge.callAction({ action: 'refresh', handle })).isError).toBe(
    true,
  );
  expect(f.host.callToolLegacy).not.toHaveBeenCalled();
  expect(bridge.getDiagnostic?.()).toMatchObject({
    stage: 'server',
    serverCode: 'UI_CAPABILITY_EXPIRED',
  });
  f.callTool.mockResolvedValueOnce(hydrated(3));
  await bridge.reopenReview?.(handle);
  expect(f.callTool).toHaveBeenLastCalledWith('rai_review_panel', { handle });
});

it('reports native delivery failure and uses a fresh ticket only after explicit direct recovery', async () => {
  const f = fixture(true);
  const bridge = createHostReviewBridge(f.host);
  f.emit(hydrated());
  const ticket = (letter: string) => ({
    _meta: {
      ...hydrated()._meta,
      download: {
        filename: 'review.html',
        mimeType: 'text/html',
        url: 'https://rai.example/chatgpt/download/' + letter.repeat(43),
      },
    },
  });
  f.callTool
    .mockResolvedValueOnce(ticket('a'))
    .mockResolvedValueOnce(ticket('b'));
  vi.mocked(f.host.download!).mockRejectedValueOnce(
    Object.assign(new Error('private ticket https://secret.example/private'), {
      code: -32601,
    }),
  );
  await expect(
    bridge.callAction({ action: 'export', handle, kind: 'review-report' }),
  ).rejects.toThrow('DOWNLOAD_NATIVE_FAILED');
  expect(f.host.openLink).not.toHaveBeenCalled();
  expect(bridge.getDiagnostic?.()).toMatchObject({
    stage: 'native-download',
    outcome: 'error',
    rpcCode: -32601,
    canTryDirect: true,
  });
  expect(JSON.stringify(bridge.getDiagnostic?.())).not.toMatch(
    /secret|ticket|capability|https/,
  );
  await bridge.callAction({
    action: 'export',
    handle,
    kind: 'review-report',
    delivery: 'direct',
  });
  expect(f.callTool).toHaveBeenCalledTimes(2);
  expect(f.host.download).toHaveBeenCalledOnce();
  expect(f.host.openLink).toHaveBeenCalledWith(
    'https://rai.example/chatgpt/download/' + 'b'.repeat(43),
  );
  expect(bridge.getDiagnostic?.()).toMatchObject({
    stage: 'direct-download',
    outcome: 'complete',
  });
});

it('distinguishes an invalid receipt and a direct refusal without exposing or delivering the rejected URL', async () => {
  const f = fixture(false);
  const bridge = createHostReviewBridge(f.host);
  f.emit(hydrated());
  f.callTool.mockResolvedValueOnce({
    _meta: {
      download: {
        filename: 'review.html',
        mimeType: 'text/html',
        url: 'https://untrusted.example/private?token=secret',
      },
    },
  });
  await expect(
    bridge.callAction({ action: 'export', handle, kind: 'review-report' }),
  ).rejects.toThrow('DOWNLOAD_RECEIPT_INVALID');
  expect(f.host.openLink).not.toHaveBeenCalled();
  expect(bridge.getDiagnostic?.()).toMatchObject({
    stage: 'download-receipt',
    canTryDirect: false,
  });
  f.callTool.mockResolvedValueOnce({
    _meta: {
      download: {
        filename: 'review.html',
        mimeType: 'text/html',
        url: 'https://rai.example/chatgpt/download/' + 'a'.repeat(43),
      },
    },
  });
  vi.mocked(f.host.openLink!).mockResolvedValueOnce({ isError: true });
  await expect(
    bridge.callAction({ action: 'export', handle, kind: 'review-report' }),
  ).rejects.toThrow('DOWNLOAD_DIRECT_REJECTED');
  expect(bridge.getDiagnostic?.()).toMatchObject({
    stage: 'direct-download',
    outcome: 'rejected',
  });
  expect(JSON.stringify(bridge.getDiagnostic?.())).not.toMatch(
    /secret|token|https/,
  );
});

it('publishes a pending native delivery stage while the host has not responded', async () => {
  const f = fixture(true),
    bridge = createHostReviewBridge(f.host);
  f.emit(hydrated());
  const seen: string[] = [];
  const stop = bridge.subscribeDiagnostic?.((value) =>
    seen.push(value.stage + ':' + value.outcome),
  );
  let finish!: (value: { isError?: boolean | undefined }) => void;
  vi.mocked(f.host.download!).mockImplementationOnce(
    () =>
      new Promise((resolve) => {
        finish = resolve;
      }),
  );
  f.callTool.mockResolvedValueOnce({
    _meta: {
      download: {
        filename: 'review.html',
        mimeType: 'text/html',
        url: 'https://rai.example/chatgpt/download/' + 'a'.repeat(43),
      },
    },
  });
  const pending = bridge.callAction({
    action: 'export',
    handle,
    kind: 'review-report',
  });
  await vi.waitFor(() => expect(seen).toContain('native-download:pending'));
  expect(bridge.getDiagnostic?.()).toMatchObject({
    stage: 'native-download',
    outcome: 'pending',
  });
  finish({});
  await pending;
  expect(seen.at(-1)).toBe('native-download:complete');
  stop?.();
});

it.each([
  [
    { download_url: 'https://files.example/not-the-documented-key' },
    'FILE_DOWNLOAD_URL_MISSING',
  ],
  [
    { downloadUrl: 'http://files.example/not-secure' },
    'FILE_DOWNLOAD_URL_INVALID',
  ],
  [{ downloadUrl: 'not-a-url' }, 'FILE_DOWNLOAD_URL_INVALID'],
] as const)(
  'rejects an unusable native helper result before any server call (%s)',
  async (response, code) => {
    const f = fixture();
    const bridge = createHostReviewBridge(f.host, {
      selectFiles: async () => [
        { fileId: 'private-host-file', fileName: 'ordinary.pdf' },
      ],
      getFileDownloadUrl: async () =>
        response as unknown as { downloadUrl: string },
    });
    await expect(bridge.selectManuscript?.()).rejects.toThrow(code);
    expect(f.callTool).not.toHaveBeenCalled();
    expect(bridge.getDiagnostic?.()).toMatchObject({
      operation: 'intake',
      stage: 'file-helper',
      clientCode: code,
      outcome: 'error',
    });
    expect(bridge.getPendingIntake?.()).toEqual({
      filenames: ['ordinary.pdf'],
    });
    expect(JSON.stringify(bridge.getDiagnostic?.())).not.toMatch(
      /private-host-file|https?:|not-the-documented|not-secure/,
    );
  },
);

it('does not turn a bare upload identifier into a file parameter object', async () => {
  const f = fixture();
  const getUrl = vi.fn(async () => ({
    downloadUrl: 'https://files.example/file',
  }));
  const bridge = createHostReviewBridge(f.host, {
    uploadFile: async () => 'bare-id' as unknown as { fileId: string },
    getFileDownloadUrl: getUrl,
  });
  await expect(
    bridge.uploadManuscript?.(new File(['bytes'], 'ordinary.pdf')),
  ).rejects.toThrow('FILE_ID_MISSING');
  expect(f.callTool).not.toHaveBeenCalled();
  expect(getUrl).not.toHaveBeenCalled();
  expect(bridge.getDiagnostic?.()).toMatchObject({
    stage: 'file-helper',
    clientCode: 'FILE_ID_MISSING',
  });
});

it.each([true, false])(
  'keeps file preparation separate from the synchronous download click (native=%s)',
  async (native) => {
    const f = fixture(native);
    f.host.requiresDownloadGesture = true;
    let gesture = false;
    const delivered = vi.fn(() => {
      expect(gesture).toBe(true);
      return Promise.resolve({});
    });
    if (native) f.host.download = delivered;
    else f.host.openLink = delivered;
    const bridge = createHostReviewBridge(f.host);
    f.emit(hydrated());
    const receipt = downloadReceipt();
    (receipt._meta!.download as Record<string, unknown>).expiresAt = new Date(
      Date.now() + 90000,
    ).toISOString();
    f.callTool.mockResolvedValueOnce(receipt);
    const prepared = await bridge.callAction({
      action: 'export',
      handle,
      expectedVersion: 1,
      kind: 'review-report',
    });
    expect(prepared._meta?.downloadDelivery).toBe('prepared');
    expect(delivered).not.toHaveBeenCalled();
    expect(JSON.stringify(prepared)).not.toContain('/chatgpt/download/');
    gesture = true;
    const pending = bridge.deliverPreparedDownload!({
      handle,
      expectedVersion: 1,
      kind: 'review-report',
    });
    gesture = false;
    expect(delivered).toHaveBeenCalledOnce();
    await pending;
    expect(() =>
      bridge.deliverPreparedDownload!({
        handle,
        expectedVersion: 1,
        kind: 'review-report',
      }),
    ).toThrow('REVIEW_VERSION_CONFLICT');
  },
);
it.each(['version', 'handle', 'expiry', 'discard'] as const)(
  'refuses a prepared download after %s invalidation',
  async (mode) => {
    const f = fixture();
    f.host.requiresDownloadGesture = true;
    const bridge = createHostReviewBridge(f.host);
    f.emit(hydrated());
    const now = Date.now();
    const receipt = downloadReceipt();
    (receipt._meta!.download as Record<string, unknown>).expiresAt = new Date(
      now + 1000,
    ).toISOString();
    f.callTool.mockResolvedValueOnce(receipt);
    await bridge.callAction({
      action: 'export',
      handle,
      expectedVersion: 1,
      kind: 'review-report',
    });
    let clock: ReturnType<typeof vi.spyOn> | undefined;
    try {
      if (mode === 'version') f.emit(hydrated(2));
      if (mode === 'handle') {
        const other = hydrated();
        (other._meta!.panel as ReviewPanel).ref.handle = 'b'.repeat(48);
        f.emit(other);
      }
      if (mode === 'expiry')
        clock = vi.spyOn(Date, 'now').mockReturnValue(now + 2000);
      if (mode === 'discard') bridge.discardPreparedDownload!();
      expect(() =>
        bridge.deliverPreparedDownload!({
          handle,
          expectedVersion: 1,
          kind: 'review-report',
        }),
      ).toThrow(
        mode === 'expiry' ? 'DOWNLOAD_EXPIRED' : 'REVIEW_VERSION_CONFLICT',
      );
      expect(f.host.openLink).not.toHaveBeenCalled();
      expect(f.host.download).not.toHaveBeenCalled();
    } finally {
      clock?.mockRestore();
    }
  },
);
it('does not fall back after a prepared direct download is declined', async () => {
  const f = fixture(true);
  f.host.requiresDownloadGesture = true;
  f.host.preferredDownloadDelivery = () => 'direct';
  const bridge = createHostReviewBridge(f.host);
  f.emit(hydrated());
  const receipt = downloadReceipt();
  (receipt._meta!.download as Record<string, unknown>).expiresAt = new Date(
    Date.now() + 90000,
  ).toISOString();
  f.callTool.mockResolvedValueOnce(receipt);
  vi.mocked(f.host.openLink!).mockResolvedValueOnce({ isError: true });
  await bridge.callAction({
    action: 'export',
    handle,
    expectedVersion: 1,
    kind: 'review-report',
  });
  await expect(
    bridge.deliverPreparedDownload!({
      handle,
      expectedVersion: 1,
      kind: 'review-report',
    }),
  ).rejects.toThrow('DOWNLOAD_DIRECT_REJECTED');
  expect(f.host.download).not.toHaveBeenCalled();
  expect(f.callTool).toHaveBeenCalledOnce();
});
