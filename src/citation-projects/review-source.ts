import { createHash } from 'node:crypto';
import { readManualProjectZip } from '../connectors/overleaf-git/zip.js';
import { locate } from '../references/latex/index.js';
import type { Draft } from '../references/audit/scan.js';
import { draftInput } from '../review-ui/contracts.js';
import type { CurrentReviewSnapshot } from './repository.js';
import { OwnedReviewError } from './review-contracts.js';
import { createSnapshotSourceAccess } from '../review-ui/source-snapshot.js';
import type { SourceSnapshot } from '../review-ui/source-snapshot.js';
import { paperBundle } from './supporting-papers.js';

export interface OwnedSourceDraft {
  draft: Draft;
  sourceAccess?: ReturnType<typeof createSnapshotSourceAccess>;
  scope: {
    root: string;
    fileCount: number;
    sourceBytes: number;
    sourceHash: string;
    inspectedFiles: string[];
    limitations: string[];
  };
}
/** Re-read original authorized bytes. Never reconstruct TeX from PDF/extraction blocks. */
export async function readOwnedSourceDraft(
  access: CurrentReviewSnapshot,
  signal: AbortSignal,
  options: { suppliedSources?: boolean } = {},
): Promise<OwnedSourceDraft> {
  const snapshot = access.snapshot;
  if (
    snapshot.mediaType !== 'application/zip' ||
    snapshot.extraction?.format !== 'source_zip'
  )
    throw new OwnedReviewError('REVIEW_FORMAT_UNSUPPORTED');
  const bytes = access.archive;
  if (
    !bytes ||
    bytes.byteLength !== snapshot.byteLength ||
    createHash('sha256').update(bytes).digest('hex') !== snapshot.rawHash
  )
    throw new OwnedReviewError('SOURCE_REVIEW_UNAVAILABLE');
  let archive;
  try {
    archive = await readManualProjectZip(bytes, { signal });
  } catch {
    throw new OwnedReviewError(
      signal.aborted ? 'CANCELLED' : 'SOURCE_REVIEW_UNAVAILABLE',
    );
  }
  const selected = archive.files.filter((file) =>
    /\.(tex|bib)$/i.test(file.path),
  );
  if (
    !selected.length ||
    selected.length > 40 ||
    selected.reduce((total, file) => total + file.bytes.byteLength, 0) > 1000000
  )
    throw new OwnedReviewError('SOURCE_REVIEW_UNAVAILABLE');
  const sources: Record<string, string> = {};
  for (const file of selected) {
    // Retain UTF-8 BOMs and CRLF exactly; no replacement decoding or normalization.
    const text = new TextDecoder('utf-8', {
      fatal: true,
      ignoreBOM: true,
    }).decode(file.bytes);
    if (!Buffer.from(text, 'utf8').equals(Buffer.from(file.bytes)))
      throw new OwnedReviewError('SOURCE_REVIEW_UNAVAILABLE');
    sources[file.path] = text;
  }
  const found = locate(sources);
  if (!found.ok) throw new OwnedReviewError('SOURCE_REVIEW_UNAVAILABLE');
  if (found.project.root !== snapshot.extraction.rootPath)
    throw new OwnedReviewError('SOURCE_ROOT_MISMATCH');
  const parsed = draftInput.safeParse({ sources, root: found.project.root });
  if (!parsed.success) throw new OwnedReviewError('SOURCE_REVIEW_UNAVAILABLE');
  const draft: Draft = {
    sources: parsed.data.sources,
    root: found.project.root,
  };
  const bundle = archive.files.find((file) => file.path === 'rai-sources.txt');
  let sourceAccess: OwnedSourceDraft['sourceAccess'];
  if (options.suppliedSources && (bundle || access.supportingPapers?.length)) {
    try {
      const base = bundle
        ? (JSON.parse(
            new TextDecoder('utf-8', { fatal: true }).decode(bundle.bytes),
          ) as SourceSnapshot)
        : undefined;
      const supplied = createSnapshotSourceAccess(
        paperBundle(access.supportingPapers ?? [], base),
      );
      sourceAccess = {
        ...supplied,
        limitations: Object.freeze([
          ...supplied.limitations,
          ...(access.supportingPapers ?? []).map(
            (p) =>
              p.filename +
              ' (uploaded ' +
              p.createdAt +
              '): ' +
              p.projection.status +
              '; available physical pages ' +
              p.projection.pages.map((page) => page.page).join(', ') +
              ' of ' +
              (p.projection.extraction?.pageCoverage?.totalPages ?? 0) +
              '; pages with no text ' +
              (p.projection.extraction?.pageCoverage?.emptyPages.join(', ') ||
                'none') +
              '. ' +
              p.projection.limitations.join(' '),
          ),
        ]),
      };
    } catch {
      throw new OwnedReviewError('REVIEW_SOURCE_BUNDLE_INVALID');
    }
  }
  return {
    draft,
    ...(sourceAccess ? { sourceAccess } : {}),
    scope: {
      root: found.project.root,
      fileCount: selected.length,
      sourceBytes: selected.reduce(
        (total, file) => total + file.bytes.byteLength,
        0,
      ),
      sourceHash: createHash('sha256')
        .update(
          JSON.stringify([
            found.project.root,
            Object.entries(sources).sort(([a], [b]) =>
              a < b ? -1 : a > b ? 1 : 0,
            ),
          ]),
        )
        .digest('hex'),
      inspectedFiles: [...found.project.files, ...found.project.bibliographies],
      limitations: [
        ...new Set(found.project.warnings.map((warning) => warning.code)),
        ...(sourceAccess ? sourceAccess.limitations : []),
        ...(bundle && !options.suppliedSources
          ? ['supplied-source-bundle-disabled']
          : []),
      ],
    },
  };
}
