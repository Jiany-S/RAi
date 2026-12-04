import { createHash } from 'node:crypto';
import { createSelectedFileFetcher } from '../citation-projects/file-fetch.js';
import type { SelectedFileFetcher } from '../citation-projects/file-fetch.js';
import {
  extractDocument,
  extractedDocumentSchema,
} from '../documents/extract.js';
import {
  canonicalPmlrUrl,
  pmlrPdfUrl,
  publicationReceiptSchema,
} from '../references/audit/bibliography-binding.js';
import type { PreparedSource } from './preparation.js';
import { untilStopped } from '../references/audit/scan.js';

export const PMLR_SOURCE_LIMITS = Object.freeze({
  metadataBytes: 128 * 1024,
  pdfBytes: 5 * 1024 * 1024,
  pages: 20,
  characters: 80000,
  deadlineMs: 30000,
});
const sha = (data: string | Uint8Array) =>
  createHash('sha256').update(data).digest('hex');
const extractorConfigHash = sha(JSON.stringify(PMLR_SOURCE_LIMITS));
export class PmlrSourceError extends Error {
  constructor(
    readonly code:
      | 'PMLR_URL_REFUSED'
      | 'PMLR_METADATA_INVALID'
      | 'PMLR_SOURCE_UNAVAILABLE'
      | 'PMLR_SOURCE_LIMIT'
      | 'PMLR_CANCELLED',
  ) {
    super(code);
  }
}
function fail(code: PmlrSourceError['code']): never {
  throw new PmlrSourceError(code);
}
function decoded(value: string) {
  const names: Record<string, string> = {
    amp: '&',
    lt: '<',
    gt: '>',
    quot: '"',
    apos: "'",
    nbsp: ' ',
    ndash: '–',
    mdash: '—',
    rsquo: '’',
    lsquo: '‘',
    ldquo: '“',
    rdquo: '”',
  };
  const text = value.replace(
    /&(#x[0-9a-f]+|#\d+|[a-z]+);/giu,
    (_, key: string) => {
      const known = names[key.toLowerCase()];
      if (known !== undefined) return known;
      const number =
        key.startsWith('#x') || key.startsWith('#X')
          ? Number.parseInt(key.slice(2), 16)
          : key.startsWith('#')
            ? Number(key.slice(1))
            : NaN;
      if (
        !Number.isInteger(number) ||
        number < 32 ||
        number > 0x10ffff ||
        (number >= 0xd800 && number <= 0xdfff)
      )
        fail('PMLR_METADATA_INVALID');
      return String.fromCodePoint(number);
    },
  );
  if (/&(?:#|[A-Za-z])[A-Za-z0-9]*;|[\x00-\x1f\x7f]/u.test(text))
    fail('PMLR_METADATA_INVALID');
  return text.trim();
}
function metadata(bytes: Uint8Array, url: string) {
  if (!bytes.byteLength || bytes.byteLength > PMLR_SOURCE_LIMITS.metadataBytes)
    fail('PMLR_SOURCE_LIMIT');
  let html: string;
  try {
    html = new TextDecoder('utf-8', { fatal: true }).decode(bytes);
  } catch {
    return fail('PMLR_METADATA_INVALID');
  }
  const fields = new Map<string, string[]>();
  for (const tag of html.matchAll(/<meta\b[^<>]{0,4096}>/giu)) {
    const attributes = new Map<string, string>();
    for (const attribute of tag[0].matchAll(
      /([A-Za-z][A-Za-z0-9_-]*)\s*=\s*(["'])(.*?)\2/gu,
    )) {
      const name = attribute[1]!.toLowerCase();
      if (attributes.has(name)) fail('PMLR_METADATA_INVALID');
      attributes.set(name, attribute[3]!);
    }
    const name = attributes.get('name')?.toLowerCase();
    if (!name?.startsWith('citation_')) continue;
    const value = attributes.get('content');
    if (value === undefined) fail('PMLR_METADATA_INVALID');
    const all = fields.get(name) ?? [];
    all.push(decoded(value));
    fields.set(name, all);
  }
  const one = (name: string) => {
    const values = fields.get(name);
    if (values?.length !== 1 || !values[0]) fail('PMLR_METADATA_INVALID');
    return values[0]!;
  };
  const title = one('citation_title');
  const authors = fields.get('citation_author') ?? [];
  const date = one('citation_publication_date');
  const year = /^([12]\d{3})[/-]\d{2}[/-]\d{2}$/u.exec(date)?.[1];
  const pdf = pmlrPdfUrl(url)!;
  const advertisedPdf = one('citation_pdf_url');
  if (
    one('citation_publisher') !== 'PMLR' ||
    one('citation_abstract_html_url') !== url ||
    !year ||
    title.length > 1000 ||
    !authors.length ||
    authors.length > 100 ||
    authors.some((name) => !name || name.length > 200) ||
    (advertisedPdf !== pdf &&
      advertisedPdf !== pdf.replace(/^https:/u, 'http:'))
  )
    fail('PMLR_METADATA_INVALID');
  return {
    title,
    authors,
    year: Number(year),
    venue: one('citation_conference_title'),
    pdf,
  };
}

/** Exact canonical publisher selection only. The default downloader pins public DNS/TLS and refuses redirects. */
export function createPmlrSourceProvider(
  options: {
    fetchFile?: SelectedFileFetcher;
    extract?: typeof extractDocument;
    now?: () => Date;
  } = {},
) {
  const fetchFile =
    options.fetchFile ??
    createSelectedFileFetcher({
      allowedHosts: ['proceedings.mlr.press'],
      maxBytes: PMLR_SOURCE_LIMITS.pdfBytes,
      timeoutMs: PMLR_SOURCE_LIMITS.deadlineMs,
    });
  return async (
    raw: string,
    caller: AbortSignal,
  ): Promise<PreparedSource[]> => {
    const url = canonicalPmlrUrl(raw);
    if (!url) fail('PMLR_URL_REFUSED');
    const deadlineAt = Date.now() + PMLR_SOURCE_LIMITS.deadlineMs;
    const signal = AbortSignal.any([
      caller,
      AbortSignal.timeout(PMLR_SOURCE_LIMITS.deadlineMs),
    ]);
    try {
      signal.throwIfAborted();
      const html = await untilStopped(signal, () =>
        fetchFile(url, signal, { maxBytes: PMLR_SOURCE_LIMITS.metadataBytes }),
      );
      const identity = metadata(html, url);
      const pdf = await untilStopped(signal, () =>
        fetchFile(identity.pdf, signal, {
          maxBytes: PMLR_SOURCE_LIMITS.pdfBytes,
        }),
      );
      if (
        !pdf.byteLength ||
        pdf.byteLength > PMLR_SOURCE_LIMITS.pdfBytes ||
        Buffer.from(pdf.subarray(0, 5)).toString('ascii') !== '%PDF-'
      )
        fail('PMLR_SOURCE_UNAVAILABLE');
      const rawHash = sha(pdf);
      const extracted = extractedDocumentSchema.parse(
        await untilStopped(signal, () =>
          (options.extract ?? extractDocument)(
            { bytes: pdf, mediaType: 'application/pdf' },
            {
              signal,
              deadlineAt,
              maxBytes: PMLR_SOURCE_LIMITS.pdfBytes,
              maxPages: PMLR_SOURCE_LIMITS.pages,
              maxChars: PMLR_SOURCE_LIMITS.characters,
            },
          ),
        ),
      );
      signal.throwIfAborted();
      if (
        extracted.rawContentHash !== rawHash ||
        !extracted.pageCoverage ||
        !extracted.locators.length
      )
        fail('PMLR_SOURCE_UNAVAILABLE');
      const retrievedAt = (options.now ?? (() => new Date()))().toISOString();
      return extracted.locators.map((page): PreparedSource => {
        const physicalPage = Number(page.label.slice(5));
        const text = extracted.text.slice(page.start, page.end);
        const publication = publicationReceiptSchema.parse({
          schemaVersion: 'rai-pmlr-source@1',
          publicationUrl: url,
          pdfUrl: identity.pdf,
          rawPdfSha256: rawHash,
          pdfBytes: pdf.byteLength,
          metadataSha256: sha(html),
          retrievedAt,
          extractorVersion: extracted.extractorVersion,
          extractorConfigHash,
          physicalPage,
          totalPages: extracted.pageCoverage!.totalPages,
          processedPages: extracted.pageCoverage!.processedPages,
          pageTextSha256: sha(text),
        });
        return {
          id:
            'pmlr-' +
            sha(
              JSON.stringify([
                url,
                rawHash,
                physicalPage,
                publication.pageTextSha256,
              ]),
            ),
          title: identity.title,
          work: 'pmlr:' + url + '#sha256=' + rawHash,
          text,
          locator: {
            kind: 'pdf',
            filename: identity.pdf.slice(identity.pdf.lastIndexOf('/') + 1),
            physicalPage,
          },
          access: 'fulltext-window',
          identityOrigin: 'retrieved',
          publication,
          record: {
            title: identity.title,
            authors: [...identity.authors],
            year: identity.year,
            venue: identity.venue,
            type: 'conference-paper',
            doi: null,
            arxivId: null,
            source: 'pmlr',
            sourceUrl: url,
            retrievedAt,
          },
          limitations: [
            'Retrieved original PMLR publication metadata and PDF; no DOI or arXiv equivalence was inferred.',
            'Publication ' +
              url +
              '; PDF SHA-256 ' +
              rawHash +
              '; physical page ' +
              physicalPage +
              ' of ' +
              extracted.pageCoverage!.totalPages +
              '.',
            'PDF extracted text only; graphics, formulas, reading order and scientific support are not certified.',
            'Extracted physical pages: ' +
              extracted.pageCoverage!.processedPages.join(', ') +
              '; empty pages: ' +
              (extracted.pageCoverage!.emptyPages.join(', ') || 'none') +
              '.',
            ...extracted.warnings.map((warning) => 'PMLR_PDF_' + warning),
          ],
        };
      });
    } catch (error) {
      if (signal.aborted)
        fail(caller.aborted ? 'PMLR_CANCELLED' : 'PMLR_SOURCE_UNAVAILABLE');
      if (error instanceof PmlrSourceError) throw error;
      return fail('PMLR_SOURCE_UNAVAILABLE');
    }
  };
}
