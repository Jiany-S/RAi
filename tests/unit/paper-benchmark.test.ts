import { mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import {
  buildProfileTerms,
  scorePaper,
} from '../../src/workflows/research-radar/rank.js';
import {
  abstractText,
  bm25Ranking,
  bm25Tokens,
  candidatePool,
  digest,
  documentSchema,
  indexCorpus,
  keywordRanking,
  publicationDay,
  querySchema,
  rankingMetrics,
  readManifest,
  readJudgments,
  selectQueries,
  sourceMetadataSchema,
} from '../../evals/benchmarks/paper-relevance/benchmark.js';
import type {
  CorpusDocument,
  Query,
} from '../../evals/benchmarks/paper-relevance/benchmark.js';

const query = (paper_id = 'source', question = 'rare science'): Query => ({
  id: `q-${paper_id}`,
  paper_id,
  question,
  type: 'core_query',
  paper_published: '2025-01-01',
  paper_domain: 'test',
});
const document = (
  id: string,
  title: string,
  text = 'science',
  published = '2020-01-01',
): CorpusDocument => ({
  id,
  title,
  text,
  published,
  primary_category: '',
  categories: [],
});
async function* records(documents: readonly unknown[]) {
  yield* documents;
}

describe('paper benchmark protocol (invented engineering examples only)', () => {
  it('pins the accessible release, separate license and empty non-test splits without vendoring test annotations', async () => {
    const manifest = await readManifest();
    expect(manifest.revision).toMatch(/^[a-f0-9]{40}$/);
    expect(manifest.license).toBe('CC-BY-NC-4.0');
    expect(manifest.upstreamCounts).toEqual({
      documents: 190896,
      queries: 894,
      core: 207,
      subfield: 687,
    });
    expect(manifest.files.map((file) => file.path)).toEqual([
      'README.md',
      'corpus.jsonl',
      'queries.jsonl',
      'rels/core_query.jsonl',
      'rels/subfield_query.jsonl',
    ]);
    for (const file of manifest.files) {
      expect(file.sha256).toMatch(/^[a-f0-9]{64}$/);
      expect(file.lfSha256).toMatch(/^[a-f0-9]{64}$/);
      expect(file.bytes).toBeGreaterThan(0);
      expect(file.path).not.toContain('..');
    }
    const raw = JSON.parse(
      await readFile(
        new URL(
          '../../evals/benchmarks/paper-relevance/manifest.json',
          import.meta.url,
        ),
        'utf8',
      ),
    ) as { splits: { development: unknown[]; validation: unknown[] } };
    expect(raw.splits.development).toEqual([]);
    expect(raw.splits.validation).toEqual([]);
    expect(digest('a\r\nb\rc')).toBe(digest('a\nb\nc'));
  });

  it('selects unique project groups using metadata and does not mutate or repartition query variants', async () => {
    const manifest = await readManifest();
    const queries = Array.from({ length: 22 }, (_, i) =>
      query(`source-${i}`, `question ${i}`),
    );
    queries.push({
      ...query('source-21', 'different thread'),
      id: 'thread',
      type: 'subfield_query',
    });
    const selected = selectQueries(queries, manifest.protocol);
    expect(selected).toHaveLength(8);
    expect(new Set(selected.map((row) => row.paper_id)).size).toBe(8);
    expect(selected.every((row) => !queries.slice(0, 10).includes(row))).toBe(
      true,
    );
    expect(selected).toEqual(selectQueries(queries, manifest.protocol));
    expect(queries[0]!.id).toBe('q-source-0');
    expect(() =>
      selectQueries(
        [
          ...queries,
          { ...query('new'), id: 'clone', paper_id: queries[20]!.paper_id },
        ],
        manifest.protocol,
      ),
    ).toThrow('DUPLICATE_CORE_PROJECT');
  });

  it('rejects annotation fields in ranker-side query/corpus schemas', () => {
    expect(
      querySchema.safeParse({ ...query(), positive_docs: ['answer'] }).success,
    ).toBe(false);
    expect(
      documentSchema.safeParse({
        ...document('a', 'title'),
        author_rationale: 'answer',
      }).success,
    ).toBe(false);
    expect(bm25Tokens('The Rare rare SCIENCE and 1 x')).toEqual([
      'rare',
      'rare',
      'science',
    ]);
    expect(publicationDay('2023-02-29')).toBeUndefined();
    expect(publicationDay('2024-02-29')).toBe('2024-02-29');
    expect(publicationDay('2024')).toBeUndefined();
  });

  it('retains only licensed source exclusion metadata for the eight selected groups', async () => {
    const snapshot = JSON.parse(
      await readFile(
        new URL(
          '../../evals/benchmarks/paper-relevance/source-metadata.json',
          import.meta.url,
        ),
        'utf8',
      ),
    ) as { license: string; papers: unknown[]; rawResponseSha256: string };
    expect(snapshot.license).toBe('CC0-1.0');
    expect(snapshot.rawResponseSha256).toMatch(/^[a-f0-9]{64}$/);
    expect(snapshot.papers).toHaveLength(8);
    const sources = snapshot.papers.map((row) =>
      sourceMetadataSchema.parse(row),
    );
    expect(new Set(sources.map((row) => row.paper_id)).size).toBe(8);
    for (const row of sources) {
      expect(publicationDay(row.published)).toBe(row.published);
      expect(row.url).toMatch(
        new RegExp(
          `^https://arxiv\\.org/abs/${row.paper_id.slice(6).replace('.', '\\.')}v[0-9]+$`,
        ),
      );
    }
  });

  it('requires independent matching source metadata when the corpus omits the source ID', async () => {
    const index = await indexCorpus(
      records([
        document('alias', 'A verified source paper title', 'science'),
        document('a', 'A different scientific paper title', 'science'),
      ]),
      [query('missing')],
    );
    const metadata = {
      paper_id: 'missing',
      title: 'A verified source paper title',
      published: '2025-01-01',
      url: 'https://example.org/source',
    };
    expect(
      candidatePool(index, query('missing'), metadata).map((row) => row.id),
    ).toEqual(['a']);
    expect(() =>
      candidatePool(index, query('missing'), {
        ...metadata,
        published: '2024-01-01',
      }),
    ).toThrow('INVALID_SOURCE_JOIN_OR_DATE');
  });

  it('keeps rationale contents in the scorer sidecar and rejects broken/duplicate judgment joins', async () => {
    const directory = await mkdtemp(join(tmpdir(), 'rai-paper-benchmark-'));
    const path = join(directory, 'judgments.jsonl');
    try {
      const q = query();
      const index = await indexCorpus(
        records([
          document('a', 'A relevant scientific paper title'),
          document('b', 'Another scientific paper title'),
        ]),
        [q],
      );
      const row = {
        query_id: q.id,
        positive_docs: [
          {
            id: 'a',
            author_rationale: 'RATIONAL_EXPLANATION_MUST_STAY_OUT_OF_INPUT',
          },
        ],
        hard_negatives: ['b'],
      };
      await writeFile(path, `${JSON.stringify(row)}\n`);
      const judgments = await readJudgments(path, 'core_query', [q], index);
      expect(judgments.get(q.id)).toEqual({
        positive: new Set(['a']),
        negative: new Set(['b']),
      });
      expect(JSON.stringify([...judgments.values()])).not.toContain(
        'RATIONAL_EXPLANATION',
      );
      await writeFile(path, `${JSON.stringify(row)}\n${JSON.stringify(row)}\n`);
      await expect(
        readJudgments(path, 'core_query', [q], index),
      ).rejects.toThrow('INVALID_JUDGMENT_QUERY_JOIN');
      await writeFile(
        path,
        `${JSON.stringify({ ...row, hard_negatives: ['missing'] })}\n`,
      );
      await expect(
        readJudgments(path, 'core_query', [q], index),
      ).rejects.toThrow('MISSING_JUDGMENT_DOCUMENT_JOIN');
      await writeFile(
        path,
        `${JSON.stringify({ ...row, hard_negatives: ['a'] })}\n`,
      );
      await expect(
        readJudgments(path, 'core_query', [q], index),
      ).rejects.toThrow('CONFLICTING_OR_DUPLICATE_JUDGMENT');
    } finally {
      await rm(directory, { recursive: true, force: true });
    }
  });

  it('canonicalizes aliases before applying identical strict temporal/source exclusions', async () => {
    const q = query();
    const docs = [
      document(
        'source',
        'The same source paper title',
        'private source',
        '2024-12-31',
      ),
      document(
        'alias',
        'THE same source paper title',
        'another version',
        '2020-01-01',
      ),
      document(
        'b',
        'A duplicated scientific paper title',
        'science',
        '2021-01-01',
      ),
      document(
        'a',
        'A duplicated scientific paper title',
        'science',
        '2020-01-01',
      ),
      document(
        'same-day',
        'A paper about future science',
        'science',
        '2025-01-01',
      ),
      document(
        'future',
        'A later paper about science',
        'science',
        '2025-01-02',
      ),
      document('unknown', 'An undated paper about science', 'science', ''),
    ];
    const index = await indexCorpus(records(docs), [q]);
    expect(index.duplicateCount).toBe(2);
    expect(index.unknownDates).toBe(1);
    expect(index.aliases.get('b')).toBe('a');
    expect(index.aliases.get('source')).toBe('alias');
    expect(candidatePool(index, q).map((entry) => entry.id)).toEqual(['a']);
    await expect(indexCorpus(records([docs[0], docs[0]]), [q])).rejects.toThrow(
      'DUPLICATE_DOCUMENT_ID',
    );
    expect(() => candidatePool(index, query('missing'))).toThrow(
      'INVALID_SOURCE_JOIN_OR_DATE',
    );
  });

  it('projects the production keyword score exactly and removes title prefixes only when present', async () => {
    const queries = [query(), query('other', 'common science')];
    const doc = document(
      'a',
      'Rare Science Paper',
      'Rare Science Paper\ncommon science rare rare',
    );
    expect(abstractText(doc)).toBe('common science rare rare');
    const index = await indexCorpus(records([doc]), queries);
    const source = {
      kind: 'document' as const,
      reference: 'test',
      recordedAt: '2026-10-22T00:00:00Z',
    };
    queries.forEach((q, queryIndex) => {
      const terms = buildProfileTerms({
        keywords: [{ text: q.question, source }],
        aims: [],
        methods: [],
      });
      const expected = scorePaper(
        {
          id: doc.id,
          title: { text: doc.title, trust: 'untrusted', source: 'test' },
          abstract: {
            text: abstractText(doc),
            trust: 'untrusted',
            source: 'test',
          },
          authors: [],
          sources: [source],
          url: 'https://example.org',
        },
        terms,
      ).score;
      expect(
        keywordRanking({
          documents: index.documents,
          queryIndex,
          terms: [],
          k: 5,
        })[0]!.score,
      ).toBe(expected);
    });
  });

  it('uses Okapi term-frequency saturation, corpus document frequency and length normalization', async () => {
    const index = await indexCorpus(
      records([
        document('a', 'rare', 'rare rare'),
        document('b', 'common', 'common common'),
        document('c', 'rare', 'common common common common common common'),
      ]),
      [query()],
    );
    const input = {
      documents: index.documents,
      queryIndex: 0,
      terms: ['rare'],
      k: 5,
    };
    const ranking = bm25Ranking(input);
    const averageLength = 13 / 3;
    const expectedA =
      (Math.log(1 + (3 - 2 + 0.5) / (2 + 0.5)) * (3 * 2.2)) /
      (3 + 1.2 * (0.25 + (0.75 * 3) / averageLength));
    expect(ranking.map((entry) => entry.id)).toEqual(['a', 'c']);
    expect(ranking[0]!.score).toBeCloseTo(expectedA, 12);
    expect(bm25Ranking({ ...input, documents: [] })).toEqual([]);
    expect(() => bm25Ranking(input, 0)).toThrow('INVALID_BM25_CONFIG');
  });

  it('reports eligible-positive recall, fixed precision slots and unjudged coverage with no optimistic dropping', () => {
    const judgment = {
      positive: new Set(['a', 'b', 'out-of-window']),
      negative: new Set(['negative']),
    };
    const eligible = new Set(['a', 'b', 'unknown', 'negative']);
    const metrics = rankingMetrics(
      [
        { id: 'a', score: 3 },
        { id: 'unknown', score: 2 },
      ],
      judgment,
      eligible,
      5,
    );
    expect(metrics).toMatchObject({
      precision: 0.2,
      recall: 0.5,
      hits: 1,
      precisionDenominator: 5,
      recallDenominator: 2,
      unjudgedRetrieved: 1,
      retrieved: 2,
    });
    expect(metrics.ndcg).toBeCloseTo(1 / (1 + 1 / Math.log2(3)));
    expect(rankingMetrics([], judgment, eligible, 5)).toMatchObject({
      precision: 0,
      recall: 0,
      ndcg: 0,
    });
    expect(() =>
      rankingMetrics(
        [
          { id: 'a', score: 1 },
          { id: 'a', score: 1 },
        ],
        judgment,
        eligible,
        5,
      ),
    ).toThrow('INVALID_RANKING');
    expect(() =>
      rankingMetrics([{ id: 'outside', score: 1 }], judgment, eligible, 5),
    ).toThrow('INVALID_RANKING');
  });
});
