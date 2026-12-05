import { createHash } from 'node:crypto';
import type { Actor } from '../domain/context.js';
import {
  extractDocument,
  DocumentExtractionError,
} from '../documents/extract.js';
import { readManualProjectZip } from '../connectors/overleaf-git/zip.js';
import { OverleafFailure } from '../connectors/overleaf-git/policy.js';
import {
  prepareSourceFiles,
  SourcePreparationError,
} from './source-preparation.js';
import { HOSTED_MAX_SOURCE_FILES } from '../review-ui/contracts.js';
import {
  hashExtraction,
  MAX_EXTRACTED_BYTES,
  processingOutcomeSchema,
} from './contracts.js';
import type {
  ExtractionData,
  ImportReceipt,
  ProcessingOutcome,
} from './contracts.js';
import type {
  CitationProjectProcessingRepository,
  ProcessingClaim,
} from './repository.js';

const sha = (value: string | Uint8Array) =>
  createHash('sha256').update(value).digest('hex');
// PDF extraction keeps its original bound when source-ZIP storage grows.
const pdfMaxTextBytes = 128 * 1024;
const configHash = sha(
  JSON.stringify({
    maxPages: 50,
    maxBytes: 10 * 1024 * 1024,
    maxTextBytes: pdfMaxTextBytes,
    maxSourceFiles: 40,
    maxSourceBytes: 1000000,
    noOcr: true,
    noTexExecution: true,
  }),
);
const sourceConfigHash = sha(
  JSON.stringify({
    representation: 'reachable-source-zip@2',
    maxSourceFiles: HOSTED_MAX_SOURCE_FILES,
    maxSourceBytes: 1000000,
    maxTextBytes: MAX_EXTRACTED_BYTES,
    noTexExecution: true,
  }),
);
const blocked = (
  errorCode: 'ROOT_SELECTION_REQUIRED' | 'UNSUPPORTED_INPUT',
  limitation: string,
): ProcessingOutcome => ({
  state: 'blocked',
  errorCode,
  limitations: [limitation],
});

function complete(data: ExtractionData): ProcessingOutcome {
  return processingOutcomeSchema.parse({
    state: data.limitations.length ? 'partial' : 'ready',
    extraction: { ...data, derivedHash: hashExtraction(data) },
  });
}

/** Parser-only intake: no model, external resource fetching, TeX execution, OCR or semantic support claim. */
export async function extractCitationUpload(
  claim: ProcessingClaim,
  signal: AbortSignal,
): Promise<ProcessingOutcome> {
  try {
    if (sha(claim.bytes) !== claim.snapshot.rawHash)
      throw new Error('INVALID_STORED_BYTES');
    if (claim.snapshot.mediaType === 'application/pdf') {
      const result = await extractDocument(
        { bytes: claim.bytes, mediaType: 'application/pdf' },
        {
          signal,
          deadlineAt: Date.now() + 10000,
          maxChars: pdfMaxTextBytes,
        },
      );
      const coverage = result.pageCoverage;
      if (!coverage) throw new Error('MISSING_PAGE_COVERAGE');
      // PDF text does not establish inspection of graphics, formulae or reading order.
      const limitations = ['PDF_TEXT_ONLY'];
      for (const warning of result.warnings) limitations.push('PDF_' + warning);
      const last = coverage.processedPages.at(-1) ?? 0;
      if (last < coverage.totalPages)
        limitations.push(
          'PDF_UNPROCESSED_PAGES:' + (last + 1) + '-' + coverage.totalPages,
        );
      for (let index = 0; index < coverage.emptyPages.length; index += 20)
        limitations.push(
          'PDF_NO_TEXT_ON_PAGES:' +
            coverage.emptyPages.slice(index, index + 20).join(','),
        );
      return complete({
        rawHash: claim.snapshot.rawHash,
        extractorVersion: result.extractorVersion + '/pdfjs6.4.299',
        extractorConfigHash: configHash,
        format: 'pdf',
        text: result.text,
        blocks: result.locators.map((locator) => ({
          kind: 'page' as const,
          page: Number(locator.label.slice(5)),
          start: locator.start,
          end: locator.end,
        })),
        limitations,
      });
    }
    const archive = await readManualProjectZip(claim.bytes, { signal });
    const prepared = prepareSourceFiles(archive.files);
    const { project } = prepared;
    const sources = prepared.draft.sources;
    const paths = [...project.files, ...project.bibliographies];
    let text = '',
      bytes = 0;
    const blocks: ExtractionData['blocks'] = [];
    const limitations = [
      'SOURCE_LITERAL_ONLY',
      ...(prepared.excludedFiles
        ? ['SOURCE_UNLINKED_FILES:' + prepared.excludedFiles]
        : []),
      ...new Set(project.warnings.map((warning) => 'LATEX_' + warning.code)),
    ];
    for (const path of [...new Set(paths)]) {
      const content = sources[path];
      if (content === undefined) continue;
      const separator = text ? '\n' : '';
      let piece = '';
      let size = 0;
      for (const character of content) {
        const width = Buffer.byteLength(character);
        if (bytes + separator.length + size + width > MAX_EXTRACTED_BYTES)
          break;
        piece += character;
        size += width;
      }
      if (piece) {
        text += separator;
        const start = text.length;
        text += piece;
        bytes += separator.length + size;
        blocks.push({ kind: 'file', path, start, end: text.length });
      }
      if (piece.length < content.length) {
        limitations.push(
          'SOURCE_TEXT_LIMIT:remaining source text was not extracted',
        );
        break;
      }
    }
    if (!text.trim())
      return {
        state: 'failed',
        errorCode: 'EXTRACTION_FAILED',
        limitations: ['EMPTY_SOURCE_TEXT'],
      };
    if (signal.aborted) throw new DocumentExtractionError('ABORTED');
    return complete({
      rawHash: claim.snapshot.rawHash,
      extractorVersion: 'citation-source-zip@2/yauzl3.4.0',
      extractorConfigHash: sourceConfigHash,
      format: 'source_zip',
      text,
      blocks,
      limitations,
      rootPath: project.root,
    });
  } catch (error) {
    if (signal.aborted)
      return {
        state: 'failed',
        errorCode: 'CANCELLED',
        limitations: ['EXTRACTION_CANCELLED'],
      };
    if (error instanceof SourcePreparationError) {
      if (error.code === 'ROOT_SELECTION_REQUIRED')
        return blocked(
          'ROOT_SELECTION_REQUIRED',
          'ZIP_ROOT_SELECTION_REQUIRED:provide an export with one literal document root',
        );
      if (error.code === 'SOURCE_SELECTION_LIMIT')
        return blocked(
          'UNSUPPORTED_INPUT',
          'SOURCE_SELECTION_LIMIT:the reachable manuscript must contain at most 64 TeX/BibTeX files totaling 1 MB including paths',
        );
      if (error.code === 'SOURCE_SCOPE_AMBIGUOUS')
        return blocked(
          'UNSUPPORTED_INPUT',
          'SOURCE_SCOPE_AMBIGUOUS:ambiguous included paths require a source export with unambiguous literal includes',
        );
      return {
        state: 'failed',
        errorCode: 'ZIP_INVALID',
        limitations: ['LATEX_SOURCE_INVALID'],
      };
    }
    if (error instanceof DocumentExtractionError) {
      if (error.code === 'PDF_ENCRYPTED' || error.code === 'SCANNED_OR_EMPTY')
        return {
          state: 'blocked',
          errorCode: error.code,
          limitations: [error.code],
        };
      if (error.code === 'DEADLINE_EXCEEDED')
        return {
          state: 'failed',
          errorCode: 'DEADLINE_EXCEEDED',
          limitations: ['EXTRACTION_DEADLINE_EXCEEDED'],
        };
      return {
        state: 'failed',
        errorCode: 'PDF_INVALID',
        limitations: ['PDF_TEXT_EXTRACTION_FAILED'],
      };
    }
    if (error instanceof OverleafFailure)
      return error.code === 'limit_exceeded'
        ? blocked(
            'UNSUPPORTED_INPUT',
            'ZIP_EXTRACTION_LIMIT:reduce archive size, expansion or selected text',
          )
        : {
            state: 'failed',
            errorCode: 'ZIP_INVALID',
            limitations: ['ZIP_VALIDATION_FAILED'],
          };
    return {
      state: 'failed',
      errorCode: 'EXTRACTION_FAILED',
      limitations: ['EXTRACTION_FAILED'],
    };
  }
}

/** Durable receipts plus a single bounded worker; polling safely retries scheduling after restart. */
export function createCitationImportProcessor(options: {
  repository: CitationProjectProcessingRepository;
  extract?: typeof extractCitationUpload;
  onFailure?: () => void;
}) {
  const controller = new AbortController();
  const queue = new Map<string, { ownerId: string; importId: string }>();
  let draining: Promise<void> | undefined;
  function kick() {
    if (draining || controller.signal.aborted || !queue.size) return;
    draining = drain().finally(() => {
      draining = undefined;
      kick();
    });
  }
  async function drain() {
    while (!controller.signal.aborted && queue.size) {
      const [key, item] = queue.entries().next().value!;
      try {
        const claim = await options.repository.claimProcessing(
          item.ownerId,
          item.importId,
          controller.signal,
        );
        if (claim) {
          const outcome = await (options.extract ?? extractCitationUpload)(
            claim,
            controller.signal,
          );
          // Shutdown leaves the lease reclaimable instead of permanently failing a valid upload.
          if (!controller.signal.aborted)
            await options.repository.finishProcessing(
              item.ownerId,
              item.importId,
              claim.claimToken,
              outcome,
              controller.signal,
            );
        }
      } catch {
        try {
          options.onFailure?.();
        } catch {
          /* diagnostic observers cannot change durable state */
        }
      } finally {
        queue.delete(key);
      }
    }
  }
  return {
    schedule(actor: Actor, receipt: ImportReceipt) {
      if (
        controller.signal.aborted ||
        !['received', 'processing'].includes(receipt.state)
      )
        return;
      const key = actor.subject + ':' + receipt.id;
      if (queue.has(key) || queue.size >= 32) return;
      queue.set(key, { ownerId: actor.subject, importId: receipt.id });
      kick();
    },
    async idle() {
      while (draining) await draining;
    },
    async close() {
      controller.abort();
      queue.clear();
      await draining;
    },
  };
}
