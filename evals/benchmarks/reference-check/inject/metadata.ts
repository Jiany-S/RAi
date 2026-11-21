// E2: wrong metadata on a real entry (RC-04). Every function returns the new
// field contents, or null when the entry cannot take that change.
import type { Entry } from '../../../../src/references/bibtex/index.js';
import type { BibField } from '../schema.js';
import { decodeValue, type ValueStyle } from './bibvalue.js';
import { CONFERENCES, GIVEN_NAMES, JOURNALS, SURNAMES } from './fabricate.js';
import { drawName, formatName, usable, type NameParts } from './names.js';
import type { Rng } from './rng.js';

export const E2_KINDS = [
  'E2-authors',
  'E2-year',
  'E2-title',
  'E2-venue',
  'E2-id',
] as const;
export type E2Kind = (typeof E2_KINDS)[number];

export interface Mutation {
  field: BibField;
  original: string;
  injected: string;
  style: ValueStyle;
}
export interface MutationContext {
  /** Titles from other papers' bibliographies. */
  titles: readonly string[];
  /** Titles in this paper's bibliography; a swapped title must not match one. */
  ownTitles: readonly string[];
  /** Identifier values from other entries, by field. */
  ids: Readonly<Record<'doi' | 'eprint', readonly string[]>>;
  maxYear: number;
  /** Parts of other papers' author names, for E2-authors (`names.ts`). */
  names?: NameParts;
}

export const normalizeText = (value: string) =>
  value
    .toLowerCase()
    .replace(/[^\p{L}\p{N}]+/gu, ' ')
    .trim();

/** A field whose expression is one literal: braces, quotes or a number. */
export function simpleField(entry: Entry, name: string) {
  const field = entry.fields.find((f) => f.name.toLowerCase() === name);
  if (!field) return null;
  const decoded = decodeValue(field.expression);
  if (!decoded || decoded.style === 'concat' || !decoded.value.trim())
    return null;
  return decoded;
}

interface Piece {
  text: string;
  start: number;
  end: number;
}
/** Authors split on the word `and` outside braces, with their offsets. */
export function splitAuthors(value: string): Piece[] {
  const pieces: Piece[] = [];
  let depth = 0;
  let start = 0;
  const separator = /\s+and\s+/iy;
  for (let i = 0; i < value.length; i++) {
    const c = value[i]!;
    if (c === '\\') i++;
    else if (c === '{') depth++;
    else if (c === '}') depth--;
    else if (depth === 0 && /\s/.test(c)) {
      separator.lastIndex = i;
      const match = separator.exec(value);
      if (match) {
        pieces.push({ text: value.slice(start, i), start, end: i });
        start = i + match[0].length;
        i = start - 1;
      }
    }
  }
  pieces.push({ text: value.slice(start), start, end: value.length });
  return pieces;
}

const isOthers = (piece: Piece) => piece.text.trim().toLowerCase() === 'others';
const isBraced = (piece: Piece) => /^\s*\{.*\}\s*$/s.test(piece.text);

function surnameSpan(piece: Piece): { start: number; end: number } | null {
  if (isOthers(piece) || isBraced(piece)) return null;
  const comma = piece.text.indexOf(',');
  const raw =
    comma >= 0
      ? { start: 0, end: comma }
      : {
          start: piece.text.trimEnd().lastIndexOf(' ') + 1,
          end: piece.text.trimEnd().length,
        };
  const text = piece.text.slice(raw.start, raw.end);
  const lead = text.length - text.trimStart().length;
  const trimmed = text.trim();
  // Plain surnames only: braces and TeX accents are left alone.
  if (!/^[\p{L}][\p{L}'\- ]*$/u.test(trimmed)) return null;
  return {
    start: piece.start + raw.start + lead,
    end: piece.start + raw.start + lead + trimmed.length,
  };
}

/** The authors of an entry, one string each, when the field is a literal. */
export function peopleOf(entry: Entry): string[] {
  const authors = simpleField(entry, 'author');
  return authors ? splitAuthors(authors.value).map((piece) => piece.text) : [];
}

/**
 * The family name that replaces the one at `span`: a real-name part when
 * `names` has enough, else the template name `fresh`. Real parts come from a
 * separate stream, so the caller's other draws do not move.
 */
function newSurname(
  value: string,
  piece: Piece,
  span: { start: number; end: number },
  fresh: string,
  rng: Rng,
  names: NameParts | undefined,
) {
  if (!usable(names)) return fresh;
  const rest = `${value.slice(piece.start, span.start)} ${value.slice(span.end, piece.end)}`;
  return (
    drawName(rng.fork('name'), names, {
      authors: value,
      given: rest,
      oneWord: !piece.text.includes(','),
    })?.family ?? fresh
  );
}

/**
 * One plain surname replaced by one the value does not contain: a family name
 * from `names` when it has enough parts, else one from the template list.
 */
export function replaceSurname(
  value: string,
  rng: Rng,
  names?: NameParts,
): string | null {
  const present = normalizeText(value);
  const fresh = rng
    .shuffle(SURNAMES)
    .find((name) => !present.includes(name.toLowerCase()));
  const spans = splitAuthors(value)
    .filter((piece) => !isOthers(piece))
    .map((piece) => ({ piece, span: surnameSpan(piece) }))
    .filter(
      (s): s is { piece: Piece; span: { start: number; end: number } } =>
        s.span !== null,
    );
  if (!fresh || !spans.length) return null;
  const { piece, span } = rng.pick(spans);
  return (
    value.slice(0, span.start) +
    newSurname(value, piece, span, fresh, rng, names) +
    value.slice(span.end)
  );
}

function mutateAuthors(
  value: string,
  rng: Rng,
  names?: NameParts,
): string | null {
  const pieces = splitAuthors(value);
  const people = pieces.filter((piece) => !isOthers(piece));
  if (!people.length) return null;
  const present = normalizeText(value);
  const fresh = rng
    .shuffle(SURNAMES)
    .find((name) => !present.includes(name.toLowerCase()));
  if (!fresh) return null;
  const withComma = people[0]!.text.includes(',');
  const operations = rng.shuffle(['drop', 'add', 'replace'] as const);
  for (const operation of operations) {
    if (operation === 'drop' && people.length >= 2) {
      const index = pieces.indexOf(rng.pick(people));
      const victim = pieces[index]!;
      const next = pieces[index + 1];
      // Remove the author together with one neighbouring separator.
      return next
        ? value.slice(0, victim.start) + value.slice(next.start)
        : value.slice(0, pieces[index - 1]!.end) + value.slice(victim.end);
    }
    if (operation === 'add') {
      const after = rng.pick(people);
      const given = rng.pick(GIVEN_NAMES);
      const person = (usable(names)
        ? drawName(rng.fork('name'), names, {
            authors: value,
            oneWord: !withComma,
          })
        : null) ?? { family: fresh, given };
      const author = formatName(person, withComma);
      return `${value.slice(0, after.end)} and ${author}${value.slice(after.end)}`;
    }
    if (operation === 'replace') {
      const spans = people
        .map((piece) => ({ piece, span: surnameSpan(piece) }))
        .filter(
          (s): s is { piece: Piece; span: { start: number; end: number } } =>
            s.span !== null,
        );
      if (!spans.length) continue;
      const { piece, span } = rng.pick(spans);
      return (
        value.slice(0, span.start) +
        newSurname(value, piece, span, fresh, rng, names) +
        value.slice(span.end)
      );
    }
  }
  return null;
}

function mutateYear(value: string, rng: Rng, maxYear: number): string | null {
  const text = value.trim();
  if (!/^\d{4}$/.test(text)) return null;
  const year = Number(text);
  // Never 1: an off-by-one year is a preprint-versus-published difference.
  const delta = rng.between(2, 5);
  const signs = rng.next() < 0.5 ? [-1, 1] : [1, -1];
  for (const sign of signs) {
    const shifted = year + sign * delta;
    if (shifted >= 1900 && shifted <= maxYear)
      return value.replace(text, String(shifted));
  }
  return null;
}

function pickDifferent(
  rng: Rng,
  candidates: readonly string[],
  avoid: readonly string[],
): string | null {
  const banned = new Set(avoid.map(normalizeText));
  const pool = [
    ...new Map(
      candidates
        .filter((c) => c.trim() && !banned.has(normalizeText(c)))
        .map((c) => [normalizeText(c), c]),
    ).values(),
  ].sort();
  return pool.length ? rng.pick(pool) : null;
}

// Short names under which the listed venues appear in bibliographies. A
// replacement must be a different venue, not another spelling of the same one.
const VENUE_ALIASES: Record<string, readonly string[]> = {
  'Advances in Neural Information Processing Systems': ['neurips', 'nips'],
  'International Conference on Machine Learning': ['icml', 'pmlr'],
  'International Conference on Learning Representations': ['iclr'],
  'Proceedings of the IEEE/CVF Conference on Computer Vision and Pattern Recognition':
    ['cvpr'],
  'Proceedings of the IEEE/CVF International Conference on Computer Vision': [
    'iccv',
  ],
  'European Conference on Computer Vision': ['eccv'],
  'Proceedings of the AAAI Conference on Artificial Intelligence': ['aaai'],
  'Proceedings of the Annual Meeting of the Association for Computational Linguistics':
    ['acl', 'naacl', 'eacl'],
  'Proceedings of the Conference on Empirical Methods in Natural Language Processing':
    ['emnlp'],
  'International Conference on Artificial Intelligence and Statistics': [
    'aistats',
    'pmlr',
  ],
  'Journal of Machine Learning Research': ['jmlr'],
  'Transactions on Machine Learning Research': ['tmlr'],
  'IEEE Transactions on Pattern Analysis and Machine Intelligence': [
    'tpami',
    'pami',
  ],
  'International Journal of Computer Vision': ['ijcv'],
  'Transactions of the Association for Computational Linguistics': ['tacl'],
};
const VENUE_STOPWORDS = new Set(
  'proceedings of the on in and for conference international journal transactions annual meeting advances ieee cvf acm association workshop symposium th st nd rd'.split(
    ' ',
  ),
);
const venueWords = (venue: string) =>
  normalizeText(venue)
    .split(' ')
    .filter(
      (word) => word && !VENUE_STOPWORDS.has(word) && !/^\d+$/.test(word),
    );

/** A listed venue that shares no content word or short name with `value`. */
export function otherVenue(
  rng: Rng,
  venues: readonly string[],
  value: string,
): string | null {
  const words = new Set(venueWords(value));
  if (!words.size) return null;
  const pool = venues.filter(
    (venue) =>
      !venueWords(venue).some((word) => words.has(word)) &&
      !(VENUE_ALIASES[venue] ?? []).some((alias) => words.has(alias)),
  );
  return pool.length ? rng.pick(pool) : null;
}

/** Try one E2 sub-type on one entry. */
export function mutate(
  kind: E2Kind,
  entry: Entry,
  context: MutationContext,
  rng: Rng,
): Mutation | null {
  const attempt = (
    field: BibField,
    change: (value: string) => string | null,
  ): Mutation | null => {
    const decoded = simpleField(entry, field);
    if (!decoded) return null;
    const injected = change(decoded.value);
    if (
      injected === null ||
      injected === decoded.value ||
      injected.length > 5000 ||
      decoded.value.length > 5000
    )
      return null;
    return {
      field,
      original: decoded.value,
      injected,
      style: decoded.style,
    };
  };
  switch (kind) {
    case 'E2-authors':
      return attempt('author', (value) =>
        mutateAuthors(value, rng, context.names),
      );
    case 'E2-year':
      return attempt('year', (value) =>
        mutateYear(value, rng, context.maxYear),
      );
    case 'E2-title':
      return attempt('title', (value) =>
        pickDifferent(rng, context.titles, [value, ...context.ownTitles]),
      );
    case 'E2-venue':
      return (
        attempt('journal', (value) => otherVenue(rng, JOURNALS, value)) ??
        attempt('booktitle', (value) => otherVenue(rng, CONFERENCES, value))
      );
    case 'E2-id':
      return (
        attempt('doi', (value) =>
          pickDifferent(rng, context.ids.doi, [value]),
        ) ??
        attempt('eprint', (value) =>
          pickDifferent(rng, context.ids.eprint, [value]),
        )
      );
  }
}
