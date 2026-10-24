import { execFileSync } from 'node:child_process';
import { readFile, mkdir, writeFile } from 'node:fs/promises';
import { resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { performance } from 'node:perf_hooks';
import {
  readSciFact,
  isolateCases,
  selectSciFact,
  membershipDigest,
  buildSciFactIndex,
  loadSciFactManifest,
  hash,
} from '../benchmarks/scifact/benchmark.js';
import {
  keywordRanking,
  bm25Ranking,
  rankingMetrics,
} from '../benchmarks/paper-relevance/benchmark.js';
import { normalizeTerms } from '../../src/workflows/research-radar/text.js';
const root = fileURLToPath(new URL('../../', import.meta.url));
const args = process.argv.slice(2),
  prepare = args.length === 1 && args[0] === '--prepare';
if (
  !prepare &&
  !(
    args.length === 3 &&
    args[0] === '--run-validation' &&
    args[1] === '--frozen-commit' &&
    /^[a-f0-9]{40}$/.test(args[2]!)
  )
)
  throw new Error(
    'Usage: tsx evals/runners/scifact.ts --prepare | --run-validation --frozen-commit <pre-scoring SHA>',
  );
const scientificPaths = [
  'pnpm-lock.yaml',
  'evals/benchmarks/scifact/manifest.json',
  'evals/benchmarks/scifact/benchmark.ts',
  'evals/runners/scifact.ts',
  'scripts/acquire-scifact.mjs',
  'evals/benchmarks/paper-relevance/benchmark.ts',
  'src/workflows/research-radar/rank.ts',
  'src/workflows/research-radar/text.ts',
  'evals/metrics/ranking.ts',
];
if (!prepare)
  for (const path of scientificPaths)
    if (
      hash(
        execFileSync('git', ['show', `${args[2]}:${path}`], {
          cwd: root,
          encoding: 'utf8',
        }),
      ) !== hash(await readFile(resolve(root, path), 'utf8'))
    )
      throw new Error('FROZEN_SCIFACT_PROTOCOL_MISMATCH');
const { directory } = JSON.parse(
  execFileSync(
    process.execPath,
    [resolve(root, 'scripts/acquire-scifact.mjs'), '--verify'],
    { cwd: root, encoding: 'utf8' },
  ),
) as { directory: string };
const manifest = await loadSciFactManifest();
if (
  hash(
    await readFile(
      resolve(
        root,
        'evals/benchmarks/paper-relevance/scifact-source-audit.json',
      ),
      'utf8',
    ),
  ) !== manifest.sourceAuditSha256
)
  throw new Error('SCIFACT_SOURCE_AUDIT_MISMATCH');
const { corpus, cases } = await readSciFact(directory),
  guard = isolateCases(cases);
if (
  corpus.length !== 5183 ||
  cases.filter((c) => c.split === 'development').length !== 809 ||
  cases.filter((c) => c.split === 'validation').length !== 300
)
  throw new Error('SCIFACT_UPSTREAM_COUNT_MISMATCH');
const retained = {
  development: guard.retained.filter((c) => c.split === 'development').length,
  validation: guard.retained.filter((c) => c.split === 'validation').length,
};
if (
  guard.components !== 568 ||
  guard.crossSplitComponents !== 165 ||
  retained.development !== 356 ||
  retained.validation !== 76
)
  throw new Error('SCIFACT_AUDIT_GUARD_MISMATCH');
const selected = selectSciFact(guard.retained, manifest.protocol);
const selection = {
  membershipSha256: membershipDigest(selected),
  retained,
  selected: {
    development: selected.filter((c) => c.split === 'development').length,
    validation: selected.filter((c) => c.split === 'validation').length,
  },
  components: guard.components,
  crossSplitComponents: guard.crossSplitComponents,
  excluded: guard.excluded,
};
const outputDirectory = resolve(root, '.tools/scifact');
await mkdir(outputDirectory, { recursive: true });
if (prepare) {
  await writeFile(
    resolve(outputDirectory, 'prepared.json'),
    JSON.stringify(selection, null, 2) + '\n',
  );
  process.stdout.write(
    JSON.stringify({
      phase: 'prepare',
      ...selection,
      scoringRun: false,
      finalMembersOpened: false,
    }) + '\n',
  );
} else {
  const frozen = JSON.parse(
    await readFile(
      resolve(root, 'evals/benchmarks/scifact/manifest.json'),
      'utf8',
    ),
  ) as { selection?: typeof selection };
  if (JSON.stringify(selection) !== JSON.stringify(frozen.selection))
    throw new Error('SCIFACT_SELECTION_MISMATCH');
  const started = performance.now(),
    { index } = await buildSciFactIndex(corpus, selected),
    indexMs = performance.now() - started;
  if (index.duplicateCount !== 0)
    throw new Error('UNEXPECTED_SCIFACT_DUPLICATE');
  const rows = [];
  for (const [i, c] of selected.entries()) {
    // Rankers see claim terms and the same corpus, never evidence IDs, labels or sentence rationales.
    const pool = index.documents.filter((d) => d.id !== c.origin),
      input = {
        documents: pool,
        terms: normalizeTerms(c.claim.claim),
        queryIndex: i,
        k: Math.max(...manifest.protocol.cutoffs),
      };
    const judgment = {
      positive: new Set(Object.keys(c.claim.evidence)),
      negative: new Set<string>(),
    };
    for (const strategy of ['keyword', 'bm25'] as const) {
      const at = performance.now();
      const ranking =
        strategy === 'keyword'
          ? keywordRanking(input)
          : bm25Ranking(
              input,
              manifest.protocol.bm25.k1,
              manifest.protocol.bm25.b,
            );
      rows.push({
        split: c.split,
        claimId: c.claim.id,
        originSha256: hash(c.origin),
        strategy,
        terminalState: 'completed',
        elapsedMs: performance.now() - at,
        candidates: pool.length,
        annotatedEvidence: judgment.positive.size,
        hasAnnotatedEvidence: judgment.positive.size > 0,
        excludedOrigin: index.documents.length - pool.length,
        metrics: manifest.protocol.cutoffs.map((k) =>
          rankingMetrics(ranking, judgment, new Set(pool.map((d) => d.id)), k),
        ),
      });
    }
  }
  const aggregates = [];
  for (const split of ['development', 'validation'] as const)
    for (const strategy of ['keyword', 'bm25'] as const)
      for (const k of manifest.protocol.cutoffs) {
        const group = rows.filter(
            (r) => r.split === split && r.strategy === strategy,
          ),
          positive = group.filter((r) => r.hasAnnotatedEvidence);
        const average = (
          items: typeof group,
          key: 'ndcg' | 'precision' | 'recall',
        ) =>
          items.length
            ? items.reduce(
                (sum, r) => sum + r.metrics.find((m) => m.k === k)![key],
                0,
              ) / items.length
            : null;
        aggregates.push({
          split,
          strategy,
          k,
          scheduled: manifest.protocol.originsPerSplit,
          recorded: group.length,
          withAnnotatedEvidence: positive.length,
          withoutAnnotatedEvidence: group.length - positive.length,
          allQueries: {
            ndcg: average(group, 'ndcg'),
            precision: average(group, 'precision'),
            recall: average(group, 'recall'),
          },
          annotatedPositiveOnly: {
            ndcg: average(positive, 'ndcg'),
            precision: average(positive, 'precision'),
            recall: average(positive, 'recall'),
          },
        });
      }
  const report = {
    schemaVersion: 1,
    benchmark: manifest.id,
    provenance: 'public-dataset',
    task: 'biomedical support-or-refute evidence retrieval',
    sourceCommit: execFileSync('git', ['rev-parse', 'HEAD'], {
      cwd: root,
      encoding: 'utf8',
    }).trim(),
    frozenCommit: args[2],
    dirty:
      execFileSync('git', ['status', '--porcelain'], {
        cwd: root,
        encoding: 'utf8',
      }).trim().length > 0,
    node: process.version,
    lockfileSha256: hash(
      await readFile(resolve(root, 'pnpm-lock.yaml'), 'utf8'),
    ),
    manifestSha256: hash(
      await readFile(
        resolve(root, 'evals/benchmarks/scifact/manifest.json'),
        'utf8',
      ),
    ),
    selection,
    indexMs,
    corpus: {
      original: index.originalCount,
      duplicates: index.duplicateCount,
      unknownDates: index.unknownDates,
    },
    networkRequests: 0,
    modelAttempts: 0,
    modelTokens: 0,
    modelCostUsd: 0,
    rows,
    aggregates,
    limitations: [
      'Sparse evidence judgments; unjudged is not known irrelevant',
      'Eight origin proxies per split; no verified person/project or chronology guarantee',
      'Distinct task from ScholarCatalyst; do not pool scores',
      'No final test or pretrained model evaluation',
    ],
  };
  await writeFile(
    resolve(outputDirectory, 'results.json'),
    JSON.stringify(report, null, 2) + '\n',
  );
  process.stdout.write(
    JSON.stringify({
      report: '.tools/scifact/results.json',
      ...selection,
      aggregates,
    }) + '\n',
  );
}
