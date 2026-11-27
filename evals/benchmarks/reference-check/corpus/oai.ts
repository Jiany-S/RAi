// Parser and filter for arXiv OAI-PMH ListRecords pages (RC-01).
// The harvest uses the arXivRaw format, not arXiv: in the arXiv format the
// <created> element carries the date of a later version for revised papers,
// while arXivRaw lists every version with its own date.

export const CORPUS_FLOOR = '2026-08-01';
export const ML_CATEGORIES = ['cs.LG', 'cs.CL', 'cs.CV', 'stat.ML'] as const;
export type MlCategory = (typeof ML_CATEGORIES)[number];

const LICENSES: Record<string, 'CC-BY-4.0' | 'CC0-1.0'> = {
  'creativecommons.org/licenses/by/4.0': 'CC-BY-4.0',
  'creativecommons.org/publicdomain/zero/1.0': 'CC0-1.0',
};
export type CorpusLicense = (typeof LICENSES)[string];

export interface OaiRecord {
  id: string;
  deleted: boolean;
  versions: { version: number; date: string }[];
  categories: string[];
  license: string | null;
}
export interface OaiPage {
  records: OaiRecord[];
  resumptionToken: string | null;
}
export interface Candidate {
  id: string;
  version: number;
  primaryCategory: MlCategory;
  created: string;
  license: CorpusLicense;
}
export type Rejection =
  'deleted' | 'category' | 'license' | 'created-out-of-window' | 'malformed';

const ENTITIES: Record<string, string> = {
  amp: '&',
  lt: '<',
  gt: '>',
  quot: '"',
  apos: "'",
};
export function unescapeXml(value: string): string {
  return value.replace(/&(#x[0-9a-fA-F]+|#[0-9]+|[a-z]+);/g, (whole, name) => {
    if (name.startsWith('#x'))
      return String.fromCodePoint(parseInt(name.slice(2), 16));
    if (name.startsWith('#'))
      return String.fromCodePoint(parseInt(name.slice(1), 10));
    return ENTITIES[name] ?? whole;
  });
}
const element = (xml: string, name: string) => {
  const match = new RegExp(`<${name}(?:\\s[^>]*)?>([^<]*)</${name}>`).exec(xml);
  return match ? unescapeXml(match[1]!).trim() : null;
};

export class OaiError extends Error {
  constructor(readonly code: string) {
    super(`OAI_PMH_ERROR ${code}`);
  }
}

// One ListRecords page. Throws OaiError for protocol errors other than
// noRecordsMatch, which is an empty result.
export function parseListRecords(xml: string): OaiPage {
  if (!/<OAI-PMH[\s>]/.test(xml)) throw new OaiError('NOT_OAI_PMH');
  const error = /<error\s+code\s*=\s*["']([^"']+)["']/.exec(xml);
  if (error) {
    if (error[1] === 'noRecordsMatch')
      return { records: [], resumptionToken: null };
    throw new OaiError(error[1]!);
  }
  const records: OaiRecord[] = [];
  for (const [, body] of xml.matchAll(/<record>([\s\S]*?)<\/record>/g)) {
    const identifier = element(body!, 'identifier') ?? '';
    const deleted = /<header\s[^>]*status\s*=\s*["']deleted["']/.test(body!);
    const versions = [
      ...body!.matchAll(
        /<version\s+version\s*=\s*["']v(\d+)["']\s*>\s*<date>([^<]*)<\/date>/g,
      ),
    ].map(([, version, date]) => ({
      version: Number(version),
      date: unescapeXml(date!).trim(),
    }));
    records.push({
      id: element(body!, 'id') ?? identifier.replace(/^oai:arXiv\.org:/, ''),
      deleted,
      versions,
      categories: (element(body!, 'categories') ?? '')
        .split(/\s+/)
        .filter(Boolean),
      license: element(body!, 'license'),
    });
  }
  const token = /<resumptionToken[^>]*>([^<]*)<\/resumptionToken>/.exec(xml);
  const value = token ? unescapeXml(token[1]!).trim() : '';
  return { records, resumptionToken: value === '' ? null : value };
}

export function normalizeLicense(url: string | null): CorpusLicense | null {
  if (!url) return null;
  const key = url
    .trim()
    .replace(/^https?:\/\//, '')
    .replace(/^www\./, '')
    .replace(/\/+$/, '');
  return LICENSES[key] ?? null;
}

// UTC calendar date of an RFC 2822 date such as "Mon, 03 Aug 2026 04:45:52 GMT".
export function utcDay(value: string): string | null {
  const time = Date.parse(value);
  return Number.isNaN(time) ? null : new Date(time).toISOString().slice(0, 10);
}

// Keeps a record when its first version was created inside [from, until]
// (inclusive UTC days), its primary category is one of the ML categories and
// its license allows redistribution of modified sources.
export function toCandidate(
  record: OaiRecord,
  window: { from: string; until: string },
): Candidate | Rejection {
  if (record.deleted) return 'deleted';
  if (!/^\d{4}\.\d{4,5}$/.test(record.id) || record.versions.length === 0)
    return 'malformed';
  const primary = record.categories[0];
  if (!ML_CATEGORIES.includes(primary as MlCategory)) return 'category';
  const license = normalizeLicense(record.license);
  if (!license) return 'license';
  const first = record.versions.find((v) => v.version === 1);
  const created = first ? utcDay(first.date) : null;
  if (!created) return 'malformed';
  if (created < window.from || created > window.until)
    return 'created-out-of-window';
  return {
    id: record.id,
    version: Math.max(...record.versions.map((v) => v.version)),
    primaryCategory: primary as MlCategory,
    created,
    license,
  };
}
