import { expect, it, vi } from 'vitest';
import {
  createSelectedFileFetcher,
  fileFetchDiagnostic,
} from '../../src/citation-projects/file-fetch.js';
import type {
  FileDownloadResponse,
  PublicAddress,
} from '../../src/citation-projects/file-fetch.js';

const poland = 'oaisdmntprpolandcentral.blob.core.windows.net';
const denmark = 'oaisdmntprdenmarkeast.blob.core.windows.net';
const codexDenmark = 'sdmntprdenmarkeast.oaiusercontent.com';
const codexPoland = 'sdmntprpolandcentral.oaiusercontent.com';
const publicAddress = { address: '8.8.8.8', family: 4 as const };
const selected = (host: string) =>
  'https://' + host + '/private-name.zip?token=SYNTHETIC_DO_NOT_LOG';
const signal = () => new AbortController().signal;
const response = (
  bytes = Buffer.from('original-selected-bytes'),
  status = 200,
): FileDownloadResponse => ({
  status,
  body: (async function* () {
    yield bytes;
  })(),
  close: vi.fn(),
});

it.each([undefined, false])(
  'denies observed regional hosts before DNS unless the trusted policy is true (%s)',
  async (allowNativeRegionalHosts) => {
    const resolve = vi.fn(async () => [publicAddress]);
    const transport = vi.fn(async () => response());
    const fetchFile = createSelectedFileFetcher({
      allowedHosts: ['files.oaiusercontent.com'],
      ...(allowNativeRegionalHosts === undefined
        ? {}
        : { allowNativeRegionalHosts }),
      resolve,
      transport,
    });
    for (const host of [poland, denmark, codexDenmark, codexPoland]) {
      const error: unknown = await fetchFile(selected(host), signal()).catch(
        (value: unknown) => value,
      );
      expect(error).toMatchObject({ code: 'FILE_HOST_DENIED' });
      expect(fileFetchDiagnostic(error)).toEqual({ hostname: host });
      const exposed = JSON.stringify({ error, message: String(error) });
      expect(exposed).not.toContain('private-name');
      expect(exposed).not.toContain('SYNTHETIC_DO_NOT_LOG');
    }
    expect(resolve).not.toHaveBeenCalled();
    expect(transport).not.toHaveBeenCalled();
  },
);

it('still permits an exact configured regional host with the family disabled', async () => {
  const fetchFile = createSelectedFileFetcher({
    allowedHosts: [poland, codexDenmark, codexPoland],
    allowNativeRegionalHosts: false,
    resolve: async () => [publicAddress],
    transport: async () => response(),
  });
  expect(await fetchFile(selected(poland), signal())).toEqual(
    Buffer.from('original-selected-bytes'),
  );
  expect(await fetchFile(selected(codexDenmark), signal())).toEqual(
    Buffer.from('original-selected-bytes'),
  );
  expect(await fetchFile(selected(codexPoland), signal())).toEqual(
    Buffer.from('original-selected-bytes'),
  );
  await expect(fetchFile(selected(denmark), signal())).rejects.toMatchObject({
    code: 'FILE_HOST_DENIED',
  });
});

it.each([
  poland,
  denmark,
  codexDenmark,
  codexPoland,
  'oaisdmntpra.blob.core.windows.net',
  'oaisdmntpr' + 'a'.repeat(14) + '.blob.core.windows.net',
  'oaisdmntpreastus2.blob.core.windows.net',
])(
  'admits only the reviewed opted-in native delivery and pins public DNS for %s',
  async (host) => {
    const result = response();
    const resolve = vi.fn(async () => [publicAddress]);
    const transport = vi.fn<
      NonNullable<Parameters<typeof createSelectedFileFetcher>[0]['transport']>
    >(async () => result);
    const fetchFile = createSelectedFileFetcher({
      allowedHosts: [],
      allowNativeRegionalHosts: true,
      resolve,
      transport,
    });
    expect(await fetchFile(selected(host), signal())).toEqual(
      Buffer.from('original-selected-bytes'),
    );
    expect(resolve).toHaveBeenCalledWith(host);
    expect(transport).toHaveBeenCalledOnce();
    expect(transport.mock.calls[0]![0]).toMatchObject({
      address: publicAddress,
    });
    expect(transport.mock.calls[0]![0].url.hostname).toBe(host);
    expect(Object.keys(transport.mock.calls[0]![0])).toEqual([
      'url',
      'address',
      'signal',
    ]);
    expect(result.close).toHaveBeenCalledOnce();
  },
);

it.each([
  'files.oaiusercontent.com',
  'unrelated.blob.core.windows.net',
  'xoaisdmntprdenmarkeast.blob.core.windows.net',
  'oaisdmntpr.blob.core.windows.net',
  'oaisdmntpr' + 'a'.repeat(15) + '.blob.core.windows.net',
  'oaisdmntprdenmark-east.blob.core.windows.net',
  'oaisdmntprdenmarkeast.extra.blob.core.windows.net',
  'extra.oaisdmntprdenmarkeast.blob.core.windows.net',
  'oaisdmntprdenmarkeast.blob.core.windows.net.evil.test',
  'oaisdmntprdenmarkeast.blob.core.windows.com',
  'oaisdmntprdenmarkeast.blob.core.usgovcloudapi.net',
  'sdmntprpolandcentral2.oaiusercontent.com',
  'sdmntprdenmarkeast2.oaiusercontent.com',
  'sdmntpr.oaiusercontent.com',
  'extra.sdmntprdenmarkeast.oaiusercontent.com',
  'sdmntprdenmarkeast.oaiusercontent.com.evil.test',
  'sdmntprdenmarkeast.oaiusercontent.net',
  'sdmntprdenmarkeast-oaiusercontent.com',
  'oaisdmntprdenmarkeast.oaiusercontent.com',
  'extra.sdmntprpolandcentral.oaiusercontent.com',
  'sdmntprpolandcentral.oaiusercontent.com.evil.test',
  'sdmntprpolandcentral.oaiusercontent.net',
  'sdmntprpolandcentral-oaiusercontent.com',
  'oaisdmntprpolandcentral.oaiusercontent.com',
])(
  'does not broaden exact hosts, account length or suffix boundaries for %s',
  async (host) => {
    const resolve = vi.fn(async () => [publicAddress]);
    const transport = vi.fn(async () => response());
    const fetchFile = createSelectedFileFetcher({
      allowedHosts: [],
      allowNativeRegionalHosts: true,
      resolve,
      transport,
    });
    await expect(fetchFile(selected(host), signal())).rejects.toMatchObject({
      code: 'FILE_HOST_DENIED',
    });
    expect(resolve).not.toHaveBeenCalled();
    expect(transport).not.toHaveBeenCalled();
  },
);

it.each([
  'http://' + denmark + '/x',
  'https://user:secret@' + denmark + '/x',
  'https://' + denmark + '@evil.test/x',
  'https://' + denmark.replace('.', '%2e') + '/x',
  'https://ｏaisdmntprdenmarkeast.blob.core.windows.net/x',
  'https://' + denmark + './x',
  'https://' + denmark + ':444/x',
  'https://' + denmark + '/x#fragment',
  'https://' + denmark + '\\@evil.test/x',
  'https://127.0.0.1/x',
  'https://0x7f000001/x',
  'https://[::1]/x',
  'http://' + codexDenmark + '/x',
  'https://user:secret@' + codexDenmark + '/x',
  'https://' + codexDenmark + '@evil.test/x',
  'https://' + codexDenmark.replace('.', '%2e') + '/x',
  'https://ｓdmntprdenmarkeast.oaiusercontent.com/x',
  'https://' + codexDenmark + './x',
  'https://' + codexDenmark + ':444/x',
  'https://' + codexDenmark + '/x#fragment',
  'https://' + codexDenmark + '\\@evil.test/x',
  'http://' + codexPoland + '/x',
  'https://user:secret@' + codexPoland + '/x',
  'https://' + codexPoland + '@evil.test/x',
  'https://' + codexPoland.replace('.', '%2e') + '/x',
  'https://ｓdmntprpolandcentral.oaiusercontent.com/x',
  'https://' + codexPoland + './x',
  'https://' + codexPoland + ':444/x',
  'https://' + codexPoland + '/x#fragment',
  'https://' + codexPoland + '\\@evil.test/x',
])('preserves raw URL and IP refusal with regional policy: %s', async (url) => {
  const resolve = vi.fn(async () => [publicAddress]);
  const fetchFile = createSelectedFileFetcher({
    allowedHosts: [],
    allowNativeRegionalHosts: true,
    resolve,
  });
  await expect(fetchFile(url, signal())).rejects.toMatchObject({
    code: expect.stringMatching(/^FILE_(?:URL_INVALID|HOST_DENIED)$/),
  });
  expect(resolve).not.toHaveBeenCalled();
});

it.each<PublicAddress[]>([
  [{ address: '127.0.0.1', family: 4 }],
  [{ address: '169.254.169.254', family: 4 }],
  [publicAddress, { address: '10.0.0.1', family: 4 }],
  [publicAddress, { address: '::1', family: 6 }],
  [publicAddress, { address: '2001:db8::1', family: 6 }],
])(
  'rejects private or mixed DNS on an admitted regional host: %j',
  async (...addresses) => {
    for (const host of [denmark, codexDenmark, codexPoland]) {
      const transport = vi.fn(async () => response());
      const fetchFile = createSelectedFileFetcher({
        allowedHosts: [],
        allowNativeRegionalHosts: true,
        resolve: async () => addresses,
        transport,
      });
      await expect(fetchFile(selected(host), signal())).rejects.toMatchObject({
        code: 'FILE_HOST_NOT_PUBLIC',
      });
      expect(transport).not.toHaveBeenCalled();
    }
  },
);

it('refuses redirects and keeps byte limits and cancellation on regional downloads', async () => {
  for (const host of [denmark, codexDenmark, codexPoland]) {
    for (const [result, code] of [
      [response(Buffer.alloc(0), 302), 'FILE_DOWNLOAD_FAILED'],
      [response(Buffer.alloc(9)), 'FILE_TOO_LARGE'],
    ] as const) {
      const transport = vi.fn(async () => result);
      const fetchFile = createSelectedFileFetcher({
        allowedHosts: [],
        allowNativeRegionalHosts: true,
        maxBytes: 8,
        resolve: async () => [publicAddress],
        transport,
      });
      await expect(fetchFile(selected(host), signal())).rejects.toMatchObject({
        code,
      });
      expect(transport).toHaveBeenCalledOnce();
      expect(result.close).toHaveBeenCalledOnce();
    }
    const controller = new AbortController();
    const transport = vi.fn(async () => response());
    const fetchFile = createSelectedFileFetcher({
      allowedHosts: [],
      allowNativeRegionalHosts: true,
      resolve: async () => {
        controller.abort();
        return [publicAddress];
      },
      transport,
    });
    await expect(
      fetchFile(selected(host), controller.signal),
    ).rejects.toMatchObject({
      code: 'FILE_CANCELLED',
    });
    expect(transport).not.toHaveBeenCalled();
  }
});

it.each([codexDenmark, codexPoland])(
  'retains the download deadline for the exact observed Codex host %s',
  async (host) => {
    const transport = vi.fn(async () => response());
    const fetchFile = createSelectedFileFetcher({
      allowedHosts: [],
      allowNativeRegionalHosts: true,
      timeoutMs: 5,
      resolve: () => new Promise<readonly PublicAddress[]>(() => undefined),
      transport,
    });
    await expect(fetchFile(selected(host), signal())).rejects.toMatchObject({
      code: 'FILE_TIMEOUT',
    });
    expect(transport).not.toHaveBeenCalled();
  },
);

it('rejects a truthy nonboolean constructor policy instead of enabling the family', () => {
  expect(() =>
    createSelectedFileFetcher({
      allowedHosts: [],
      allowNativeRegionalHosts: 'true' as unknown as boolean,
    }),
  ).toThrow('INVALID_FILE_FETCH_CONFIGURATION');
});

it('keeps separate raw GitHub and PMLR fetchers exact when another native instance opts in', async () => {
  const resolve = vi.fn(async () => [publicAddress]);
  const transport = vi.fn(async () => response());
  const native = createSelectedFileFetcher({
    allowedHosts: [],
    allowNativeRegionalHosts: true,
    resolve,
    transport,
  });
  expect(await native(selected(denmark), signal())).toEqual(
    Buffer.from('original-selected-bytes'),
  );
  for (const host of ['raw.githubusercontent.com', 'proceedings.mlr.press']) {
    const exact = createSelectedFileFetcher({
      allowedHosts: [host],
      resolve,
      transport,
    });
    for (const nativeHost of [denmark, codexDenmark, codexPoland])
      await expect(exact(selected(nativeHost), signal())).rejects.toMatchObject(
        {
          code: 'FILE_HOST_DENIED',
        },
      );
    expect(await exact(selected(host), signal())).toEqual(
      Buffer.from('original-selected-bytes'),
    );
  }
  expect(transport).toHaveBeenCalledTimes(3);
});
