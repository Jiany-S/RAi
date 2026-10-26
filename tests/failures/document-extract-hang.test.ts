import { describe, expect, it, vi } from 'vitest';
// Exercise an actual noncooperative Node worker, not a cooperative mocked parser.
vi.mock('../../src/documents/pdf-worker.js', () => ({
  pdfWorkerSource: `const { workerData } = require('node:worker_threads');
    if (workerData.bytes[0] === 65) throw new Error('private-provider-error');
    if (workerData.bytes[0] === 66) process.exit(0);
    while (true) {}`,
}));
import { extractDocument } from '../../src/documents/extract.js';
describe('noncooperative PDF isolation', () => {
  it.each(['A', 'B'])(
    'fails closed on worker failure or premature exit (%s)',
    async (value) => {
      await expect(
        extractDocument(
          { bytes: Buffer.from(value), mediaType: 'application/pdf' },
          { signal: new AbortController().signal },
        ),
      ).rejects.toMatchObject({
        code: 'PDF_WORKER_FAILED',
        message: 'PDF_WORKER_FAILED',
      });
    },
  );
  it('terminates a hanging worker at the absolute deadline', async () => {
    const before = Date.now();
    await expect(
      extractDocument(
        { bytes: Buffer.from('%PDF-1.4'), mediaType: 'application/pdf' },
        { signal: new AbortController().signal, deadlineAt: before + 100 },
      ),
    ).rejects.toMatchObject({ code: 'DEADLINE_EXCEEDED' });
    expect(Date.now() - before).toBeLessThan(3000);
  });
  it('terminates a hanging worker when aborted', async () => {
    const controller = new AbortController();
    const promise = extractDocument(
      { bytes: Buffer.from('%PDF-1.4'), mediaType: 'application/pdf' },
      { signal: controller.signal },
    );
    setTimeout(() => controller.abort(), 50);
    await expect(promise).rejects.toMatchObject({ code: 'ABORTED' });
  });
});
