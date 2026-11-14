import { createHash } from 'node:crypto';
import { Worker } from 'node:worker_threads';
import { describe, expect, it } from 'vitest';
import { extractDocument } from '../../src/documents/extract.js';
import { pdfFixture } from '../helpers/document-extract.js';
import { pdfWorkerSource } from '../../src/documents/pdf-worker.js';

const signal = () => new AbortController().signal;
const input = (text: string, mediaType = 'text/plain') => ({
  bytes: Buffer.from(text),
  mediaType,
});
describe('bounded document extraction', () => {
  it('preserves literal facts/Unicode, normalizes line endings and separates raw/text hashes', async () => {
    const source = input(
      'ﬁancée\r\n\u212b\rkeep <script>alert(1)</script>',
      'text/markdown; charset=utf-8',
    );
    const result = await extractDocument(source, { signal: signal() });
    expect(result.text).toBe('ﬁancée\n\u212b\nkeep <script>alert(1)</script>');
    expect(result.contentHash).toBe(
      createHash('sha256').update(result.text).digest('hex'),
    );
    expect(result.rawContentHash).toBe(
      createHash('sha256').update(source.bytes).digest('hex'),
    );
    expect(result.contentHash).not.toBe(result.rawContentHash);
    expect(result.mediaType).toBe('text/markdown');
    expect(result.sourceMediaType).toBe('text/markdown');
    expect(result.status).toBe('complete');
    expect(result.locators).toEqual([
      { label: 'document', start: 0, end: result.text.length },
    ]);
  });
  it('parses actual PDF text and returns reliable page offsets', async () => {
    const result = await extractDocument(
      {
        bytes: pdfFixture(['First page', 'Second page']),
        mediaType: 'application/pdf',
      },
      { signal: signal() },
    );
    expect(result.text).toContain('First page');
    expect(result.text).toContain('Second page');
    expect(result.mediaType).toBe('text/plain');
    expect(result.sourceMediaType).toBe('application/pdf');
    expect(
      result.locators.map((locator) =>
        result.text.slice(locator.start, locator.end).trim(),
      ),
    ).toEqual(['First page', 'Second page']);
    expect(result.locators.map((locator) => locator.label)).toEqual([
      'page 1',
      'page 2',
    ]);
    expect(result.status).toBe('complete');
  });
  it('marks page limits and empty pages as partial without claiming OCR', async () => {
    const result = await extractDocument(
      { bytes: pdfFixture(['One', '', 'Three']), mediaType: 'application/pdf' },
      { signal: signal(), maxPages: 2 },
    );
    expect(result.text).toContain('One');
    expect(result.text).not.toContain('Three');
    expect(result.status).toBe('partial');
    expect(result.warnings).toEqual(['PAGE_LIMIT', 'EMPTY_PAGES']);
  });
  it('caps characters and UTF-8 bytes without splitting astral characters', async () => {
    const small = await extractDocument(input('a😀bc'), {
      signal: signal(),
      maxChars: 3,
    });
    expect(small.text).toBe('a😀');
    expect(small.warnings).toEqual(['TEXT_LIMIT']);
    const large = await extractDocument(input('😀'.repeat(70_000)), {
      signal: signal(),
    });
    expect(Buffer.byteLength(large.text)).toBe(131072);
    expect(large.text.endsWith('😀')).toBe(true);
    expect(large.status).toBe('partial');
  });
  it('caps actual PDF text', async () => {
    const result = await extractDocument(
      { bytes: pdfFixture(['abcdefghijklmnop']), mediaType: 'application/pdf' },
      { signal: signal(), maxChars: 5 },
    );
    expect(result.text).toBe('abcde');
    expect(result.warnings).toContain('TEXT_LIMIT');
  });
  it('finishes a capped PDF stream without an unhandled worker cleanup error', async () => {
    // The parent normally terminates immediately after the result. Let the real
    // parser finish cleanup to expose errors that race that termination in CI.
    const worker = new Worker(pdfWorkerSource, {
      eval: true,
      workerData: {
        bytes: pdfFixture(['abcdefghijklmnop']),
        maxPages: 50,
        maxChars: 5,
        pdfModule: import.meta.resolve('pdfjs-dist/legacy/build/pdf.mjs'),
      },
      env: {},
      execArgv: [],
      stdout: true,
      stderr: true,
      resourceLimits: {
        maxOldGenerationSizeMb: 128,
        maxYoungGenerationSizeMb: 16,
        stackSizeMb: 4,
      },
    });
    worker.stdout?.resume();
    worker.stderr?.resume();
    try {
      const result = await new Promise<{
        pages: { text: string }[];
        textLimited: boolean;
      }>((resolve, reject) => {
        let message:
          { pages: { text: string }[]; textLimited: boolean } | undefined;
        const timer = setTimeout(
          () => reject(new Error('PDF_CLEANUP_TIMEOUT')),
          5000,
        );
        worker.once('message', (value) => {
          message = value;
        });
        worker.once('error', () => {
          clearTimeout(timer);
          reject(new Error('PDF_CLEANUP_FAILED'));
        });
        worker.once('exit', (code) => {
          clearTimeout(timer);
          if (code !== 0 || !message) reject(new Error('PDF_CLEANUP_FAILED'));
          else resolve(message);
        });
      });
      expect(result).toMatchObject({
        pages: [{ text: 'abcde' }],
        textLimited: true,
      });
    } finally {
      await worker.terminate();
    }
  });
});
