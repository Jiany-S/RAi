import type { ResolvedRecord } from '../../connectors/resolver.js';

export interface ReferenceEntry {
  title?: string;
  authors?: readonly string[];
  year?: number;
  venue?: string;
  doi?: string;
  arxivId?: string;
}
export type MatchField = 'title' | 'authors' | 'year' | 'venue' | 'identifiers';
export interface FieldResult {
  score: number | null;
  status: 'agree' | 'different' | 'unknown';
}
export interface MatchResult {
  classification: 'match' | 'match-with-differences' | 'no-match';
  score: number;
  fields: Record<MatchField, FieldResult>;
  differences: MatchField[];
  unknownFields: MatchField[];
}
/** Inert text normalization only; no TeX expansion or I/O. */
export function normalizeText(value: string): string {
  return value
    .slice(0, 100_000)
    .replace(
      /\\(?:['`"^~=.]|[uvHckbdtr](?![A-Za-z]))\s*\{?([\p{L}])\}?/gu,
      '$1',
    )
    .replace(
      /\\(?:ss|ae|oe|o|l)\b/gi,
      (command) =>
        ({ '\\ss': 'ss', '\\ae': 'ae', '\\oe': 'oe', '\\o': 'o', '\\l': 'l' })[
          command.toLowerCase()
        ] ?? '',
    )
    .replace(/\\[a-zA-Z]+/g, ' ')
    .replace(/[{}]/g, '')
    .normalize('NFKD')
    .replace(/\p{M}/gu, '')
    .toLowerCase()
    .replace(/[^\p{L}\p{N}]+/gu, ' ')
    .trim();
}
const tokens = (value: string) =>
  new Set(normalizeText(value).split(/\s+/).filter(Boolean));
function overlap(a: Set<string>, b: Set<string>): number | null {
  if (!a.size || !b.size) return null;
  return (2 * [...a].filter((v) => b.has(v)).length) / (a.size + b.size);
}
const result = (score: number | null, threshold = 0.8): FieldResult => ({
  score,
  status:
    score === null ? 'unknown' : score >= threshold ? 'agree' : 'different',
});
function surname(name: string) {
  const clean = name.replace(/\s+et\s+al\.?$/i, '');
  const part = clean.includes(',') ? clean.split(',')[0]! : clean;
  const words = normalizeText(part).split(' ');
  return words.at(-1) ?? '';
}
function authorScore(a: readonly string[], b: readonly string[]) {
  const truncated = [...a, ...b].some((v) =>
    /(?:^others$|\bet\s+al\.?$)/i.test(v.trim()),
  );
  const names = (values: readonly string[]) =>
    new Set(
      values
        .slice(0, 1000)
        .filter((v) => !/^(?:others|et\s+al\.?)$/i.test(v.trim()))
        .map(surname)
        .filter(Boolean),
    );
  const left = names(a),
    right = names(b);
  if (!left.size || !right.size) return null;
  const common = [...left].filter((v) => right.has(v)).length;
  return truncated
    ? common / Math.min(left.size, right.size)
    : (2 * common) / (left.size + right.size);
}
function venueScore(a: string, b: string): number | null {
  if (!a || !b) return null;
  const left = normalizeText(a),
    right = normalizeText(b);
  if (!left || !right) return null;
  if (left === right) return 1;
  const acronym = (v: string) =>
    v
      .split(' ')
      .filter(
        (w) =>
          !['of', 'on', 'the', 'and', 'proceedings'].includes(w) &&
          !/^\d+$/.test(w),
      )
      .map((w) => w[0])
      .join('');
  if (
    (left.length >= 3 && left.replace(/\s/g, '') === acronym(right)) ||
    (right.length >= 3 && right.replace(/\s/g, '') === acronym(left))
  )
    return 1;
  return overlap(tokens(a), tokens(b));
}
const doi = (v: string | null | undefined) =>
  v
    ?.trim()
    .replace(/^(?:https?:\/\/(?:dx\.)?doi\.org\/|doi:\s*)/i, '')
    .toLowerCase() || null;
const arxiv = (v: string | null | undefined) =>
  v
    ?.trim()
    .replace(/^https?:\/\/arxiv.org\/(?:abs|pdf)\//i, '')
    .replace(/^arxiv:/i, '')
    .replace(/\.pdf$/, '')
    .replace(/v\d+$/, '')
    .toLowerCase() || null;

export function matchRecord(
  entry: ReferenceEntry,
  candidate: ResolvedRecord,
): MatchResult {
  const title = overlap(tokens(entry.title ?? ''), tokens(candidate.title));
  const authors = authorScore(entry.authors ?? [], candidate.authors);
  const years =
    entry.year !== undefined && candidate.year !== null
      ? Math.abs(entry.year - candidate.year)
      : null;
  const ids: boolean[] = [];
  if (doi(entry.doi) && doi(candidate.doi))
    ids.push(doi(entry.doi) === doi(candidate.doi));
  if (arxiv(entry.arxivId) && arxiv(candidate.arxivId))
    ids.push(arxiv(entry.arxivId) === arxiv(candidate.arxivId));
  const identifier = ids.length ? (ids.every(Boolean) ? 1 : 0) : null;
  const venue = venueScore(entry.venue ?? '', candidate.venue ?? '');
  const fields: MatchResult['fields'] = {
    title: result(title),
    authors: result(authors, 0.5),
    year: result(
      years === null ? null : years === 0 ? 1 : years === 1 ? 0.5 : 0,
    ),
    venue: result(venue),
    identifiers: result(identifier),
  };
  const differences = (Object.keys(fields) as MatchField[]).filter(
    (k) => fields[k].status === 'different',
  );
  const unknownFields = (Object.keys(fields) as MatchField[]).filter(
    (k) => fields[k].status === 'unknown',
  );
  // A title alone is never identity evidence, even when year and venue agree.
  const identified =
    (identifier === 1 && ((title ?? 0) >= 0.6 || (authors ?? 0) >= 0.5)) ||
    ((title ?? 0) >= 0.8 && (authors ?? 0) >= 0.5);
  const weighted =
    (title ?? 0) * 0.55 +
    (authors ?? 0) * 0.25 +
    (fields.year.score ?? 0) * 0.05 +
    (venue ?? 0) * 0.05 +
    (identifier ?? 0) * 0.1;
  return {
    classification: !identified
      ? 'no-match'
      : differences.length
        ? 'match-with-differences'
        : 'match',
    score: Math.round(weighted * 1_000_000) / 1_000_000,
    fields,
    differences,
    unknownFields,
  };
}
export function matchCandidates(
  entry: ReferenceEntry,
  candidates: readonly ResolvedRecord[],
) {
  return candidates
    .map((record) => ({ record, ...matchRecord(entry, record) }))
    .sort((a, b) => b.score - a.score);
}

// Structural subset of RC-07's Entry, avoiding a dependency on its unmerged parser.
export interface ParsedBibtexEntry {
  readonly fields: readonly {
    readonly name: string;
    readonly expression: string;
  }[];
}
/** Literal strings/integers and concatenations only. Bare @string macros remain unknown. */
export function literal(expression: string): string | undefined {
  if (expression.length > 100_000) return undefined;
  let at = 0,
    value = '';
  const skip = () => {
    while (at < expression.length) {
      if (/\s/.test(expression[at]!)) {
        at++;
        continue;
      }
      if (expression[at] === '%') {
        while (
          at < expression.length &&
          expression[at] !== '\n' &&
          expression[at] !== '\r'
        )
          at++;
        continue;
      }
      break;
    }
  };
  while (at < expression.length) {
    skip();
    const open = expression[at++];
    if (open === '{' || open === '"') {
      const start = at;
      let depth = open === '{' ? 1 : 0,
        closed = false;
      while (at < expression.length) {
        const char = expression[at++]!;
        if (char === '\\') {
          at++;
          continue;
        }
        if (char === '{') depth++;
        if (char === '}') {
          depth--;
          if (open === '{' && depth === 0) {
            closed = true;
            break;
          }
        }
        if (char === '"' && open === '"' && depth === 0) {
          closed = true;
          break;
        }
      }
      if (!closed) return undefined;
      value += expression.slice(start, at - 1);
    } else {
      at--;
      const number = /^\d+/.exec(expression.slice(at))?.[0];
      if (!number) return undefined;
      value += number;
      at += number.length;
    }
    skip();
    if (at === expression.length) return value;
    if (expression[at++] !== '#') return undefined;
    skip();
    if (at === expression.length) return undefined;
  }
  return undefined;
}
/** Read a literal URL without expanding BibTeX macros. */
export function referenceUrlFromBibtex(
  entry: ParsedBibtexEntry,
): string | undefined {
  const field = entry.fields.find(
    (field) => field.name.toLowerCase() === 'url',
  );
  return field ? literal(field.expression) : undefined;
}

export function referenceFromBibtex(entry: ParsedBibtexEntry): ReferenceEntry {
  const fields = new Map(
    entry.fields.map((f) => [f.name.toLowerCase(), literal(f.expression)]),
  );
  const title = fields.get('title'),
    author = fields.get('author'),
    venue = fields.get('journal') ?? fields.get('booktitle');
  const yearText = fields.get('year'),
    year = yearText && /^\d{4}$/.test(yearText) ? Number(yearText) : undefined;
  const doiValue = fields.get('doi'),
    arxivId = fields.get('eprint');
  return {
    ...(title ? { title } : {}),
    ...(author ? { authors: author.split(/\s+and\s+/i) } : {}),
    ...(year !== undefined ? { year } : {}),
    ...(venue ? { venue } : {}),
    ...(doiValue ? { doi: doiValue } : {}),
    ...(arxivId ? { arxivId } : {}),
  };
}
