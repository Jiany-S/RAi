import { createHash } from 'node:crypto';
import { normalizeArxivId } from '../connectors/arxiv/index.js';
import type { ResolvedRecord } from '../connectors/resolver.js';
import type { SelectedFileFetcher } from '../citation-projects/file-fetch.js';
import {
  extractDocument,
  extractedDocumentSchema,
} from '../documents/extract.js';
import { untilStopped } from '../references/audit/scan.js';
import { digest } from './preparation.js';
import type { PreparedSource } from './preparation.js';

export const arxivPdfLimits = {
  maxBytes: 5 * 1024 * 1024,
  maxPages: 20,
  maxChars: 80000,
  timeoutMs: 18000,
};

function versionedArxivPdfUrl(identifier: string): string | undefined {
  const parsed = normalizeArxivId(identifier);
  // The native download path currently covers the numeric identifier format.
  return parsed && parsed.version !== null && !parsed.id.includes('/')
    ? 'https://arxiv.org/pdf/' + parsed.query
    : undefined;
}

export function selectedArxivPdf(terms: string): string | undefined {
  return /^https:\/\/(?:www\.)?arxiv\.org\/pdf\//iu.test(terms)
    ? versionedArxivPdfUrl(terms)
    : undefined;
}

/** Resolve only pages issued by the archive retrieval adapter. */
export function archivedArxivPdfUrl(
  source: PreparedSource,
): string | undefined {
  if (
    source.identityOrigin !== 'retrieved' ||
    source.locator.kind !== 'pdf' ||
    source.access !== 'fulltext-window' ||
    source.record?.source !== 'arxiv'
  )
    return undefined;
  const url = versionedArxivPdfUrl(source.record.sourceUrl);
  const version = url?.slice('https://arxiv.org/pdf/'.length);
  return version &&
    /^arxiv:[^#]+#sha256=[a-f0-9]{64}$/u.test(source.work) &&
    source.work.startsWith('arxiv:' + version + '#sha256=')
    ? url
    : undefined;
}

export async function readArxivPdf(
  url: string,
  record: ResolvedRecord,
  fetchFile: SelectedFileFetcher,
  caller: AbortSignal,
  extract = extractDocument,
): Promise<PreparedSource[]> {
  caller.throwIfAborted();
  const deadlineAt = Date.now() + arxivPdfLimits.timeoutMs;
  const signal = AbortSignal.any([
    caller,
    AbortSignal.timeout(arxivPdfLimits.timeoutMs),
  ]);
  try {
    const pdf = await untilStopped(signal, () =>
      fetchFile(url, signal, { maxBytes: arxivPdfLimits.maxBytes }),
    );
    if (
      pdf.byteLength > arxivPdfLimits.maxBytes ||
      pdf.subarray(0, 5).toString('ascii') !== '%PDF-'
    )
      return [];
    const hash = createHash('sha256').update(pdf).digest('hex');
    const extracted = extractedDocumentSchema.parse(
      await untilStopped(signal, () =>
        extract(
          { bytes: pdf, mediaType: 'application/pdf' },
          { ...arxivPdfLimits, signal, deadlineAt },
        ),
      ),
    );
    signal.throwIfAborted();
    const coverage = extracted.pageCoverage;
    if (
      extracted.sourceMediaType !== 'application/pdf' ||
      extracted.rawContentHash !== hash ||
      !coverage
    )
      return [];
    const work = url.slice('https://arxiv.org/pdf/'.length);
    return extracted.locators.flatMap((locator): PreparedSource[] => {
      const physicalPage = Number(locator.label.slice(5));
      const text = extracted.text.slice(locator.start, locator.end);
      if (!text.trim() || !coverage.processedPages.includes(physicalPage))
        return [];
      return [
        {
          id: 'arxiv-pdf-' + digest([url, hash, physicalPage, text]),
          title: record.title,
          work: 'arxiv:' + work + '#sha256=' + hash,
          text,
          locator: {
            kind: 'pdf',
            filename: work.split('/').at(-1)! + '.pdf',
            physicalPage,
          },
          record,
          access: 'fulltext-window',
          identityOrigin: 'retrieved',
          limitations: [
            url +
              '; PDF SHA-256 ' +
              hash +
              '; physical page ' +
              physicalPage +
              ' of ' +
              coverage.totalPages +
              '.',
            'Text from the exact arXiv revision. PDF graphics, formulas, and reading order are not certified.',
            ...(extracted.status === 'partial'
              ? [
                  'PDF extraction is partial: ' +
                    extracted.warnings.join(', ') +
                    '.',
                ]
              : []),
          ],
        },
      ];
    });
  } catch {
    caller.throwIfAborted();
    return [];
  }
}
