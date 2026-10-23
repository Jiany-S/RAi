import { createHash } from 'node:crypto';
import { createReadStream } from 'node:fs';
import { readFile } from 'node:fs/promises';
import { createInterface } from 'node:readline';
import { z } from 'zod';
import type { Paper } from '../../../src/connectors/papers.js';
import {
  buildProfileTerms,
  scorePaper,
} from '../../../src/workflows/research-radar/rank.js';
import { normalizeTerms } from '../../../src/workflows/research-radar/text.js';
import { ndcgAtK, precisionAtK } from '../../metrics/ranking.js';

export const manifestUrl = new URL('./manifest.json', import.meta.url);
export const digest = (text: string): string =>
  createHash('sha256').update(text.replace(/\r\n?/g, '\n')).digest('hex');
const id = z.string().min(1).max(256);
const text = z.string().max(100_000);
export const querySchema = z.strictObject({
  id,
  paper_id: id,
  question: text.min(1),
  type: z.enum(['core_query', 'subfield_query']),
  paper_published: z.string().max(40),
  paper_domain: z.string().max(100),
});
export const documentSchema = z.strictObject({
  id,
  title: text,
  text,
  primary_category: z.string().max(100),
  categories: z.array(z.string().max(100)).max(100),
  published: z.string().max(40),
});
const coreJudgmentSchema = z.strictObject({
  query_id: id,
  positive_docs: z
    .array(z.strictObject({ id, author_rationale: text }))
    .max(1000),
  hard_negatives: z.array(id).max(1000),
});
const subfieldJudgmentSchema = z.strictObject({
  query_id: id,
  positive_docs: z.array(id).max(1000),
  hard_negatives: z.array(id).max(1000),
  author_rationale: text,
});
export type Query = z.infer<typeof querySchema>;
export type CorpusDocument = z.infer<typeof documentSchema>;
export const sourceMetadataSchema = z.strictObject({
  paper_id: id,
  title: text.min(1),
  published: z.string().max(40),
  url: z.url(),
});
export type SourceMetadata = z.infer<typeof sourceMetadataSchema>;
export type Manifest = {
  schemaVersion: number;
  id: string;
  source: string;
  revision: string;
  license: string;
  files: { path: string; bytes: number; sha256: string; lfSha256: string }[];
  upstreamCounts: {
    documents: number;
    queries: number;
    core: number;
    subfield: number;
  };
  protocol: {
    version: string;
    selectionSalt: string;
    excludeFirstCoreGroups: number;
    queryCount: number;
    cutoffs: number[];
    bm25: { version: string; k1: number; b: number };
  };
};
export const readManifest = async (): Promise<Manifest> =>
  JSON.parse(await readFile(manifestUrl, 'utf8')) as Manifest;

export async function* readJsonLines(
  path: string | URL,
): AsyncGenerator<unknown> {
  const lines = createInterface({
    input: createReadStream(path, { encoding: 'utf8' }),
    crlfDelay: Infinity,
  });
  try {
    for await (const line of lines)
      if (line.trim()) yield JSON.parse(line) as unknown;
  } finally {
    lines.close();
  }
}

export async function readQueries(path: string): Promise<Query[]> {
  const queries: Query[] = [];
  const seen = new Set<string>();
  for await (const value of readJsonLines(path)) {
    const query = querySchema.parse(value);
    if (seen.has(query.id)) throw new Error('DUPLICATE_QUERY_ID');
    seen.add(query.id);
    queries.push(query);
  }
  return queries;
}

/** Selection reads query metadata only; related subfield variants never become development data. */
export function selectQueries(
  queries: readonly Query[],
  protocol: Manifest['protocol'],
): Query[] {
  const core = queries.filter((query) => query.type === 'core_query');
  if (new Set(core.map((query) => query.paper_id)).size !== core.length)
    throw new Error('DUPLICATE_CORE_PROJECT');
  const selected = core
    .slice(protocol.excludeFirstCoreGroups)
    .sort((a, b) =>
      digest(protocol.selectionSalt + a.paper_id).localeCompare(
        digest(protocol.selectionSalt + b.paper_id),
      ),
    )
    .slice(0, protocol.queryCount);
  if (selected.length !== protocol.queryCount)
    throw new Error('INSUFFICIENT_QUERIES');
  const selectedIds = new Set(selected.map((query) => query.id));
  for (const query of selected) {
    const key = normalizeTerms(query.question).sort().join(' ');
    if (
      queries.some(
        (other) =>
          other.paper_id !== query.paper_id &&
          normalizeTerms(other.question).sort().join(' ') === key,
      )
    )
      throw new Error('RELATED_QUERY_OVERLAP');
  }
  if (selectedIds.size !== selected.length)
    throw new Error('DUPLICATE_SELECTED_QUERY');
  return selected;
}

export function publicationDay(value: string): string | undefined {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(value)) return undefined;
  const parsed = new Date(`${value}T00:00:00Z`);
  return Number.isFinite(parsed.getTime()) &&
    parsed.toISOString().slice(0, 10) === value
    ? value
    : undefined;
}
export const normalizedTitle = (value: string): string =>
  value
    .normalize('NFKC')
    .toLowerCase()
    .replace(/[^\p{L}\p{N}]+/gu, ' ')
    .trim();
export function abstractText(document: CorpusDocument): string {
  return document.title.length > 0 &&
    document.text.startsWith(`${document.title}\n`)
    ? document.text.slice(document.title.length).trimStart()
    : document.text;
}

/** Same acceptance/stopword rules as Radar, retaining repetitions for BM25 term frequency. */
export function bm25Tokens(value: string): string[] {
  const accepted = new Set(normalizeTerms(value));
  return value
    .normalize('NFKC')
    .toLowerCase()
    .split(/[^\p{L}\p{N}]+/u)
    .filter((token) => accepted.has(token));
}
export type IndexedDocument = {
  id: string;
  titleKey: string;
  duplicateKey: string;
  published: string | undefined;
  length: number;
  frequency: ReadonlyMap<string, number>;
  keywordScores: readonly number[];
};
export type CorpusIndex = {
  documents: IndexedDocument[];
  aliases: Map<string, string>;
  sourceTitles: Map<string, string>;
  originalCount: number;
  unknownDates: number;
  duplicateCount: number;
  textTitlePrefixes: number;
};

/** Corpus processing has no annotation argument and never retains rationales. */
export async function indexCorpus(
  records: AsyncIterable<unknown>,
  queries: readonly Query[],
): Promise<CorpusIndex> {
  const source = {
    kind: 'document' as const,
    reference: 'ScholarCatalyst question',
    recordedAt: '2026-10-22T00:00:00Z',
  };
  const profileTerms = queries.map((query) =>
    buildProfileTerms({
      keywords: [{ text: query.question, source }],
      methods: [],
      aims: [],
    }),
  );
  const union = new Map(profileTerms.flat().map((term) => [term.term, term]));
  const queryTermSets = profileTerms.map(
    (terms) => new Set(terms.map((term) => term.term)),
  );
  const groups = new Map<string, IndexedDocument[]>();
  const sourceTitles = new Map<string, string>();
  const seen = new Set<string>();
  let unknownDates = 0;
  let textTitlePrefixes = 0;
  for await (const value of records) {
    const document = documentSchema.parse(value);
    if (seen.has(document.id)) throw new Error('DUPLICATE_DOCUMENT_ID');
    seen.add(document.id);
    const titleKey = normalizedTitle(document.title);
    sourceTitles.set(document.id, titleKey);
    const abstract = abstractText(document);
    if (abstract !== document.text) textTitlePrefixes++;
    const paper: Paper = {
      id: document.id,
      title: {
        text: document.title,
        trust: 'untrusted',
        source: 'ScholarCatalyst',
      },
      abstract: {
        text: abstract,
        trust: 'untrusted',
        source: 'ScholarCatalyst',
      },
      authors: [],
      url: 'https://huggingface.co/datasets/ScholarCatalyst/ScholarCatalyst',
      sources: [source],
    };
    // Reuse the production scorer once over the union; query projections preserve its exact weighted contributions.
    const matches = scorePaper(paper, [...union.values()]).matches;
    const keywordScores = queryTermSets.map((terms) =>
      matches.reduce(
        (score, match) =>
          score +
          (terms.has(match.term)
            ? 3 * (Number(match.inTitle) * 2 + Number(match.inAbstract))
            : 0),
        0,
      ),
    );
    const tokens = bm25Tokens(`${document.title}\n${abstract}`);
    const frequency = new Map<string, number>();
    for (const token of tokens)
      if (union.has(token))
        frequency.set(token, (frequency.get(token) ?? 0) + 1);
    const published = publicationDay(document.published);
    if (!published) unknownDates++;
    // Short/generic titles use exact content identity, following the upstream warning against title aliasing them.
    const duplicateKey =
      titleKey.split(' ').length >= 4
        ? `title:${titleKey}`
        : `text:${digest(`${titleKey}\n${normalizedTitle(document.text)}`)}`;
    const entry: IndexedDocument = {
      id: document.id,
      titleKey,
      duplicateKey,
      published,
      length: tokens.length,
      frequency,
      keywordScores,
    };
    const group = groups.get(duplicateKey) ?? [];
    group.push(entry);
    groups.set(duplicateKey, group);
  }
  const documents: IndexedDocument[] = [];
  const aliases = new Map<string, string>();
  for (const group of groups.values()) {
    group.sort(
      (a, b) =>
        (a.published ?? '9999').localeCompare(b.published ?? '9999') ||
        a.id.localeCompare(b.id),
    );
    const representative = group[0]!;
    documents.push(representative);
    for (const document of group) aliases.set(document.id, representative.id);
  }
  documents.sort((a, b) => a.id.localeCompare(b.id));
  return {
    documents,
    aliases,
    sourceTitles,
    originalCount: seen.size,
    unknownDates,
    duplicateCount: seen.size - documents.length,
    textTitlePrefixes,
  };
}

export function candidatePool(
  index: CorpusIndex,
  query: Query,
  metadata?: SourceMetadata,
): IndexedDocument[] {
  const cutoff = publicationDay(query.paper_published);
  const corpusTitle = index.sourceTitles.get(query.paper_id);
  const sourceId = index.aliases.get(query.paper_id) ?? query.paper_id;
  if (
    !cutoff ||
    (corpusTitle === undefined && metadata === undefined) ||
    (metadata !== undefined &&
      (metadata.paper_id !== query.paper_id || metadata.published !== cutoff))
  )
    throw new Error('INVALID_SOURCE_JOIN_OR_DATE');
  const titles = [
    corpusTitle,
    metadata === undefined ? undefined : normalizedTitle(metadata.title),
  ].filter(
    (title): title is string =>
      title !== undefined && title.split(' ').length >= 4,
  );
  return index.documents.filter(
    (document) =>
      document.published !== undefined &&
      document.published < cutoff &&
      document.id !== sourceId &&
      !titles.includes(document.titleKey),
  );
}
export type RankedDocument = { id: string; score: number };
export type RankingInput = {
  documents: readonly IndexedDocument[];
  terms: readonly string[];
  queryIndex: number;
  k: number;
};
const rankingOrder = (a: RankedDocument, b: RankedDocument): number =>
  b.score - a.score || (a.id < b.id ? -1 : a.id > b.id ? 1 : 0);
export function keywordRanking(input: RankingInput): RankedDocument[] {
  return input.documents
    .map((document) => ({
      id: document.id,
      score: document.keywordScores[input.queryIndex] ?? 0,
    }))
    .filter((document) => document.score > 0)
    .sort(rankingOrder)
    .slice(0, input.k);
}
export function bm25Ranking(
  input: RankingInput,
  k1 = 1.2,
  b = 0.75,
): RankedDocument[] {
  if (
    !(k1 > 0) ||
    b < 0 ||
    b > 1 ||
    !Number.isFinite(k1) ||
    !Number.isFinite(b)
  )
    throw new Error('INVALID_BM25_CONFIG');
  const n = input.documents.length;
  if (n === 0) return [];
  const averageLength =
    input.documents.reduce((sum, document) => sum + document.length, 0) / n;
  const idf = new Map(
    input.terms.map((term) => {
      const df = input.documents.filter((document) =>
        document.frequency.has(term),
      ).length;
      return [term, Math.log(1 + (n - df + 0.5) / (df + 0.5))];
    }),
  );
  return input.documents
    .map((document) => {
      const score = input.terms.reduce((sum, term) => {
        const tf = document.frequency.get(term) ?? 0;
        if (tf === 0 || averageLength === 0) return sum;
        return (
          sum +
          ((idf.get(term) ?? 0) * (tf * (k1 + 1))) /
            (tf + k1 * (1 - b + (b * document.length) / averageLength))
        );
      }, 0);
      return { id: document.id, score };
    })
    .filter((document) => document.score > 0)
    .sort(rankingOrder)
    .slice(0, input.k);
}

export type Judgment = { positive: Set<string>; negative: Set<string> };
/** Evaluation-only sidecar: consumes upstream rationale fields, discards their contents, returns IDs/grades only. */
export async function readJudgments(
  path: string,
  type: 'core_query' | 'subfield_query',
  queries: readonly Query[],
  index: CorpusIndex,
): Promise<Map<string, Judgment>> {
  const queryIds = new Set(
    queries.filter((query) => query.type === type).map((query) => query.id),
  );
  const result = new Map<string, Judgment>();
  for await (const value of readJsonLines(path)) {
    const row =
      type === 'core_query'
        ? coreJudgmentSchema.parse(value)
        : subfieldJudgmentSchema.parse(value);
    if (!queryIds.has(row.query_id) || result.has(row.query_id))
      throw new Error('INVALID_JUDGMENT_QUERY_JOIN');
    const positives = row.positive_docs.map((entry) =>
      typeof entry === 'string' ? entry : entry.id,
    );
    if (
      new Set(positives).size !== positives.length ||
      new Set(row.hard_negatives).size !== row.hard_negatives.length ||
      positives.some((positive) => row.hard_negatives.includes(positive))
    )
      throw new Error('CONFLICTING_OR_DUPLICATE_JUDGMENT');
    const canonical = (documentId: string): string => {
      const mapped = index.aliases.get(documentId);
      if (!mapped) throw new Error('MISSING_JUDGMENT_DOCUMENT_JOIN');
      return mapped;
    };
    const positive = new Set(positives.map(canonical));
    const negative = new Set(row.hard_negatives.map(canonical));
    // An alias collision is counted positive rather than silently turning an inspiring paper into a negative.
    for (const positiveId of positive) negative.delete(positiveId);
    result.set(row.query_id, { positive, negative });
  }
  if (result.size !== queryIds.size) throw new Error('MISSING_QUERY_JUDGMENT');
  return result;
}

export function rankingMetrics(
  ranking: readonly RankedDocument[],
  judgment: Judgment,
  eligible: ReadonlySet<string>,
  k: number,
) {
  if (
    new Set(ranking.map((entry) => entry.id)).size !== ranking.length ||
    ranking.some((entry) => !eligible.has(entry.id))
  )
    throw new Error('INVALID_RANKING');
  const positives = [...judgment.positive].filter((documentId) =>
    eligible.has(documentId),
  );
  const positive = new Set(positives);
  const grades = ranking.map((entry) => Number(positive.has(entry.id)));
  const hits = grades.slice(0, k).reduce((sum, grade) => sum + grade, 0);
  return {
    k,
    precision: precisionAtK(grades, k),
    ndcg: ndcgAtK(
      grades,
      positives.map(() => 1),
      k,
    ),
    recall: positives.length === 0 ? 0 : hits / positives.length,
    hits,
    precisionDenominator: k,
    recallDenominator: positives.length,
    retrieved: Math.min(ranking.length, k),
    unjudgedRetrieved: ranking
      .slice(0, k)
      .filter(
        (entry) =>
          !judgment.positive.has(entry.id) && !judgment.negative.has(entry.id),
      ).length,
  };
}
