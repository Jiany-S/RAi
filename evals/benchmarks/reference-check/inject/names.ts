// Synthetic author names (RC-04). A name is a family name of one real author
// joined to a given name of another, both taken from other papers'
// bibliographies, so no fixed list of invented names can give an error away.
// A combination that is a real person's full name is never used.
import type { Rng } from './rng.js';

export interface NameParts {
  /** Plain family names, sorted and without duplicates. */
  families: readonly string[];
  /** Plain given names, sorted and without duplicates. */
  givens: readonly string[];
  /** Folded full names of real people. A synthetic name must not be one. */
  real: ReadonlySet<string>;
}
export interface Person {
  family: string;
  given: string;
}

/** Below this many families or given names, callers use the template lists. */
export const MIN_NAME_PARTS = 20;
const ATTEMPTS = 50;

const byText = (a: string, b: string) => (a < b ? -1 : a > b ? 1 : 0);

/** Lower case, TeX accents and braces removed, letters without accents. */
export const foldName = (text: string) =>
  text
    .replace(/\\[^A-Za-z\s]/g, '')
    .replace(/\\[A-Za-z]+/g, '')
    .replace(/[{}]/g, '')
    .normalize('NFD')
    .replace(/\p{M}+/gu, '')
    .toLowerCase()
    .replace(/[^\p{L}\p{N}]+/gu, ' ')
    .trim();

/** Letters for a cite key: `Müller` gives `muller`. */
export const keyPart = (family: string) =>
  family
    .normalize('NFD')
    .replace(/\p{M}+/gu, '')
    .toLowerCase()
    .replace(/[^a-z]/g, '');

export const formatName = (person: Person, withComma: boolean) =>
  withComma
    ? `${person.family}, ${person.given}`
    : `${person.given} ${person.family}`;

/** Split on `separator` outside braces. */
function splitTop(text: string, separator: RegExp) {
  const out: string[] = [];
  let depth = 0;
  let start = 0;
  for (let i = 0; i < text.length; i++) {
    const c = text[i]!;
    if (c === '\\') i++;
    else if (c === '{') depth++;
    else if (c === '}') depth--;
    else if (depth === 0 && separator.test(c)) {
      out.push(text.slice(start, i));
      start = i + 1;
    }
  }
  out.push(text.slice(start));
  return out;
}

/**
 * One author as BibTeX reads it: "Family, Given", "Family, Jr, Given" or
 * "Given von Family". Null for "others" and for a name wholly in braces.
 */
export function parsePerson(text: string): Person | null {
  const trimmed = text.replace(/\s+/g, ' ').trim();
  if (!trimmed || trimmed.toLowerCase() === 'others') return null;
  if (/^\{.*\}$/s.test(trimmed)) return null;
  const parts = splitTop(trimmed, /,/).map((part) => part.trim());
  if (parts.length > 1) return { family: parts[0]!, given: parts.at(-1)! };
  const tokens = splitTop(trimmed, /\s/).filter(Boolean);
  if (tokens.length === 1) return { family: tokens[0]!, given: '' };
  // The family name starts at the first lower-case word after the first one.
  let at = tokens.findIndex(
    (token, i) => i > 0 && i < tokens.length - 1 && /^\p{Ll}/u.test(token),
  );
  if (at < 0) at = tokens.length - 1;
  return {
    family: tokens.slice(at).join(' '),
    given: tokens.slice(0, at).join(' '),
  };
}

// Letters with single hyphens, apostrophes or spaces between them.
const PLAIN = /^\p{L}[\p{L}\p{M}]*(?:[-' ’]\p{L}[\p{L}\p{M}]*)*$/u;
// Words that mark a group or an organisation rather than a person.
const NOT_PERSONAL = new Set(
  'team group lab labs laboratory research inc ltd llc corp corporation company foundation consortium collaboration project contributors community authors university institute committee association society organization organisation anonymous et al jr sr'.split(
    ' ',
  ),
);
const plainPart = (part: string, given: boolean) => {
  if (!part || !PLAIN.test(part) || /\p{Lu}{2}/u.test(part)) return false;
  const words = part.split(/[-' ’]/);
  if (words.some((word) => NOT_PERSONAL.has(word.toLowerCase()))) return false;
  return given
    ? part.split(' ').every((word) => /^\p{Lu}/u.test(word) && word.length >= 2)
    : part.length >= 2 && part.split(' ').some((word) => /^\p{Lu}/u.test(word));
};

/**
 * Name parts from the authors of other papers (`people`, one author each).
 * `own` lists this paper's authors: their full names are avoided too, but
 * their parts are not used.
 */
export function collectNames(
  people: Iterable<string>,
  own: Iterable<string> = [],
): NameParts {
  const families = new Set<string>();
  const givens = new Set<string>();
  const real = new Set<string>();
  const note = (text: string) => {
    const person = parsePerson(text);
    if (!person) return null;
    real.add(foldName(`${person.given} ${person.family}`));
    return person;
  };
  for (const text of people) {
    const person = note(text);
    if (!person) continue;
    const family = person.family.normalize('NFC');
    const given = person.given.normalize('NFC');
    // Parts are taken only when both halves of the name are plain, so a
    // name with a suffix, initials or TeX gives nothing.
    if (
      splitTop(text, /,/).length <= 2 &&
      plainPart(family, false) &&
      plainPart(given, true)
    ) {
      families.add(family);
      givens.add(given);
    }
  }
  for (const text of own) note(text);
  return {
    families: [...families].sort(byText),
    givens: [...givens].sort(byText),
    real,
  };
}

/** The same parts with more full names to avoid. */
export function withRealNames(
  parts: NameParts,
  people: Iterable<string>,
): NameParts {
  const more = collectNames([], people).real;
  return more.size
    ? { ...parts, real: new Set([...parts.real, ...more]) }
    : parts;
}

export const usable = (parts: NameParts | undefined): parts is NameParts =>
  !!parts &&
  parts.families.length >= MIN_NAME_PARTS &&
  parts.givens.length >= MIN_NAME_PARTS;

/**
 * A synthetic name for one author field. The family name must not occur in
 * `authors`. With `given`, only the family name is drawn and `given` is the
 * rest of the name it will sit in. With `oneWord`, the family name has no
 * space, for a "Given Family" field where BibTeX would split it otherwise.
 * Null when no allowed name is found in a bounded number of draws.
 */
export function drawName(
  rng: Rng,
  parts: NameParts,
  options: { authors: string; given?: string; oneWord?: boolean },
): Person | null {
  const present = ` ${foldName(options.authors)} `;
  for (let attempt = 0; attempt < ATTEMPTS; attempt++) {
    const family = rng.pick(parts.families);
    const given = options.given ?? rng.pick(parts.givens);
    if (options.oneWord && family.includes(' ')) continue;
    if (present.includes(` ${foldName(family)} `)) continue;
    if (parts.real.has(foldName(`${given} ${family}`))) continue;
    return { family, given };
  }
  return null;
}
