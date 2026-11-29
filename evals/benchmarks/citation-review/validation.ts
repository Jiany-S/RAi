import { createHash } from 'node:crypto';
import { posix } from 'node:path';
import { caseSchema, splitManifestSchema } from './schema.js';
import type { CitationReviewCase, CitationReviewLabels } from './schema.js';

type FileBytes = ReadonlyMap<string, Uint8Array>;

const hash = (bytes: Uint8Array) =>
  createHash('sha256').update(bytes).digest('hex');
const pathText = (value: string) => value.replaceAll('\\', '/').toLowerCase();
const fileReferences = ({
  draft,
  companionFiles,
  sourceAccess,
}: CitationReviewCase) => [
  draft,
  ...companionFiles,
  ...sourceAccess.flatMap(({ source }) => ('path' in source ? [source] : [])),
];

export function validateCaseSplits(cases: readonly CitationReviewCase[]): void {
  const ids = new Set<string>();
  const familySplits = new Map<string, CitationReviewCase['split']>();
  for (const { caseId, paperFamilyId, split } of cases) {
    if (ids.has(caseId)) throw new Error('DUPLICATE_CASE_ID');
    ids.add(caseId);
    const previous = familySplits.get(paperFamilyId);
    if (previous !== undefined && previous !== split)
      throw new Error('PAPER_FAMILY_SPLIT_CONFLICT');
    familySplits.set(paperFamilyId, split);
  }
}

/** Supply only the exact draft text snapshots used for annotation. */
export function validateLabelSpans(
  labels: CitationReviewLabels,
  draftText: ReadonlyMap<string, string>,
): void {
  for (const { file, start, end, claimText } of labels.labels) {
    const text = draftText.get(file);
    if (
      text === undefined ||
      end > text.length ||
      text.slice(start, end) !== claimText
    )
      throw new Error('LABEL_SPAN_MISMATCH');
  }
}

/** Evaluator-only. Include extracted PDF text and any other reviewer-facing projections. */
export function validateCaseInputs(
  input: unknown,
  visibleFiles: FileBytes,
  labelFiles: ReadonlyMap<string, CitationReviewLabels>,
  visibleText: readonly string[] = [],
): CitationReviewCase {
  const reviewCase = caseSchema.safeParse(input);
  if (!reviewCase.success) throw new Error('INVALID_CASE_INPUT');
  const { caseId } = reviewCase.data;
  const removed = [...labelFiles.values()]
    .filter((file) => file.caseId === caseId)
    .flatMap(({ labels }) =>
      labels.flatMap((label) =>
        label.kind === 'unmarked-removal'
          ? [label.removedCitation.key, label.removedCitation.text]
          : [],
      ),
    );
  const labelPaths = [...labelFiles.keys()].map(pathText);
  const labelDirectories = new Set(labelPaths.map(posix.dirname));
  const references = fileReferences(reviewCase.data);
  for (const { path } of references) {
    const directory = posix.dirname(pathText(path));
    if (
      directory.split('/').includes('gold') ||
      labelDirectories.has(directory)
    )
      throw new Error('GOLD_IN_CASE_INPUT');
  }
  const labelPathMarkers = labelPaths.flatMap((file) => [
    file,
    posix.basename(file),
  ]);
  function checkText(text: string): void {
    const normalized = pathText(text);
    if (
      labelPathMarkers.some((path) => normalized.includes(path)) ||
      removed.some((value) => text.includes(value))
    )
      throw new Error('GOLD_IN_CASE_INPUT');
  }

  // Inspect string values directly so JSON escaping cannot hide paths or TeX.
  const pending: unknown[] = [reviewCase.data];
  while (pending.length > 0) {
    const value = pending.pop();
    if (typeof value === 'string') checkText(value);
    else if (value !== null && typeof value === 'object') {
      for (const child of Object.values(value)) pending.push(child);
    }
  }
  for (const [path, bytes] of visibleFiles) {
    checkText(path);
    checkText(Buffer.from(bytes).toString('utf8'));
  }
  for (const text of visibleText) checkText(text);
  if (visibleFiles.size !== new Set(references.map(({ path }) => path)).size)
    throw new Error('CASE_FILE_HASH_MISMATCH');
  for (const { path, sha256 } of references) {
    const bytes = visibleFiles.get(path);
    if (!bytes || hash(bytes) !== sha256)
      throw new Error('CASE_FILE_HASH_MISMATCH');
  }
  return reviewCase.data;
}

/** Pass the complete evaluator-side file inventory for this manifest, excluding the manifest itself. */
export function validateSplitManifest(
  input: unknown,
  cases: readonly CitationReviewCase[],
  files: FileBytes,
): void {
  const manifest = splitManifestSchema.parse(input);
  validateCaseSplits(cases);
  const caseSplits = new Map(cases.map(({ caseId, split }) => [caseId, split]));
  for (const [split, ids] of Object.entries(manifest.splits)) {
    for (const id of ids) {
      if (caseSplits.get(id) !== split)
        throw new Error('MANIFEST_SPLIT_MISMATCH');
      caseSplits.delete(id);
    }
  }
  if (caseSplits.size > 0) throw new Error('MANIFEST_SPLIT_MISMATCH');

  if (!manifest.frozen) return;
  for (const reviewCase of cases) {
    for (const { path, sha256 } of fileReferences(reviewCase)) {
      if (manifest.files[path] !== sha256)
        throw new Error('MANIFEST_FILE_HASH_MISMATCH');
    }
  }
  const entries = Object.entries(manifest.files);
  if (entries.length !== files.size)
    throw new Error('MANIFEST_FILE_HASH_MISMATCH');
  for (const [path, sha256] of entries) {
    const bytes = files.get(path);
    if (!bytes || hash(bytes) !== sha256)
      throw new Error('MANIFEST_FILE_HASH_MISMATCH');
  }
}
