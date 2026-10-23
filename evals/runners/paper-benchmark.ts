import { execFileSync } from 'node:child_process';
import { readFile, mkdir, writeFile } from 'node:fs/promises';
import { resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { performance } from 'node:perf_hooks';
import type { DecisionStrategy } from '../../src/decisioning/types.js';
import { createRunContext } from '../../src/observability/context.js';
import { normalizeTerms } from '../../src/workflows/research-radar/text.js';
import type { EvaluationCase } from '../types.js';
import { evaluate } from './evaluate.js';
import {
  bm25Ranking,
  candidatePool,
  digest,
  indexCorpus,
  keywordRanking,
  manifestUrl,
  rankingMetrics,
  readJsonLines,
  readJudgments,
  readManifest,
  readQueries,
  selectQueries,
  sourceMetadataSchema,
} from '../benchmarks/paper-relevance/benchmark.js';
import type {
  RankedDocument,
  RankingInput,
} from '../benchmarks/paper-relevance/benchmark.js';

const root = fileURLToPath(new URL('../../', import.meta.url));
const args = process.argv.slice(2);
const isFinal = args[0] === '--run-final';
if (
  !(args.length === 1 && args[0] === '--prepare') &&
  !(
    isFinal &&
    args.length === 3 &&
    args[1] === '--frozen-commit' &&
    /^[a-f0-9]{40}$/.test(args[2] ?? '')
  )
) {
  throw new Error(
    'Usage: tsx evals/runners/paper-benchmark.ts --prepare | --run-final --frozen-commit <40-character-pre-scoring-commit>',
  );
}
const manifest = await readManifest();
const configurationSha256 = digest(await readFile(manifestUrl, 'utf8'));
// Scientific code/config must match the declared pre-scoring commit; docs/results may be added afterwards.
const frozenPaths = [
  'evals/benchmarks/paper-relevance/manifest.json',
  'evals/benchmarks/paper-relevance/source-metadata.json',
  'evals/benchmarks/paper-relevance/benchmark.ts',
  'evals/runners/paper-benchmark.ts',
  'src/workflows/research-radar/rank.ts',
  'src/workflows/research-radar/text.ts',
  'evals/metrics/ranking.ts',
  'evals/types.ts',
  'evals/runners/evaluate.ts',
  'scripts/acquire-paper-benchmark.mjs',
];
if (isFinal)
  for (const path of frozenPaths) {
    const committed = execFileSync('git', ['show', `${args[2]}:${path}`], {
      cwd: root,
      encoding: 'utf8',
    });
    if (
      digest(committed) !== digest(await readFile(resolve(root, path), 'utf8'))
    )
      throw new Error('FROZEN_PROTOCOL_MISMATCH');
  }
// No network during evaluation. This verifies all original bytes AND LF-normalized pins before any parsing.
execFileSync(
  process.execPath,
  [
    resolve(root, 'scripts/acquire-paper-benchmark.mjs'),
    '--noncommercial',
    '--verify',
  ],
  { cwd: root, encoding: 'utf8' },
);
const directory = resolve(root, '.tools/paper-benchmark/upstream');
const allQueries = await readQueries(resolve(directory, 'queries.jsonl'));
if (
  allQueries.length !== manifest.upstreamCounts.queries ||
  allQueries.filter((query) => query.type === 'core_query').length !==
    manifest.upstreamCounts.core ||
  allQueries.filter((query) => query.type === 'subfield_query').length !==
    manifest.upstreamCounts.subfield
)
  throw new Error('QUERY_COUNT_MISMATCH');
const queries = selectQueries(allQueries, manifest.protocol);
const started = performance.now();
const index = await indexCorpus(
  readJsonLines(resolve(directory, 'corpus.jsonl')),
  queries,
);
const indexDurationMs = performance.now() - started;
if (index.originalCount !== manifest.upstreamCounts.documents)
  throw new Error('CORPUS_COUNT_MISMATCH');
const metadataSnapshot = JSON.parse(
  await readFile(
    new URL(
      '../benchmarks/paper-relevance/source-metadata.json',
      import.meta.url,
    ),
    'utf8',
  ),
) as { papers: unknown[] };
const sourceMetadata = new Map(
  metadataSnapshot.papers.map((row) => {
    const parsed = sourceMetadataSchema.parse(row);
    return [parsed.paper_id, parsed];
  }),
);
if (
  sourceMetadata.size !== queries.length ||
  queries.some((query) => !sourceMetadata.has(query.paper_id))
)
  throw new Error('SOURCE_METADATA_SELECTION_MISMATCH');
if (
  new Set(
    queries.map((query) => index.aliases.get(query.paper_id) ?? query.paper_id),
  ).size !== queries.length
)
  throw new Error('DUPLICATE_SELECTED_PROJECT');
const pools = queries.map((query) =>
  candidatePool(index, query, sourceMetadata.get(query.paper_id)),
);
const selection = queries.map((query, i) => ({
  queryId: query.id,
  projectGroup: query.paper_id,
  cutoffExclusive: query.paper_published,
  eligibleDocuments: pools[i]!.length,
  candidatePoolSha256: digest(
    pools[i]!.map((document) => document.id).join('\n'),
  ),
}));
const base = {
  benchmark: manifest.id,
  revision: manifest.revision,
  configurationSha256,
  officialSplit: 'test',
  developmentQueries: 0,
  validationQueries: 0,
  finalQueries: queries.length,
  corpus: {
    original: index.originalCount,
    canonical: index.documents.length,
    duplicates: index.duplicateCount,
    unknownDates: index.unknownDates,
    strippedTitlePrefixes: index.textTitlePrefixes,
    absentSourceGroups: new Set(
      allQueries
        .filter((query) => !index.aliases.has(query.paper_id))
        .map((query) => query.paper_id),
    ).size,
    selectedAbsentSourceGroups: queries.filter(
      (query) => !index.aliases.has(query.paper_id),
    ).length,
  },
  selection,
  indexDurationMs,
};
const outputDirectory = resolve(root, '.tools/paper-benchmark');
await mkdir(outputDirectory, { recursive: true });
if (!isFinal) {
  await writeFile(
    resolve(outputDirectory, 'preparation.json'),
    `${JSON.stringify(base, null, 2)}\n`,
  );
  process.stdout.write(
    `${JSON.stringify({ ...base, stage: 'prepared-without-opening-judgments' })}\n`,
  );
} else {
  const cases: EvaluationCase<RankingInput, RankedDocument[]>[] = queries.map(
    (query, queryIndex) => ({
      id: query.id,
      input: {
        documents: pools[queryIndex]!,
        terms: normalizeTerms(query.question),
        queryIndex,
        k: Math.max(...manifest.protocol.cutoffs),
      },
      // This harness checks execution only; scientific judgments are opened in a separate scorer afterwards.
      expected: [],
      split: 'held-out',
      provenance: 'public-dataset',
    }),
  );
  const strategies: DecisionStrategy<RankingInput, RankedDocument[]>[] = [
    {
      id: 'radar-keyword',
      version: '1',
      decide: async (input) => ({
        value: keywordRanking(input),
        confidence: 0,
        explanation:
          'Deterministic lexical baseline; confidence is not calibrated.',
        sourceIds: [],
      }),
    },
    {
      id: 'okapi-bm25',
      version: '1',
      decide: async (input) => ({
        value: bm25Ranking(
          input,
          manifest.protocol.bm25.k1,
          manifest.protocol.bm25.b,
        ),
        confidence: 0,
        explanation:
          'Fixed untuned BM25 baseline; confidence is not calibrated.',
        sourceIds: [],
      }),
    },
  ];
  const executions = [];
  for (const strategy of strategies)
    executions.push(
      ...(await evaluate(
        strategy,
        cases,
        { ...createRunContext(), signal: new AbortController().signal },
        () => true,
        {
          metadata: {
            schemaVersion: 1,
            fixtureVersion: manifest.revision,
            configurationSha256,
          },
          observe: () => ({
            schemaVersion: 1 as const,
            mode: 'offline' as const,
            attemptsComplete: true,
            attempts: [],
          }),
        },
      )),
    );
  // Annotation/rationale contents have never entered RankingInput or either strategy.
  const coreJudgments = await readJudgments(
    resolve(directory, 'rels/core_query.jsonl'),
    'core_query',
    allQueries,
    index,
  );
  const subfieldJudgments = await readJudgments(
    resolve(directory, 'rels/subfield_query.jsonl'),
    'subfield_query',
    allQueries,
    index,
  );
  if (
    coreJudgments.size !== manifest.upstreamCounts.core ||
    subfieldJudgments.size !== manifest.upstreamCounts.subfield
  )
    throw new Error('JUDGMENT_COUNT_MISMATCH');
  const attempts = executions.map((execution) => {
    const i = queries.findIndex((query) => query.id === execution.caseId);
    const eligible = new Set(pools[i]!.map((document) => document.id));
    const judgment = coreJudgments.get(execution.caseId)!;
    const eligiblePositives = [...judgment.positive].filter((documentId) =>
      eligible.has(documentId),
    ).length;
    const ranking = execution.decision?.value ?? [];
    const { decision: _decision, ...accounting } = execution;
    void _decision;
    return {
      ...accounting,
      eligibleDocuments: eligible.size,
      positiveDocuments: judgment.positive.size,
      eligiblePositives,
      excludedPositives: judgment.positive.size - eligiblePositives,
      eligibleJudgedDocuments: [
        ...new Set([...judgment.positive, ...judgment.negative]),
      ].filter((documentId) => eligible.has(documentId)).length,
      scientificMetricValid: eligiblePositives > 0,
      metrics: manifest.protocol.cutoffs.map((k) =>
        rankingMetrics(ranking, judgment, eligible, k),
      ),
    };
  });
  const summaries = strategies.map((strategy) => {
    const rows = attempts.filter(
      (attempt) => attempt.strategyId === strategy.id,
    );
    return {
      strategy: strategy.id,
      attempted: rows.length,
      completed: rows.filter((row) => row.terminalState === 'completed').length,
      failed: rows.filter(
        (row) =>
          row.terminalState !== 'completed' || !row.scientificMetricValid,
      ).length,
      macroAllAttempts: manifest.protocol.cutoffs.map((k) =>
        Object.fromEntries(
          ['precision', 'recall', 'ndcg'].map((metric) => {
            const values = rows.map(
              (row) =>
                row.metrics.find((entry) => entry.k === k)![
                  metric as 'precision' | 'recall' | 'ndcg'
                ],
            );
            return [
              `${metric}@${k}`,
              {
                mean:
                  values.reduce((sum, value) => sum + value, 0) / rows.length,
                min: Math.min(...values),
                max: Math.max(...values),
                denominator: rows.length,
              },
            ];
          }),
        ),
      ),
    };
  });
  const paired = queries.map((query) => ({
    queryId: query.id,
    differences: manifest.protocol.cutoffs.map((k) => {
      const keyword = attempts
        .find(
          (row) =>
            row.caseId === query.id && row.strategyId === 'radar-keyword',
        )!
        .metrics.find((metric) => metric.k === k)!;
      const bm25 = attempts
        .find(
          (row) => row.caseId === query.id && row.strategyId === 'okapi-bm25',
        )!
        .metrics.find((metric) => metric.k === k)!;
      return {
        k,
        precision: bm25.precision - keyword.precision,
        recall: bm25.recall - keyword.recall,
        ndcg: bm25.ndcg - keyword.ndcg,
      };
    }),
  }));
  const report = {
    ...base,
    frozenCommit: args[2],
    stage: 'final-scored',
    note: 'Eight fixed non-random project groups; author-annotated inspiration retrieval, incomplete judgments, no expert/person generalization or research-usefulness claim. passed denotes execution completion only.',
    attempts,
    summaries,
    paired,
  };
  await writeFile(
    resolve(outputDirectory, 'final-report.json'),
    `${JSON.stringify(report, null, 2)}\n`,
  );
  process.stdout.write(`${JSON.stringify(report)}\n`);
}
