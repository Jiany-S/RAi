import type { Entry } from '../../../src/references/bibtex/index.js';
import { titleTokens } from './e1-generation.js';
import { literalField } from './inject/fabricate.js';
import { normalizeText, splitAuthors } from './inject/metadata.js';
import { foldName, keyPart, parsePerson } from './inject/names.js';
import type { Rng } from './inject/rng.js';

const authorPieces = (entry: Entry) =>
  splitAuthors(literalField(entry, 'author'));
const organizationMarker =
  /\b(?:team|group|consortium|corporation|organization|organisation|collaboration|committee|community|lab|project|authors)\b/i;
const letters = (value: string) => value.match(/\p{L}+/gu) ?? [];
export function organizationTokens(entries: readonly Entry[]) {
  return new Set([
    'team',
    'test',
    'others',
    'anonymous',
    'contributors',
    ...entries.flatMap((entry) =>
      authorPieces(entry).flatMap(({ text }) =>
        !parsePerson(text) || organizationMarker.test(text)
          ? letters(foldName(text))
          : [],
      ),
    ),
  ]);
}

export function validGivenName(
  given: string,
  organizations: ReadonlySet<string>,
) {
  return (
    /\p{Ll}/u.test(given) &&
    (given.match(/\p{L}/gu)?.length ?? 0) >= 2 &&
    letters(foldName(given)).every((word) => !organizations.has(word))
  );
}

export function correctedGivenNames(
  entry: Entry,
  own: readonly Entry[],
  all: readonly Entry[],
  organizations: ReadonlySet<string>,
  rng: Rng,
) {
  const people = (entries: readonly Entry[]) =>
    entries.flatMap((reference) =>
      authorPieces(reference).flatMap(({ text }) => {
        const name = parsePerson(text);
        return name ? [name] : [];
      }),
    );
  const real = new Set(
    people(all).map(({ given, family }) => foldName(given + ' ' + family)),
  );
  const local = people(own);
  const chosen = new Map<number, string>();
  for (const [i, { text }] of authorPieces(entry).entries()) {
    const name = parsePerson(text);
    if (!name || validGivenName(name.given, organizations)) continue;
    const candidates = [
      ...new Set(
        local
          .filter(
            (person) =>
              foldName(person.family) !== foldName(name.family) &&
              validGivenName(person.given, organizations) &&
              /^\p{L}+(?:[-' ’]\p{L}+)*$/u.test(person.given) &&
              !real.has(foldName(person.given + ' ' + name.family)),
          )
          .map(({ given }) => given),
      ),
    ].sort();
    if (!candidates.length) throw new Error('E1_NO_VALID_REPLACEMENT_GIVEN');
    chosen.set(i, rng.pick(candidates));
  }
  return chosen;
}

export function replaceGivenNames(
  value: string,
  replacements: ReadonlyMap<number, string>,
) {
  let result = value;
  for (const [i, piece] of [...splitAuthors(value).entries()].reverse()) {
    const next = replacements.get(i);
    if (!next) continue;
    const person = parsePerson(piece.text);
    if (!person) throw new Error('E1_AUTHOR_FORMAT_CHANGED');
    const at = piece.text.indexOf(
      person.given,
      piece.text.includes(',') ? piece.text.lastIndexOf(',') + 1 : 0,
    );
    if (at < 0) throw new Error('E1_AUTHOR_FORMAT_CHANGED');
    const start = piece.start + at;
    result =
      result.slice(0, start) + next + result.slice(start + person.given.length);
  }
  return result;
}

export function expectedVolume(
  entry: Entry,
  donor: Entry,
  all: readonly Entry[],
) {
  const journal = normalizeText(literalField(donor, 'journal'));
  const original = literalField(donor, 'volume');
  const donorYear = Number(literalField(donor, 'year'));
  const year = Number(literalField(entry, 'year'));
  if (!original || !/^\d+$/.test(original) || !donorYear || !year)
    return original;
  if (Number(original) === donorYear) return String(year);
  if (!journal) return original;
  const numeric = all
    .filter((row) => normalizeText(literalField(row, 'journal')) === journal)
    .flatMap((row) => {
      const volume = literalField(row, 'volume');
      const year = literalField(row, 'year');
      return /^\d+$/.test(volume) && /^\d{4}$/.test(year)
        ? [{ year: Number(year), volume: Number(volume) }]
        : [];
    });
  const yearly = numeric.some((left) =>
    numeric.some(
      (right) =>
        left.year !== right.year &&
        left.year - right.year === left.volume - right.volume,
    ),
  );
  return yearly
    ? String(Number(original) + year - donorYear).padStart(original.length, '0')
    : original;
}

export function finalE1Key(
  old: string,
  title: string,
  taken: ReadonlySet<string>,
  allowWider: boolean,
) {
  const prefix = /^[a-z]+[_:-]?\d{4}[_:-]?/i.exec(old)?.[0];
  if (!prefix) throw new Error('E1_KEY_CONVENTION_INVALID');
  const words = titleTokens(title).map(keyPart).filter(Boolean);
  const width = old.length - prefix.length;
  const word =
    words.find((value) => value.length <= width && value.length > 2) ??
    words.find((value) => value.length <= width) ??
    (allowWider ? words[0] : undefined);
  if (!word) throw new Error('E1_KEY_TITLE_WORD_UNAVAILABLE');
  const size = Math.max(width, word.length);
  for (let serial = 0; serial < 100; serial++) {
    const suffix = serial ? String(serial) : '';
    if (word.length + suffix.length > size) continue;
    const key =
      prefix +
      word +
      words
        .join('')
        .repeat(size)
        .slice(0, size - word.length - suffix.length) +
      suffix;
    if (!taken.has(key)) return { key, word, prefix };
  }
  throw new Error('E1_KEY_COLLISION');
}

export function identifierYears(entry: Entry, year: number) {
  const values = ['journal', 'howpublished', 'eprint', 'doi', 'url'].map(
    (field) => literalField(entry, field),
  );
  const modern =
    /(?:arxiv\s*[:.]\s*|arxiv\.org\/abs\/|^)(\d{2})(?:0[1-9]|1[0-2])\.\d{4,5}/gi;
  const legacy = /\b[a-z]+(?:[-.][a-z]+)*\/(\d{2})(?:0[1-9]|1[0-2])\d{3}\b/gi;
  return values
    .flatMap((value) => [...value.matchAll(modern), ...value.matchAll(legacy)])
    .every((match) => match[1] === String(year).slice(-2));
}
