import { parse, removeEntry } from '../../../../src/references/bibtex/index.js';
import {
  locate,
  removeKey,
  type Project,
  type Citation,
} from '../../../../src/references/latex/index.js';
import { blindPaper, type BlindOptions } from '../blind/index.js';
import { renameCitations } from '../blind/keys.js';
import {
  applyEdits,
  commands,
  commentEdits,
  readCommand,
  type Argument,
} from '../blind/tex.js';
import { simpleField } from '../inject/metadata.js';
import {
  contentFingerprint,
  denyListSchema,
  type DenyList,
} from '../run/leak-guard.js';
import {
  GOLD_SCHEMA_VERSION,
  goldManifestSchema,
  type GoldItem,
} from '../schema.js';
import {
  MASK_SCHEMA_VERSION,
  maskGoldSchema,
  type MaskGold,
} from './schema.js';
import {
  arxivId,
  bibliography,
  compactWithOffsets,
  eligibleCandidates,
  endPunctuation,
  inSpan,
  isSpace,
  maskedSentence,
  paragraphId,
  paragraphSpans,
  selectTargets,
  type Candidate,
  type Eligibility,
  type Popularity,
} from './select.js';

export interface MaskOptions {
  paper: MaskGold['paper'];
  seed: number;
  targets: number;
  mode: MaskGold['mode'];
  eligibility?: Eligibility;
  root?: string;
  popularity?: Popularity;
  names?: BlindOptions['names'];
}

type Target = MaskGold['targets'][number];
interface SheetRow {
  id: string;
  paragraph: string;
  title: string;
  remainingTitles: string[];
}
interface MaskReport {
  eligibility: Eligibility;
  eligible: number;
  requested: number;
  unrelocated: number;
  popularityUnavailable: boolean;
  rows: SheetRow[];
}
export type MaskResult =
  | {
      ok: true;
      files: Record<string, string>;
      gold: MaskGold;
      deny: DenyList;
      report: MaskReport;
    }
  | { ok: false; error: { code: string } };

class MaskFailure extends Error {}

function located(files: Readonly<Record<string, string>>, root?: string) {
  const result = locate(files, root ? { root } : {});
  if (!result.ok) throw new MaskFailure(`LOCATE_${result.error.code}`);
  return result.project;
}

const body = (text: string, arg: Argument) =>
  text.slice(arg.start + 1, arg.end - 1);

function sourceIdentity(project: Project, paper: MaskGold['paper']): DenyList {
  let title = '';
  const paragraphs: string[] = [];
  for (const file of project.files) {
    const raw = project.sources[file]!;
    const text = applyEdits(raw, commentEdits(raw)).text;
    const parsed = [...commands(text)].map(({ at }) => readCommand(text, at));
    const required = (command: ReturnType<typeof readCommand>) =>
      command.args.filter((arg) => arg.kind === 'required');
    for (const [index, command] of parsed.entries()) {
      const argument = required(command)[0];
      if (!argument) continue;
      const value = body(text, argument);
      if (!title && ['title', 'icmltitle'].includes(command.name))
        title = value;
      if (command.name === 'abstract') paragraphs.push(value);
      if (command.name === 'begin' && value === 'abstract') {
        const end = text.indexOf('\\end{abstract}', command.end);
        if (end >= 0) paragraphs.push(text.slice(command.end, end));
      }
      if (
        ['section', 'chapter'].includes(command.name) &&
        value.trim().toLowerCase().startsWith('introduction')
      ) {
        const next = parsed
          .slice(index + 1)
          .find((entry) => ['section', 'chapter'].includes(entry.name));
        paragraphs.push(text.slice(command.end, next?.start ?? text.length));
      }
    }
    const filename = file.split('/').at(-1)?.toLowerCase() ?? '';
    if (['abstract.tex', 'intro.tex', 'introduction.tex'].includes(filename))
      paragraphs.push(text);
  }
  if (!title) throw new MaskFailure('MASK_SOURCE_TITLE_MISSING');
  const titleCommand = [...commands(title)];
  if (
    titleCommand.length === 1 &&
    title.trim() === `\\${titleCommand[0]!.name}`
  ) {
    for (const file of project.files) {
      let resolved: string | undefined;
      const text = project.sources[file]!;
      for (const { name, at } of commands(text)) {
        if (!['newcommand', 'renewcommand', 'providecommand'].includes(name))
          continue;
        const args = readCommand(text, at).args.filter(
          (arg) => arg.kind === 'required',
        );
        if (args[0] && args[1] && body(text, args[0]).trim() === title.trim()) {
          resolved = body(text, args[1]);
          break;
        }
      }
      if (resolved) {
        title = resolved;
        break;
      }
    }
  }
  const prose = paragraphs.map((paragraph) => {
    const edits = [...commands(paragraph)].map(({ name, at }) =>
      name.toLowerCase().includes('cite')
        ? { start: at, end: readCommand(paragraph, at).end, text: ' ' }
        : { start: at, end: at + 1 + name.length, text: ' ' },
    );
    return applyEdits(paragraph, edits).text;
  });
  const id = arxivId(paper.id);
  return denyListSchema.parse({
    arxivIds: id
      ? [
          id,
          ...Array.from({ length: paper.version }, (_, n) => `${id}v${n + 1}`),
        ]
      : [],
    doi: id ? `10.48550/arXiv.${id}` : null,
    openAlexId: null,
    semanticScholarId: null,
    dblpKey: null,
    openReviewForumId: null,
    title,
    fingerprints: [...new Set(prose.flatMap(contentFingerprint))].sort(),
  });
}

function controls(project: Project, options: MaskOptions) {
  const entries = bibliography(project);
  const byKey = new Map<string, Citation>();
  for (const citation of project.citations)
    if (!citation.wildcard && entries.has(citation.key))
      byKey.set(citation.key, citation);
  if (!byKey.size) throw new MaskFailure('MASK_NO_CONTROL_ENTRIES');
  const items: GoldItem[] = [...byKey.values()].map((citation, index) => ({
    id: `c${index + 1}`,
    kind: 'control',
    // Blinding reads the true entry position back from the parsed bibliography.
    location: citation.keyLocation,
    citeKey: citation.key,
    original: null,
    injected: null,
    goldRepair: { action: 'none' },
  }));
  return goldManifestSchema.parse({
    schemaVersion: GOLD_SCHEMA_VERSION,
    paper: options.paper,
    seed: options.seed,
    view: 'V0',
    items,
  });
}

function removeTargets(
  original: Project,
  selected: readonly Candidate[],
): Project {
  let project = original;
  const edits = selected
    .flatMap(({ occurrences }) => occurrences.map(({ citation }) => citation))
    .sort(
      (a, b) =>
        a.file.localeCompare(b.file) ||
        b.commandSpan.start - a.commandSpan.start,
    );
  for (const citation of edits) {
    const result = removeKey(project, citation);
    if (!result.ok) throw new MaskFailure(`MASK_REMOVE_${result.error.code}`);
    project = result.project;
    const text = project.sources[citation.file]!;
    const at = citation.commandSpan.start;
    const before = text[at - 1];
    const after = text[at];
    if (
      before &&
      (before === '~' ||
        (isSpace(before) &&
          endPunctuation(after ?? '') &&
          before !== '\n' &&
          before !== '\r'))
    )
      project = located(
        {
          ...project.sources,
          [citation.file]: text.slice(0, at - 1) + text.slice(at),
        },
        project.root,
      );
  }
  const files = { ...project.sources };
  for (const candidate of selected) {
    const doc = parse(files[candidate.file]!);
    if (!doc.ok) throw new MaskFailure(`BIB_${doc.error.code}`);
    const removed = removeEntry(doc.document, candidate.key);
    if (!removed.ok) throw new MaskFailure(`MASK_BIB_${removed.error.code}`);
    files[candidate.file] = removed.document.source;
  }
  return located(files, original.root);
}

function blind(project: Project, options: MaskOptions) {
  const result = blindPaper(
    { ...project.sources },
    controls(project, options),
    {
      root: project.root,
      seed: options.seed,
      limits: { scrambleShare: 0 },
      ...(options.names ? { names: options.names } : {}),
    },
  );
  if (!result.ok) throw new MaskFailure(result.error.code);
  return result;
}

function probePosition(project: Project, file: string, offset: number) {
  let key = 'mask-position-probe';
  while (project.citations.some((citation) => citation.key === key)) key += 'x';
  const text = project.sources[file]!;
  const probe = located(
    {
      ...project.sources,
      [file]: text.slice(0, offset) + `\\cite{${key}}` + text.slice(offset),
    },
    project.root,
  );
  const citation = probe.citations.find(
    (item) => item.key === key && item.file === file,
  );
  if (!citation) return null;
  return { file, line: citation.line, column: citation.column };
}

function blindedSentence(
  citation: Citation,
  keymap: ReadonlyMap<string, string>,
) {
  const original = maskedSentence(citation)!;
  const gapMarker = '⟪mask gap position⟫';
  if (original.sentence.includes(gapMarker)) return null;
  const source =
    original.sentence.slice(0, original.gap) +
    gapMarker +
    original.sentence.slice(original.gap);
  const header = '\\documentclass{article}\n\\begin{document}\n';
  const tail = '\n\\end{document}\n';
  const result = locate({ 'probe.tex': header + source + tail });
  if (!result.ok) return null;
  const text = renameCitations(result.project, keymap)
    .get('probe.tex')!
    .text.slice(header.length, -tail.length);
  const gap = text.indexOf(gapMarker);
  return {
    sentence: text.slice(0, gap) + text.slice(gap + gapMarker.length),
    gap,
  };
}

function relocate(
  project: Project,
  candidate: Candidate,
  keymap: ReadonlyMap<string, string>,
) {
  const occurrences: Target['occurrences'] = [];
  let claim: Target['claim'] | undefined;
  let paragraphWithGap = '';
  let remainingTitles: string[] = [];
  const seen = new Set<string>();
  for (const { citation, othersInSentence } of candidate.occurrences) {
    const { file } = citation;
    const source = project.sources[file];
    if (source === undefined) return null;
    const match = othersInSentence
      ? blindedSentence(citation, keymap)
      : maskedSentence(citation);
    if (!match) return null;
    const { sentence, gap } = match;
    const compact = compactWithOffsets(source);
    const at = compact.text.indexOf(sentence);
    if (at < 0 || compact.text.indexOf(sentence, at + 1) >= 0) return null;
    const start = compact.offsets[at]!;
    const end = compact.offsets[at + gap - 1]! + 1;
    const position = probePosition(project, file, end);
    const identity = `${file}:${end}`;
    if (!position || seen.has(identity)) return null;
    seen.add(identity);
    occurrences.push({ ...position, sentence });
    if (claim) continue;
    const paragraph = paragraphSpans(source).find((span) =>
      inSpan(span, start),
    );
    const claimPosition = probePosition(project, file, start);
    if (!paragraph || !claimPosition) return null;
    claim = {
      ...claimPosition,
      sentence,
      paragraphId: paragraphId(file, paragraph),
    };
    paragraphWithGap =
      source.slice(paragraph.start, end) +
      ' ⟨gap⟩ ' +
      source.slice(end, paragraph.end);
    const entries = bibliography(project);
    remainingTitles = project.citations
      .filter(
        (remaining) =>
          remaining.file === file &&
          remaining.inText &&
          inSpan(paragraph, remaining.commandSpan.start),
      )
      .map(({ key }) => {
        const entry = entries.get(key)?.[0]?.entry;
        return (entry && simpleField(entry, 'title')?.value) || key;
      });
  }
  return {
    claim: claim!,
    occurrences,
    paragraph: paragraphWithGap,
    remainingTitles,
  };
}

export function maskPaper(
  sources: Readonly<Record<string, string>>,
  options: MaskOptions,
): MaskResult {
  try {
    const original = located(sources, options.root);
    const deny = sourceIdentity(original, options.paper);
    const eligibility = options.eligibility ?? 'strict';
    const candidates =
      options.mode === 'control'
        ? []
        : eligibleCandidates(original, eligibility);
    const maxTargets = Math.min(
      options.targets,
      controls(original, options).items.length - 1,
    );
    let available = candidates;
    let unrelocated = 0;
    for (;;) {
      const selected = selectTargets(
        available,
        maxTargets,
        options.seed,
        options.popularity ?? new Map(),
      );
      const { files, keymap } = blind(
        removeTargets(original, selected),
        options,
      );
      const keys = new Map(Object.entries(keymap));
      const view = located(files, original.root);
      const targets: Target[] = [];
      const rows: SheetRow[] = [];
      const rejected = new Set<string>();
      for (const candidate of selected) {
        const final = relocate(view, candidate, keys);
        if (!final) {
          rejected.add(candidate.key);
          continue;
        }
        const id = `m${String(targets.length + 1).padStart(2, '0')}`;
        targets.push({
          id,
          work: candidate.work,
          claim: final.claim,
          occurrences: final.occurrences,
          precheck: candidate.precheck,
          intent: candidate.intent,
          popularity: candidate.popularity,
          adjudication: {
            status: 'pending',
            originalQuestionable: false,
            annotators: [],
            kappaSample: false,
          },
        });
        rows.push({
          id,
          paragraph: final.paragraph,
          title: candidate.work.title,
          remainingTitles: final.remainingTitles,
        });
      }
      if (rejected.size) {
        unrelocated += rejected.size;
        available = available.filter(({ key }) => !rejected.has(key));
        continue;
      }
      const gold = maskGoldSchema.parse({
        schemaVersion: MASK_SCHEMA_VERSION,
        paper: options.paper,
        seed: options.seed,
        mode: options.mode,
        targets,
      });
      return {
        ok: true,
        files,
        gold,
        deny,
        report: {
          eligibility,
          eligible: candidates.length,
          unrelocated,
          rows,
          requested: options.targets,
          popularityUnavailable: !options.popularity?.size,
        },
      };
    }
  } catch (error) {
    if (error instanceof MaskFailure)
      return { ok: false, error: { code: error.message } };
    throw error;
  }
}
