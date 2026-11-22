import { z } from 'zod';
import {
  relativePathSchema,
  citeKeySchema,
  verdictLabels,
  verdictSchema,
  type Verdict,
} from '../schema.js';
import * as bibtex from '../bibtex/index.js';
import * as latex from '../latex/index.js';
import { fileDiff } from './diff.js';

export interface PatchInput {
  readonly sources: Readonly<Record<string, string>>;
  /** Only verdicts explicitly accepted by the caller belong in this array. */
  readonly accepted: readonly Verdict[];
  readonly root?: string;
}
export interface PatchReport {
  readonly schemaVersion: 'reference-check-patch@1';
  readonly counts: Readonly<Record<Verdict['verdict'], number>>;
  readonly accepted: number;
  readonly changedFiles: readonly string[];
  readonly decisions: readonly {
    readonly index: number;
    readonly citeKey: string;
    readonly verdict: Verdict['verdict'];
    readonly action: NonNullable<Verdict['proposedFix']>['action'];
    readonly changedFiles: readonly string[];
  }[];
}
export interface PatchError {
  readonly code:
    | 'INVALID_INPUT'
    | 'LIMIT'
    | 'PARSE'
    | 'UNSAFE_PROJECT'
    | 'TARGET_NOT_FOUND'
    | 'AMBIGUOUS_TARGET'
    | 'STALE_LOCATION'
    | 'CONFLICT'
    | 'REFERENCED_ENTRY'
    | 'EDIT_FAILED';
  readonly message: string;
  readonly verdictIndex?: number;
  readonly file?: string;
}
export type PatchResult =
  | {
      readonly ok: true;
      readonly patch: string;
      readonly proposedSources: Readonly<Record<string, string>>;
      readonly report: PatchReport;
      readonly reportJson: string;
    }
  | { readonly ok: false; readonly error: PatchError };

class Failure extends Error {
  constructor(readonly detail: PatchError) {
    super(detail.message);
  }
}
function fail(
  code: PatchError['code'],
  message: string,
  verdictIndex?: number,
  file?: string,
): never {
  throw new Failure({
    code,
    message,
    ...(verdictIndex === undefined ? {} : { verdictIndex }),
    ...(file === undefined ? {} : { file }),
  });
}
const mb = 1024 * 1024;
const wellFormed = (value: string) =>
  Buffer.from(value, 'utf8').toString('utf8') === value;
function snapshot(input: Readonly<Record<string, string>>) {
  if (!input || typeof input !== 'object' || Array.isArray(input))
    fail('INVALID_INPUT', 'Expected a source map');
  const entries = Object.entries(input);
  if (entries.length > 1000) fail('LIMIT', 'Too many source files');
  let bytes = 0;
  const folded = new Set<string>();
  for (const [file, source] of entries) {
    if (
      !relativePathSchema.safeParse(file).success ||
      /[\x00-\x1f\x7f:]/.test(file) ||
      file.split('/').some((part) => /^\.git$/i.test(part))
    )
      fail('INVALID_INPUT', 'Expected safe project-relative paths');
    if (folded.has(file.toLowerCase()))
      fail('AMBIGUOUS_TARGET', 'Source paths differ only by case');
    folded.add(file.toLowerCase());
    if (
      typeof source !== 'string' ||
      !wellFormed(source) ||
      source.includes('\0')
    )
      fail(
        'INVALID_INPUT',
        'Expected well-formed Unicode text without NUL',
        undefined,
        file,
      );
    const size = Buffer.byteLength(source, 'utf8');
    bytes += size;
    if (size > 2 * mb || bytes > 20 * mb)
      fail('LIMIT', 'Source byte limit exceeded', undefined, file);
  }
  return Object.fromEntries(entries);
}
function parsed(source: string, file: string): bibtex.Document {
  const result = bibtex.parse(source);
  if (!result.ok) fail('PARSE', 'BibTeX parsing failed', undefined, file);
  if (result.document.warnings.length)
    fail(
      'UNSAFE_PROJECT',
      'Duplicate BibTeX entries or fields require review',
      undefined,
      file,
    );
  return result.document;
}
function located(
  sources: Readonly<Record<string, string>>,
  root?: string,
): latex.Project {
  const result = latex.locate(sources, root === undefined ? {} : { root });
  if (!result.ok) fail('PARSE', 'LaTeX inspection failed');
  if (result.project.warnings.length)
    fail('UNSAFE_PROJECT', 'LaTeX inspection warnings require review');
  return result.project;
}
const position = (source: string, offset: number) => {
  const parts = source.slice(0, offset).split(/\r\n|\r|\n/);
  return { line: parts.length, column: parts.at(-1)!.length + 1 };
};
const at = (
  a: { line: number; column: number },
  b: { line: number; column: number },
) => a.line === b.line && a.column === b.column;

/** RC-03 values are literal BibTeX content, retaining grouping and TeX accents. */
function expression(value: string): string {
  if (!wellFormed(value) || /[\x00-\x08\x0b\x0c\x0e-\x1f\x7f]/.test(value))
    fail(
      'INVALID_INPUT',
      'Repair text contains unsupported control characters',
    );
  // setField validates that wrapping produces exactly one complete expression.
  return '{' + value + '}';
}
const inert = (value: unknown) =>
  JSON.stringify(value)
    .replace(/\u2028/g, '\\u2028')
    .replace(/\u2029/g, '\\u2029');

/** Build a review artifact only. Performs no filesystem, process or network IO. */
export function buildPatch(input: PatchInput): PatchResult {
  try {
    if (!input || typeof input !== 'object')
      fail('INVALID_INPUT', 'Expected patch input');
    const sources = snapshot(input.sources);
    const validation = z
      .array(verdictSchema)
      .max(1000)
      .safeParse(input.accepted);
    if (!validation.success)
      fail(
        'INVALID_INPUT',
        'Expected at most 1000 valid accepted RC-03 verdicts',
      );
    const accepted = validation.data;
    const identities = new Set<string>();
    for (const [index, verdict] of accepted.entries()) {
      const loc = verdict.location;
      const identity = JSON.stringify([
        verdict.citeKey,
        loc ? [loc.file, loc.line, loc.column] : null,
      ]);
      if (identities.has(identity))
        fail('CONFLICT', 'Duplicate accepted verdict for one target', index);
      identities.add(identity);
    }
    if (Buffer.byteLength(JSON.stringify(accepted), 'utf8') > 4 * mb)
      fail('LIMIT', 'Accepted verdict byte limit exceeded');
    if (input.root !== undefined && !Object.hasOwn(sources, input.root))
      fail('INVALID_INPUT', 'Selected root is absent');
    const counts = Object.fromEntries(
      verdictLabels.map((label) => [label, 0]),
    ) as Record<Verdict['verdict'], number>;
    for (const verdict of accepted) counts[verdict.verdict]++;
    const active = accepted.some(
      (v) => v.proposedFix && v.proposedFix.action !== 'none',
    );
    let project =
      active && Object.keys(sources).some((file) => file.endsWith('.tex'))
        ? located(sources, input.root)
        : undefined;
    const documents = new Map<string, bibtex.Document>();
    if (active) {
      for (const file of project?.bibliographies ??
        Object.keys(sources).filter((f) => f.endsWith('.bib')))
        documents.set(file, parsed(sources[file]!, file));
    }
    const changedBy = new Map<string, Set<number>>();
    const mark = (file: string, index: number) => {
      const indexes = changedBy.get(file) ?? new Set<number>();
      indexes.add(index);
      changedBy.set(file, indexes);
    };
    const entryFor = (key: string, index: number, file?: string) => {
      const matches = [...documents].flatMap(([path, document]) =>
        document.entries
          .filter((entry) => entry.key === key)
          .map((entry) => ({ file: path, entry })),
      );
      // Even a located entry is unsafe if BibTeX's search path has shadowing keys.
      if (matches.length > 1)
        fail(
          'AMBIGUOUS_TARGET',
          'Key occurs in multiple bibliographies',
          index,
        );
      if (
        matches.length !== 1 ||
        (file !== undefined && matches[0]!.file !== file)
      )
        fail('TARGET_NOT_FOUND', 'Bibliography entry is absent', index, file);
      return matches[0]!;
    };
    const citationFor = (verdict: Verdict, index: number) => {
      const loc = verdict.location;
      if (!loc || !project)
        fail(
          'STALE_LOCATION',
          'Citation repair requires an original TeX location',
          index,
        );
      const matches = project.citations.filter(
        (c) =>
          c.file === loc.file &&
          at(c, loc) &&
          c.key === verdict.citeKey &&
          !c.wildcard,
      );
      if (matches.length !== 1)
        fail(
          'STALE_LOCATION',
          'Citation location and key must identify exactly one original occurrence',
          index,
          loc.file,
        );
      return matches[0]!;
    };
    const bibPlans = new Map<
      string,
      {
        file: string;
        key: string;
        fields: Map<string, { value: string | null; index: number }>;
        removals: number[];
      }
    >();
    const texPlans: {
      citation: latex.Citation;
      replacement: string | null;
      index: number;
    }[] = [];
    const plannedCites = new Set<string>();
    for (const [index, verdict] of accepted.entries()) {
      const fix = verdict.proposedFix;
      if (!fix || fix.action === 'none') continue;
      if (['ok', 'skipped', 'unresolved'].includes(verdict.verdict))
        fail('CONFLICT', 'This verdict does not authorize a repair', index);
      if (verdict.location?.file.endsWith('.tex')) citationFor(verdict, index);
      else if (verdict.location && !verdict.location.file.endsWith('.bib'))
        fail(
          'STALE_LOCATION',
          'Repair location must identify TeX or BibTeX source',
          index,
        );
      if (fix.action === 'replace-key') {
        const citation = citationFor(verdict, index);
        entryFor(fix.key, index);
        texPlans.push({ citation, replacement: fix.key, index });
      } else {
        const target = entryFor(
          verdict.citeKey,
          index,
          verdict.location?.file.endsWith('.bib')
            ? verdict.location.file
            : undefined,
        );
        if (
          verdict.location?.file.endsWith('.bib') &&
          !at(
            position(sources[target.file]!, target.entry.span.start),
            verdict.location,
          )
        )
          fail(
            'STALE_LOCATION',
            'Bibliography location must identify the original entry start',
            index,
            target.file,
          );
        const identity = target.file + '\0' + verdict.citeKey;
        const plan: NonNullable<ReturnType<typeof bibPlans.get>> = bibPlans.get(
          identity,
        ) ?? {
          file: target.file,
          key: verdict.citeKey,
          fields: new Map(),
          removals: [],
        };
        if (fix.action === 'restore-fields') {
          if (plan.removals.length)
            fail(
              'CONFLICT',
              'Entry removal conflicts with field repair',
              index,
            );
          for (const [field, value] of Object.entries(fix.fields)) {
            if (plan.fields.has(field))
              fail('CONFLICT', 'Multiple repairs target the same field', index);
            plan.fields.set(field, {
              value: value === null ? null : expression(value),
              index,
            });
          }
        } else {
          if (plan.fields.size)
            fail(
              'CONFLICT',
              'Entry removal conflicts with field repair',
              index,
            );
          plan.removals.push(index);
          if (verdict.location?.file.endsWith('.tex'))
            texPlans.push({
              citation: citationFor(verdict, index),
              replacement: null,
              index,
            });
        }
        bibPlans.set(identity, plan);
      }
    }
    // Resolve all locations before any edit, and refuse two actions on one cite.
    for (const plan of texPlans) {
      const id = plan.citation.file + '\0' + plan.citation.keySpan.start;
      if (plannedCites.has(id))
        fail('CONFLICT', 'Multiple repairs target one citation', plan.index);
      plannedCites.add(id);
    }
    // Removing one occurrence must never leave other uses pointing at a deleted entry.
    for (const plan of bibPlans.values()) {
      if (!plan.removals.length) continue;
      if (
        Object.keys(sources).some(
          (file) =>
            file.toLowerCase().endsWith('.tex') &&
            !project?.files.includes(file),
        )
      )
        fail(
          'UNSAFE_PROJECT',
          'Entry removal requires citation coverage of every supplied TeX file',
          plan.removals[0],
          plan.file,
        );
      if (
        documents
          .get(plan.file)!
          .entries.find((entry) => entry.key === plan.key)!
          .fields.some((field) => field.name.toLowerCase() === 'ids')
      )
        fail(
          'REFERENCED_ENTRY',
          'Entry aliases require review before removal',
          plan.removals[0],
          plan.file,
        );
      const remaining = project?.citations.some((citation) => {
        if (citation.wildcard) return true;
        const edit = texPlans.find((p) => p.citation === citation);
        return (edit ? edit.replacement : citation.key) === plan.key;
      });
      if (remaining)
        fail(
          'REFERENCED_ENTRY',
          'Entry removal would affect an unremoved citation or wildcard',
          plan.removals[0],
          plan.file,
        );
      for (const [file, document] of documents) {
        for (const entry of document.entries) {
          if (bibPlans.get(file + '\0' + entry.key)?.removals.length) continue;
          for (const field of entry.fields) {
            if (
              !['crossref', 'xref', 'xdata', 'related', 'entryset'].includes(
                field.name.toLowerCase(),
              )
            )
              continue;
            const content = /^(?:\{([^{}]*)\}|"([^"{}]*)")$/.exec(
              field.expression,
            );
            const keys = content
              ? (content[1] ?? content[2]!).split(',').map((key) => key.trim())
              : null;
            if (
              !keys ||
              keys.some((key) => !citeKeySchema.safeParse(key).success)
            )
              fail(
                'REFERENCED_ENTRY',
                'Unsupported bibliography relationship requires review before entry removal',
                plan.removals[0],
                file,
              );
            if (keys.includes(plan.key))
              fail(
                'REFERENCED_ENTRY',
                'A surviving bibliography entry refers to the removed key',
                plan.removals[0],
                file,
              );
          }
        }
      }
    }
    texPlans.sort(
      (a, b) =>
        a.citation.file.localeCompare(b.citation.file) ||
        b.citation.keySpan.start - a.citation.keySpan.start,
    );
    for (const plan of texPlans) {
      const fresh = project!.citations.find(
        (c) =>
          c.file === plan.citation.file &&
          c.key === plan.citation.key &&
          c.keySpan.start === plan.citation.keySpan.start,
      );
      if (!fresh)
        fail(
          'EDIT_FAILED',
          'Citation disappeared during planned edits',
          plan.index,
        );
      const result =
        plan.replacement === null
          ? latex.removeKey(project!, fresh)
          : latex.replaceKey(project!, fresh, plan.replacement);
      if (!result.ok || result.project.warnings.length)
        fail('EDIT_FAILED', 'Citation editor rejected the repair', plan.index);
      if (project!.sources[fresh.file] !== result.project.sources[fresh.file])
        mark(fresh.file, plan.index);
      project = result.project;
    }
    const proposedSources = { ...(project?.sources ?? sources) };
    for (const plan of bibPlans.values()) {
      let document = documents.get(plan.file)!;
      if (plan.removals.length) {
        const result = bibtex.removeEntry(document, plan.key);
        if (!result.ok)
          fail(
            'EDIT_FAILED',
            'Bibliography editor rejected entry removal',
            plan.removals[0],
            plan.file,
          );
        document = result.document;
        for (const index of plan.removals) mark(plan.file, index);
      } else {
        for (const [field, { value, index }] of plan.fields) {
          if (
            value === null &&
            !document.entries
              .find((e) => e.key === plan.key)!
              .fields.some((f) => f.name.toLowerCase() === field)
          )
            continue;
          const result =
            value === null
              ? bibtex.removeField(document, plan.key, field)
              : bibtex.setField(document, plan.key, field, value);
          if (!result.ok)
            fail(
              'EDIT_FAILED',
              'Bibliography editor rejected field repair',
              index,
              plan.file,
            );
          if (document.source !== result.document.source)
            mark(plan.file, index);
          document = result.document;
        }
      }
      documents.set(plan.file, document);
      proposedSources[plan.file] = document.source;
    }
    const changedFiles = Object.keys(sources)
      .filter((file) => sources[file] !== proposedSources[file])
      .sort();
    const fragments: string[] = [];
    let patchBytes = 0;
    for (const file of changedFiles) {
      if (
        (sources[file]!.match(/\n/g)?.length ?? 0) > 100_000 ||
        (proposedSources[file]!.match(/\n/g)?.length ?? 0) > 100_000
      )
        fail('LIMIT', 'Changed file has too many lines', undefined, file);
      const comments = [
        'RC24 accepted repairs; annotation applies to the following hunk.',
      ];
      for (const index of changedBy.get(file) ?? []) {
        const verdict = accepted[index]!;
        comments.push(
          `verdict[${index}]: ${inert(verdict.verdict)}; citeKey: ${inert(verdict.citeKey)}`,
          `confidence (RC03 probability): ${inert(verdict.probability)}`,
          `quoted evidence: ${inert(verdict.evidence)}`,
          `index records: ${inert(verdict.indexRecords)}`,
        );
      }
      const fragment = fileDiff(
        file,
        sources[file]!,
        proposedSources[file]!,
        comments,
      );
      patchBytes += Buffer.byteLength(fragment, 'utf8');
      if (patchBytes > 64 * mb) fail('LIMIT', 'Patch byte limit exceeded');
      fragments.push(fragment);
    }
    const report: PatchReport = {
      schemaVersion: 'reference-check-patch@1',
      counts,
      accepted: accepted.length,
      changedFiles,
      decisions: accepted.map((verdict, index) => ({
        index,
        citeKey: verdict.citeKey,
        verdict: verdict.verdict,
        action: verdict.proposedFix?.action ?? 'none',
        changedFiles: changedFiles.filter((file) =>
          changedBy.get(file)?.has(index),
        ),
      })),
    };
    return {
      ok: true,
      patch: fragments.join(''),
      proposedSources,
      report,
      reportJson: JSON.stringify(report, null, 2) + '\n',
    };
  } catch (cause) {
    if (cause instanceof Failure) return { ok: false, error: cause.detail };
    throw cause;
  }
}
