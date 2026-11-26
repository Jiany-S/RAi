import type { Repair } from '../schema.js';

// Repair comparison. A proposed fix is correct when it has the gold action and,
// for restore-fields, every gold field is present with an equal value after
// normalisation. Extra fields in the proposal are ignored.

const letter = String.raw`([a-zA-Z])`;
const argument = String.raw`(?:\{\s*${letter}\s*\}|${letter})`;
// Symbol accents: \' \` \^ \" \~ \= \.
const symbol = String.raw`\\['\x60^"~=.]\s*`;
// Letter accents need a brace or a space before the argument: \v{c}, \c c.
const named = String.raw`\\[uvHcdbtkr](?:\s*\{\s*${letter}\s*\}|\s+${letter})`;
const bracedSymbol = new RegExp(String.raw`\{${symbol}${argument}\s*\}`, 'g');
const bareSymbol = new RegExp(`${symbol}${argument}`, 'g');
const bracedNamed = new RegExp(String.raw`\{${named}\s*\}`, 'g');
const bareNamed = new RegExp(named, 'g');
const dotless = /\\([ij])(?![a-zA-Z])/g;
const pick = (_: string, ...groups: unknown[]) =>
  groups.find((group): group is string => typeof group === 'string') ?? '';

/** Remove TeX accent commands, keeping the base letter: {\'i} -> i. */
export function stripAccents(value: string): string {
  return (
    value
      .replace(dotless, '$1')
      .replace(bracedSymbol, pick)
      .replace(bracedNamed, pick)
      .replace(bareSymbol, pick)
      .replace(bareNamed, pick)
      // Unicode accents fold the same way, so {\'i} and the precomposed i-acute match.
      .normalize('NFD')
      .replace(/[̀-ͯ]/g, '')
  );
}

// True when the first character's opening brace closes at the last character.
function wrapped(value: string): boolean {
  if (!value.startsWith('{') || !value.endsWith('}')) return false;
  let depth = 0;
  for (let i = 0; i < value.length; i++) {
    if (value[i] === '{') depth++;
    else if (value[i] === '}') depth--;
    if (depth === 0 && i < value.length - 1) return false;
  }
  return depth === 0;
}

function stripOuterBraces(value: string): string {
  let out = value.trim();
  while (wrapped(out)) out = out.slice(1, -1).trim();
  return out;
}

/** Trim, fold accents, strip outer braces, collapse whitespace, lower-case. */
export function normaliseField(value: string): string {
  return stripOuterBraces(stripAccents(value))
    .replace(/\s+/g, ' ')
    .trim()
    .toLowerCase();
}

/** Author lists compare name by name, in order, after splitting on " and ". */
export function authorsEqual(gold: string, proposed: string): boolean {
  const names = (value: string) =>
    normaliseField(value)
      .split(' and ')
      .map((name) => stripOuterBraces(name));
  const a = names(gold),
    b = names(proposed);
  return a.length === b.length && a.every((name, i) => name === b[i]);
}

export function fieldEqual(
  field: string,
  gold: string | null,
  proposed: string | null,
): boolean {
  if (gold === null || proposed === null) return gold === proposed;
  return field === 'author'
    ? authorsEqual(gold, proposed)
    : normaliseField(gold) === normaliseField(proposed);
}

export function repairIsCorrect(
  gold: Repair,
  proposed: Repair | null,
): boolean {
  if (proposed === null || proposed.action !== gold.action) return false;
  if (gold.action === 'replace-key')
    return proposed.action === 'replace-key' && proposed.key === gold.key;
  if (gold.action === 'restore-fields') {
    if (proposed.action !== 'restore-fields') return false;
    const fields: Record<string, string | null | undefined> = proposed.fields;
    return Object.entries(gold.fields).every(
      ([field, value]) =>
        Object.hasOwn(fields, field) &&
        fields[field] !== undefined &&
        fieldEqual(field, value ?? null, fields[field] ?? null),
    );
  }
  return true;
}
