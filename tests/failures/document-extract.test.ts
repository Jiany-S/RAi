import { describe, expect, it } from 'vitest';
import { extractDocument } from '../../src/documents/extract.js';
import { pdfFixture } from '../helpers/document-extract.js';
const signal = () => new AbortController().signal;
describe('document extraction failures', () => {
  it('reports no-text PDFs as scanned or empty', async () => {
    await expect(
      extractDocument(
        { bytes: pdfFixture(['']), mediaType: 'application/pdf' },
        { signal: signal() },
      ),
    ).rejects.toMatchObject({ code: 'SCANNED_OR_EMPTY' });
  });
  it('returns a safe malformed-PDF code', async () => {
    await expect(
      extractDocument(
        {
          bytes: Buffer.from('not a pdf secret'),
          mediaType: 'application/pdf',
        },
        { signal: signal() },
      ),
    ).rejects.toMatchObject({ code: 'PDF_INVALID', message: 'PDF_INVALID' });
  });
  it('bounds bytes before parsing', async () => {
    await expect(
      extractDocument(
        { bytes: pdfFixture(['too big']), mediaType: 'application/pdf' },
        { signal: signal(), maxBytes: 2 },
      ),
    ).rejects.toMatchObject({ code: 'INPUT_TOO_LARGE' });
  });
  it('honors existing cancellation and expired deadlines', async () => {
    const controller = new AbortController();
    controller.abort();
    const input = { bytes: Buffer.from('hello'), mediaType: 'text/plain' };
    await expect(
      extractDocument(input, { signal: controller.signal }),
    ).rejects.toMatchObject({ code: 'ABORTED' });
    await expect(
      extractDocument(input, { signal: signal(), deadlineAt: Date.now() - 1 }),
    ).rejects.toMatchObject({ code: 'DEADLINE_EXCEEDED' });
  });
  it('terminates a PDF worker when cancelled during parse', async () => {
    const controller = new AbortController();
    const promise = extractDocument(
      { bytes: pdfFixture(['hello']), mediaType: 'application/pdf' },
      { signal: controller.signal },
    );
    controller.abort();
    await expect(promise).rejects.toMatchObject({ code: 'ABORTED' });
  });
  it.each([0, -1, 1.2, Infinity, NaN])(
    'rejects invalid bounded options %s',
    async (maxChars) => {
      await expect(
        extractDocument(
          { bytes: Buffer.from('hello'), mediaType: 'text/plain' },
          { signal: signal(), maxChars },
        ),
      ).rejects.toMatchObject({ code: 'INVALID_INPUT' });
    },
  );
});
