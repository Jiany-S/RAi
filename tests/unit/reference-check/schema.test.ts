import { readFile, readdir } from 'node:fs/promises';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import {
  goldManifestSchema,
  systemVerdictsSchema,
  type GoldManifest,
  type SystemVerdicts,
} from '../../../evals/benchmarks/reference-check/schema.js';

const fixtures = join(import.meta.dirname, 'fixtures');
const lines = async (path: string) =>
  (await readFile(path, 'utf8')).split(/\r?\n/);

async function texFiles(dir: string): Promise<string[]> {
  const out: string[] = [];
  for (const entry of await readdir(dir, { withFileTypes: true })) {
    const path = join(dir, entry.name);
    if (entry.isDirectory()) out.push(...(await texFiles(path)));
    else if (entry.name.endsWith('.tex')) out.push(path);
  }
  return out;
}

const manifest = (items: unknown[], view = 'V2'): unknown => ({
  schemaVersion: 'reference-check-gold@1',
  paper: { id: '2608.01692', version: 4 },
  seed: 7,
  view,
  items,
});
const at = (line: number, file = 'main.tex') => ({ file, line, column: 12 });
const everyKind = [
  {
    id: 'e1',
    kind: 'E1',
    location: at(3),
    citeKey: 'r014',
    original: null,
    injected: '@inproceedings{r014, title = {Sparse Recurrent Gating}}',
    goldRepair: { action: 'remove' },
  },
  {
    id: 'e2-authors',
    kind: 'E2-authors',
    location: at(4, 'refs.bib'),
    citeKey: 'r002',
    original: 'He, Kaiming and Zhang, Xiangyu',
    injected: 'He, Kaiming',
    goldRepair: {
      action: 'restore-fields',
      fields: { author: 'He, Kaiming and Zhang, Xiangyu' },
    },
  },
  {
    id: 'e2-year',
    kind: 'E2-year',
    location: at(5, 'refs.bib'),
    citeKey: 'r003',
    original: '2016',
    injected: '2019',
    goldRepair: { action: 'restore-fields', fields: { year: '2016' } },
  },
  {
    id: 'e2-title',
    kind: 'E2-title',
    location: at(6, 'refs.bib'),
    citeKey: 'r004',
    original: 'Long Short-Term Memory',
    injected: 'Long Short-Term Networks',
    goldRepair: {
      action: 'restore-fields',
      fields: { title: 'Long Short-Term Memory' },
    },
  },
  {
    id: 'e2-venue',
    kind: 'E2-venue',
    location: at(7, 'refs.bib'),
    citeKey: 'r005',
    original: 'Neural Computation',
    injected: 'Machine Learning',
    goldRepair: {
      action: 'restore-fields',
      fields: { journal: 'Neural Computation' },
    },
  },
  {
    id: 'e2-id',
    kind: 'E2-id',
    location: at(8, 'refs.bib'),
    citeKey: 'r006',
    original: null,
    injected: '10.1000/not-this-paper',
    goldRepair: { action: 'restore-fields', fields: { doi: null } },
  },
  {
    id: 'e3',
    kind: 'E3',
    location: at(9),
    citeKey: 'r007',
    original: 'r008',
    injected: 'r007',
    goldRepair: { action: 'replace-key', key: 'r008' },
  },
  {
    id: 'e4',
    kind: 'E4',
    location: at(10),
    citeKey: 'r009',
    original: null,
    injected: '@article{r009, title = {Protein Folding at Scale}}',
    goldRepair: { action: 'remove' },
  },
  {
    id: 'c1',
    kind: 'control',
    location: at(11, 'refs.bib'),
    citeKey: 'r010',
    original: null,
    injected: null,
    goldRepair: { action: 'none' },
  },
  {
    id: 'c2',
    kind: 'hard-control',
    location: at(12, 'refs.bib'),
    citeKey: 'r011',
    original: null,
    injected: null,
    goldRepair: { action: 'none' },
    note: 'Technical report.',
  },
  {
    id: 'b3',
    kind: 'repair-target',
    location: at(13, 'refs.bib'),
    citeKey: 'r012',
    original: 'Deep Residual Learning for Image Recognition',
    injected: 'Deep Residual Learning',
    goldRepair: {
      action: 'restore-fields',
      fields: { title: 'Deep Residual Learning for Image Recognition' },
    },
  },
];

describe('gold manifest', () => {
  for (const paper of ['paper-a', 'paper-b']) {
    it(`fixture ${paper} validates and points at its bibliography`, async () => {
      const dir = join(fixtures, paper);
      const gold: GoldManifest = goldManifestSchema.parse(
        JSON.parse(await readFile(join(dir, 'gold.json'), 'utf8')),
      );
      const bib = await lines(join(dir, 'refs.bib'));
      const keys = bib.flatMap((line) => {
        const match = /^@\w+\{([^,\s]+),/.exec(line);
        return match ? [match[1]!] : [];
      });
      expect(keys).toHaveLength(8);
      expect(gold.items.map((item) => item.citeKey).sort()).toEqual(
        [...keys].sort(),
      );
      for (const item of gold.items) {
        const line = bib[item.location.line - 1]!;
        expect(line.slice(item.location.column - 1)).toMatch(
          new RegExp(`^@\\w+\\{${item.citeKey},`),
        );
      }
      const cited = new Set<string>();
      for (const file of await texFiles(dir))
        for (const match of (await readFile(file, 'utf8')).matchAll(
          /\\cite[pt]?\{([^}]+)\}/g,
        ))
          for (const key of match[1]!.split(',')) cited.add(key.trim());
      expect([...cited].sort()).toEqual([...keys].sort());
    });
  }

  it('paper-b uses \\input and natbib citation commands', async () => {
    const main = await readFile(join(fixtures, 'paper-b', 'main.tex'), 'utf8');
    expect(main).toContain('\\input{sections/intro}');
    const intro = await readFile(
      join(fixtures, 'paper-b', 'sections', 'intro.tex'),
      'utf8',
    );
    expect(intro).toContain('\\citep{');
    expect(intro).toContain('\\citet{');
  });

  it('accepts one item of every kind', () => {
    const parsed = goldManifestSchema.parse(manifest(everyKind));
    expect(new Set(parsed.items.map((item) => item.kind)).size).toBe(11);
  });

  const reject = (items: unknown[], message: string, view = 'V2') => {
    const result = goldManifestSchema.safeParse(manifest(items, view));
    expect(result.success).toBe(false);
    expect(JSON.stringify(result.error?.issues)).toContain(message);
  };
  const [e1, e2a, e2year, , , , e3, , control, , target] = everyKind;

  it('rejects a repair that does not match the kind', () =>
    reject(
      [{ ...e1, goldRepair: { action: 'none' } }],
      'REPAIR_DOES_NOT_MATCH_KIND',
    ));
  it('rejects a control that carries values', () =>
    reject([{ ...control, original: 'x' }], 'CONTROL_HAS_VALUES'));
  it('rejects an injection that changes nothing', () =>
    reject([{ ...e2year, injected: '2016' }], 'INJECTION_IS_A_NO_OP'));
  it('rejects a field the kind may not touch', () =>
    reject(
      [
        {
          ...e2a,
          goldRepair: { action: 'restore-fields', fields: { year: '1' } },
        },
      ],
      'FIELD_NOT_ALLOWED_FOR_KIND',
    ));
  it('rejects an E3 repair to the same key', () =>
    reject(
      [{ ...e3, goldRepair: { action: 'replace-key', key: 'r007' } }],
      'E3_REPAIR_IS_SAME_KEY',
    ));
  it('rejects duplicate item IDs', () =>
    reject([control, { ...control, location: at(40) }], 'DUPLICATE_ITEM_ID'));
  it('rejects two errors at one location', () =>
    reject([e1, { ...e3, location: e1!.location }], 'TWO_ERRORS_AT'));
  it('rejects blinding repair targets in the unblinded view', () =>
    reject([target], 'REPAIR_TARGET_IN_V0', 'V0'));
  it('rejects paths that leave the project', () => {
    for (const file of ['../main.tex', '/etc/passwd', 'C:/x.tex', 'a\\b.tex'])
      reject([{ ...control, location: { file, line: 1, column: 1 } }], 'PATH');
  });
  it('rejects unknown fields and an unknown schema version', () => {
    expect(
      goldManifestSchema.safeParse(manifest([{ ...control, extra: 1 }]))
        .success,
    ).toBe(false);
    expect(
      goldManifestSchema.safeParse({
        ...(manifest([control]) as object),
        schemaVersion: 'reference-check-gold@2',
      }).success,
    ).toBe(false);
  });
});

describe('system verdicts', () => {
  const run: SystemVerdicts = {
    schemaVersion: 'reference-check-verdicts@1',
    system: { name: 'frontier-web', version: 'prompt@1' },
    paper: { id: '2608.01692', version: 4 },
    view: 'V2',
    run: 1,
    references: [
      {
        citeKey: 'r014',
        verdict: 'fabricated',
        probability: 0.93,
        proposedFix: { action: 'remove' },
        evidence: [
          { quote: 'No record matches this title.', source: 'crossref' },
        ],
        indexRecords: [],
      },
      {
        citeKey: 'r007',
        location: at(9),
        verdict: 'misplaced',
        probability: null,
        proposedFix: { action: 'replace-key', key: 'r008' },
        evidence: [],
        indexRecords: [
          {
            index: 'openalex',
            id: 'W2194775991',
            url: 'https://openalex.org/W2194775991',
          },
        ],
      },
      {
        citeKey: 'r010',
        verdict: 'ok',
        probability: 0.02,
        proposedFix: null,
        evidence: [],
        indexRecords: [],
      },
    ],
    usage: {
      inputTokens: 51200,
      cachedInputTokens: null,
      outputTokens: 2400,
      searches: 14,
      usd: 0.41,
      seconds: 88.5,
      fetchedUrls: ['https://api.crossref.org/works?query=x'],
    },
  };
  const verdict = run.references[0]!;
  const reject = (changes: Partial<SystemVerdicts>) =>
    expect(systemVerdictsSchema.safeParse({ ...run, ...changes }).success).toBe(
      false,
    );

  it('accepts a run and keeps unknown token counts as null', () => {
    const parsed = systemVerdictsSchema.parse(run);
    expect(parsed.usage.cachedInputTokens).toBeNull();
  });
  it('requires a location for a misplaced verdict', () =>
    reject({
      references: [{ ...verdict, verdict: 'misplaced', proposedFix: null }],
    }));
  it('rejects a probability outside 0 to 1', () =>
    reject({ references: [{ ...verdict, probability: 1.2 }] }));
  it('rejects a fix on an ok verdict', () =>
    reject({ references: [{ ...verdict, verdict: 'ok' }] }));
  it('rejects two verdicts for the same reference', () =>
    reject({ references: [verdict, verdict] }));
  it('rejects negative cost and an unknown index', () => {
    reject({ usage: { ...run.usage, usd: -1 } });
    expect(
      systemVerdictsSchema.safeParse({
        ...run,
        references: [
          { ...verdict, indexRecords: [{ index: 'google', id: 'x' }] },
        ],
      }).success,
    ).toBe(false);
  });
});
