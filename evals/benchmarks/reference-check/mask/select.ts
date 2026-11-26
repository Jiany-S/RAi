import { parse, type Entry } from '../../../../src/references/bibtex/index.js';
import {
  CITATION_MARKER,
  type Citation,
  type Project,
} from '../../../../src/references/latex/index.js';
import { retainedSourceFiles } from '../blind/index.js';
import {
  applyEdits,
  commands,
  commentEdits,
  readCommand,
} from '../blind/tex.js';
import { peopleOf, simpleField } from '../inject/metadata.js';
import { createRng } from '../inject/rng.js';
import { citationIntent } from './intent.js';
import type { MaskGold } from './schema.js';

type Target = MaskGold['targets'][number];
export type Work = Target['work'];
export type Popularity = ReadonlyMap<string, number>;
export type Eligibility = 'strict' | 'sentence';
export interface Candidate {
  key: string;
  file: string;
  work: Work;
  occurrences: {
    citation: Citation;
    paragraph: Span;
    othersInSentence: number;
  }[];
  precheck: Target['precheck'];
  intent: Target['intent'];
  popularity: Target['popularity'];
}
interface Span {
  start: number;
  end: number;
}
export interface BibEntry {
  entry: Entry;
  file: string;
}

export function bibliography(project: Project): Map<string, BibEntry[]> {
  const entries = new Map<string, BibEntry[]>();
  for (const file of project.bibliographies) {
    const parsed = parse(project.sources[file]!);
    if (!parsed.ok) throw new Error(`BIB_${parsed.error.code}`);
    for (const entry of parsed.document.allEntries) {
      const group = entries.get(entry.key) ?? [];
      group.push({ entry, file });
      entries.set(entry.key, group);
    }
  }
  return entries;
}

const digit = (char: string) => char >= '0' && char <= '9';
export function arxivId(value: string): string | null {
  const lower = value.trim().toLowerCase();
  const url = URL.parse(lower);
  const raw = (
    url?.hostname === 'arxiv.org'
      ? url.pathname.split('/').slice(2).join('/')
      : lower.startsWith('arxiv:')
        ? lower.slice(6)
        : lower
  ).trim();
  const core = raw.endsWith('.pdf') ? raw.slice(0, -4) : raw;
  const v = core.lastIndexOf('v');
  const base =
    v >= 0 && core.slice(v + 1) && [...core.slice(v + 1)].every(digit)
      ? core.slice(0, v)
      : core;
  const [year, number, ...parts] = base.split('.');
  if (
    !parts.length &&
    year?.length === 4 &&
    (number?.length === 4 || number?.length === 5) &&
    [...year, ...number].every(digit)
  )
    return base;
  const [archive, serial, ...extra] = base.split('/');
  return !extra.length &&
    archive &&
    [...archive].every(
      (char) => (char >= 'a' && char <= 'z') || '.-'.includes(char),
    ) &&
    serial?.length === 7 &&
    [...serial].every(digit)
    ? base
    : null;
}

export const isSpace = (char: string) => char.trim() === '';

export function compactWithOffsets(source: string) {
  const chars: string[] = [];
  const offsets: number[] = [];
  for (let i = 0; i < source.length; i++) {
    const char = source[i]!;
    if (isSpace(char)) {
      if (chars.length && chars.at(-1) !== ' ') {
        chars.push(' ');
        offsets.push(i);
      }
    } else {
      chars.push(char);
      offsets.push(i);
    }
  }
  return { text: chars.join('').trimEnd(), offsets };
}

const sections = new Set([
  'part',
  'chapter',
  'section',
  'subsection',
  'subsubsection',
  'paragraph',
  'subparagraph',
]);
export function paragraphSpans(source: string): Span[] {
  const cuts = new Set([0, source.length]);
  let line = 0;
  for (let i = 0; i < source.length; i++) {
    if (source[i] !== '\n' && source[i] !== '\r') continue;
    const end = i + (source[i] === '\r' && source[i + 1] === '\n' ? 2 : 1);
    if (
      !source.slice(line, i).trim() ||
      source.slice(line, i).trim() === '\\par'
    )
      cuts.add(end);
    line = end;
    i = end - 1;
  }
  for (const { name, at } of commands(source)) {
    if (
      !sections.has(name) &&
      name !== 'begin' &&
      name !== 'end' &&
      name !== 'par'
    )
      continue;
    const command = readCommand(source, at);
    cuts.add(at);
    cuts.add(command.end);
  }
  const order = [...cuts].sort((a, b) => a - b);
  return order.slice(1).map((end, index) => ({ start: order[index]!, end }));
}

export const inSpan = (span: Span, at: number) =>
  span.start <= at && at < span.end;
export const paragraphId = (file: string, span: Span) =>
  `${file}#${span.start}`;

export const endPunctuation = (char: string) =>
  '.,;:!?'.includes(char) && char !== '';
export function maskedSentence(
  citation: Citation,
): { sentence: string; gap: number } | null {
  const index = citation.sentence.indexOf(CITATION_MARKER);
  if (
    index < 0 ||
    citation.sentence.indexOf(
      CITATION_MARKER,
      index + CITATION_MARKER.length,
    ) >= 0
  )
    return null;
  const prefix = citation.sentence.slice(0, index).trimEnd();
  const before = prefix.endsWith('~') ? prefix.slice(0, -1).trimEnd() : prefix;
  const after = citation.sentence
    .slice(index + CITATION_MARKER.length)
    .trimStart();
  if (!before || (after && !endPunctuation(after[0]!))) return null;
  return { sentence: before + after, gap: before.length };
}

const parenthetical = new Set([
  'cite',
  'citep',
  'parencite',
  'autocite',
  'citealp',
]);
const segmenter = new Intl.Segmenter('en', { granularity: 'word' });
function wordIndex(value: string) {
  const words: string[] = [];
  const starts = new Map<number, number>();
  const ends = new Map<number, number>();
  let cursor = 0;
  for (const part of segmenter.segment(value)) {
    if (!part.isWordLike) continue;
    const word = part.segment.normalize('NFKC').toLowerCase();
    words.push(word);
    starts.set(cursor, part.index);
    ends.set(cursor + word.length, part.index + part.segment.length);
    cursor += word.length + 1;
  }
  return { text: words.join(' '), starts, ends };
}

function workOf(entry: Entry): Work {
  const value = (field: string) =>
    simpleField(entry, field)?.value.trim() || null;
  const yearText = value('year') ?? '';
  const year = Number(yearText);
  return {
    title: value('title') ?? '',
    doi: value('doi'),
    arxivId:
      [value('eprint'), value('url')]
        .map((id) => id && arxivId(id))
        .find(Boolean) ?? null,
    year: yearText && Number.isSafeInteger(year) && year > 0 ? year : null,
    authors: peopleOf(entry)
      .map((person) => person.trim())
      .filter(Boolean),
  };
}

export function lookupId(work: Work): string | null {
  if (work.doi) {
    const doi = work.doi.toLowerCase();
    const url = URL.parse(doi);
    const clean =
      url?.hostname === 'doi.org' || url?.hostname === 'dx.doi.org'
        ? url.pathname.slice(1)
        : doi.startsWith('doi:')
          ? doi.slice(4).trim()
          : doi;
    if (clean.startsWith('10.') && clean.includes('/')) return `doi:${clean}`;
  }
  return work.arxivId ? `arxiv:${work.arxivId}` : null;
}

const keyChar = (char: string | undefined) =>
  !!char &&
  (digit(char) ||
    (char.toLowerCase() >= 'a' && char.toLowerCase() <= 'z') ||
    '_:+.-/'.includes(char));

function occursOutside(
  text: string,
  value: string,
  ignored: readonly Span[],
  wholeKey = false,
): boolean {
  for (
    let at = text.indexOf(value);
    at >= 0;
    at = text.indexOf(value, at + 1)
  ) {
    const end = at + value.length;
    if (wholeKey && (keyChar(text[at - 1]) || keyChar(text[end]))) continue;
    if (!ignored.some((span) => at >= span.start && end <= span.end))
      return true;
  }
  return false;
}

export function eligibleCandidates(
  project: Project,
  eligibility: Eligibility = 'strict',
): Candidate[] {
  const entries = bibliography(project);
  const byKey = new Map<string, Citation[]>();
  const byFile = new Map<
    string,
    { paragraphs: Span[]; excluded: Span[]; citations: Citation[] }
  >();
  const citeCommands = new Set(
    project.citations.map((citation) =>
      citation.command.replace('*', '').toLowerCase(),
    ),
  );
  for (const citation of project.citations) {
    const group = byKey.get(citation.key) ?? [];
    group.push(citation);
    byKey.set(citation.key, group);
    let file = byFile.get(citation.file);
    if (!file) {
      const source = project.sources[citation.file]!;
      const excluded = [...commands(source)]
        .filter(({ name }) => sections.has(name) || name.startsWith('caption'))
        .map(({ at }) => readCommand(source, at));
      file = { citations: [], excluded, paragraphs: paragraphSpans(source) };
      byFile.set(citation.file, file);
    }
    file.citations.push(citation);
  }
  const fileWords = new Map(
    retainedSourceFiles(project).map((file) => {
      const input = project.sources[file]!;
      // Leave the citation and bibliography spans valid while hiding stripped TeX comments.
      const source = project.files.includes(file)
        ? applyEdits(
            input,
            commentEdits(input).map((edit) => ({
              ...edit,
              text: ' '.repeat(edit.end - edit.start),
            })),
          ).text
        : input;
      return [
        file,
        { ...wordIndex(source), folded: source.toLowerCase(), source },
      ] as const;
    }),
  );
  const signatures = new Map<string, number>();
  for (const { citations } of byFile.values()) {
    const groups = new Map<number, number>();
    for (const { commandSpan } of citations)
      groups.set(commandSpan.start, (groups.get(commandSpan.start) ?? 0) + 1);
    for (const { file, commandSpan } of citations) {
      const text = compactWithOffsets(
        project.sources[file]!.slice(commandSpan.start, commandSpan.end),
      ).text;
      signatures.set(text, groups.get(commandSpan.start)!);
    }
  }
  const output: Candidate[] = [];
  for (const [key, citations] of byKey) {
    const group = entries.get(key);
    if (group?.length !== 1 || citations.length > 3) continue;
    const entry = group[0]!;
    const work = workOf(entry.entry);
    const title = wordIndex(work.title).text;
    if (!title || (!lookupId(work) && title.split(' ').length < 4)) continue;
    const occurrences: Candidate['occurrences'] = [];
    for (const citation of citations) {
      const file = byFile.get(citation.file)!;
      const othersInSentence = [...commands(citation.sentence)].reduce(
        (count, { name, at }) => {
          if (!citeCommands.has(name.toLowerCase())) return count;
          const command = readCommand(citation.sentence, at);
          return (
            count +
            (signatures.get(citation.sentence.slice(at, command.end)) ?? 1)
          );
        },
        0,
      );
      if (
        !citation.inText ||
        citation.wildcard ||
        citation.sentenceTruncated ||
        !parenthetical.has(citation.command.replace('*', '').toLowerCase()) ||
        !maskedSentence(citation) ||
        file.excluded.some((span) =>
          inSpan(span, citation.commandSpan.start),
        ) ||
        file.citations.some(
          (other) =>
            other !== citation &&
            other.commandSpan.start === citation.commandSpan.start,
        ) ||
        (eligibility === 'strict' && othersInSentence > 0)
      )
        break;
      const paragraph = file.paragraphs.find((span) =>
        inSpan(span, citation.commandSpan.start),
      );
      if (!paragraph) break;
      occurrences.push({ citation, paragraph, othersInSentence });
    }
    if (occurrences.length !== citations.length) continue;
    const identities = [
      work.doi?.toLowerCase(),
      lookupId(work)?.slice(4),
      work.arxivId,
    ].filter((id): id is string => !!id);
    const repeated = [...fileWords].some(([file, index]) => {
      const ownEntry = file === entry.file ? [entry.entry.span] : [];
      const keySpans = [
        ...ownEntry,
        ...citations
          .filter((citation) => citation.file === file)
          .map((citation) => citation.keySpan),
      ];
      if (
        occursOutside(index.source, key, keySpans, true) ||
        identities.some((id) => occursOutside(index.folded, id, ownEntry))
      )
        return true;
      for (
        let at = index.text.indexOf(title);
        at >= 0;
        at = index.text.indexOf(title, at + 1)
      ) {
        const start = index.starts.get(at);
        const end = index.ends.get(at + title.length);
        if (
          start !== undefined &&
          end !== undefined &&
          !ownEntry.some((span) => start >= span.start && end <= span.end)
        )
          return true;
      }
      return false;
    });
    if (repeated) continue;
    const first = occurrences[0]!;
    output.push({
      key,
      file: entry.file,
      work,
      occurrences,
      intent: citationIntent(first.citation.sentence),
      popularity: 'unknown',
      precheck: {
        soleKeyInCommand: true,
        otherCitesInSentence: first.othersInSentence,
        otherCitesInParagraph: byFile
          .get(first.citation.file)!
          .citations.filter(
            (citation) =>
              citation.key !== key &&
              inSpan(first.paragraph, citation.commandSpan.start),
          ).length,
      },
    });
  }
  return output;
}

export function selectTargets(
  candidates: readonly Candidate[],
  limit: number,
  seed: number,
  popularity: Popularity,
): Candidate[] {
  const count = (candidate: Candidate) =>
    popularity.get(lookupId(candidate.work) ?? '');
  const ranked = candidates
    .flatMap((candidate) => {
      const citations = count(candidate);
      return citations === undefined ? [] : [citations];
    })
    .sort((a, b) => a - b);
  const strata = new Map<string, Candidate[]>();
  const rng = createRng(seed, 'mask-selection');
  for (const candidate of candidates) {
    const citations = count(candidate);
    const band =
      citations === undefined
        ? 'unknown'
        : citations <= ranked[Math.ceil(ranked.length / 3) - 1]!
          ? 'low'
          : citations <= ranked[Math.ceil((ranked.length * 2) / 3) - 1]!
            ? 'mid'
            : 'high';
    const key = `${candidate.intent}/${band}`;
    const bucket = strata.get(key) ?? [];
    bucket.push({ ...candidate, popularity: band });
    strata.set(key, bucket);
  }
  const buckets = rng
    .shuffle([...strata.values()])
    .map((bucket) => rng.shuffle(bucket));
  const selected: Candidate[] = [];
  const paragraphs = new Set<string>();
  while (selected.length < limit && buckets.some((bucket) => bucket.length)) {
    for (const bucket of buckets) {
      const next = bucket.shift();
      if (!next) continue;
      const ids = next.occurrences.map(({ citation, paragraph }) =>
        paragraphId(citation.file, paragraph),
      );
      if (ids.some((id) => paragraphs.has(id))) continue;
      selected.push(next);
      for (const id of ids) paragraphs.add(id);
      if (selected.length === limit) break;
    }
  }
  return selected;
}
