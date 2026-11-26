import { createHash } from 'node:crypto';
import { mkdtemp, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { budgetProfile } from '../../../evals/benchmarks/reference-check/run/budget.js';
import {
  verifyFreeze,
  writeFreeze,
} from '../../../evals/benchmarks/reference-check/run/freeze.js';
import {
  chooseOperatingThresholds,
  thresholdsSchema,
  writeThresholds,
} from '../../../evals/benchmarks/reference-check/run/thresholds.js';
import { pairedPower } from '../../../evals/benchmarks/reference-check/score/bootstrap.js';
import type { ScoredItem } from '../../../evals/benchmarks/reference-check/score/match.js';
import { formatReport } from '../../../evals/benchmarks/reference-check/score/report.js';
import {
  measureFalseAlarms,
  summarise,
} from '../../../evals/benchmarks/reference-check/score/summary.js';
import type {
  GoldManifest,
  SystemVerdicts,
} from '../../../evals/benchmarks/reference-check/schema.js';
import {
  parseMaskArgs,
  scoreReferenceCheck,
  scoreReferenceCheckMask,
} from '../../../evals/runners/reference-check.js';

const item = (kind: ScoredItem['kind'], probability: number): ScoredItem => ({
  kind,
  id: kind,
  probability,
  flagged: true,
  right: kind === 'E1',
  covered: true,
  calibration: probability,
  repair: null,
});
const paper = (good: number, bad: number) => [
  item('E1', good),
  item('control', bad),
];
const choose = (
  scored: ScoredItem[],
  split: 'development' | 'validation' | 'held-out' = 'validation',
) =>
  chooseOperatingThresholds(
    [{ name: 'fixture', scoreType: 'probability', items: scored }],
    { split, targetRecall: 0.7 },
  );

describe('EV-09 operating thresholds and freeze', () => {
  it('keeps the validation threshold in FA@op when a new threshold looks better', () => {
    const thresholds = choose(paper(0.55, 0.6));
    const cutoff = thresholds.systems[0];
    expect(cutoff).toMatchObject({ status: 'fixed', threshold: 0.55 });
    const report = measureFalseAlarms(
      [paper(0.9, 0.6)],
      'probability',
      cutoff,
      { resamples: 20 },
    );
    expect(report.operating).toMatchObject({
      falseAlarm: 1,
      recall: 1,
      interval: { low: 1, high: 1 },
    });
    expect(report.roc).toMatchObject({
      falseAlarm: 0,
      recall: 1,
      interval: { low: 0, high: 0 },
    });
    expect(() => choose(paper(0.9, 0.6), 'held-out')).toThrow(
      'THRESHOLD_SELECTION_HELD_OUT',
    );
  });

  it('refits the ROC on each sampled set of papers with deterministic draws', () => {
    const clusters = [paper(0.9, 0.6), paper(0.4, 0.3)];
    const point = choose(clusters.flat()).systems[0];
    const bootstrap = { resamples: 100, seed: 47 };
    const report = measureFalseAlarms(
      clusters,
      'probability',
      point,
      bootstrap,
    );
    expect(report.roc).toMatchObject({
      falseAlarm: 0.5,
      interval: { low: 0, high: 0.5, resamples: 100 },
    });
    expect(report.operating?.interval.high).toBe(1);
    expect(
      measureFalseAlarms(clusters, 'probability', point, bootstrap),
    ).toEqual(report);
  });

  it('uses one operating point for explicitly unscored and all-null ranked runs', () => {
    const chosen = chooseOperatingThresholds(
      [
        { name: 'constant', scoreType: 'none', items: paper(0.9, 0.9) },
        {
          name: 'all-null',
          scoreType: 'score',
          items: paper(0.9, 0.9).map((item) => ({
            ...item,
            probability: null,
          })),
        },
      ],
      { split: 'development' },
    );
    expect(thresholdsSchema.parse(chosen).systems).toMatchObject([
      { name: 'all-null', status: 'single', recall: 1 },
      { name: 'constant', status: 'single', recall: 1 },
    ]);
    expect(
      measureFalseAlarms([paper(0.9, 0.9)], 'none', chosen.systems[1], {
        resamples: 4,
      }).roc,
    ).toBeNull();
  });

  it('withholds ECE and Brier for none and score systems', () => {
    const where = { file: 'main.tex', line: 2, column: 1 };
    const gold: GoldManifest = {
      schemaVersion: 'reference-check-gold@1',
      paper: { id: '2608.31046', version: 2 },
      seed: 1,
      view: 'V2',
      items: [
        {
          id: 'error',
          citeKey: 'fake',
          kind: 'E1',
          location: where,
          original: null,
          injected: 'Synthetic',
          goldRepair: { action: 'remove' },
        },
        {
          id: 'control',
          citeKey: 'real',
          kind: 'control',
          location: where,
          original: null,
          injected: null,
          goldRepair: { action: 'none' },
        },
      ],
    };
    const run = (name: string): SystemVerdicts => ({
      schemaVersion: 'reference-check-verdicts@1',
      system: { name, version: '1' },
      paper: gold.paper,
      view: 'V2',
      run: 1,
      references: [
        {
          citeKey: 'fake',
          verdict: 'fabricated',
          probability: 0.9,
          proposedFix: null,
          evidence: [],
          indexRecords: [],
        },
        {
          citeKey: 'real',
          verdict: 'ok',
          probability: 0.1,
          proposedFix: null,
          evidence: [],
          indexRecords: [],
        },
      ],
      usage: {
        inputTokens: 0,
        cachedInputTokens: 0,
        outputTokens: 0,
        searches: 0,
        usd: 0,
        seconds: 1,
        fetchedUrls: [],
      },
    });
    const report = summarise({
      golds: [gold],
      view: 'V2',
      split: 'development',
      runs: ['plain', 'ranking', 'prob'].map(run),
      resamples: 10,
      scoreTypes: new Map([
        ['plain', 'none'],
        ['ranking', 'score'],
        ['prob', 'probability'],
      ]),
    });
    const calibration = formatReport(report)
      .split('### Coverage and calibration')[1]!
      .split('### ')[0]!;
    expect(calibration).toMatch(
      /\| plain .*not applicable \| not applicable \|/,
    );
    expect(calibration).toMatch(
      /\| ranking .*not applicable \| not applicable \|/,
    );
    expect(
      calibration.split('\n').find((line) => line.startsWith('| prob ')),
    ).not.toContain('not applicable');
    expect(
      report.systems.find(({ name }) => name === 'prob')?.metrics.calibration.n,
    ).toBe(2);
  });

  it('refuses a missing freeze before opening either held-out track', async () => {
    const nonexistent = join(tmpdir(), 'ev09-absent-gold-fixture');
    const options = {
      goldDir: nonexistent,
      runsDir: nonexistent,
      view: 'V2' as const,
      split: 'held-out' as const,
    };
    await expect(scoreReferenceCheck(options)).rejects.toThrow(
      'FREEZE_REQUIRED',
    );
    await expect(
      scoreReferenceCheckMask(
        parseMaskArgs([
          '--track',
          'mask',
          '--gold',
          nonexistent,
          '--runs',
          nonexistent,
          '--split',
          'held-out',
        ]),
      ),
    ).rejects.toThrow('FREEZE_REQUIRED');
  });

  it('checks hashes of declared input bytes and the freeze itself', async () => {
    const dir = await mkdtemp(join(tmpdir(), 'ev09-freeze-fixture-'));
    try {
      const path = join(dir, 'freeze.json');
      const registry = join(dir, 'systems.json');
      const thresholds = join(dir, 'thresholds.json');
      const prompt = join(dir, 'prompt.txt');
      const inputs = { registry, thresholds, prompts: { fixture: prompt } };
      const registered = [
        {
          name: 'fixture',
          version: '1',
          scoreType: 'probability',
          commit: 'a'.repeat(40),
          budgetProfile: 'evaluations/reference-check-budget@2',
          cacheMode: 'replay',
          outputs: ['verdicts'],
        },
      ];
      await writeFile(registry, JSON.stringify(registered));
      await writeThresholds(thresholds, choose(paper(0.9, 0.6)));
      await writeFile(prompt, 'Fixture prompt');
      const frozen = await writeFreeze(path, inputs);
      expect(frozen.budget).toBe(
        createHash('sha256')
          .update(JSON.stringify(budgetProfile))
          .digest('hex'),
      );
      expect((await verifyFreeze(path, inputs)).sha256).toBe(frozen.sha256);
      expect(frozen.systems[0]).toMatchObject({
        codeSha256: expect.stringMatching(/^[a-f0-9]{64}$/),
        promptSha256: expect.stringMatching(/^[a-f0-9]{64}$/),
      });
      await writeFile(prompt, 'Changed prompt');
      await expect(verifyFreeze(path, inputs)).rejects.toThrow(
        'FREEZE_MISMATCH',
      );
      await writeFile(prompt, 'Fixture prompt');
      await writeFile(
        registry,
        JSON.stringify([{ ...registered[0], commit: 'b'.repeat(40) }]),
      );
      await expect(verifyFreeze(path, inputs)).rejects.toThrow(
        'FREEZE_MISMATCH',
      );
      await writeFile(registry, JSON.stringify(registered));
      await writeFile(
        path,
        JSON.stringify({ ...frozen, budget: 'c'.repeat(64) }),
      );
      await expect(verifyFreeze(path, inputs)).rejects.toThrow(
        'FREEZE_MISMATCH',
      );
    } finally {
      await rm(dir, { recursive: true, force: true });
    }
  });

  it('matches a hand-computed paired cluster power example', () => {
    // Total sum of squares = 1, residual variance = 0, ICC = 1, design effect = 2.
    const power = pairedPower([
      [1, 1],
      [0, 0],
    ]);
    expect(power).toMatchObject({
      papers: 2,
      items: 4,
      meanClusterSize: 2,
      icc: 1,
      designEffect: 2,
    });
    expect(power.detectableDifference).toBeCloseTo(
      (1.959963984540054 + 0.8416212335729143) / Math.sqrt(6),
    );
  });
});
