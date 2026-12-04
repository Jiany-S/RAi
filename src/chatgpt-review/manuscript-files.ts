import { createHash } from 'node:crypto';
import {
  OverleafFailure,
  safeArchivePath,
  safePath,
} from '../connectors/overleaf-git/policy.js';
import { readManualProjectZip } from '../connectors/overleaf-git/zip.js';
import {
  prepareSourceFiles,
  SourcePreparationError,
} from '../citation-projects/source-preparation.js';
import type { Warning } from '../references/latex/index.js';
import { readProjectArchive, writeProjectArchive } from './project-archive.js';
import { recoverNativeSourceLayout } from './source-layout.js';
import type { NativeSourceBinding } from './source-layout.js';

export const manuscriptFilesLimits = Object.freeze({
  files: 32,
  bytes: 10 * 1024 * 1024,
});

export type ManuscriptFilesErrorCode =
  | 'INVALID_MANUSCRIPT_FILES'
  | 'UNSAFE_MANUSCRIPT_PATH'
  | 'MANUSCRIPT_PATH_CONFLICT'
  | 'MANUSCRIPT_FILES_TOO_LARGE'
  | 'MANUSCRIPT_SOURCE_ENCODING'
  | 'MANUSCRIPT_FORMAT_UNSUPPORTED'
  | 'MANUSCRIPT_ARCHIVE_INVALID'
  | 'CANCELLED';

export class ManuscriptFilesError extends Error {
  constructor(readonly code: ManuscriptFilesErrorCode) {
    super(code);
    this.name = 'ManuscriptFilesError';
  }
}

/** Bytes have already crossed the host's authenticated, bounded file-fetch port. */
export interface SelectedManuscriptFiles {
  files: readonly { filename: string; bytes: Uint8Array }[];
}

export interface ManuscriptFileIssue {
  code: Warning['code'] | SourcePreparationError['code'];
  message: string;
  file?: string;
  line?: number;
  column?: number;
  /** Bounded original command text when it is a simple single-line reference. */
  reference?: string;
}

export interface PreparedManuscriptFiles {
  filename: string;
  mediaType: 'application/pdf' | 'application/zip';
  bytes: Uint8Array;
  inputKind: 'pdf' | 'zip' | 'selected-files';
  /** Preparation only; extraction, evidence assessment and researcher decisions remain separate. */
  state: 'ready' | 'partial' | 'needs-input';
  issues: ManuscriptFileIssue[];
  limitations: string[];
  fileCount: number;
  sourceHashes: { filename: string; sha256: string; byteLength: number }[];
  /** Original upload identity and unchanged bytes, linked to a literal manuscript path. */
  sourceBindings: NativeSourceBinding[];
}

export type SelectedManuscriptFilesPreparer = (
  input: SelectedManuscriptFiles,
  signal: AbortSignal,
) => Promise<PreparedManuscriptFiles>;

const sha256 = (bytes: Uint8Array) =>
  createHash('sha256').update(bytes).digest('hex');
const check = (signal: AbortSignal) => {
  if (signal.aborted) throw new ManuscriptFilesError('CANCELLED');
};
const safe = (path: string) =>
  safeArchivePath(path) &&
  !/[<>"|?*]|[\uD800-\uDBFF](?![\uDC00-\uDFFF])|(?<![\uD800-\uDBFF])[\uDC00-\uDFFF]/u.test(
    path,
  ) &&
  path
    .split('/')
    .every(
      (part) =>
        !/^ |^(?:con|prn|aux|nul|(?:com|lpt)[0-9¹²³]) *(?:\.|$)/iu.test(part),
    );

function sourceText(bytes: Uint8Array): void {
  try {
    const text = new TextDecoder('utf-8', {
      fatal: true,
      ignoreBOM: true,
    }).decode(bytes);
    if (
      text.includes('\0') ||
      text.startsWith('version https://git-lfs.github.com/spec/v1') ||
      !Buffer.from(text, 'utf8').equals(Buffer.from(bytes))
    )
      throw new Error();
  } catch {
    throw new ManuscriptFilesError('MANUSCRIPT_SOURCE_ENCODING');
  }
}

function selected(input: SelectedManuscriptFiles) {
  if (
    !input ||
    typeof input !== 'object' ||
    !Array.isArray(input.files) ||
    !input.files.length
  )
    throw new ManuscriptFilesError('INVALID_MANUSCRIPT_FILES');
  if (input.files.length > manuscriptFilesLimits.files)
    throw new ManuscriptFilesError('MANUSCRIPT_FILES_TOO_LARGE');
  const paths = new Set<string>();
  let total = 0;
  return input.files.map((file) => {
    if (
      !file ||
      typeof file !== 'object' ||
      typeof file.filename !== 'string' ||
      !(file.bytes instanceof Uint8Array)
    )
      throw new ManuscriptFilesError('INVALID_MANUSCRIPT_FILES');
    if (
      !safe(file.filename) ||
      (/\.(tex|bib)$/iu.test(file.filename) && !safePath(file.filename))
    )
      throw new ManuscriptFilesError('UNSAFE_MANUSCRIPT_PATH');
    const key = file.filename.normalize('NFC').toLowerCase();
    if (
      paths.has(key) ||
      [...paths].some(
        (path) => path.startsWith(key + '/') || key.startsWith(path + '/'),
      )
    )
      throw new ManuscriptFilesError('MANUSCRIPT_PATH_CONFLICT');
    paths.add(key);
    total += file.bytes.byteLength;
    if (total > manuscriptFilesLimits.bytes)
      throw new ManuscriptFilesError('MANUSCRIPT_FILES_TOO_LARGE');
    const bytes = Uint8Array.from(file.bytes);
    if (/\.(tex|bib)$/iu.test(file.filename)) sourceText(bytes);
    return { filename: file.filename, bytes };
  });
}

const sourceLimitations = [
  'Only imported files are available. Unlisted dependencies and complete repository inventory were not verified.',
  'Literal LaTeX source is parsed without compilation or execution. Installed packages, custom styles, graphics, macros and compiled layout are not verified.',
];

function recoveryIssue(error: SourcePreparationError): ManuscriptFileIssue {
  const messages = {
    ROOT_SELECTION_REQUIRED:
      'Attach the main .tex file with its referenced files, or one project ZIP containing a single document root. Supplied filenames and paths were preserved; no root was invented.',
    SOURCE_SELECTION_LIMIT:
      'The reachable manuscript exceeds the review source limit. Supply a smaller manuscript selection while retaining its referenced TeX and bibliography files.',
    SOURCE_SCOPE_AMBIGUOUS:
      'Included paths are ambiguous. Supply files with their original relative paths, or one original project ZIP.',
    SOURCE_INVALID:
      'The supplied literal LaTeX source could not be parsed. Supply the original source files or project ZIP; no source repair was applied.',
  };
  return { code: error.code, message: messages[error.code] };
}

function warningIssue(
  warning: Warning,
  sources: Readonly<Record<string, string>>,
): ManuscriptFileIssue {
  const messages: Record<Warning['code'], string> = {
    MISSING_INCLUDE:
      'A referenced TeX file is missing at this source location. Attach it with its original relative path, or provide the original project ZIP.',
    MISSING_BIBLIOGRAPHY:
      'A referenced bibliography is missing at this source location. Attach the original .bib file with its original relative path.',
    INCLUDE_CYCLE: 'A cyclic include was skipped; review coverage is partial.',
    AMBIGUOUS_PATH:
      'Both root-relative and file-relative matches exist; the ambiguous include was skipped.',
    UNSUPPORTED_ARGUMENT:
      'A dynamic or unsupported argument was not resolved. Review covers only literal supported source.',
    UNLOCATED_CITATION:
      'A citation-like macro could not be located safely. Review coverage is partial.',
  };
  const text = sources[warning.file] ?? '';
  const starts = [0];
  for (const match of text.matchAll(/\r\n|\r|\n/gu))
    starts.push(match.index + match[0].length);
  const at = (starts[warning.line - 1] ?? text.length) + warning.column - 1;
  // A source recovery hint, without guessing which bibliography-list member
  // was absent or inventing a normalized dependency path.
  const reference = text
    .slice(at, at + 240)
    .match(
      /^\\(?:input|include|subfile|bibliography|addbibresource)[\t ]*(?:\[[^\]\r\n]*\][\t ]*)?\{[^{}\r\n]*\}/u,
    )?.[0];
  return {
    code: warning.code,
    message: messages[warning.code],
    file: warning.file,
    line: warning.line,
    column: warning.column,
    ...(reference ? { reference } : {}),
  };
}

/**
 * Prepare an ordinary selected upload for the existing owned importer. No network,
 * model, filesystem reads or TeX execution. A single PDF/ZIP is retained byte-for-byte;
 * selected source paths may be linked by the explicit literal-dependency receipt.
 */
export const prepareManuscriptFiles: SelectedManuscriptFilesPreparer = async (
  input,
  caller,
) => {
  const signal = AbortSignal.any([caller, AbortSignal.timeout(30000)]);
  check(signal);
  const files = selected(input);
  const first = files[0]!;
  const sourceHashes = files.map((file) => ({
    filename: file.filename,
    sha256: sha256(file.bytes),
    byteLength: file.bytes.byteLength,
  }));
  const common = {
    fileCount: files.length,
    sourceHashes,
    sourceBindings: [] as NativeSourceBinding[],
  };
  if (files.length === 1 && /\.pdf$/iu.test(first.filename)) {
    if (
      !first.bytes.byteLength ||
      Buffer.from(first.bytes.subarray(0, 1024)).indexOf('%PDF-') < 0
    )
      throw new ManuscriptFilesError('MANUSCRIPT_FORMAT_UNSUPPORTED');
    check(signal);
    return {
      ...common,
      ...first,
      mediaType: 'application/pdf',
      inputKind: 'pdf',
      state: 'ready',
      issues: [],
      limitations: [
        'PDF bytes have not been extracted or reviewed by this preparation step. The owned importer reports page coverage and extraction limitations separately.',
      ],
    };
  }
  const originalZip = files.length === 1 && /\.zip$/iu.test(first.filename);
  if (
    !originalZip &&
    (files.some((file) => /\.zip$/iu.test(file.filename)) ||
      (files.some((file) => /\.pdf$/iu.test(file.filename)) &&
        !files.some((file) => /\.tex$/iu.test(file.filename))))
  )
    throw new ManuscriptFilesError('MANUSCRIPT_FORMAT_UNSUPPORTED');
  let bytes: Uint8Array;
  try {
    const layout = originalZip
      ? { files, sourceBindings: [], issues: [] }
      : recoverNativeSourceLayout(
          files,
          signal,
          (path) => safe(path) && safePath(path),
        );
    // Sort the envelope after explicit path binding; original content stays exact.
    bytes = originalZip
      ? first.bytes
      : writeProjectArchive(
          [...layout.files]
            .sort((a, b) =>
              a.filename < b.filename ? -1 : a.filename > b.filename ? 1 : 0,
            )
            .map((file) => ({
              path: file.filename,
              bytes: file.bytes,
              directory: false,
            })),
        );
    if (bytes.byteLength > manuscriptFilesLimits.bytes)
      throw new ManuscriptFilesError('MANUSCRIPT_FILES_TOO_LARGE');
    await readProjectArchive(bytes, signal);
    const observed = await readManualProjectZip(bytes, { signal });
    check(signal);
    const limitations = [...sourceLimitations];
    if (layout.sourceBindings.length)
      limitations.push(
        'Selected source filenames were linked to unambiguous literal manuscript paths. See sourceBindings for the original upload names, deterministic reasons and unchanged original byte hashes. Source contents were not rewritten.',
      );
    let issues: ManuscriptFileIssue[], state: PreparedManuscriptFiles['state'];
    try {
      const prepared = prepareSourceFiles(observed.files);
      const allIssues = [
        ...prepared.project.warnings.map((warning) =>
          warningIssue(warning, prepared.project.sources),
        ),
        ...layout.issues,
      ];
      issues = allIssues.slice(0, 32);
      if (allIssues.length > issues.length)
        limitations.push(
          'Only the first ' +
            issues.length +
            ' of ' +
            allIssues.length +
            ' preparation issues are shown in this receipt. The owned snapshot retains the parser warning categories.',
        );
      state = issues.length ? 'partial' : 'ready';
    } catch (error) {
      if (!(error instanceof SourcePreparationError)) throw error;
      issues = [recoveryIssue(error)];
      state = 'needs-input';
    }
    check(signal);
    return {
      ...common,
      sourceBindings: layout.sourceBindings,
      filename: originalZip ? first.filename : 'selected-manuscript.zip',
      bytes,
      mediaType: 'application/zip',
      inputKind: originalZip ? 'zip' : 'selected-files',
      state,
      issues,
      limitations,
    };
  } catch (error) {
    check(signal);
    if (error instanceof ManuscriptFilesError) throw error;
    if (error instanceof OverleafFailure && error.code === 'limit_exceeded')
      throw new ManuscriptFilesError('MANUSCRIPT_FILES_TOO_LARGE');
    throw new ManuscriptFilesError('MANUSCRIPT_ARCHIVE_INVALID');
  }
};
