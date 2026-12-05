import { createHash } from 'node:crypto';
import { expect, it, vi } from 'vitest';
import { pdfFixture } from '../helpers/document-extract.js';
import { sourceZip } from '../helpers/owned-review.js';
import {
  createCitationImportProcessor,
  extractCitationUpload,
} from '../../src/citation-projects/processor.js';
import type {
  ProcessingClaim,
  CitationProjectProcessingRepository,
} from '../../src/citation-projects/repository.js';
import type {
  ImportReceipt,
  ProcessingOutcome,
} from '../../src/citation-projects/contracts.js';

const ownerId = '10000000-0000-4000-8000-000000000001';
const id = '20000000-0000-4000-8000-000000000001';
const date = '2026-11-28T00:00:00Z';
const receipt: ImportReceipt = {
  id,
  projectId: id,
  documentId: id,
  snapshotId: id,
  state: 'received',
  createdAt: date,
  updatedAt: date,
  errorCode: null,
};
function claim(
  bytes: Uint8Array,
  mediaType: 'application/pdf' | 'application/zip' = 'application/pdf',
): ProcessingClaim {
  return {
    claimToken: id,
    leaseExpiresAt: '2026-11-28T00:01:00Z',
    receipt,
    bytes,
    snapshot: {
      id,
      importId: id,
      projectId: id,
      documentId: id,
      role: 'draft',
      rawHash: createHash('sha256').update(bytes).digest('hex'),
      byteLength: bytes.byteLength,
      mediaType,
      filename: mediaType === 'application/pdf' ? 'fixture.pdf' : 'source.zip',
      state: 'processing',
      createdAt: date,
      derivedHash: null,
      extractorVersion: null,
      limitations: [],
    },
  };
}
const signal = () => new AbortController().signal;

it('retains the end and bibliography of an ordinary multi-paragraph source project above 128 KiB', async () => {
  const paragraphs = Array.from({ length: 350 }, (_, i) =>
    (
      'Observation ' +
      i +
      ': a bounded synthetic benchmark result is reported. '
    ).repeat(9),
  ).join('\n\n');
  const manuscript =
    '\\documentclass{article}\n\\begin{document}\n' +
    paragraphs +
    '\n\nFinal manuscript paragraph remains available.\n\\bibliography{refs}\n\\end{document}\n';
  const bibliography =
    '@article{synthetic2026,title={Final bibliography record},author={Example, A},year={2026}}';
  expect(Buffer.byteLength(manuscript)).toBeGreaterThan(128 * 1024);
  expect(Buffer.byteLength(manuscript + bibliography)).toBeLessThan(1000000);
  const outcome = await extractCitationUpload(
    claim(
      sourceZip({ 'main.tex': manuscript, 'refs.bib': bibliography }),
      'application/zip',
    ),
    signal(),
  );
  expect(outcome.state).toBe('partial');
  if (outcome.state !== 'partial')
    throw Error('Expected literal source extraction');
  expect(outcome.extraction.text).toContain(
    'Final manuscript paragraph remains available.',
  );
  expect(outcome.extraction.text).toContain(bibliography);
  expect(outcome.extraction.limitations).toContain('SOURCE_LITERAL_ONLY');
  expect(outcome.extraction.limitations).not.toContain(
    'SOURCE_TEXT_LIMIT:remaining source text was not extracted',
  );
});

it('keeps PDF text capped at 128 KiB when source-ZIP storage is larger', async () => {
  const outcome = await extractCitationUpload(
    // Keep the long text within the physical page; off-page glyphs can be
    // omitted by PDF.js before they reach the extraction budget.
    claim(
      pdfFixture(['Synthetic PDF text. '.repeat(8000)], { fontSize: 0.001 }),
    ),
    signal(),
  );
  expect(outcome.state).toBe('partial');
  if (outcome.state !== 'partial') throw new Error('Expected partial PDF');
  expect(Buffer.byteLength(outcome.extraction.text)).toBeLessThanOrEqual(
    128 * 1024,
  );
  expect(outcome.extraction.limitations).toContain('PDF_TEXT_LIMIT');
});

it('extracts real physical PDF pages and explicitly retains empty/truncated/visual scope limits', async () => {
  const bytes = pdfFixture(
    Array.from({ length: 51 }, (_, index) =>
      index === 1 ? '' : 'Physical page ' + (index + 1),
    ),
  );
  const outcome = await extractCitationUpload(claim(bytes), signal());
  expect(outcome.state).toBe('partial');
  if (outcome.state !== 'partial') throw new Error('Expected partial');
  expect(outcome.extraction.blocks).toContainEqual(
    expect.objectContaining({ kind: 'page', page: 3 }),
  );
  expect(outcome.extraction.limitations).toEqual(
    expect.arrayContaining([
      'PDF_TEXT_ONLY',
      'PDF_PAGE_LIMIT',
      'PDF_UNPROCESSED_PAGES:51-51',
      'PDF_NO_TEXT_ON_PAGES:2',
    ]),
  );
  expect(outcome.extraction.text).not.toContain('Physical page 51');
  expect(outcome.extraction.rawHash).toBe(claim(bytes).snapshot.rawHash);
});
it('blocks scanned and encrypted PDFs and sanitizes malformed/cancelled extraction', async () => {
  expect(
    await extractCitationUpload(claim(pdfFixture([''])), signal()),
  ).toMatchObject({ state: 'blocked', errorCode: 'SCANNED_OR_EMPTY' });
  expect(
    await extractCitationUpload(
      claim(pdfFixture(['Private'], { password: 'synthetic' })),
      signal(),
    ),
  ).toMatchObject({ state: 'blocked', errorCode: 'PDF_ENCRYPTED' });
  const failure = await extractCitationUpload(
    claim(Buffer.from('%PDF-1.7\nprivate-marker')),
    signal(),
  );
  expect(failure).toMatchObject({ state: 'failed', errorCode: 'PDF_INVALID' });
  expect(JSON.stringify(failure)).not.toContain('private-marker');
  const controller = new AbortController();
  controller.abort();
  expect(
    await extractCitationUpload(
      claim(pdfFixture(['Claim'])),
      controller.signal,
    ),
  ).toMatchObject({ state: 'failed', errorCode: 'CANCELLED' });
});
it('uses safe source ZIP reading and the existing literal root locator', async () => {
  const archive = Buffer.from(
    'UEsDBBQAAAAIAA6fWl1YCJ1lGQAAABcAAAAIAAAAbWFpbi50ZXiLSclPLs1NzStJzkksLq5OLCrJTM5JrQUAUEsDBBQAAAAIAA6fWl2GphA2BwAAAAUAAAAJAAAAbm90ZXMudHh0y0jNyckHAFBLAwQUAAAACAAOn1pdGkG/FQUAAAADAAAACAAAAHBsb3QucG5nC/BzBwBQSwECFAAUAAAACAAOn1pdWAidZRkAAAAXAAAACAAAAAAAAAAAAAAAgAEAAAAAbWFpbi50ZXhQSwECFAAUAAAACAAOn1pdhqYQNgcAAAAFAAAACQAAAAAAAAAAAAAAgAE/AAAAbm90ZXMudHh0UEsBAhQAFAAAAAgADp9aXRpBvxUFAAAAAwAAAAgAAAAAAAAAAAAAAIABbQAAAHBsb3QucG5nUEsFBgAAAAADAAMAowAAAJgAAAAAAA==',
    'base64',
  );
  const outcome = await extractCitationUpload(
    claim(archive, 'application/zip'),
    signal(),
  );
  expect(outcome.state).toBe('partial');
  if (outcome.state !== 'partial') throw new Error('Expected partial');
  expect(outcome.extraction.limitations).toContain('SOURCE_LITERAL_ONLY');
  expect(outcome.extraction.rootPath).toBe('main.tex');
  expect(outcome.extraction.blocks).toEqual([
    {
      kind: 'file',
      path: 'main.tex',
      start: 0,
      end: outcome.extraction.text.length,
    },
  ]);
  expect(outcome.extraction.text).not.toContain('hello');
  expect(
    await extractCitationUpload(
      claim(Buffer.from('private-invalid-zip'), 'application/zip'),
      signal(),
    ),
  ).toMatchObject({ state: 'failed', errorCode: 'ZIP_INVALID' });
});
it('deduplicates queued work, handles failures independently and leaves shutdown leases reclaimable', async () => {
  const pdf = claim(pdfFixture(['Claim']));
  const outcomes: ProcessingOutcome[] = [];
  const repository: CitationProjectProcessingRepository = {
    claimProcessing: vi.fn(async () => pdf),
    finishProcessing: vi.fn(async (_owner, _id, _token, outcome) => {
      outcomes.push(outcome);
      return { ...receipt, state: outcome.state };
    }),
  };
  const processor = createCitationImportProcessor({ repository });
  processor.schedule({ subject: ownerId }, receipt);
  processor.schedule({ subject: ownerId }, receipt);
  await processor.idle();
  expect(repository.claimProcessing).toHaveBeenCalledTimes(1);
  expect(repository.finishProcessing).toHaveBeenCalledTimes(1);
  expect(outcomes[0]?.state).toBe('partial');
  await processor.close();
  processor.schedule({ subject: ownerId }, receipt);
  expect(repository.claimProcessing).toHaveBeenCalledTimes(1);

  let started!: () => void;
  const running = new Promise<void>((resolve) => {
    started = resolve;
  });
  const delayed = createCitationImportProcessor({
    repository,
    extract: async (_claim, abort) => {
      started();
      await new Promise<void>((resolve) =>
        abort.addEventListener('abort', () => resolve(), { once: true }),
      );
      return { state: 'failed', errorCode: 'CANCELLED', limitations: [] };
    },
  });
  delayed.schedule({ subject: ownerId }, receipt);
  await running;
  await delayed.close();
  expect(repository.finishProcessing).toHaveBeenCalledTimes(1);
});
