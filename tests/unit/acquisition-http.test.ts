import { mkdtemp, readFile, readdir } from 'node:fs/promises';
import { join } from 'node:path';
import { tmpdir } from 'node:os';
import { expect, it, vi } from 'vitest';
import { createAcquisitionHttp } from '../../evals/agents/acquisition-http.js';

async function directory() {
  return join(await mkdtemp(join(tmpdir(), 'rai-http-capture-')), 'http');
}
const url =
  'https://api.crossref.org/works?query.bibliographic=public+fixture&rows=5';

it('persists intent before dispatch and captures identical bounded bytes without credentials', async () => {
  const sink = await directory();
  const transport = vi.fn<typeof fetch>(async (input, init) => {
    expect(String(input)).toBe(url);
    expect((await readdir(sink)).some((n) => n.endsWith('-intent.json'))).toBe(
      true,
    );
    expect(init).toMatchObject({ redirect: 'manual', credentials: 'omit' });
    return new Response('exact 😀 public body', {
      headers: { 'content-type': 'application/json' },
    });
  });
  const http = await createAcquisitionHttp({
    directory: sink,
    maxRequests: 1,
    fetch: transport,
  });
  expect(
    await (
      await http.fetch(url, {
        headers: { authorization: 'PRIVATE_REQUEST_SECRET' },
      })
    ).text(),
  ).toBe('exact 😀 public body');
  expect(await readFile(join(sink, '0001-body.bin'), 'utf8')).toBe(
    'exact 😀 public body',
  );
  expect(JSON.stringify(http.records())).not.toContain(
    'PRIVATE_REQUEST_SECRET',
  );
  await expect(http.fetch(url)).rejects.toThrow(
    'ACQUISITION_HTTP_BUDGET_EXHAUSTED',
  );
  expect(http.usage().httpDispatches).toBe(1);
  expect(transport).toHaveBeenCalledTimes(1);
});

it('bounds chunked and declared bodies before parser replay and retains incomplete prefixes', async () => {
  const sink = await directory();
  const transport = vi.fn(
    async () =>
      new Response(
        new ReadableStream<Uint8Array>({
          start(c) {
            c.enqueue(new TextEncoder().encode('123'));
            c.enqueue(new TextEncoder().encode('456'));
            c.close();
          },
        }),
      ),
  );
  const http = await createAcquisitionHttp({
    directory: sink,
    maxRequests: 2,
    maxMetadataBytes: 5,
    fetch: transport,
  });
  await expect(http.fetch(url)).rejects.toThrow('ACQUISITION_HTTP_BODY_LIMIT');
  expect(http.records()[0]).toMatchObject({
    state: 'incomplete',
    bytesCaptured: 3,
  });
  expect(await readFile(join(sink, '0001-prefix.bin'), 'utf8')).toBe('123');
  transport.mockImplementationOnce(
    async () => new Response('123456', { headers: { 'content-length': '6' } }),
  );
  await expect(http.fetch(url)).rejects.toThrow('ACQUISITION_HTTP_BODY_LIMIT');
  expect(http.usage().httpDispatches).toBe(2);
});

it('cancels noncooperating fetch/body operations with static errors and counted attempts', async () => {
  const http = await createAcquisitionHttp({
    directory: await directory(),
    maxRequests: 2,
    timeoutMs: 20,
    fetch: async () => new Promise<Response>(() => {}),
  });
  await expect(http.fetch(url)).rejects.toThrow('ACQUISITION_HTTP_INTERRUPTED');
  expect(http.usage().httpDispatches).toBe(1);
  const body = await createAcquisitionHttp({
    directory: await directory(),
    maxRequests: 1,
    timeoutMs: 20,
    fetch: async () =>
      new Response(
        new ReadableStream({ pull: () => new Promise<void>(() => {}) }),
      ),
  });
  await expect(body.fetch(url)).rejects.toThrow('ACQUISITION_HTTP_INTERRUPTED');
});

it('refuses arbitrary paths, URLs, unversioned PDFs and aborted work before network dispatch', async () => {
  const transport = vi.fn(async () => new Response('never'));
  const http = await createAcquisitionHttp({
    directory: await directory(),
    maxRequests: 2,
    fetch: transport,
  });
  for (const candidate of [
    'http://api.crossref.org/works',
    'https://localhost/private',
    'https://arxiv.org/pdf/1412.3451',
    'https://arxiv.org/pdf/1412.3451v1?next=https://evil.example',
    'https://export.arxiv.org/private',
  ]) {
    await expect(http.fetch(candidate)).rejects.toThrow(
      'ACQUISITION_HTTP_SCOPE_REFUSED',
    );
  }
  const signal = AbortSignal.abort();
  await expect(http.fetch(url, { signal })).rejects.toThrow(
    'ACQUISITION_HTTP_CANCELLED',
  );
  expect(transport).not.toHaveBeenCalled();
  expect(http.usage().httpDispatches).toBe(0);
});

it('cancels rejected declared bodies and responses that arrive after the deadline', async () => {
  const declaredCancelled = vi.fn();
  const declared = await createAcquisitionHttp({
    directory: await directory(),
    maxRequests: 1,
    maxMetadataBytes: 5,
    fetch: async () =>
      new Response(
        new ReadableStream<Uint8Array>({ cancel: declaredCancelled }),
        { headers: { 'content-length': '6' } },
      ),
  });
  await expect(declared.fetch(url)).rejects.toThrow(
    'ACQUISITION_HTTP_BODY_LIMIT',
  );
  expect(declaredCancelled).toHaveBeenCalledTimes(1);

  let respond!: (response: Response) => void;
  const lateCancelled = vi.fn();
  const late = await createAcquisitionHttp({
    directory: await directory(),
    maxRequests: 1,
    timeoutMs: 20,
    fetch: () =>
      new Promise<Response>((resolve) => {
        respond = resolve;
      }),
  });
  await expect(late.fetch(url)).rejects.toThrow('ACQUISITION_HTTP_INTERRUPTED');
  respond(
    new Response(new ReadableStream<Uint8Array>({ cancel: lateCancelled })),
  );
  await vi.waitFor(() => expect(lateCancelled).toHaveBeenCalledTimes(1));
  expect(late.usage().httpDispatches).toBe(1);
});
