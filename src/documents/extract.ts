import { createHash } from 'node:crypto';
import { Worker } from 'node:worker_threads';
import { z } from 'zod';
import { pdfWorkerSource } from './pdf-worker.js';

export type ExtractionErrorCode =
  | 'INVALID_INPUT'
  | 'UNSUPPORTED_MEDIA_TYPE'
  | 'INPUT_TOO_LARGE'
  | 'INVALID_UTF8'
  | 'INVALID_TEXT'
  | 'EMPTY_TEXT'
  | 'PDF_INVALID'
  | 'PDF_ENCRYPTED'
  | 'SCANNED_OR_EMPTY'
  | 'ABORTED'
  | 'DEADLINE_EXCEEDED'
  | 'PDF_WORKER_FAILED';
export type ExtractionWarning = 'TEXT_LIMIT' | 'PAGE_LIMIT' | 'EMPTY_PAGES';
export class DocumentExtractionError extends Error {
  constructor(public readonly code: ExtractionErrorCode) {
    super(code);
    this.name = 'DocumentExtractionError';
  }
}
export interface ExtractionOptions {
  signal: AbortSignal;
  /** Absolute epoch milliseconds; default deadline is ten seconds, hard ceiling thirty. */
  deadlineAt?: number;
  maxBytes?: number;
  maxPages?: number;
  maxChars?: number;
}
export interface ExtractedDocument {
  text: string;
  contentHash: string;
  rawContentHash: string;
  mediaType: 'text/plain' | 'text/markdown' | 'text/x-tex';
  sourceMediaType: string;
  extractorVersion: 'bounded-documents@2';
  pageCoverage?:
    | { totalPages: number; processedPages: number[]; emptyPages: number[] }
    | undefined;
  /** Half-open UTF-16 offsets into text; PDF labels identify physical page numbers. */
  locators: { label: string; start: number; end: number }[];
  status: 'complete' | 'partial';
  warnings: ExtractionWarning[];
}
type PdfResult = {
  pages: { page: number; text: string }[];
  totalPages: number;
  emptyPages: number;
  textLimited: boolean;
  pageLimited: boolean;
};
const MAX_BYTES = 10 * 1024 * 1024;
const MAX_OUTPUT = 128 * 1024;
const sha256 = (bytes: Uint8Array | string) =>
  createHash('sha256').update(bytes).digest('hex');
const fail = (code: ExtractionErrorCode): never => {
  throw new DocumentExtractionError(code);
};
function limit(value: number | undefined, ceiling: number): number {
  if (value === undefined) return ceiling;
  if (!Number.isSafeInteger(value) || value < 1) return fail('INVALID_INPUT');
  return Math.min(value, ceiling);
}
function normalized(text: string): string {
  if (
    text.includes('\0') ||
    /[\uD800-\uDBFF](?![\uDC00-\uDFFF])|(?<![\uD800-\uDBFF])[\uDC00-\uDFFF]/.test(
      text,
    )
  ) {
    return fail('INVALID_TEXT');
  }
  return text.replace(/\r\n?/g, '\n');
}

/** Persistence validates the same bounded text/provenance contract before commit. */
export const extractedDocumentSchema: z.ZodType<ExtractedDocument> = z
  .strictObject({
    text: z.string().min(1).max(MAX_OUTPUT),
    contentHash: z.string().regex(/^[a-f0-9]{64}$/),
    rawContentHash: z.string().regex(/^[a-f0-9]{64}$/),
    mediaType: z.enum(['text/plain', 'text/markdown', 'text/x-tex']),
    sourceMediaType: z.enum([
      'text/plain',
      'text/markdown',
      'text/x-tex',
      'application/pdf',
    ]),
    extractorVersion: z.literal('bounded-documents@2'),
    pageCoverage: z
      .strictObject({
        totalPages: z.int().positive(),
        processedPages: z.array(z.int().min(1).max(50)).min(1).max(50),
        emptyPages: z.array(z.int().min(1).max(50)).max(50),
      })
      .optional(),
    locators: z
      .array(
        z.strictObject({
          label: z
            .string()
            .regex(/^(?:document|page (?:[1-9]|[1-4][0-9]|50))$/),
          start: z.number().int().min(0).max(MAX_OUTPUT),
          end: z.number().int().min(1).max(MAX_OUTPUT),
        }),
      )
      .min(1)
      .max(50),
    status: z.enum(['complete', 'partial']),
    warnings: z
      .array(z.enum(['TEXT_LIMIT', 'PAGE_LIMIT', 'EMPTY_PAGES']))
      .max(3),
  })
  .superRefine((value, context) => {
    const invalid = () =>
      context.addIssue({
        code: 'custom',
        message: 'Invalid extracted document',
      });
    try {
      if (
        normalized(value.text) !== value.text ||
        !value.text.trim() ||
        Buffer.byteLength(value.text, 'utf8') > MAX_OUTPUT ||
        sha256(value.text) !== value.contentHash
      )
        invalid();
    } catch {
      invalid();
    }
    if (
      (value.status === 'complete') !== (value.warnings.length === 0) ||
      (value.sourceMediaType === 'application/pdf') !==
        (value.pageCoverage !== undefined) ||
      new Set(value.warnings).size !== value.warnings.length ||
      value.mediaType !==
        (value.sourceMediaType === 'application/pdf'
          ? 'text/plain'
          : value.sourceMediaType)
    )
      invalid();
    if (value.pageCoverage) {
      const coverage = value.pageCoverage;
      if (
        coverage.processedPages.some(
          (page, index) => page !== index + 1 || page > coverage.totalPages,
        ) ||
        new Set(coverage.emptyPages).size !== coverage.emptyPages.length ||
        coverage.emptyPages.some(
          (page) => !coverage.processedPages.includes(page),
        )
      )
        invalid();
    }
    let end = 0;
    const labels = new Set<string>();
    for (const locator of value.locators) {
      if (
        locator.start < end ||
        locator.end <= locator.start ||
        locator.end > value.text.length ||
        labels.has(locator.label)
      )
        invalid();
      if (
        value.sourceMediaType === 'application/pdf'
          ? !locator.label.startsWith('page ')
          : locator.label !== 'document'
      )
        invalid();
      labels.add(locator.label);
      end = locator.end;
    }
  });
function bounded(text: string, chars: number, bytes: number): string {
  let result = '';
  let size = 0;
  for (const point of text) {
    const width = Buffer.byteLength(point, 'utf8');
    if (result.length + point.length > chars || size + width > bytes) break;
    result += point;
    size += width;
  }
  return result;
}
function pdf(
  bytes: Uint8Array,
  maxPages: number,
  maxChars: number,
  signal: AbortSignal,
  deadline: number,
): Promise<PdfResult> {
  return new Promise((resolve, reject) => {
    // Resolve only our pinned package. No module path comes from document input.
    let worker: Worker;
    try {
      worker = new Worker(pdfWorkerSource, {
        eval: true,
        workerData: {
          bytes,
          maxPages,
          maxChars,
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
    } catch {
      reject(new DocumentExtractionError('PDF_WORKER_FAILED'));
      return;
    }
    worker.stdout?.resume();
    worker.stderr?.resume();
    let settled = false;
    const finish = (error?: ExtractionErrorCode, value?: PdfResult) => {
      if (settled) return;
      settled = true;
      clearTimeout(timer);
      signal.removeEventListener('abort', abort);
      // Termination, rather than parser cooperation, bounds hangs and cleanup too.
      void worker.terminate().then(
        () =>
          error ? reject(new DocumentExtractionError(error)) : resolve(value!),
        () => reject(new DocumentExtractionError('PDF_WORKER_FAILED')),
      );
    };
    const abort = () => finish('ABORTED');
    const timer = setTimeout(
      () => finish('DEADLINE_EXCEEDED'),
      Math.max(1, deadline - Date.now()),
    );
    signal.addEventListener('abort', abort, { once: true });
    worker.once(
      'message',
      (message: PdfResult | { error: ExtractionErrorCode }) => {
        if (signal.aborted) return finish('ABORTED');
        if (Date.now() >= deadline) return finish('DEADLINE_EXCEEDED');
        if ('error' in message) return finish(message.error);
        finish(undefined, message);
      },
    );
    worker.once('error', () => finish('PDF_WORKER_FAILED'));
    worker.once('exit', () => {
      if (!settled) finish('PDF_WORKER_FAILED');
    });
    if (signal.aborted) abort();
  });
}

export async function extractDocument(
  input: { bytes: Uint8Array; mediaType: string },
  options: ExtractionOptions,
): Promise<ExtractedDocument> {
  const now = Date.now();
  const maxBytes = limit(options.maxBytes, MAX_BYTES);
  const maxPages = limit(options.maxPages, 50);
  const maxChars = limit(options.maxChars, MAX_OUTPUT);
  if (options.signal.aborted) return fail('ABORTED');
  if (options.deadlineAt !== undefined && !Number.isFinite(options.deadlineAt))
    return fail('INVALID_INPUT');
  const deadline = Math.min(options.deadlineAt ?? now + 10_000, now + 30_000);
  if (deadline <= now) return fail('DEADLINE_EXCEEDED');
  if (!(input.bytes instanceof Uint8Array) || input.bytes.length === 0)
    return fail('INVALID_INPUT');
  if (input.bytes.length > maxBytes) return fail('INPUT_TOO_LARGE');
  if (typeof input.mediaType !== 'string' || input.mediaType.length > 128)
    return fail('UNSUPPORTED_MEDIA_TYPE');
  const [mime = '', ...parameters] = input.mediaType
    .toLowerCase()
    .split(';')
    .map((part) => part.trim());
  if (parameters.some((part) => !/^charset\s*=\s*"?utf-8"?$/.test(part)))
    return fail('UNSUPPORTED_MEDIA_TYPE');
  const allowed = [
    'text/plain',
    'text/markdown',
    'text/x-tex',
    'application/pdf',
  ];
  if (
    !allowed.includes(mime) ||
    (mime === 'application/pdf' && parameters.length)
  )
    return fail('UNSUPPORTED_MEDIA_TYPE');
  // Snapshot mutable caller bytes before hashing/worker dispatch.
  const bytes = Uint8Array.from(input.bytes);
  const rawContentHash = sha256(bytes);
  const warnings: ExtractionWarning[] = [];
  let pages: { label: string; text: string }[];
  let pageCoverage: ExtractedDocument['pageCoverage'];
  if (mime === 'application/pdf') {
    const result = await pdf(
      bytes,
      maxPages,
      maxChars,
      options.signal,
      deadline,
    );
    pages = result.pages.map((page) => ({
      label: `page ${page.page}`,
      text: normalized(page.text),
    }));
    pageCoverage = {
      totalPages: result.totalPages,
      processedPages: result.pages.map((page) => page.page),
      emptyPages: result.pages
        .filter((page) => !page.text.trim())
        .map((page) => page.page),
    };
    if (pages.every((page) => !page.text.trim()))
      return fail('SCANNED_OR_EMPTY');
    if (result.pageLimited) warnings.push('PAGE_LIMIT');
    if (result.textLimited) warnings.push('TEXT_LIMIT');
    if (result.emptyPages) warnings.push('EMPTY_PAGES');
  } else {
    let text: string;
    try {
      text = new TextDecoder('utf-8', { fatal: true }).decode(bytes);
    } catch {
      return fail('INVALID_UTF8');
    }
    pages = [{ label: 'document', text: normalized(text) }];
    if (!pages[0]!.text.trim()) return fail('EMPTY_TEXT');
  }
  let text = '';
  const locators: ExtractedDocument['locators'] = [];
  for (const page of pages) {
    const separator = text.length ? '\n' : '';
    const remainingChars = maxChars - text.length - separator.length;
    const remainingBytes =
      MAX_OUTPUT - Buffer.byteLength(text, 'utf8') - separator.length;
    const piece = bounded(
      page.text,
      Math.max(0, remainingChars),
      Math.max(0, remainingBytes),
    );
    if (piece.length < page.text.length && !warnings.includes('TEXT_LIMIT'))
      warnings.push('TEXT_LIMIT');
    if (piece.length) {
      text += separator;
      const start = text.length;
      text += piece;
      locators.push({ label: page.label, start, end: text.length });
    }
  }
  if (!text.trim())
    return fail(mime === 'application/pdf' ? 'SCANNED_OR_EMPTY' : 'EMPTY_TEXT');
  if (options.signal.aborted) return fail('ABORTED');
  if (Date.now() >= deadline) return fail('DEADLINE_EXCEEDED');
  return {
    text,
    contentHash: sha256(text),
    rawContentHash,
    mediaType:
      mime === 'application/pdf'
        ? 'text/plain'
        : (mime as ExtractedDocument['mediaType']),
    sourceMediaType: mime,
    extractorVersion: 'bounded-documents@2',
    ...(pageCoverage ? { pageCoverage } : {}),
    locators,
    status: warnings.length ? 'partial' : 'complete',
    warnings,
  };
}
