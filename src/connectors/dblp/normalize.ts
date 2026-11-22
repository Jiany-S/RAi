import { z } from 'zod';
import type { ResolvedRecord } from '../resolver.js';
import { normalizeDoi } from './query.js';
const term = z.object({
  type: z.enum(['uri', 'literal', 'typed-literal']),
  value: z.string().min(1).max(8192),
  datatype: z.string().max(2048).optional(),
  'xml:lang': z.string().max(100).optional(),
});
const row = z.strictObject({
  pub: term,
  title: term,
  year: term.optional(),
  type: term.optional(),
  doi: term.optional(),
  venue: term.optional(),
  author: term.optional(),
  ordinal: term.optional(),
  creatorName: term.optional(),
});
const envelope = z.object({
  head: z.object({ vars: z.array(z.string()).max(20) }),
  results: z.object({ bindings: z.array(row).max(5001) }),
  meta: z
    .object({
      'result-size-total': z.number().int().nonnegative().safe().optional(),
    })
    .optional(),
});
type Term = z.infer<typeof term>;
type Row = z.infer<typeof row>;
export interface DblpRecord extends ResolvedRecord {
  dois: string[];
  venues: string[];
  authorSignatures: {
    ordinal: number;
    rawName: string;
    creatorName: string | null;
  }[];
}
const bad = (): never => {
  throw new Error('INVALID_DBLP_RESPONSE');
};
function rejectError(raw: unknown) {
  if (raw && typeof raw === 'object') {
    const body = raw as Record<string, unknown>;
    if (body.status === 'ERROR' || body.exception || body.error) return bad();
  }
}
function value(t: Term | undefined, kind: 'uri' | 'literal'): string | null {
  if (!t) return null;
  if (kind === 'uri' ? t.type !== 'uri' : t.type === 'uri') return bad();
  return t.value;
}
function publication(raw: string) {
  if (raw.length > 1024) return bad();
  const url = new URL(raw);
  if (
    url.protocol !== 'https:' ||
    url.hostname !== 'dblp.org' ||
    url.port ||
    url.username ||
    url.password ||
    url.search ||
    url.hash ||
    !url.pathname.startsWith('/rec/') ||
    !url.pathname.slice(5) ||
    /[\\<>"{}|^`\x00-\x20]/.test(raw)
  )
    return bad();
  if (
    raw.split('/').some((part) => {
      const decoded = decodeURIComponent(part);
      return decoded === '.' || decoded === '..';
    })
  )
    return bad();
  return raw;
}
export function candidateIds(raw: unknown): string[] {
  rejectError(raw);
  const data = z
    .object({
      head: z.object({ vars: z.array(z.string()).max(20) }),
      results: z.object({
        bindings: z.array(z.strictObject({ pub: term })).max(5),
      }),
      meta: z
        .object({
          'result-size-total': z.number().int().nonnegative().safe().optional(),
        })
        .optional(),
    })
    .parse(raw);
  if (!data.head.vars.includes('pub')) return bad();
  if (
    (data.meta?.['result-size-total'] ?? 0) > data.results.bindings.length &&
    data.results.bindings.length < 5
  )
    return bad();
  return [
    ...new Set(
      data.results.bindings.map((row) => publication(value(row.pub, 'uri')!)),
    ),
  ];
}
const unique = (values: (string | null)[]) =>
  [...new Set(values.filter((v): v is string => v !== null))].sort();
function one(values: (string | null)[]): string | null {
  const all = unique(values);
  if (all.length > 1) return bad();
  return all[0] ?? null;
}
export function normalizeResults(
  raw: unknown,
  retrievedAt: string,
  expectedDoi: string | null,
): DblpRecord[] {
  rejectError(raw);
  const data = envelope.parse(raw);
  if (
    !data.head.vars.includes('pub') ||
    !data.head.vars.includes('title') ||
    data.results.bindings.length >= 5001 ||
    (data.meta?.['result-size-total'] ?? 0) > data.results.bindings.length
  )
    return bad();
  const groups = new Map<string, Row[]>();
  for (const item of data.results.bindings) {
    const id = publication(value(item.pub, 'uri')!);
    const rows = groups.get(id) ?? [];
    rows.push(item);
    groups.set(id, rows);
  }
  if (groups.size > 5) return bad();
  return [...groups]
    .sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0))
    .map(([id, rows]): DblpRecord => {
      const title = one(rows.map((r) => value(r.title, 'literal')));
      if (!title?.trim() || title.length > 4096) return bad();
      const yearText = one(rows.map((r) => value(r.year, 'literal')));
      if (yearText && !/^[1-9]\d{3}$/.test(yearText)) return bad();
      const type = one(rows.map((r) => value(r.type, 'uri')));
      const normalizedType = type?.startsWith(
        'http://purl.org/net/nknouf/ns/bibtex#',
      )
        ? type.slice(type.indexOf('#') + 1).toLowerCase()
        : 'unknown';
      const dois = unique(
        rows.map((r) => {
          const raw = value(r.doi, 'uri');
          if (!raw) return null;
          const doi = normalizeDoi(raw);
          if (!doi) return bad();
          return doi.replace(/[A-Z]/g, (char) => char.toLowerCase());
        }),
      );
      if (expectedDoi && !dois.includes(expectedDoi)) return bad();
      const venues = unique(rows.map((r) => value(r.venue, 'literal')));
      const signatures = new Map<
        number,
        { ordinal: number; rawName: string; creatorName: string | null }
      >();
      for (const r of rows) {
        const name = value(r.author, 'literal'),
          position = value(r.ordinal, 'literal'),
          creatorName = value(r.creatorName, 'literal');
        if (!name && !position && !creatorName) continue;
        if (!name || !position || !/^\d+$/.test(position)) return bad();
        const ordinal = Number(position);
        if (!Number.isSafeInteger(ordinal) || ordinal < 1 || ordinal > 1000)
          return bad();
        const previous = signatures.get(ordinal);
        if (
          previous &&
          (previous.rawName !== name || previous.creatorName !== creatorName)
        )
          return bad();
        signatures.set(ordinal, { ordinal, rawName: name, creatorName });
      }
      const authorSignatures = [...signatures.values()].sort(
        (a, b) => a.ordinal - b.ordinal,
      );
      return {
        title,
        authors: authorSignatures.map((a) => a.creatorName ?? a.rawName),
        year: yearText ? Number(yearText) : null,
        venue: venues.length === 1 ? venues[0]! : null,
        type: normalizedType,
        doi: expectedDoi ?? (dois.length === 1 ? dois[0]! : null),
        arxivId: null,
        source: 'dblp',
        sourceUrl: id,
        retrievedAt,
        abstract: null,
        dois,
        venues,
        authorSignatures,
      };
    });
}
