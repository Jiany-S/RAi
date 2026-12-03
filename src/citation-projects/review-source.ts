import { createHash } from 'node:crypto';
import { readManualProjectZip } from '../connectors/overleaf-git/zip.js';
import type { Draft } from '../references/audit/scan.js';
import type { CurrentReviewSnapshot } from './repository.js';
import { OwnedReviewError } from './review-contracts.js';
import { createSnapshotSourceAccess } from '../review-ui/source-snapshot.js';
import type { SourceSnapshot } from '../review-ui/source-snapshot.js';
import { paperBundle } from './supporting-papers.js';
import { prepareSourceFiles } from './source-preparation.js';
import type { SourceRepresentation } from './source-preparation.js';

export interface OwnedSourceDraft {
  draft: Draft;
  sourceAccess?: ReturnType<typeof createSnapshotSourceAccess>;
  scope: {
    representation?: SourceRepresentation;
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
  // Older saved approvals must retain their original all-file draft/revision exactly.
  const representation = snapshot.extractorVersion?.startsWith(
    'citation-source-zip@2/',
  )
    ? 'reachable-source-zip@2'
    : 'original-source-zip@1';
  let prepared;
  try {
    prepared = prepareSourceFiles(archive.files, representation);
  } catch {
    throw new OwnedReviewError('SOURCE_REVIEW_UNAVAILABLE');
  }
  const { draft, project } = prepared;
  const sources = draft.sources;
  if (project.root !== snapshot.extraction.rootPath)
    throw new OwnedReviewError('SOURCE_ROOT_MISMATCH');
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
      representation,
      root: project.root,
      fileCount: Object.keys(sources).length,
      sourceBytes: prepared.sourceBytes,
      sourceHash: createHash('sha256')
        .update(
          JSON.stringify([
            project.root,
            Object.entries(sources).sort(([a], [b]) =>
              a < b ? -1 : a > b ? 1 : 0,
            ),
          ]),
        )
        .digest('hex'),
      inspectedFiles: [...project.files, ...project.bibliographies],
      limitations: [
        ...new Set(project.warnings.map((warning) => warning.code)),
        ...(prepared.excludedFiles
          ? [
              'Review includes only the ' +
                Object.keys(sources).length +
                ' files reachable from the manuscript root. ' +
                prepared.excludedFiles +
                ' unlinked TeX/BibTeX files remain unchanged in the original ZIP and were not reviewed.',
            ]
          : []),
        ...(sourceAccess ? sourceAccess.limitations : []),
        ...(bundle && !options.suppliedSources
          ? ['supplied-source-bundle-disabled']
          : []),
      ],
    },
  };
}
