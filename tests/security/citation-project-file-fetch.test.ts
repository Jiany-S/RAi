import { expect, it, vi } from 'vitest';
import {
  createSelectedFileFetcher,
  FileFetchError,
  fileFetchDiagnostic,
  isPublicFileAddress,
} from '../../src/citation-projects/file-fetch.js';
import type { FileDownloadResponse } from '../../src/citation-projects/file-fetch.js';

const allowed = 'files.example.test';
const selected =
  'https://' + allowed + '/selected.pdf?temporary-secret=DO_NOT_LOG';
const publicAddress = { address: '8.8.8.8', family: 4 as const };
const response = (
  chunks: Uint8Array[] = [Buffer.from('%PDF-fixture')],
  status = 200,
): FileDownloadResponse => ({
  status,
  body: (async function* () {
    yield* chunks;
  })(),
  close: vi.fn(),
});

it('reports only a validated denied hostname without retaining the signed URL or starting network work', async () => {
  const resolve = vi.fn(async () => [publicAddress]),
    transport = vi.fn(async () => response());
  const fetchFile = createSelectedFileFetcher({
    allowedHosts: [allowed],
    resolve,
    transport,
  });
  const denied =
    'https://alternate.example.test/private-file-id/secret-name.pdf?token=PRIVATE_TOKEN';
  const error = await fetchFile(denied, new AbortController().signal).catch(
    (value: unknown) => value,
  );
  expect(error).toBeInstanceOf(FileFetchError);
  expect(fileFetchDiagnostic(error)).toEqual({
    hostname: 'alternate.example.test',
  });
  const exposed = JSON.stringify({
    error,
    diagnostic: fileFetchDiagnostic(error),
    message: String(error),
  });
  for (const secret of [
    denied,
    'private-file-id',
    'secret-name.pdf',
    'PRIVATE_TOKEN',
  ])
    expect(exposed).not.toContain(secret);
  expect(resolve).not.toHaveBeenCalled();
  expect(transport).not.toHaveBeenCalled();
});

it('does not attach host diagnostics to malformed URLs or trust arbitrary diagnostic context', async () => {
  for (const hostname of [
    'https://alternate.example.test/private?token=SECRET',
    'alternate.example.test/private',
    'alternate.example.test?token=SECRET',
    '127.0.0.1',
    'a'.repeat(254) + '.example',
  ]) {
    const error = new FileFetchError('FILE_HOST_DENIED', { hostname });
    expect(fileFetchDiagnostic(error)).toBeUndefined();
    expect(JSON.stringify(error)).not.toContain(hostname);
  }
  expect(
    fileFetchDiagnostic(
      new FileFetchError('FILE_URL_INVALID', { hostname: allowed }),
    ),
  ).toBeUndefined();
  const fetchFile = createSelectedFileFetcher({ allowedHosts: [] });
  for (const url of [
    'http://alternate.example.test/private?token=SECRET',
    'https://user:SECRET@alternate.example.test/private',
    'https://alternate%2eexample.test/private',
    'https://127.0.0.1/private',
  ]) {
    const error = await fetchFile(url, new AbortController().signal).catch(
      (value: unknown) => value,
    );
    expect(error).toMatchObject({ code: 'FILE_URL_INVALID' });
    expect(fileFetchDiagnostic(error)).toBeUndefined();
    expect(JSON.stringify(error)).not.toContain('SECRET');
  }
});

it('pins an allowlisted HTTPS host to a verified public DNS answer without accepting request headers', async () => {
  const result = response(),
    transport = vi.fn<
      NonNullable<Parameters<typeof createSelectedFileFetcher>[0]['transport']>
    >(async () => result),
    resolve = vi.fn(async () => [publicAddress]);
  const fetchFile = createSelectedFileFetcher({
    allowedHosts: [allowed],
    resolve,
    transport,
  });
  expect(await fetchFile(selected, new AbortController().signal)).toEqual(
    Buffer.from('%PDF-fixture'),
  );
  expect(resolve).toHaveBeenCalledWith(allowed);
  expect(transport.mock.calls[0]?.[0]).toMatchObject({
    address: publicAddress,
  });
  expect(Object.keys(transport.mock.calls[0]![0]!)).toEqual([
    'url',
    'address',
    'signal',
  ]);
  expect(result.close).toHaveBeenCalledOnce();
});

it('accepts zero-byte manifest files only through the trusted allowEmpty constructor option', async () => {
  for (const allowEmpty of [false, true]) {
    const result = { ...response([]), contentLength: '0' };
    const fetchFile = createSelectedFileFetcher({
      allowedHosts: [allowed],
      allowEmpty,
      resolve: async () => [publicAddress],
      transport: async () => result,
    });
    if (allowEmpty)
      expect(await fetchFile(selected, new AbortController().signal)).toEqual(
        Buffer.alloc(0),
      );
    else
      await expect(
        fetchFile(selected, new AbortController().signal),
      ).rejects.toMatchObject({ code: 'FILE_DOWNLOAD_FAILED' });
    expect(result.close).toHaveBeenCalledOnce();
  }
});

it.each([
  'http://files.example.test/x',
  'https://files.example.test.evil.test/x',
  'https://user:password@files.example.test/x',
  'https://files.example.test@evil.test/x',
  'https://files%2eexample.test/x',
  'https://ＦＩＬＥＳ.example.test/x',
  'https://files.example.test./x',
  'https://files.example.test:444/x',
  'https://127.0.0.1/x',
  'https://0x7f000001/x',
  'https://[::1]/x',
  'https://files.example.test\\@evil.test/x',
  'https://files.example.test/x#fragment',
  ' https://files.example.test/x',
  'https://files.example.test\n/x',
])('rejects unsafe or unconfigured URL %s before DNS/network', async (url) => {
  const resolve = vi.fn(async () => [publicAddress]),
    transport = vi.fn(async () => response());
  const fetchFile = createSelectedFileFetcher({
    allowedHosts: [allowed],
    resolve,
    transport,
  });
  await expect(
    fetchFile(url, new AbortController().signal),
  ).rejects.toMatchObject({
    code: expect.stringMatching(/^FILE_(?:URL_INVALID|HOST_DENIED)$/),
  });
  expect(resolve).not.toHaveBeenCalled();
  expect(transport).not.toHaveBeenCalled();
});

it.each([
  '127.0.0.1',
  '10.0.0.2',
  '172.16.0.1',
  '192.168.1.1',
  '169.254.169.254',
  '100.64.1.1',
  '0.0.0.0',
  '224.0.0.1',
  '198.51.100.1',
  '::1',
  '::ffff:127.0.0.1',
  'fc00::1',
  'fe80::1',
  '2001:db8::1',
  '2002:7f00:1::1',
])(
  'rejects private/reserved DNS answer %s even for an allowlisted host',
  async (address) => {
    const family = address.includes(':') ? (6 as const) : (4 as const),
      transport = vi.fn(async () => response());
    const fetchFile = createSelectedFileFetcher({
      allowedHosts: [allowed],
      resolve: async () => [publicAddress, { address, family }],
      transport,
    });
    await expect(
      fetchFile(selected, new AbortController().signal),
    ).rejects.toMatchObject({ code: 'FILE_HOST_NOT_PUBLIC' });
    expect(transport).not.toHaveBeenCalled();
  },
);

it('does not follow redirects or expose a selected URL in errors', async () => {
  const result = response([], 302),
    transport = vi.fn(async () => result);
  const fetchFile = createSelectedFileFetcher({
    allowedHosts: [allowed],
    resolve: async () => [publicAddress],
    transport,
  });
  await expect(
    fetchFile(selected, new AbortController().signal),
  ).rejects.toMatchObject({ message: 'FILE_DOWNLOAD_FAILED' });
  expect(transport).toHaveBeenCalledOnce();
  expect(result.close).toHaveBeenCalledOnce();
});

it('bounds streamed bytes, declared length and truncated responses', async () => {
  for (const result of [
    response([Buffer.alloc(5), Buffer.alloc(5)]),
    { ...response(), contentLength: '50' },
    { ...response([Buffer.alloc(4)]), contentLength: '5' },
  ]) {
    const fetchFile = createSelectedFileFetcher({
      allowedHosts: [allowed],
      maxBytes: 8,
      resolve: async () => [publicAddress],
      transport: async () => result,
    });
    await expect(
      fetchFile(selected, new AbortController().signal),
    ).rejects.toMatchObject({
      code: expect.stringMatching(/^FILE_(?:TOO_LARGE|DOWNLOAD_FAILED)$/),
    });
    expect(result.close).toHaveBeenCalledOnce();
  }
});

it('honors a smaller combined-handoff byte budget without allowing it to raise the configured limit', async () => {
  const result = response([Buffer.alloc(4), Buffer.alloc(4)]),
    resolve = vi.fn(async () => [publicAddress]);
  const fetchFile = createSelectedFileFetcher({
    allowedHosts: [allowed],
    maxBytes: 10,
    resolve,
    transport: async () => result,
  });
  await expect(
    fetchFile(selected, new AbortController().signal, { maxBytes: 6 }),
  ).rejects.toMatchObject({ code: 'FILE_TOO_LARGE' });
  expect(result.close).toHaveBeenCalledOnce();
  const calls = resolve.mock.calls.length;
  for (const maxBytes of [0, -1, 11, Number.POSITIVE_INFINITY])
    await expect(
      fetchFile(selected, new AbortController().signal, { maxBytes }),
    ).rejects.toMatchObject({ code: 'FILE_TOO_LARGE' });
  expect(resolve.mock.calls).toHaveLength(calls);
});

it('permits an empty source member at zero remaining bytes only through trusted per-call policy and still refuses any streamed byte', async () => {
  for (const body of [[], [Buffer.from('x')]]) {
    const result = response(body),
      fetchFile = createSelectedFileFetcher({
        allowedHosts: [allowed],
        resolve: async () => [publicAddress],
        transport: async () => result,
      });
    const pending = fetchFile(selected, new AbortController().signal, {
      maxBytes: 0,
      allowEmpty: true,
    });
    if (body.length)
      await expect(pending).rejects.toMatchObject({ code: 'FILE_TOO_LARGE' });
    else expect(await pending).toEqual(Buffer.alloc(0));
    expect(result.close).toHaveBeenCalledOnce();
  }
});

it('bounds a stalled body and consumes caller cancellation with static errors', async () => {
  const result: FileDownloadResponse = {
    status: 200,
    body: {
      [Symbol.asyncIterator]: () => ({ next: () => new Promise(() => {}) }),
    },
    close: vi.fn(),
  };
  const fetchFile = createSelectedFileFetcher({
    allowedHosts: [allowed],
    timeoutMs: 20,
    resolve: async () => [publicAddress],
    transport: async () => result,
  });
  await expect(
    fetchFile(selected, new AbortController().signal),
  ).rejects.toMatchObject({ code: 'FILE_TIMEOUT' });
  expect(result.close).toHaveBeenCalledOnce();
  await expect(fetchFile(selected, AbortSignal.abort())).rejects.toMatchObject({
    code: 'FILE_CANCELLED',
  });
});

it('sanitizes transport and cleanup exceptions and disables downloading with an empty allowlist', async () => {
  const fetchFile = createSelectedFileFetcher({
    allowedHosts: [allowed],
    resolve: async () => [publicAddress],
    transport: async () => {
      throw new Error(selected);
    },
  });
  await expect(
    fetchFile(selected, new AbortController().signal),
  ).rejects.toMatchObject({ message: 'FILE_DOWNLOAD_FAILED' });
  const result = response();
  result.close = () => {
    throw new Error(selected);
  };
  expect(
    await createSelectedFileFetcher({
      allowedHosts: [allowed],
      resolve: async () => [publicAddress],
      transport: async () => result,
    })(selected, new AbortController().signal),
  ).toEqual(Buffer.from('%PDF-fixture'));
  await expect(
    createSelectedFileFetcher({ allowedHosts: [] })(
      selected,
      new AbortController().signal,
    ),
  ).rejects.toMatchObject({ code: 'FILE_HOST_DENIED' });
  expect(isPublicFileAddress('2606:4700:4700::1111')).toBe(true);
});
