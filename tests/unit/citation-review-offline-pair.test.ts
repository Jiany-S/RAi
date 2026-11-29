import { createHash } from 'node:crypto';
import { readFile, readdir, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { beforeAll, describe, expect, it, vi } from 'vitest';
import { z } from 'zod';
import { runCitationReviewApi } from '../../evals/runners/citation-review-api.js';
import { runOfflineCitationPair } from '../../evals/runners/citation-review-offline-pair.js';
import { scoreCitationReviewRuns } from '../../evals/runners/citation-review-score-runs.js';

const repo = fileURLToPath(new URL('../../', import.meta.url));
const within = (path: string) => join(repo, path);
const read = (path: string) => readFile(within(path));
const write = (path: string, content: Uint8Array | string) =>
  writeFile(within(path), content);
const digest = (bytes: Uint8Array | string) =>
  createHash('sha256').update(bytes).digest('hex');
const json = async (path: string): Promise<unknown> =>
  JSON.parse((await read(path)).toString('utf8'));
const object = z.record(z.string(), z.unknown());
const arm = z.object({ path: z.string(), sha256: z.string() });
const specShape = z
  .object({
    runs: z.array(object),
    matchedPair: z.object({
      generic: arm,
      rai: arm,
      splitManifestSha256: z.string(),
    }),
    splitManifest: z.string(),
  })
  .passthrough();
const rated = (numerator: number, denominator: number) => ({
  numerator,
  denominator,
  value: denominator === 0 ? null : numerator / denominator,
});
let completed: Awaited<ReturnType<typeof runOfflineCitationPair>>;
beforeAll(async () => {
  completed = await runOfflineCitationPair();
}, 60_000);

async function alteredSpec(
  name: string,
  modify: (value: z.infer<typeof specShape>) => void,
) {
  const spec = specShape.parse(await json(completed.specPath));
  modify(spec);
  const scoreOutput = completed.output + '/' + name + '-score.json';
  const specPath = completed.output + '/' + name + '-spec.json';
  await write(specPath, JSON.stringify({ ...spec, output: scoreOutput }));
  return { run: () => scoreCitationReviewRuns(within(specPath)), scoreOutput };
}

describe('offline matched citation-review pair', () => {
  it('runs both lanes through the production controller and scores a Fairmeta preview', async () => {
    const { score, syntheticCalls, runs } = completed;
    expect(syntheticCalls).toEqual({ generic: 6, rai: 6 });
    const comparison = score.comparison;
    expect(comparison?.version).toBe('citation-review-offline-pair@1');
    expect(comparison?.instructionByCondition.generic?.systemSha256).not.toBe(
      comparison?.instructionByCondition.rai?.systemSha256,
    );
    for (const lane of ['generic', 'rai'] as const) {
      expect(score.conditions[lane].paragraphCoverage).toEqual(rated(2, 2));
      expect(score.conditions[lane].gap.recall.endToEnd.kindCorrect).toEqual(
        rated(1, 1),
      );
      expect(score.conditions[lane].gap.falseAlarms).toEqual(rated(0, 1));
      expect(score.conditions[lane].supportedSuggestions.exactRecovery).toEqual(
        rated(1, 1),
      );
      expect(score.conditions[lane].usage.usd).toEqual({
        knownTotal: 0,
        knownRuns: 1,
        unknownRuns: 0,
      });
      const item = runs.find(({ condition }) => condition === lane)!;
      const privateReport = (await read(item.privateArtifact)).toString('utf8');
      expect(privateReport).toContain('fairmeta-plainnat-2608.19857v2-1');
      expect(privateReport).toContain('\\\\citep{');
    }
  });

  it('does not permit a paired manifest to use the CLI default transport', async () => {
    const manifest = specShape.parse(await json(completed.specPath)).matchedPair
      .generic;
    const fetch = vi.fn<typeof globalThis.fetch>();
    vi.stubGlobal('fetch', fetch);
    try {
      await expect(
        runCitationReviewApi({
          manifestPath: within(manifest.path),
          apiKey: 'SYNTHETIC-PROOF-NOT-A-KEY',
        }),
      ).rejects.toThrow(/^API_OFFLINE_PAIR_REQUIRES_INJECTED_TRANSPORT$/u);
      expect(fetch).not.toHaveBeenCalled();
    } finally {
      vi.unstubAllGlobals();
    }
  });

  it('keeps partial coverage and unavailable usage in the paired denominators', async () => {
    const partial = await runOfflineCitationPair({ raiOutcome: 'partial' });
    expect(partial.score.conditions.rai.paragraphCoverage).toEqual(rated(0, 2));
    expect(partial.score.conditions.rai.gap.recall.endToEnd.detected).toEqual(
      rated(0, 1),
    );
    expect(partial.score.pairedRaiMinusGeneric.paperFamilies).toBe(1);

    const failed = await runOfflineCitationPair({
      raiOutcome: 'unknown-usage',
    });
    expect(failed.syntheticCalls.rai).toBe(1);
    expect(failed.score.conditions.rai.paragraphCoverage).toEqual(rated(0, 2));
    expect(failed.score.conditions.rai.gap.recall.endToEnd.kindCorrect).toEqual(
      rated(0, 1),
    );
    expect(failed.score.conditions.rai.failures.failedRuns).toEqual(
      rated(1, 1),
    );
    expect(failed.score.conditions.rai.usage.usd).toEqual({
      knownTotal: null,
      knownRuns: 0,
      unknownRuns: 1,
    });
    expect(failed.score.pairedRaiMinusGeneric.paperFamilies).toBe(1);
  }, 60_000);

  it.each([
    [
      'provider',
      { model: { id: 'fixture/citation-review', provider: 'Other/offline' } },
    ],
    [
      'price',
      {
        pricing: {
          input: {
            usdPerMillionTokens: 2,
            verifiedAt: '2026-11-28',
            priceSource: 'https://example.invalid/synthetic-rates',
          },
          output: {
            usdPerMillionTokens: 5,
            verifiedAt: '2026-11-28',
            priceSource: 'https://example.invalid/synthetic-rates',
          },
        },
      },
    ],
    ['limit', { limits: { maxModelSteps: 149 } }],
    ['budget', { perCaseUsdCeiling: 1 }],
  ])(
    'rejects frozen lane %s drift even if the changed manifest is hashed',
    async (name, patch) => {
      const original = specShape.parse(await json(completed.specPath))
        .matchedPair.rai;
      const changedPath = completed.output + '/' + name + '-manifest.json';
      const changed = JSON.stringify({
        ...object.parse(await json(original.path)),
        ...patch,
      });
      await write(changedPath, changed);
      const test = await alteredSpec(name, (spec) => {
        spec.matchedPair.rai = { path: changedPath, sha256: digest(changed) };
      });
      await expect(test.run()).rejects.toThrow(
        /^SCORE_RUNS_PAIR_SETTINGS_MISMATCH$/u,
      );
      await expect(read(test.scoreOutput)).rejects.toMatchObject({
        code: 'ENOENT',
      });
    },
  );

  it('rejects a stale manifest pin and a one-sided planned case', async () => {
    const stale = await alteredSpec('stale-manifest', (spec) => {
      spec.matchedPair.rai.sha256 = '0'.repeat(64);
    });
    await expect(stale.run()).rejects.toThrow(
      /^SCORE_RUNS_PAIR_MANIFEST_HASH_MISMATCH$/u,
    );
    const missing = await alteredSpec('missing-lane', (spec) => {
      spec.runs = spec.runs.slice(0, 1);
    });
    await expect(missing.run()).rejects.toThrow(
      /^SCORE_RUNS_PAIR_CASE_MISMATCH$/u,
    );
  });

  it.each([
    [
      'effective settings',
      'metadata',
      'maxBodyBytes',
      4000,
      'SCORE_RUNS_PAIR_ARTIFACT_SETTINGS_MISMATCH',
    ],
    [
      'tool catalog',
      'offlinePair',
      'catalogSha256',
      '0'.repeat(64),
      'SCORE_RUNS_PAIR_PROVENANCE_MISMATCH',
    ],
    [
      'implementation',
      'offlinePair',
      'implementationSha256',
      '0'.repeat(64),
      'SCORE_RUNS_PAIR_PROVENANCE_MISMATCH',
    ],
  ])(
    'rejects %s drift in the emitted arm artifact',
    async (_name, target, field, value, failure) => {
      const rai = completed.runs.find(({ condition }) => condition === 'rai')!;
      const shared = object.parse(await json(rai.sharedArtifact));
      const metadata = object.parse(shared.metadata);
      const comparison = object.parse(metadata.offlinePair);
      (target === 'metadata' ? metadata : comparison)[field] = value;
      const changedPath = completed.output + '/' + field + '-shared.json';
      await write(
        changedPath,
        JSON.stringify({
          ...shared,
          metadata: { ...metadata, offlinePair: comparison },
        }),
      );
      const failed = await alteredSpec(field, (spec) => {
        spec.runs = spec.runs.map((run) =>
          run.condition === 'rai'
            ? { ...run, sharedArtifact: changedPath }
            : run,
        );
      });
      await expect(failed.run()).rejects.toThrow(failure);
    },
  );

  it.each(['current', 'historical'] as const)(
    'requires a frozen plan for %s marked artifacts',
    async (generation) => {
      const spec = object.parse(await json(completed.specPath));
      delete spec.matchedPair;
      if (generation === 'historical') {
        const runs = [];
        for (const item of completed.runs) {
          const shared = object.parse(await json(item.sharedArtifact));
          const metadata = object.parse(shared.metadata);
          metadata.comparison = metadata.offlinePair;
          delete metadata.offlinePair;
          const sharedArtifact =
            completed.output + '/' + item.condition + '-historical-shared.json';
          await write(sharedArtifact, JSON.stringify({ ...shared, metadata }));
          runs.push({ ...item, sharedArtifact });
        }
        spec.runs = runs;
      }
      const path = completed.output + '/no-plan-' + generation + '-spec.json';
      const output =
        completed.output + '/no-plan-' + generation + '-score.json';
      await write(path, JSON.stringify({ ...spec, output }));
      await expect(scoreCitationReviewRuns(within(path))).rejects.toThrow(
        /^SCORE_RUNS_PAIR_PLAN_REQUIRED$/u,
      );
      await expect(read(output)).rejects.toMatchObject({ code: 'ENOENT' });
    },
  );

  it('keeps the marker on a stop before tool provenance and fails strict scoring closed', async () => {
    const plan = specShape.parse(await json(completed.specPath));
    const initial = object.parse(await json(plan.matchedPair.generic.path));
    const outputDir = completed.output + '/no-catalog';
    const path = completed.output + '/no-catalog-manifest.json';
    const ledger = {
      ...object.parse(initial.ledger),
      path: within(completed.output + '/no-catalog-ledger.json'),
    };
    await write(
      path,
      JSON.stringify({
        ...initial,
        outputDir,
        ledger,
        limits: { ...object.parse(initial.limits), maxToolResultBytes: 1000 },
      }),
    );
    const transport = vi.fn<typeof globalThis.fetch>();
    await runCitationReviewApi({
      manifestPath: within(path),
      apiKey: 'SYNTHETIC-PROOF-NOT-A-KEY',
      transport,
      stdout: () => {},
    });
    expect(transport).not.toHaveBeenCalled();
    const [runId] = await readdir(within(outputDir + '/runs'));
    const [file] = await readdir(within(outputDir + '/runs/' + runId));
    const tail = '/' + runId + '/' + file;
    const sharedArtifact = outputDir + '/runs' + tail;
    const privateArtifact = outputDir + '/private' + tail;
    const shared = await json(sharedArtifact);
    expect(shared).toMatchObject({
      status: 'stopped',
      metadata: { offlinePair: { version: 'citation-review-offline-pair@1' } },
    });
    const meta = object.parse(object.parse(shared).metadata);
    expect(meta.offlinePair).not.toHaveProperty('catalogSha256');
    const rejected = await alteredSpec('unproven-artifact', (spec) => {
      spec.runs = spec.runs.map((run) =>
        run.condition === 'generic'
          ? { ...run, sharedArtifact, privateArtifact }
          : run,
      );
    });
    await expect(rejected.run()).rejects.toThrow(
      /^SCORE_RUNS_PAIR_PROVENANCE_MISSING$/u,
    );
  });

  it('rechecks source snapshot and split bytes independently of matching artifacts', async () => {
    const spec = specShape.parse(await json(completed.specPath));
    for (const [path, failure] of [
      [
        completed.output + '/source-snapshot.json',
        'SCORE_RUNS_PAIR_SOURCE_MISMATCH',
      ],
      [spec.splitManifest, 'SCORE_RUNS_PAIR_SPLIT_MISMATCH'],
    ] as const) {
      const bytes = await read(path);
      try {
        await write(path, Buffer.concat([bytes, Buffer.from('\n')]));
        await expect(
          scoreCitationReviewRuns(within(completed.specPath)),
        ).rejects.toThrow(failure);
      } finally {
        await write(path, bytes);
      }
    }
  });
});
