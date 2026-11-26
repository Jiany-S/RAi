import { mkdir, mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterAll, describe, expect, it } from 'vitest';
import {
  RANDOM_FLAG_RATE,
  readGold,
  sanityVerdicts,
  writeSanityRuns,
} from '../../../evals/baselines/reference-check/sanity.js';
import {
  RUN_LOG_VERSION,
  writeRunLog,
  type RunLog,
} from '../../../evals/benchmarks/reference-check/run/log.js';
import {
  goldManifestSchema,
  systemVerdictsSchema,
  type GoldManifest,
  type SystemVerdicts,
  type Verdict,
} from '../../../evals/benchmarks/reference-check/schema.js';
import {
  pairedBootstrap,
  seededRandom,
  type PairedPaper,
} from '../../../evals/benchmarks/reference-check/score/bootstrap.js';
import { matchRun } from '../../../evals/benchmarks/reference-check/score/match.js';
import {
  agreement,
  costSummary,
  falseAlarmAtRecall,
  leaks,
  recallGroups,
  repairGroups,
  runMetrics,
  type Decisions,
} from '../../../evals/benchmarks/reference-check/score/metrics.js';
import {
  authorsEqual,
  fieldEqual,
  normaliseField,
  repairIsCorrect,
} from '../../../evals/benchmarks/reference-check/score/repair.js';
import { formatReport } from '../../../evals/benchmarks/reference-check/score/report.js';
import { summarise } from '../../../evals/benchmarks/reference-check/score/summary.js';
import { scoreReferenceCheck } from '../../../evals/runners/reference-check.js';

// A small hand-made V2 manifest with every kind.
const at = (file: string, line: number, column = 1) => ({ file, line, column });
const control = (
  id: string,
  kind: 'control' | 'hard-control',
  line: number,
) => ({
  id,
  kind,
  location: at('refs.bib', line),
  citeKey: `k-${id}`,
  original: null,
  injected: null,
  goldRepair: { action: 'none' },
});
const gold: GoldManifest = goldManifestSchema.parse({
  schemaVersion: 'reference-check-gold@1',
  paper: { id: '2608.01692', version: 2 },
  seed: 3,
  view: 'V2',
  items: [
    {
      id: 'e1',
      kind: 'E1',
      location: at('main.tex', 5, 12),
      citeKey: 'k-e1',
      original: null,
      injected: '@article{k-e1, title = {Fake}}',
      goldRepair: { action: 'remove' },
    },
    {
      id: 'e2a',
      kind: 'E2-authors',
      location: at('refs.bib', 10),
      citeKey: 'k-e2a',
      original: "Garc{\\'i}a, Ana and Smith, Bob",
      injected: 'Smith, Bob and Garcia, Ana',
      goldRepair: {
        action: 'restore-fields',
        fields: { author: "Garc{\\'i}a, Ana and Smith, Bob" },
      },
    },
    {
      id: 'e2y',
      kind: 'E2-year',
      location: at('refs.bib', 20),
      citeKey: 'k-e2y',
      original: '2020',
      injected: '2017',
      goldRepair: { action: 'restore-fields', fields: { year: '2020' } },
    },
    {
      id: 'e3',
      kind: 'E3',
      location: at('main.tex', 10, 15),
      citeKey: 'k-e3',
      original: 'k-right',
      injected: 'k-e3',
      goldRepair: { action: 'replace-key', key: 'k-right' },
    },
    {
      id: 'e4',
      kind: 'E4',
      location: at('main.tex', 12, 3),
      citeKey: 'k-e4',
      original: null,
      injected: '@article{k-e4, title = {Off topic}}',
      goldRepair: { action: 'remove' },
    },
    control('c1', 'control', 30),
    control('c2', 'control', 40),
    control('c3', 'control', 50),
    control('h1', 'hard-control', 60),
    {
      id: 't1',
      kind: 'repair-target',
      location: at('refs.bib', 70),
      citeKey: 'k-t1',
      original: '{"title":"Deep Nets"}',
      injected: '{"title":"Deep Netz"}',
      goldRepair: {
        action: 'restore-fields',
        fields: { title: '{{Deep Nets}}' },
      },
    },
    {
      id: 't2',
      kind: 'repair-target',
      location: at('refs.bib', 80),
      citeKey: 'k-t2',
      original: '{"year":"2019","title":null}',
      injected: '{"year":"2018","title":"Extra"}',
      goldRepair: {
        action: 'restore-fields',
        fields: { year: '2019', title: null },
      },
    },
  ],
});
const keys = [...new Set(gold.items.map((item) => item.citeKey))];

type Fix = Verdict['proposedFix'];
const v = (
  citeKey: string,
  verdict: Verdict['verdict'],
  probability: number | null = 1,
  proposedFix: Fix = null,
  location?: { file: string; line: number; column: number },
): Verdict => ({
  citeKey,
  ...(location ? { location } : {}),
  verdict,
  probability,
  proposedFix,
  evidence: [],
  indexRecords: [],
});
const usage = (
  over: Partial<SystemVerdicts['usage']> = {},
): SystemVerdicts['usage'] => ({
  inputTokens: 0,
  cachedInputTokens: 0,
  outputTokens: 0,
  searches: 0,
  usd: 0,
  seconds: 0,
  fetchedUrls: [],
  ...over,
});
const verdicts = (
  references: Verdict[],
  { name = 'test-system', run = 1, use = usage(), paper = gold.paper } = {},
): SystemVerdicts =>
  systemVerdictsSchema.parse({
    schemaVersion: 'reference-check-verdicts@1',
    system: { name, version: '1' },
    paper,
    view: 'V2',
    run,
    references,
    usage: use,
  });
const score = (references: Verdict[], target = 0.5) =>
  runMetrics(matchRun(gold, verdicts(references)).items, target);
const allOk = () => keys.map((key) => v(key, 'ok', 0));
// E2 sub-types the manifest does not use have no denominator: n/a (null).
const absent = ['E2-title', 'E2-venue', 'E2-id'] as const;
const present = recallGroups.filter(
  (group) => !(absent as readonly string[]).includes(group),
);
const presentRepair = repairGroups.filter(
  (group) => !(absent as readonly string[]).includes(group),
);

describe('hand-made gold manifest', () => {
  it('passes the gold schema with every kind', () => {
    expect(new Set(gold.items.map((item) => item.kind)).size).toBe(8);
    expect(gold.items.filter((item) => item.kind === 'control')).toHaveLength(
      3,
    );
  });
});

describe('perfect, always-ok and always-flag systems', () => {
  it('scores a perfect system at the ceiling', () => {
    const m = runMetrics(
      matchRun(gold, sanityVerdicts('oracle', gold)).items,
      0.5,
    );
    for (const group of present) {
      expect(m.recall[group].right).toBe(1);
      expect(m.recall[group].any).toBe(1);
    }
    for (const group of absent)
      expect(m.recall[group]).toEqual({ right: null, any: null });
    expect(m.falseAlarm).toEqual({
      control: 0,
      hardControl: 0,
      allControls: 0,
    });
    for (const group of presentRepair) {
      expect(m.repair[group].all).toBe(1);
      expect(m.repair[group].flagged).toBe(1);
    }
    expect(m.coverage).toBe(1);
    expect(m.calibration).toEqual({ ece: 0, brier: 0, n: 9 });
    expect(m.fixedRecall).toMatchObject({ reachable: true, falseAlarm: 0 });
  });

  it('scores always-ok with zero recall and zero false alarms', () => {
    const m = runMetrics(
      matchRun(gold, sanityVerdicts('always-ok', gold)).items,
      0.5,
    );
    for (const group of present)
      expect(m.recall[group]).toEqual({ right: 0, any: 0 });
    expect(m.falseAlarm).toEqual({
      control: 0,
      hardControl: 0,
      allControls: 0,
    });
    expect(m.coverage).toBe(1);
    expect(m.repair.all.all).toBe(0);
    expect(m.repair.all.flagged).toBeNull();
    expect(m.fixedRecall.reachable).toBe(false);
  });

  it('scores always-flag: any-flag recall 1 except E3, false alarm 1', () => {
    const run = sanityVerdicts('always-flag', gold);
    expect(run.references.every((r) => r.verdict === 'wrong-metadata')).toBe(
      true,
    );
    const m = runMetrics(matchRun(gold, run).items, 0.5);
    for (const group of ['E1', 'E2-authors', 'E2-year', 'E2', 'E4'] as const)
      expect(m.recall[group].any).toBe(1);
    expect(m.recall.E3.any).toBe(0);
    expect(m.recall.all.any).toBe(4 / 5);
    expect(m.recall.E2.right).toBe(1);
    expect(m.recall.E1.right).toBe(0);
    expect(m.falseAlarm).toEqual({
      control: 1,
      hardControl: 1,
      allControls: 1,
    });
    expect(m.coverage).toBe(1);
  });

  it('writes a random system that flags about 15% of keys, reproducibly', () => {
    expect(sanityVerdicts('random', gold, 2)).toEqual(
      sanityVerdicts('random', gold, 2),
    );
    let flagged = 0,
      total = 0;
    for (let run = 1; run <= 100; run++)
      for (const r of sanityVerdicts('random', gold, run).references) {
        total++;
        if (r.verdict !== 'ok') flagged++;
      }
    expect(flagged / total).toBeGreaterThan(RANDOM_FLAG_RATE - 0.04);
    expect(flagged / total).toBeLessThan(RANDOM_FLAG_RATE + 0.04);
  });
});

describe('matching', () => {
  it('prefers the entry-level verdict, else the most probable one', () => {
    const elsewhere = at('main.tex', 99, 1);
    const withEntry = score([
      ...allOk().filter((r) => r.citeKey !== 'k-e1'),
      v('k-e1', 'fabricated', 0.9, null, elsewhere),
      v('k-e1', 'ok', 0.1),
    ]);
    expect(withEntry.recall.E1.right).toBe(0);
    const located = score([
      ...allOk().filter((r) => r.citeKey !== 'k-e1'),
      v('k-e1', 'ok', 0.2, null, at('main.tex', 98, 1)),
      v('k-e1', 'fabricated', 0.7, null, elsewhere),
    ]);
    expect(located.recall.E1.right).toBe(1);
  });

  it('counts verdicts for keys outside the gold manifest', () => {
    expect(
      matchRun(gold, verdicts([...allOk(), v('k-extra', 'fabricated')]))
        .unmatchedVerdicts,
    ).toBe(1);
  });

  it('does not count an entry-level verdict for E3', () => {
    const m = score([
      ...allOk().filter((r) => r.citeKey !== 'k-e3'),
      v('k-e3', 'fabricated', 1),
    ]);
    expect(m.recall.E3).toEqual({ right: 0, any: 0 });
    expect(m.coverage).toBe(1);
  });

  it('does not count a misplaced verdict at the wrong location', () => {
    const wrongLine = score([
      ...allOk(),
      v('k-e3', 'misplaced', 1, null, at('main.tex', 11, 15)),
    ]);
    expect(wrongLine.recall.E3.right).toBe(0);
    const wrongFile = score([
      ...allOk(),
      v('k-e3', 'misplaced', 1, null, at('intro.tex', 10, 15)),
    ]);
    expect(wrongFile.recall.E3.right).toBe(0);
  });

  it('requires the exact gold position when no citations are supplied', () => {
    const exact = score([
      ...allOk(),
      v('k-e3', 'misplaced', 1, null, at('main.tex', 10, 15)),
    ]);
    expect(exact.recall.E3.right).toBe(1);
    const sameLine = score([
      ...allOk(),
      v('k-e3', 'misplaced', 1, null, at('main.tex', 10, 8)),
    ]);
    expect(sameLine.recall.E3.right).toBe(0);
  });

  it('treats unresolved and skipped as unflagged and uncovered', () => {
    const m = score(
      keys.map((key) =>
        v(key, key === 'k-c1' ? 'skipped' : 'unresolved', null),
      ),
    );
    expect(m.recall.all.any).toBe(0);
    expect(m.falseAlarm.control).toBe(0);
    expect(m.coverage).toBe(0);
    expect(m.calibration.n).toBe(0);
  });
});

describe('false alarm at fixed recall', () => {
  const sweep = [
    v('k-e1', 'fabricated', 0.9),
    v('k-e2a', 'wrong-metadata', 0.8),
    v('k-e2y', 'wrong-metadata', 0.3),
    v('k-e3', 'misplaced', 0.6, null, at('main.tex', 10, 15)),
    v('k-e4', 'irrelevant', 0.2),
    v('k-c1', 'fabricated', 0.7),
    v('k-c2', 'wrong-metadata', 0.4),
    v('k-c3', 'ok', 0.1),
    v('k-h1', 'fabricated', 0.95),
    v('k-t1', 'ok', 0),
    v('k-t2', 'ok', 0),
  ];
  const items = matchRun(gold, verdicts(sweep)).items;

  it('picks the lowest false alarm whose recall reaches the target', () => {
    expect(falseAlarmAtRecall(items, 0.6)).toEqual({
      target: 0.6,
      reachable: true,
      threshold: 0.6,
      recall: 0.6,
      falseAlarm: 1 / 3,
    });
  });

  it('breaks a false-alarm tie towards higher recall', () => {
    expect(falseAlarmAtRecall(items, 0.8)).toEqual({
      target: 0.8,
      reachable: true,
      threshold: 0.2,
      recall: 1,
      falseAlarm: 2 / 3,
    });
  });

  it('reports not reachable', () => {
    const none = matchRun(gold, verdicts(allOk())).items;
    expect(falseAlarmAtRecall(none, 0.5)).toEqual({
      target: 0.5,
      reachable: false,
      threshold: null,
      recall: null,
      falseAlarm: null,
    });
  });

  it('flags a null probability at every threshold', () => {
    const nulls = matchRun(
      gold,
      verdicts([
        ...allOk().filter((r) => r.citeKey !== 'k-e1'),
        v('k-e1', 'fabricated', null),
      ]),
    ).items;
    expect(falseAlarmAtRecall(nulls, 0.2)).toEqual({
      target: 0.2,
      reachable: true,
      threshold: null,
      recall: 0.2,
      falseAlarm: 0,
    });
  });
});

describe('repair accuracy', () => {
  it('normalises accents, braces, whitespace and case', () => {
    expect(normaliseField("  {Garc{\\'i}a}  ")).toBe('garcia');
    expect(normaliseField("Garc\\'{i}a")).toBe('garcia');
    expect(normaliseField('García')).toBe('garcia');
    expect(normaliseField('{\\v{C}}ech and {\\"O}zil')).toBe('cech and ozil');
    expect(normaliseField("B{\\'\\i}rd \\c{c}a")).toBe('bird ca');
    expect(normaliseField('{{Deep   Nets}}')).toBe('deep nets');
    expect(normaliseField('{A} and {B}')).toBe('{a} and {b}');
    expect(fieldEqual('title', '{{Deep Nets}}', ' deep\n nets ')).toBe(true);
    expect(fieldEqual('title', 'Deep Nets', 'Deep Net')).toBe(false);
  });

  it('compares author lists name by name, in order', () => {
    expect(
      authorsEqual(
        "Garc{\\'i}a, Ana and Smith, Bob",
        'Garcia, Ana  and {Smith, Bob}',
      ),
    ).toBe(true);
    expect(
      authorsEqual(
        "Garc{\\'i}a, Ana and Smith, Bob",
        'Smith, Bob and Garcia, Ana',
      ),
    ).toBe(false);
    expect(authorsEqual('Garcia, Ana and Smith, Bob', 'Garcia, Ana')).toBe(
      false,
    );
  });

  it('needs the gold action and every gold field', () => {
    const fields = {
      action: 'restore-fields',
      fields: { year: '2019', title: null },
    } as const;
    expect(
      repairIsCorrect(fields, {
        action: 'restore-fields',
        fields: { year: ' 2019', title: null, author: 'X' },
      }),
    ).toBe(true);
    expect(
      repairIsCorrect(fields, {
        action: 'restore-fields',
        fields: { year: '2019' },
      }),
    ).toBe(false);
    expect(
      repairIsCorrect(fields, {
        action: 'restore-fields',
        fields: { year: '2019', title: 'Extra' },
      }),
    ).toBe(false);
    expect(repairIsCorrect(fields, null)).toBe(false);
    expect(
      repairIsCorrect(
        { action: 'replace-key', key: 'a' },
        { action: 'replace-key', key: 'a' },
      ),
    ).toBe(true);
    expect(
      repairIsCorrect(
        { action: 'replace-key', key: 'a' },
        { action: 'replace-key', key: 'b' },
      ),
    ).toBe(false);
    expect(repairIsCorrect({ action: 'remove' }, { action: 'remove' })).toBe(
      true,
    );
    expect(repairIsCorrect({ action: 'remove' }, { action: 'none' })).toBe(
      false,
    );
  });

  it('counts a missing fix as wrong and reports accuracy among flagged items', () => {
    const m = score([
      ...allOk().filter((r) => !['k-e1', 'k-e2a', 'k-e2y'].includes(r.citeKey)),
      v('k-e1', 'fabricated', 1, null),
      v('k-e2a', 'wrong-metadata', 1, {
        action: 'restore-fields',
        fields: { author: 'Garcia, Ana and Smith, Bob' },
      }),
      v('k-e2y', 'ok', 0),
    ]);
    expect(m.repair.E1).toEqual({ all: 0, flagged: 0 });
    expect(m.repair['E2-authors']).toEqual({ all: 1, flagged: 1 });
    expect(m.repair.E2).toEqual({ all: 0.5, flagged: 1 });
    expect(m.repair.all).toEqual({ all: 1 / 7, flagged: 1 / 2 });
  });
});

describe('cost, leaks and agreement', () => {
  it('counts a run over budget for its reported usage and counts each offending run once', () => {
    const runs = [
      verdicts([], { run: 1, use: usage({ seconds: 3600.01 }) }),
      verdicts([], { run: 2, use: usage({ usd: 0.01 }) }),
      verdicts([], { run: 3, use: usage({ inputTokens: 1 }) }),
      verdicts([], { run: 4, use: usage({ seconds: 3600 }) }),
    ];
    const runLogs: RunLog[] = runs.map(({ system, paper, run }) => ({
      schemaVersion: RUN_LOG_VERSION,
      budgetProfile: 'evaluations/reference-check-budget@2',
      system,
      paper,
      run,
      cacheMode: 'cold',
      snapshotHash: null,
      captureWindow: null,
      snapshotOutages: null,
      requests: {
        crossref: 0,
        openalex: 0,
        'semantic-scholar': 0,
        arxiv: 0,
        dblp: 0,
      },
      unreachable: run === 4 ? { budget: 1 } : {},
      blocked: 0,
      leakFlags: [],
      budgetExhausted: run === 4,
      overBudget: run === 1,
    }));
    const report = summarise({
      view: 'V2',
      split: null,
      golds: [gold],
      runs,
      runLogs,
    });
    expect(report.systems[0]?.failures).toMatchObject({
      overBudget: 3,
      budgetExhausted: 1,
      equalBudgetEligible: false,
    });
    expect(formatReport(report)).toContain('budget-exhausted runs');
  });

  it('keeps unknown cost unknown', () => {
    const known = costSummary([
      usage({ usd: 0.5, seconds: 10, inputTokens: 100 }),
      usage({ usd: 1.5, seconds: 30, inputTokens: 50 }),
    ]);
    expect(known).toMatchObject({
      usdMean: 1,
      usdMedian: 1,
      secondsMean: 20,
      secondsMedian: 20,
      inputTokens: 150,
    });
    const unknown = costSummary([
      usage({ usd: null, inputTokens: null }),
      usage({ usd: 2 }),
    ]);
    expect(unknown).toMatchObject({
      usdMean: null,
      usdMedian: null,
      inputTokens: null,
      outputTokens: 0,
      secondsMean: 0,
    });
    const report = summarise({
      view: 'V2',
      split: null,
      golds: [gold],
      runs: [
        verdicts(allOk(), { use: usage({ usd: null, outputTokens: null }) }),
      ],
    });
    const table = formatReport(report);
    expect(table).toContain(
      '| test-system | 1 | unknown | unknown | 0.0 | 0.0 | 0 | 0 | unknown |',
    );
  });

  it('detects the paper itself among fetched URLs', () => {
    const id = '2608.10602';
    for (const url of [
      'https://arxiv.org/abs/2608.10602',
      'https://arxiv.org/abs/2608.10602v2',
      'HTTPS://ARXIV.ORG/PDF/2608.10602V1',
      'http://export.arxiv.org/pdf/2608.10602.pdf',
      'arXiv:2608.10602v3',
      'see 2608.10602',
    ])
      expect(leaks(id, [url]), url).toBe(true);
    for (const url of [
      'https://arxiv.org/abs/2608.106021',
      'https://arxiv.org/abs/2608.10603',
      'https://example.org/2608.10602.html',
      'https://example.org/12608.10602',
      'https://api.crossref.org/works?query=deep',
    ])
      expect(leaks(id, [url]), url).toBe(false);
    expect(leaks(id, [])).toBe(false);
    expect(
      leaks('fixture-paper-a', [
        'https://arxiv.org/abs/fixture-paper-a',
        'fixture-paper-a',
      ]),
    ).toBe(false);
  });

  const decisions = (...flags: boolean[]): Decisions =>
    new Map(flags.map((flag, i) => [`i${i + 1}`, flag]));

  it('computes identical decisions and kappa for two runs', () => {
    const result = agreement(
      new Map([
        [
          'p',
          new Map([
            [1, decisions(true, true, false, false)],
            [2, decisions(true, false, false, false)],
          ]),
        ],
      ]),
    );
    expect(result.identical).toBe(0.75);
    expect(result.kappa).toBeCloseTo(0.5, 12);
    expect(result.papers).toBe(1);
  });

  it('computes identical decisions and mean pairwise kappa for three runs', () => {
    const result = agreement(
      new Map([
        [
          'p',
          new Map([
            [1, decisions(true, true, false, false)],
            [2, decisions(true, false, false, false)],
            [3, decisions(true, true, false, true)],
          ]),
        ],
      ]),
    );
    expect(result.identical).toBe(0.5);
    // Pairs: (1,2) 0.5, (1,3) 0.5, (2,3) 0.2.
    expect(result.kappa).toBeCloseTo(0.4, 12);
  });

  it('reports n/a with one run', () => {
    expect(
      agreement(new Map([['p', new Map([[1, decisions(true)]])]])),
    ).toEqual({
      identical: null,
      kappa: null,
      papers: 0,
    });
  });
});

describe('paired bootstrap', () => {
  const random = seededRandom(7);
  const papers: PairedPaper[] = Array.from({ length: 25 }, () => {
    const den = 5 + Math.floor(random() * 10);
    return {
      system: { num: Math.floor(random() * (den + 1)), den },
      reference: { num: Math.floor(random() * (den + 1)), den },
    };
  });

  it('is deterministic for a seed', () => {
    const a = pairedBootstrap(papers, { seed: 11, resamples: 2000 });
    expect(pairedBootstrap(papers, { seed: 11, resamples: 2000 })).toEqual(a);
    expect(pairedBootstrap(papers, { seed: 12, resamples: 2000 })).not.toEqual(
      a,
    );
  });

  it('contains the true difference on a synthetic case', () => {
    const interval = pairedBootstrap(papers);
    const sum = (side: 'system' | 'reference', key: 'num' | 'den') =>
      papers.reduce((total, paper) => total + paper[side][key], 0);
    const truth =
      sum('system', 'num') / sum('system', 'den') -
      sum('reference', 'num') / sum('reference', 'den');
    expect(interval.difference).toBeCloseTo(truth, 12);
    expect(interval.low!).toBeLessThan(truth);
    expect(interval.high!).toBeGreaterThan(truth);
    expect(interval.resamples).toBe(10_000);
  });

  it('gives [0, 0] for identical systems', () => {
    const same = papers.map((paper) => ({
      system: paper.system,
      reference: paper.system,
    }));
    expect(pairedBootstrap(same, { resamples: 500 })).toMatchObject({
      difference: 0,
      low: 0,
      high: 0,
    });
  });

  it('runs through the summary for each headline metric', () => {
    const report = summarise({
      view: 'V2',
      split: null,
      golds: [gold],
      runs: [sanityVerdicts('oracle', gold), sanityVerdicts('always-ok', gold)],
      reference: 'oracle',
      resamples: 200,
    });
    expect(report.targetRecall).toBe(1);
    expect(
      report.bootstrap!.rows.map((row) => [
        row.system,
        row.metric,
        row.interval.difference,
      ]),
    ).toEqual([
      ['always-ok', 'all-error recall', -1],
      ['always-ok', 'false-alarm rate', 0],
      ['always-ok', 'repair accuracy', -1],
    ]);
  });
});

describe('end to end on the fixture papers', () => {
  const dirs: string[] = [];
  afterAll(async () => {
    for (const dir of dirs) await rm(dir, { recursive: true, force: true });
  });

  it('reads run logs, reports unknown without a sidecar and scores over-budget or missing outputs', async () => {
    const root = await mkdtemp(join(tmpdir(), 'rc-score-runlog-'));
    dirs.push(root);
    const goldDir = join(root, 'gold');
    const runsDir = join(root, 'runs');
    const paper = { id: 'fixture-runlog', version: 1 };
    const manifest = goldManifestSchema.parse({
      ...gold,
      paper,
      items: gold.items.filter(
        ({ id }) => id === 'e1' || id === 'c1' || id === 'c2',
      ),
    });
    const goldPath = join(goldDir, paper.id, 'gold');
    await mkdir(goldPath, { recursive: true });
    await writeFile(join(goldPath, 'v2.json'), JSON.stringify(manifest));
    const output = verdicts(
      [v('k-e1', 'fabricated'), v('k-c1', 'unresolved'), v('k-c2', 'skipped')],
      { paper },
    );
    const dir = join(runsDir, output.system.name, paper.id, 'V2');
    await mkdir(dir, { recursive: true });
    const path = join(dir, 'run-1.json');
    await writeFile(path, JSON.stringify(output));
    const options = { goldDir, runsDir, view: 'V2' } as const;
    const absent = await scoreReferenceCheck(options);
    expect(absent.systems[0]).toMatchObject({
      cache: null,
      failures: {
        unresolved: 1,
        skipped: 1,
        requests: null,
        unreachable: null,
        blocked: null,
        budgetExhausted: null,
        overBudget: null,
        equalBudgetEligible: null,
      },
      leak: { rate: null, leaked: null },
    });
    const absentText = formatReport(absent);
    expect(absentText).toContain(
      'cache mode unknown, snapshot unknown, capture window unknown',
    );
    expect(absentText).toContain('| 1 | 1 | unknown | unknown |');
    expect(absentText).toContain('| unknown | unknown | unknown | unknown |');

    const log: RunLog = {
      schemaVersion: RUN_LOG_VERSION,
      system: output.system,
      paper,
      run: 1,
      cacheMode: 'replay',
      snapshotHash: 'a'.repeat(64),
      captureWindow: {
        earliest: '2026-11-26T10:00:00.000Z',
        latest: '2026-11-26T10:01:00.000Z',
      },
      snapshotOutages: { attempts: 5, outageAttempts: 3 },
      requests: {
        crossref: 2,
        openalex: 0,
        'semantic-scholar': 0,
        arxiv: 0,
        dblp: 0,
      },
      unreachable: { budget: 1, 'not-in-snapshot': 2 },
      blocked: 3,
      leakFlags: ['content-fingerprint'],
      budgetExhausted: true,
      overBudget: true,
    };
    await writeRunLog(path, log);
    const logged = await scoreReferenceCheck(options);
    expect(logged.issues).toEqual([]);
    expect(logged.systems[0]).toMatchObject({
      metrics: { coverage: 1 / 3, recall: { E1: { right: 1 } } },
      missingOutputs: 0,
      failures: {
        unreachable: {
          budget: 1,
          'not-in-snapshot': 2,
          blocked: 0,
          upstream: 0,
        },
        blocked: 3,
        budgetExhausted: 1,
        overBudget: 1,
        equalBudgetEligible: false,
      },
      leak: { rate: 1, leaked: 1, files: 1 },
    });
    const text = formatReport(logged);
    expect(text).toContain(
      'budget=1, not-in-snapshot=2, blocked=0, upstream=0',
    );
    expect(text).toContain(
      `cache mode replay, snapshot ${log.snapshotHash}, capture window 2026-11-26T10:00:00.000Z to 2026-11-26T10:01:00.000Z`,
    );
    expect(text).toContain('snapshot outage share 0.600 (3/5)');

    await rm(path);
    const missing = await scoreReferenceCheck(options);
    expect(missing.systems[0]).toMatchObject({
      metrics: { coverage: 0, recall: { E1: { right: 0 } } },
      missingOutputs: 1,
      failures: { blocked: 3, overBudget: 1 },
    });
    expect(missing.issues).toEqual([
      expect.objectContaining({
        problem: expect.stringContaining('missing verdict output'),
      }),
    ]);
  });

  it('matches the split-key command and key but rejects a second same-line occurrence', async () => {
    const root = await mkdtemp(join(tmpdir(), 'rc-score-e3-'));
    dirs.push(root);
    const goldDir = join(root, 'benchmark');
    const runsDir = join(root, 'runs');
    const paper = { ...gold.paper, id: 'fixture-e3-location' };
    const paperDir = join(goldDir, paper.id);
    await mkdir(join(paperDir, 'gold'), { recursive: true });
    await mkdir(join(paperDir, 'v2'));
    const tex = [
      '\\documentclass{article}\\begin{document}',
      'Text \\cite{',
      'other}. Again \\cite{other}.',
      '\\end{document}',
    ].join('\n');
    await writeFile(join(paperDir, 'v2', 'main.tex'), tex);
    const manifest = goldManifestSchema.parse({
      ...gold,
      paper,
      items: [
        {
          ...gold.items.find(({ kind }) => kind === 'E3'),
          citeKey: 'other',
          injected: 'other',
          location: at('main.tex', 3, 1),
        },
      ],
    });
    await writeFile(
      join(paperDir, 'gold', 'v2.json'),
      JSON.stringify(manifest),
    );
    for (const [name, line, column] of [
      ['command', 2, 6],
      ['key', 3, 1],
      ['second-command', 3, 15],
      ['second-key', 3, 21],
    ] as const) {
      const dir = join(runsDir, name, paper.id, 'V2');
      await mkdir(dir, { recursive: true });
      const output = verdicts(
        [
          v(
            'other',
            'misplaced',
            1,
            { action: 'replace-key', key: 'k-right' },
            at('main.tex', line, column),
          ),
        ],
        { name, paper },
      );
      await writeFile(join(dir, 'run-1.json'), JSON.stringify(output));
    }
    const report = await scoreReferenceCheck({ goldDir, runsDir, view: 'V2' });
    expect(report.issues).toEqual([]);
    expect(
      report.systems.map(({ name, metrics }) => [
        name,
        metrics.recall.E3,
        metrics.repair.E3,
      ]),
    ).toEqual([
      ['command', { right: 1, any: 1 }, { all: 1, flagged: 1 }],
      ['key', { right: 1, any: 1 }, { all: 1, flagged: 1 }],
      ['second-command', { right: 0, any: 0 }, { all: 0, flagged: null }],
      ['second-key', { right: 0, any: 0 }, { all: 0, flagged: null }],
    ]);
  });

  it.each([1, 2])(
    'scores an omitted paper in observed run %i over the full gold cohort',
    async (runCount) => {
      const root = await mkdtemp(join(tmpdir(), 'rc-score-missing-'));
      dirs.push(root);
      const goldDir = join(root, 'gold');
      const runsDir = join(root, 'runs');
      const papers = ['fixture-missing-a', 'fixture-missing-b'];
      const missingPaper = papers[1]!;
      const writeRun = async (output: SystemVerdicts) => {
        const dir = join(runsDir, output.system.name, output.paper.id, 'V2');
        await mkdir(dir, { recursive: true });
        await writeFile(
          join(dir, `run-${output.run}.json`),
          JSON.stringify(output),
        );
      };
      for (const id of papers) {
        const manifest = goldManifestSchema.parse({
          ...gold,
          paper: { ...gold.paper, id },
          items: gold.items.filter(({ id }) => id === 'e1' || id === 'c1'),
        });
        const dir = join(goldDir, id, 'gold');
        await mkdir(dir, { recursive: true });
        await writeFile(join(dir, 'v2.json'), JSON.stringify(manifest));
        const oracle = sanityVerdicts('oracle', manifest);
        for (let run = 1; run <= runCount; run++) {
          await writeRun({ ...oracle, run });
          if (id === missingPaper && run === runCount) continue;
          const references =
            run === runCount
              ? oracle.references.map((verdict) =>
                  verdict.citeKey === 'k-c1'
                    ? v('k-c1', 'fabricated')
                    : verdict,
                )
              : oracle.references;
          await writeRun(verdicts(references, { paper: manifest.paper, run }));
        }
      }

      const options = {
        goldDir,
        runsDir,
        view: 'V2',
        reference: 'oracle',
        resamples: 200,
      } as const;
      const report = await scoreReferenceCheck(options);
      const system = report.systems.find(({ name }) => name === 'test-system')!;
      const expectedMissRate = 1 / (papers.length * runCount);
      expect(system).toMatchObject({
        papers: 2,
        files: 2 * runCount - 1,
        missingOutputs: 1,
        metrics: {
          runs: runCount,
          recall: { all: { right: 1 - expectedMissRate } },
          coverage: 1 - expectedMissRate,
          falseAlarm: { control: expectedMissRate },
        },
        cost: {
          files: 2 * runCount - 1,
          usdMean: null,
          usdMedian: null,
          secondsMean: null,
          secondsMedian: null,
          inputTokens: null,
          cachedInputTokens: null,
          outputTokens: null,
        },
      });
      const missingFile = `test-system/${missingPaper}/V2/run-${runCount}.json`;
      expect(report.issues).toEqual([
        {
          file: missingFile,
          problem: expect.stringContaining('missing verdict output'),
        },
      ]);
      expect(formatReport(report)).toContain(`\`${missingFile}\``);
      expect(formatReport(report)).toContain(
        `| test-system | ${(1 - expectedMissRate).toFixed(3)} | 1 |`,
      );
      expect(
        report.bootstrap?.rows.map(({ metric, interval }) => [
          metric,
          interval.papers,
          interval.difference,
        ]),
      ).toEqual([
        ['all-error recall', 2, -expectedMissRate],
        ['false-alarm rate', 2, expectedMissRate],
        ['repair accuracy', 2, -expectedMissRate],
      ]);

      await writeRun(
        verdicts([], {
          paper: { ...gold.paper, id: missingPaper },
          run: runCount,
        }),
      );
      const complete = await scoreReferenceCheck(options);
      expect(complete.issues).toEqual([]);
      expect(
        complete.systems.find(({ name }) => name === 'test-system'),
      ).toMatchObject({ missingOutputs: 0, metrics: system.metrics });
      expect(complete.bootstrap).toEqual(report.bootstrap);
    },
  );

  it('writes sanity runs and scores them through the runner', async () => {
    const root = await mkdtemp(join(tmpdir(), 'rc-score-'));
    dirs.push(root);
    const goldDir = join(root, 'gold'),
      runsDir = join(root, 'runs');
    for (const name of ['paper-a', 'paper-b']) {
      const source = join(import.meta.dirname, 'fixtures', name, 'gold.json');
      const dir = join(goldDir, `fixture-${name}`, 'gold');
      await mkdir(dir, { recursive: true });
      await writeFile(join(dir, 'v0.json'), await readFile(source, 'utf8'));
    }
    const golds = await readGold(
      goldDir,
      ['fixture-paper-a', 'fixture-paper-b'],
      'V0',
    );
    const written = await writeSanityRuns(golds, runsDir);
    expect(written).toHaveLength(2 * (1 + 1 + 1 + 3));
    await writeFile(
      join(runsDir, 'systems.json'),
      JSON.stringify([
        {
          name: 'oracle',
          version: '1',
          scoreType: 'probability',
          commit: 'a'.repeat(40),
          budgetProfile: 'evaluations/reference-check-budget@2',
          cacheMode: 'replay',
          outputs: ['verdicts'],
        },
      ]),
    );
    for (const path of written)
      expect(
        systemVerdictsSchema.safeParse(JSON.parse(await readFile(path, 'utf8')))
          .success,
      ).toBe(true);

    // A broken file and a paper without gold must be reported, not dropped silently.
    await writeFile(
      join(runsDir, 'always-ok', 'fixture-paper-a', 'V0', 'run-2.json'),
      '{"schemaVersion":"x"}',
    );
    await mkdir(join(runsDir, 'always-ok', 'fixture-paper-z', 'V0'), {
      recursive: true,
    });

    const report = await scoreReferenceCheck({
      goldDir,
      runsDir,
      view: 'V0',
      reference: 'oracle',
      resamples: 300,
    });
    expect(report.papers).toEqual(['fixture-paper-a', 'fixture-paper-b']);
    expect(report.issues.map((issue) => issue.problem)).toEqual([
      expect.stringContaining('invalid verdicts'),
      expect.stringContaining('no gold manifest for fixture-paper-z'),
    ]);
    const by = Object.fromEntries(
      report.systems.map((system) => [system.name, system]),
    );
    expect(Object.keys(by)).toEqual([
      'always-flag',
      'always-ok',
      'oracle',
      'random',
    ]);
    expect(by.oracle!.metrics.falseAlarm).toEqual({
      control: 0,
      hardControl: 0,
      allControls: 0,
    });
    expect(by['always-ok']!.metrics.falseAlarm).toEqual({
      control: 0,
      hardControl: 0,
      allControls: 0,
    });
    expect(by['always-flag']!.metrics.falseAlarm).toEqual({
      control: 1,
      hardControl: 1,
      allControls: 1,
    });
    expect(by.oracle!.metrics.recall.all.right).toBeNull(); // V0 fixtures have no errors
    expect(by.random!.metrics.runs).toBe(3);
    expect(by.random!.agreement.papers).toBe(2);
    for (const system of report.systems) {
      expect(system.metrics.coverage).toBe(1);
      expect(system.leak.rate).toBeNull();
    }
    expect(by.oracle!.metrics.calibration).toEqual({ ece: 0, brier: 0, n: 16 });
    const text = formatReport(report);
    expect(text).toContain('### False alarms');
    expect(text).toContain('| oracle (reference) | 0.000 | 0.000 | 0.000 |');
  });
});
