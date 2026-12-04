import Fastify from 'fastify';
import { expect, it, vi } from 'vitest';
import {
  createReviewDownloads,
  registerReviewDownloadRoute,
} from '../../src/chatgpt-review/downloads.js';

it('delivers exact bytes once through an expiring URL and rechecks authority at fetch time', async () => {
  let now = 1000;
  const downloads = createReviewDownloads({
    origin: 'https://rai.example',
    now: () => now,
    lifetimeMs: 100,
  });
  let authorized = true;
  const validate = vi.fn(async () => {
    if (!authorized) throw Error('REVOKED');
  });
  const bytes = Buffer.from('exact private export\n');
  const issued = downloads.issue(
    { filename: 'review.md', mimeType: 'text/markdown', bytes },
    validate,
  );
  expect(issued).toMatchObject({ byteLength: bytes.byteLength });
  bytes.fill(0);
  const app = Fastify({ logger: false });
  registerReviewDownloadRoute(app, downloads);
  const path = new URL(issued.url).pathname;
  try {
    const response = await app.inject({ method: 'GET', url: path });
    expect(response.statusCode).toBe(200);
    expect(response.body).toBe('exact private export\n');
    expect(response.headers['content-disposition']).toContain('attachment;');
    expect(response.headers['cache-control']).toBe('private, no-store');
    expect((await app.inject({ method: 'GET', url: path })).statusCode).toBe(
      404,
    );
    const revoked = downloads.issue(
      {
        filename: 'review.md',
        mimeType: 'text/markdown',
        bytes: Buffer.from('secret'),
      },
      validate,
    );
    authorized = false;
    expect(
      (await app.inject({ method: 'GET', url: new URL(revoked.url).pathname }))
        .statusCode,
    ).toBe(404);
    authorized = true;
    const expired = downloads.issue(
      {
        filename: 'review.md',
        mimeType: 'text/markdown',
        bytes: Buffer.from('secret'),
      },
      validate,
    );
    now = 1100;
    expect(
      (await app.inject({ method: 'GET', url: new URL(expired.url).pathname }))
        .statusCode,
    ).toBe(404);
    expect(validate).toHaveBeenCalledTimes(2);
  } finally {
    downloads.close();
    await app.close();
  }
});

it('rejects unsafe output metadata and cannot deliver an artifact after store shutdown', async () => {
  const downloads = createReviewDownloads({ origin: 'https://rai.example' });
  const value = {
    filename: 'review.json',
    mimeType: 'application/json',
    bytes: Buffer.from('{}'),
  };
  for (const filename of ['../draft.pdf', 'draft\r\nset-cookie:x', 'bad"name'])
    expect(() =>
      downloads.issue({ ...value, filename }, async () => {}),
    ).toThrow('REVIEW_DOWNLOAD_UNAVAILABLE');
  const receipt = downloads.issue(value, async () => {});
  downloads.close();
  await expect(
    downloads.take(
      new URL(receipt.url).pathname.split('/').at(-1)!,
      new AbortController().signal,
    ),
  ).rejects.toThrow('REVIEW_DOWNLOAD_UNAVAILABLE');
});

it('rejects appended return URLs and other query fields without consuming the exact ticket', async () => {
  const downloads = createReviewDownloads({ origin: 'https://rai.example' });
  const validate = vi.fn(async () => {});
  const receipt = downloads.issue(
    {
      filename: 'review.json',
      mimeType: 'application/json',
      bytes: Buffer.from('{"saved":true}'),
    },
    validate,
  );
  const path = new URL(receipt.url).pathname;
  const app = Fastify({ logger: false });
  registerReviewDownloadRoute(app, downloads);
  try {
    for (const query of [
      '?redirectUrl=https%3A%2F%2Fchatgpt.com%2Fc%2Fexample',
      '?redirectUrl=https%3A%2F%2Fevil.example',
      '?owner=other',
      '?redirectUrl=a&redirectUrl=b',
    ]) {
      const refused = await app.inject({ method: 'GET', url: path + query });
      expect(refused.statusCode).toBe(404);
      expect(refused.headers.location).toBeUndefined();
      expect(refused.body).not.toContain('saved');
    }
    expect(validate).not.toHaveBeenCalled();
    const exact = await app.inject({ method: 'GET', url: path });
    expect(exact.statusCode).toBe(200);
    expect(exact.body).toBe('{"saved":true}');
    expect(validate).toHaveBeenCalledOnce();
    expect((await app.inject({ method: 'GET', url: path })).statusCode).toBe(
      404,
    );
  } finally {
    downloads.close();
    await app.close();
  }
});
