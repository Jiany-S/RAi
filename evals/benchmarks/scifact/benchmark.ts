import { readFile } from 'node:fs/promises';
import { createHash } from 'node:crypto';
import { z } from 'zod';
import {
  readJsonLines,
  indexCorpus,
  type Query,
  type CorpusDocument,
} from '../paper-relevance/benchmark.js';
export const SCIFACT_ROOT = new URL('./', import.meta.url);
export const hash = (value: string) =>
  createHash('sha256').update(value.replace(/\r\n/g, '\n')).digest('hex');
export const normalizeClaim = (value: string) =>
  value.normalize('NFKC').replace(/\s+/gu, ' ').trim();
const docId = z.number().int().positive().safe();
export const claimSchema = z.strictObject({
  id: z.number().int().nonnegative().safe(),
  claim: z.string().min(1).max(20000),
  evidence: z.record(
    z.string().regex(/^[1-9][0-9]*$/),
    z
      .array(
        z.strictObject({
          sentences: z.array(z.number().int().nonnegative()).min(1),
          label: z.enum(['SUPPORT', 'CONTRADICT']),
        }),
      )
      .min(1),
  ),
  cited_doc_ids: z.array(docId),
});
export const corpusSchema = z.strictObject({
  doc_id: docId,
  title: z.string().max(100000),
  abstract: z.array(z.string().max(100000)).max(10000),
  structured: z.boolean(),
});
const citationSchema = z.object({
  s2orc_id: z.union([docId, z.string().regex(/^[1-9][0-9]*$/)]),
  claims: z.array(z.object({ text: z.string() })),
});
export type Claim = z.infer<typeof claimSchema>;
export type CorpusRow = z.infer<typeof corpusSchema>;
export type SciFactCase = {
  split: 'development' | 'validation';
  claim: Claim;
  origins: string[];
};
export type RetainedCase = SciFactCase & { origin: string };
export interface SciFactProtocol {
  selectionSalt: string;
  originsPerSplit: number;
  cutoffs: number[];
  bm25: { k1: number; b: number };
}
export async function readSciFact(directory: string) {
  const corpus: CorpusRow[] = [];
  for await (const raw of readJsonLines(`${directory}/corpus.jsonl`))
    corpus.push(corpusSchema.parse(raw));
  const docs = new Map(corpus.map((row) => [String(row.doc_id), row]));
  if (docs.size !== corpus.length)
    throw new Error('DUPLICATE_SCIFACT_DOCUMENT');
  const cases: Omit<SciFactCase, 'origins'>[] = [];
  for (const [file, split] of [
    ['claims_train.jsonl', 'development'],
    ['claims_dev.jsonl', 'validation'],
  ] as const) {
    const seen = new Set<number>();
    for await (const raw of readJsonLines(`${directory}/${file}`)) {
      const claim = claimSchema.parse(raw);
      if (seen.has(claim.id)) throw new Error('DUPLICATE_SCIFACT_CLAIM');
      seen.add(claim.id);
      for (const id of [
        ...claim.cited_doc_ids.map(String),
        ...Object.keys(claim.evidence),
      ])
        if (!docs.has(id)) throw new Error('MISSING_SCIFACT_DOCUMENT_JOIN');
      for (const [id, groups] of Object.entries(claim.evidence))
        for (const group of groups)
          if (group.sentences.some((n) => n >= docs.get(id)!.abstract.length))
            throw new Error('INVALID_SCIFACT_SENTENCE_JOIN');
      cases.push({ split, claim });
    }
  }
  const origins = await joinOrigins(
    cases.map((c) => c.claim.claim),
    readJsonLines(`${directory}/citances.jsonl`),
  );
  return {
    corpus,
    cases: cases.map((c) => ({
      ...c,
      origins: [...(origins.get(normalizeClaim(c.claim.claim)) ?? [])].sort(),
    })),
  };
}
/** Reads only exact known train/dev claim texts and origin IDs; unmatched annotations are not used. */
export async function joinOrigins(
  known: readonly string[],
  records: AsyncIterable<unknown>,
) {
  const wanted = new Set(known.map(normalizeClaim)),
    origins = new Map<string, Set<string>>();
  for await (const raw of records) {
    const row = citationSchema.parse(raw);
    for (const claim of row.claims) {
      const text = normalizeClaim(claim.text);
      if (!wanted.has(text)) continue;
      const ids = origins.get(text) ?? new Set<string>();
      ids.add(String(row.s2orc_id));
      origins.set(text, ids);
    }
  }
  return origins;
}
/** Quarantine before excluding unknown origins, so an unknown bridging record cannot leak targets. */
export function isolateCases(cases: readonly SciFactCase[]) {
  const parent = cases.map((_, i) => i),
    seen = new Map<string, number>();
  const find = (i: number): number =>
    parent[i] === i ? i : (parent[i] = find(parent[i]!));
  const union = (a: number, b: number) => {
    parent[find(a)] = find(b);
  };
  cases.forEach((c, i) => {
    const targets = [
      ...new Set([
        ...c.claim.cited_doc_ids.map(String),
        ...Object.keys(c.claim.evidence),
      ]),
    ];
    const keys = [
      `text:${normalizeClaim(c.claim.claim)}`,
      ...c.origins.map((id) => `origin:${id}`),
      ...targets.map((id) => `target:${id}`),
    ];
    for (const key of keys) {
      if (seen.has(key)) union(i, seen.get(key)!);
      else seen.set(key, i);
    }
  });
  const splits = new Map<number, Set<string>>();
  cases.forEach((c, i) => {
    const key = find(i),
      set = splits.get(key) ?? new Set<string>();
    set.add(c.split);
    splits.set(key, set);
  });
  const retained: RetainedCase[] = [],
    excluded = { crossSplit: 0, unknownOrAmbiguousOrigin: 0 };
  cases.forEach((c, i) => {
    if (splits.get(find(i))!.size > 1) excluded.crossSplit++;
    else if (c.origins.length !== 1) excluded.unknownOrAmbiguousOrigin++;
    else retained.push({ ...c, origin: c.origins[0]! });
  });
  return {
    retained,
    excluded,
    components: splits.size,
    crossSplitComponents: [...splits.values()].filter((s) => s.size > 1).length,
  };
}
export function selectSciFact(
  cases: readonly RetainedCase[],
  protocol: SciFactProtocol,
) {
  const selected: RetainedCase[] = [];
  for (const split of ['development', 'validation'] as const) {
    const groups = new Map<string, RetainedCase[]>();
    for (const c of cases.filter((c) => c.split === split)) {
      const group = groups.get(c.origin) ?? [];
      group.push(c);
      groups.set(c.origin, group);
    }
    const origins = [...groups.keys()]
      .sort((a, b) =>
        hash(`${protocol.selectionSalt}\n${a}`).localeCompare(
          hash(`${protocol.selectionSalt}\n${b}`),
        ),
      )
      .slice(0, protocol.originsPerSplit);
    if (origins.length !== protocol.originsPerSplit)
      throw new Error('INSUFFICIENT_SCIFACT_ORIGINS');
    for (const origin of origins)
      selected.push(
        groups
          .get(origin)!
          .sort((a, b) =>
            hash(`${protocol.selectionSalt}\n${a.claim.id}`).localeCompare(
              hash(`${protocol.selectionSalt}\n${b.claim.id}`),
            ),
          )[0]!,
      );
  }
  return selected;
}
export function membershipDigest(cases: readonly RetainedCase[]) {
  return hash(
    JSON.stringify(
      cases
        .map((c) => ({ split: c.split, claimId: c.claim.id, origin: c.origin }))
        .sort(
          (a, b) => a.split.localeCompare(b.split) || a.claimId - b.claimId,
        ),
    ),
  );
}
export async function buildSciFactIndex(
  corpus: readonly CorpusRow[],
  selected: readonly RetainedCase[],
) {
  const queries: Query[] = selected.map((c) => ({
    id: String(c.claim.id),
    paper_id: c.origin,
    question: c.claim.claim,
    type: 'core_query',
    paper_published: '',
    paper_domain: 'biomedical evidence retrieval',
  }));
  async function* documents(): AsyncGenerator<CorpusDocument> {
    for (const row of corpus)
      yield {
        id: String(row.doc_id),
        title: row.title,
        text: row.abstract.join(' '),
        primary_category: '',
        categories: [],
        published: '',
      };
  }
  const index = await indexCorpus(documents(), queries);
  return { index, queries };
}
export async function loadSciFactManifest() {
  return JSON.parse(
    await readFile(new URL('manifest.json', SCIFACT_ROOT), 'utf8'),
  ) as {
    schemaVersion: number;
    id: string;
    protocol: SciFactProtocol;
    sourceAuditSha256: string;
  };
}
