import { mkdtemp, rm, writeFile, readFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { expect, it } from 'vitest';
import {
  claimSchema,
  readSciFact,
  joinOrigins,
  isolateCases,
  selectSciFact,
  membershipDigest,
  normalizeClaim,
  hash,
  loadSciFactManifest,
  buildSciFactIndex,
  type SciFactCase,
} from '../../evals/benchmarks/scifact/benchmark.js';
import {
  bm25Ranking,
  keywordRanking,
  rankingMetrics,
} from '../../evals/benchmarks/paper-relevance/benchmark.js';
const record = (
  id: number,
  split: SciFactCase['split'],
  origin: string[],
  targets: number[],
  text = `Synthetic claim ${id}`,
): SciFactCase => ({
  split,
  origins: origin,
  claim: { id, claim: text, cited_doc_ids: targets, evidence: {} },
});
async function* rows(values: readonly unknown[]) {
  yield* values;
}
const protocol = {
  selectionSalt: 'synthetic-test@1',
  originsPerSplit: 1,
  cutoffs: [5, 10],
  bm25: { k1: 1.2, b: 0.75 },
};

it('pins approved original source bytes, split guard and annotation licenses without upstream text in CI', async () => {
  const manifest = await loadSciFactManifest();
  const audit = await readFile(
    'evals/benchmarks/paper-relevance/scifact-source-audit.json',
    'utf8',
  );
  expect(hash(audit)).toBe(manifest.sourceAuditSha256);
  expect(manifest.protocol.originsPerSplit).toBe(8);
  expect(manifest.protocol.bm25).toEqual({ k1: 1.2, b: 0.75 });
  const raw = JSON.parse(
    await readFile('evals/benchmarks/scifact/manifest.json', 'utf8'),
  ) as {
    members: { path: string; sha256: string }[];
    license: { claimsAndEvidence: string; corpusDatabase: string };
    selection: { retained: unknown; selected: unknown };
  };
  expect(raw.members.map((f) => f.path)).toEqual([
    'data/claims_train.jsonl',
    'data/claims_dev.jsonl',
    'data/corpus.jsonl',
  ]);
  expect(raw.license).toMatchObject({
    claimsAndEvidence: 'CC-BY-4.0',
    corpusDatabase: 'ODC-By-1.0',
  });
  expect(raw.selection.retained).toEqual({ development: 356, validation: 76 });
  expect(raw.selection.selected).toEqual({ development: 8, validation: 8 });
});

it('quarantines transitive cross-split origin/target/claim components before dropping unknown origins', () => {
  const cases = [
    record(1, 'development', ['100'], [1]),
    record(2, 'development', [], [1, 2]),
    record(3, 'validation', ['200'], [2]),
    record(4, 'development', ['300'], [3]),
    record(5, 'validation', ['400'], [4]),
  ];
  const guard = isolateCases(cases);
  expect(guard.retained.map((c) => c.claim.id)).toEqual([4, 5]);
  expect(guard.excluded.crossSplit).toBe(3);
  expect(guard.crossSplitComponents).toBe(1);
});

it('groups exact normalized variants, origins and ambiguous mappings conservatively', () => {
  expect(normalizeClaim('Ａ  claim\n text')).toBe('A claim text');
  const cases = [
    record(1, 'development', ['100'], [1], 'Ａ claim text'),
    record(2, 'validation', ['200'], [2], 'A  claim text'),
    record(3, 'development', ['300', '400'], [3]),
    record(4, 'validation', ['400'], [4]),
    record(5, 'development', [], [5]),
  ];
  const result = isolateCases(cases);
  expect(result.retained).toEqual([]);
  expect(result.excluded).toEqual({
    crossSplit: 4,
    unknownOrAmbiguousOrigin: 1,
  });
});

it('joins only exact known claim texts to true citation origins and preserves ambiguous/unknown origin status', async () => {
  const joined = await joinOrigins(
    ['Known claim', 'Ambiguous'],
    rows([
      {
        s2orc_id: 101,
        claims: [
          { text: 'Known  claim', subject: 'ignored', is_negation: true },
          { text: 'Unmatched', evidence: 'unused' },
        ],
      },
      { s2orc_id: 102, claims: [{ text: 'Ambiguous' }] },
      { s2orc_id: 103, claims: [{ text: 'Ambiguous' }] },
    ]),
  );
  expect([...joined.get('Known claim')!]).toEqual(['101']);
  expect(joined.get('Unmatched')).toBeUndefined();
  expect(joined.get('known claim')).toBeUndefined();
  expect(joined.get('Ambiguous')!.size).toBe(2);
});

it('selects deterministic origin groups and one claim per origin independently of evidence labels', () => {
  const retained = isolateCases([
    record(1, 'development', ['100'], [1]),
    record(2, 'development', ['100'], [1]),
    record(3, 'development', ['200'], [2]),
    record(4, 'validation', ['300'], [3]),
    record(5, 'validation', ['400'], [4]),
  ]).retained;
  const selected = selectSciFact(retained, protocol);
  const reordered = selectSciFact(
    [...retained]
      .reverse()
      .map((c) => ({
        ...c,
        claim: {
          ...c.claim,
          evidence: { '999': [{ sentences: [0], label: 'SUPPORT' as const }] },
        },
      })),
    protocol,
  );
  expect(membershipDigest(selected)).toBe(membershipDigest(reordered));
  expect(new Set(selected.map((c) => c.origin)).size).toBe(2);
  expect(() => selectSciFact([], protocol)).toThrow(
    'INSUFFICIENT_SCIFACT_ORIGINS',
  );
});

it('validates real source joins and sentence indices with clearly synthetic minimal files', async () => {
  const path = await mkdtemp(join(tmpdir(), 'rai-scifact-'));
  const write = async (name: string, values: unknown[]) =>
    writeFile(
      join(path, name),
      values.map((v) => JSON.stringify(v)).join('\n') + '\n',
    );
  const claim = {
    id: 0,
    claim: 'Synthetic claim',
    cited_doc_ids: [1],
    evidence: { '1': [{ sentences: [0], label: 'CONTRADICT' }] },
  };
  try {
    await write('corpus.jsonl', [
      {
        doc_id: 1,
        title: 'Synthetic title',
        abstract: ['Synthetic evidence'],
        structured: false,
      },
    ]);
    await write('claims_train.jsonl', [claim]);
    await write('claims_dev.jsonl', []);
    await write('citances.jsonl', [
      { s2orc_id: 500, claims: [{ text: 'Synthetic claim' }] },
    ]);
    expect((await readSciFact(path)).cases[0]!.origins).toEqual(['500']);
    await write('claims_train.jsonl', [{ ...claim, cited_doc_ids: [2] }]);
    await expect(readSciFact(path)).rejects.toThrow(
      'MISSING_SCIFACT_DOCUMENT_JOIN',
    );
    await write('claims_train.jsonl', [
      { ...claim, evidence: { '1': [{ sentences: [1], label: 'SUPPORT' }] } },
    ]);
    await expect(readSciFact(path)).rejects.toThrow(
      'INVALID_SCIFACT_SENTENCE_JOIN',
    );
  } finally {
    await rm(path, { recursive: true, force: true });
  }
});

it('compares shared keyword/BM25 kernels without giving either ranker judgments or fabricated dates', async () => {
  const c = {
    ...record(0, 'development', ['100'], [1]),
    origin: '100',
    claim: claimSchema.parse({
      id: 0,
      claim: 'Synthetic cell uncertainty',
      cited_doc_ids: [1],
      evidence: { '1': [{ sentences: [0], label: 'SUPPORT' }] },
    }),
  };
  const { index } = await buildSciFactIndex(
    [
      {
        doc_id: 1,
        title: 'Synthetic cell uncertainty',
        abstract: ['Controlled biomedical example'],
        structured: false,
      },
      {
        doc_id: 2,
        title: 'Synthetic classical literature',
        abstract: ['Poetry analysis'],
        structured: false,
      },
    ],
    [c],
  );
  expect(index.unknownDates).toBe(2);
  const input = {
    documents: index.documents,
    terms: ['cell', 'uncertainty'],
    queryIndex: 0,
    k: 5,
  };
  for (const ranking of [keywordRanking(input), bm25Ranking(input)]) {
    expect(ranking[0]!.id).toBe('1');
    const metrics = rankingMetrics(
      ranking,
      { positive: new Set(['1']), negative: new Set() },
      new Set(['1', '2']),
      5,
    );
    expect(metrics).toMatchObject({
      ndcg: 1,
      precision: 0.2,
      recall: 1,
      precisionDenominator: 5,
      recallDenominator: 1,
    });
    const missing = rankingMetrics(
      ranking,
      { positive: new Set(), negative: new Set() },
      new Set(['1', '2']),
      5,
    );
    expect(missing).toMatchObject({
      ndcg: 0,
      precision: 0,
      recall: 0,
      recallDenominator: 0,
      unjudgedRetrieved: ranking.length,
    });
  }
});
