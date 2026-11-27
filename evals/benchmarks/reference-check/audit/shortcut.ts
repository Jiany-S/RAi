import { readFile, writeFile } from 'node:fs/promises';
import { join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { parseArgs } from 'node:util';
import { z } from 'zod';
import { readProject } from '../../../baselines/reference-check/input.js';
import type {
  Citation,
  Project,
} from '../../../../src/references/latex/index.js';
import {
  E2_KINDS,
  normalizeText,
  simpleField,
  splitAuthors,
} from '../inject/metadata.js';
import { bibliography } from '../mask/select.js';
import { goldManifestSchema, paperIdSchema, type GoldItem } from '../schema.js';
import { createRng } from '../inject/rng.js';
import { surnamesOf, wordJaccard } from '../inject/fabricate.js';
import { contentWords } from '../inject/topic.js';

type Features = Record<string, number>;
const kinds = ['E1', ...E2_KINDS, 'E3', 'E4', 'hard', 'benign'] as const;
type Kind = (typeof kinds)[number];

export interface AuditExample {
  kind: Kind | 'control';
  features: Features;
  venue?: string;
  surnames?: string[];
  multiOnly?: boolean;
  bibType?: string;
  title?: string;
}
export interface AuditPaper {
  id: string;
  examples: readonly AuditExample[];
  references?: readonly Pick<AuditExample, 'venue' | 'surnames'>[];
}
type Model = 'logistic regression' | 'depth-2 decision tree';
type Prediction = { label: number; score: number };
type Sample = { label: number; values: number[] };
const propensity = (x: number) => 1 / (1 + Math.exp(-x));

function auc(predictions: readonly Prediction[]) {
  const ordered = [...predictions].sort((a, b) => a.score - b.score);
  const positive = ordered.filter(({ label }) => label === 1).length;
  const negative = ordered.length - positive;
  if (!positive || !negative) return null;
  let sum = 0;
  for (let start = 0; start < ordered.length;) {
    let end = start + 1;
    while (ordered[end]?.score === ordered[start]!.score) end++;
    const rank = (start + 1 + end) / 2;
    for (let i = start; i < end; i++) sum += ordered[i]!.label * rank;
    start = end;
  }
  return (sum - (positive * (positive + 1)) / 2) / (positive * negative);
}

function logistic(training: readonly Sample[], length: number) {
  const mean = Array.from(
    { length },
    (_, i) =>
      training.reduce((sum, row) => sum + row.values[i]!, 0) / training.length,
  );
  const scale = mean.map(
    (m, i) =>
      Math.sqrt(
        training.reduce((sum, row) => sum + (row.values[i]! - m) ** 2, 0) /
          training.length,
      ) || 1,
  );
  const normalize = (values: readonly number[]) =>
    values.map((v, i) =>
      Math.max(-10, Math.min(10, (v - mean[i]!) / scale[i]!)),
    );
  const standardized = training.map(({ label, values }) => ({
    label,
    values: normalize(values),
  }));
  const weights = Array<number>(length).fill(0);
  const count = training.reduce((sum, row) => sum + row.label, 0);
  const classWeights = [0.5 / (training.length - count), 0.5 / count];
  let intercept = 0;
  const logit = (values: readonly number[]) =>
    values.reduce((sum, v, i) => sum + v * weights[i]!, intercept);
  for (let step = 0; step < 250; step++) {
    const gradients = weights.map((weight) => 0.02 * weight);
    let bias = 0;
    for (const { values, label } of standardized) {
      const residual =
        (propensity(logit(values)) - label) * classWeights[label]!;
      bias += residual;
      for (let i = 0; i < length; i++)
        gradients[i] = gradients[i]! + residual * values[i]!;
    }
    intercept -= 0.25 * bias;
    for (let i = 0; i < length; i++)
      weights[i] = weights[i]! - 0.25 * gradients[i]!;
  }
  return {
    predict: (values: number[]) => propensity(logit(normalize(values))),
    importance: weights.map(Math.abs),
  };
}

const gini = (positive: number, n: number) =>
  n ? (2 * positive * (n - positive)) / n : 0;
interface Split {
  feature: number;
  threshold: number;
  gain: number;
}
function decisionTree(training: readonly Sample[], length: number) {
  const importance = Array<number>(length).fill(0);
  function fit(
    rows: readonly Sample[],
    depth: number,
  ): (values: number[]) => number {
    const total = rows.reduce((sum, row) => sum + row.label, 0);
    const impurity = gini(total, rows.length);
    let best: Split | undefined;
    if (depth && impurity > 0) {
      for (let feature = 0; feature < length; feature++) {
        const ordered = [...rows].sort(
          (a, b) => a.values[feature]! - b.values[feature]!,
        );
        let left = 0;
        for (let i = 0; i + 1 < ordered.length; i++) {
          left += ordered[i]!.label;
          const low = ordered[i]!.values[feature]!;
          const high = ordered[i + 1]!.values[feature]!;
          if (low === high) continue;
          const gain =
            impurity -
            gini(left, i + 1) -
            gini(total - left, ordered.length - i - 1);
          if (gain > (best?.gain ?? 1e-12))
            best = { feature, threshold: low + (high - low) / 2, gain };
        }
      }
    }
    if (!best) return () => total / rows.length;
    const { feature, threshold, gain } = best;
    importance[feature] = importance[feature]! + gain / training.length;
    const left = fit(
      rows.filter(({ values }) => values[feature]! <= threshold),
      depth - 1,
    );
    const right = fit(
      rows.filter(({ values }) => values[feature]! > threshold),
      depth - 1,
    );
    return (values) => (values[feature]! <= threshold ? left : right)(values);
  }
  return { predict: fit(training, 2), importance };
}

function frequencyMap(training: readonly AuditPaper[]) {
  const venues = new Map<string, number>();
  const names = new Map<string, number>();
  const increment = (map: Map<string, number>, key: string) =>
    map.set(key, (map.get(key) ?? 0) + 1);
  for (const { references, examples } of training) {
    for (const { venue, surnames } of references ?? examples) {
      if (venue) increment(venues, venue);
      for (const surname of surnames ?? []) increment(names, surname);
    }
  }
  return { venues, names };
}

const frequencyFeatures = [
  'venue frequency',
  'surname mean frequency',
  'surname minimum frequency',
  'surname maximum frequency',
];
const modelNames = ['logistic regression', 'depth-2 decision tree'] as const;

export function auditShortcuts(
  papers: readonly AuditPaper[],
  options: {
    kinds?: readonly Kind[];
    logisticOnly?: boolean;
    zero?: string | readonly string[];
  } = {},
) {
  const features = [
    ...new Set([
      ...frequencyFeatures,
      ...papers.flatMap(({ examples }) =>
        examples.flatMap((row) => Object.keys(row.features)),
      ),
    ]),
  ].sort();
  const perKind = Object.fromEntries(
    (options.kinds ?? kinds).map((kind) => {
      const predictions: Record<Model, Prediction[]> = {
        'logistic regression': [],
        'depth-2 decision tree': [],
      };
      const importance = modelNames.map(() =>
        Array<number>(features.length).fill(0),
      );
      const subset = (paper: AuditPaper) =>
        paper.examples.filter(
          (row) => row.kind === kind || row.kind === 'control',
        );
      const positives = papers
        .flatMap(subset)
        .filter((row) => row.kind === kind).length;
      const controls = papers
        .flatMap(subset)
        .filter((row) => row.kind === 'control').length;
      for (const paper of papers) {
        const others = papers.filter(({ id }) => id !== paper.id);
        const { venues, names } = frequencyMap(others);
        function encode(row: AuditExample): Sample {
          const counts = (row.surnames ?? []).map(
            (name) => names.get(name) ?? 0,
          );
          const values = {
            ...row.features,
            'venue frequency': venues.get(row.venue ?? '') ?? 0,
            'surname mean frequency':
              counts.reduce((a, b) => a + b, 0) / (counts.length || 1),
            'surname minimum frequency': counts.length
              ? Math.min(...counts)
              : 0,
            'surname maximum frequency': counts.length
              ? Math.max(...counts)
              : 0,
          } as Features;
          return {
            label: Number(row.kind === kind),
            values: features.map((name) =>
              (
                typeof options.zero === 'string'
                  ? name === options.zero
                  : options.zero?.includes(name)
              )
                ? 0
                : (values[name] ?? 0),
            ),
          };
        }
        const training = others.flatMap(subset).map(encode);
        if (
          !training.some(({ label }) => label === 0) ||
          !training.some(({ label }) => label === 1)
        )
          continue;
        const models = [
          logistic(training, features.length),
          ...(options.logisticOnly
            ? []
            : [decisionTree(training, features.length)]),
        ];
        const held = subset(paper).map(encode);
        for (const [i, model] of models.entries()) {
          for (const { values, label } of held)
            predictions[modelNames[i]!].push({
              label,
              score: model.predict(values),
            });
          const contribution =
            model.importance.reduce((sum, value) => sum + value, 0) || 1;
          for (const [j, value] of model.importance.entries())
            importance[i]![j] = importance[i]![j]! + value / contribution;
        }
      }
      const models = Object.fromEntries(
        modelNames.map((model, i) => {
          const score = auc(predictions[model]);
          const top = features
            .map((feature, j) => ({ feature, weight: importance[i]![j]! }))
            .filter(({ weight }) => weight > 0)
            .sort(
              (a, b) =>
                b.weight - a.weight || a.feature.localeCompare(b.feature),
            )
            .slice(0, 3)
            .map(({ feature }) => feature);
          return [model, { auc: score, n: predictions[model].length, top }];
        }),
      );
      return [kind, { positives, controls, models }];
    }),
  );
  return { perKind, features };
}

const logisticAuc = (result: ReturnType<typeof auditShortcuts>, kind: Kind) =>
  result.perKind[kind]?.models['logistic regression']?.auc ?? null;

export function nullCalibration(papers: readonly AuditPaper[], reps: number) {
  const values = Array.from({ length: reps }, (_, i) => {
    const relabelled = papers.map((paper) => {
      const count = paper.examples.filter(({ kind }) => kind === 'E1').length;
      const controls = paper.examples.filter(({ kind }) => kind === 'control');
      if (count > controls.length)
        throw new Error('SHORTCUT_NULL_INSUFFICIENT_CONTROLS');
      const rng = createRng(20261127, 'shortcut-null:' + i + ':' + paper.id);
      const positives = new Set(rng.shuffle(controls).slice(0, count));
      return {
        ...paper,
        examples: controls.map((row): AuditExample =>
          positives.has(row) ? { ...row, kind: 'E1' } : row,
        ),
      };
    });
    const value = logisticAuc(
      auditShortcuts(relabelled, { kinds: ['E1'], logisticOnly: true }),
      'E1',
    );
    if (value === null) throw new Error('SHORTCUT_NULL_UNDEFINED_AUC');
    return value;
  }).sort((a, b) => a - b);
  return {
    values,
    mean: values.reduce((sum, value) => sum + value, 0) / values.length,
    p95: values[Math.ceil(values.length * 0.95) - 1],
    maximum: values.at(-1),
  };
}

function choosingCitation(item: GoldItem, citations: readonly Citation[]) {
  return (
    citations.find(
      ({ keyLocation }) =>
        keyLocation.file === item.location.file &&
        keyLocation.line === item.location.line &&
        keyLocation.column === item.location.column,
    ) ?? citations[0]
  );
}

function paperFeatures(
  project: Project,
  gold: readonly GoldItem[],
  manuscriptYear: number,
) {
  const citations = new Map<string, Citation[]>();
  const commandCounts = new Map<string, number>();
  const commandId = (citation: Citation) =>
    citation.file + ':' + citation.commandSpan.start;
  for (const citation of project.citations) {
    if (!citation.inText || citation.wildcard) continue;
    const found = citations.get(citation.key) ?? [];
    found.push(citation);
    citations.set(citation.key, found);
    const command = commandId(citation);
    commandCounts.set(command, (commandCounts.get(command) ?? 0) + 1);
  }
  const byKey = new Map<string, Omit<AuditExample, 'kind'>>();
  const bib = bibliography(project);
  const comparisons = [...bib.values()].flat().map(({ entry, file }) => ({
    entry,
    file,
    words: contentWords(simpleField(entry, 'title')?.value ?? ''),
    surnames: new Set(surnamesOf(simpleField(entry, 'author')?.value ?? '')),
  }));
  for (const [key, entries] of bib) {
    if (entries.length !== 1 || !citations.has(key)) continue;
    const { entry, file } = entries[0]!;
    const field = (name: string) => simpleField(entry, name)?.value ?? '';
    const title = field('title');
    const words = title.match(/\p{L}[\p{L}\p{N}]*/gu) ?? [];
    const authors = field('author')
      ? splitAuthors(field('author')).map(({ text }) => text.trim())
      : [];
    const surnames = authors
      .flatMap((name) =>
        !name || name.toLowerCase() === 'others'
          ? []
          : [
              normalizeText(
                name.includes(',')
                  ? name.split(',')[0]!
                  : name.split(/\s+/).at(-1)!,
              ),
            ],
      )
      .filter(Boolean);
    const year = field('year');
    const titleWords = contentWords(title);
    const surnameWords = surnamesOf(field('author'));
    let maxSimilarity = 0;
    let maxShared = 0;
    for (const other of comparisons) {
      if (file !== other.file || entry === other.entry) continue;
      maxSimilarity = Math.max(
        maxSimilarity,
        wordJaccard(titleWords, other.words),
      );
      maxShared = Math.max(
        maxShared,
        surnameWords.filter((name) => other.surnames.has(name)).length,
      );
    }
    const features: Features = {
      'maximum title similarity to another entry': maxSimilarity,
      'maximum surnames shared with another entry': maxShared,
      'identifier present': Number(
        entry.fields.some(({ name }) =>
          /^(doi|eprint|url|isbn|issn|pmid|pubmedid)$/i.test(name),
        ),
      ),
      'title words': words.length,
      'title initial capitals':
        words.filter((word) => /^\p{Lu}/u.test(word)).length /
        (words.length || 1),
      'title all capitals':
        words.filter((word) => /\p{Lu}/u.test(word) && !/\p{Ll}/u.test(word))
          .length / (words.length || 1),
      'year minus manuscript year': /^\d{4}$/.test(year)
        ? Number(year) - manuscriptYear
        : 0,
      'entry position':
        entry.span.start / Math.max(1, project.sources[file]!.length),
      'author count': authors.filter((name) => name.toLowerCase() !== 'others')
        .length,
    };
    for (const { name, expression } of entry.fields) {
      features[name + ' present'] = 1;
      features[name + ' length'] = expression.length;
    }
    byKey.set(key, {
      features,
      bibType: entry.type.toLowerCase(),
      title,
      venue: normalizeText(field('journal') || field('booktitle')),
      surnames,
    });
  }
  const examples = gold.flatMap<AuditExample>((item) => {
    if (item.kind === 'repair-target') return [];
    const row = byKey.get(item.citeKey);
    const citation = choosingCitation(item, citations.get(item.citeKey) ?? []);
    if (!row || !citation) return [];
    const kind =
      item.kind === 'hard-control'
        ? item.note?.startsWith('benign:')
          ? 'benign'
          : 'hard'
        : item.kind;
    return [
      {
        ...row,
        kind,
        multiOnly: citations
          .get(item.citeKey)!
          .every((cite) => (commandCounts.get(commandId(cite)) ?? 0) > 1),
        features: {
          ...row.features,
          'multi-key citation': Number(
            (commandCounts.get(commandId(citation)) ?? 0) > 1,
          ),
        },
      },
    ];
  });
  return { examples, references: [...byKey.values()] };
}

const readJson = async (path: string): Promise<unknown> =>
  JSON.parse(await readFile(path, 'utf8'));

async function main() {
  const { values } = parseArgs({
    options: {
      split: { type: 'string' },
      'benchmark-root': { type: 'string' },
      'null-reps': { type: 'string' },
      ablate: { type: 'boolean' },
      'without-topical': { type: 'boolean' },
      'fluency-out': { type: 'string' },
    },
  });
  if (values.split !== 'development')
    throw new Error('SHORTCUT_REQUIRES_DEVELOPMENT');
  const root = fileURLToPath(new URL('../../../../', import.meta.url));
  const corpus = z
    .object({
      papers: z.array(
        z.object({
          id: paperIdSchema,
          split: z.string(),
          created: z.iso.date(),
        }),
      ),
    })
    .parse(
      await readJson(
        join(root, 'evals/benchmarks/reference-check/corpus.json'),
      ),
    );
  const papers = await Promise.all(
    corpus.papers
      .filter(({ split }) => split === 'development')
      .map(async ({ id, created }) => {
        const path = join(
          values['benchmark-root'] ??
            join(root, '.tools/reference-check/benchmark-ev06'),
          id,
        );
        const project = await readProject(join(path, 'v2'));
        const gold = goldManifestSchema.parse(
          await readJson(join(path, 'gold/v2.json')),
        );
        return {
          id,
          ...paperFeatures(project, gold.items, Number(created.slice(0, 4))),
        };
      }),
  );
  const topical = 'maximum title similarity to another entry';
  const analysisOptions = values['without-topical'] ? { zero: topical } : {};
  const { features, perKind } = auditShortcuts(papers, analysisOptions);
  const samples = papers.flatMap(({ examples }) => examples);
  if (values['fluency-out']) {
    const rng = createRng(50504, 'EV05R4:fluency');
    const selected = papers.flatMap(({ id, examples }) => [
      ...examples.filter(({ kind }) => kind === 'E1'),
      ...rng
        .fork(id)
        .shuffle(examples.filter(({ kind }) => kind === 'control'))
        .slice(0, 4),
    ]);
    if (
      selected.length !== 60 ||
      selected.filter(({ kind }) => kind === 'E1').length !== 20 ||
      selected.some(({ title }) => !title)
    )
      throw new Error('SHORTCUT_FLUENCY_INCOMPLETE');
    const rows = rng.shuffle(selected).map(({ title, kind }, i) => ({
      id: 'f' + String(i + 1).padStart(3, '0'),
      title,
      kind,
    }));
    await Promise.all([
      writeFile(
        join(values['fluency-out'], 'fluency-check.json'),
        JSON.stringify(
          rows.map(({ id, title }) => ({ id, title })),
          null,
          2,
        ) + '\n',
      ),
      writeFile(
        join(values['fluency-out'], 'fluency-check-key.json'),
        JSON.stringify(
          rows.map(({ id, kind }) => ({ id, kind })),
          null,
          2,
        ) + '\n',
      ),
    ]);
  }
  for (const kind of ['E1', 'control']) {
    const rows = samples.filter((row) => row.kind === kind);
    const types = new Map<string, number>();
    for (const { bibType } of rows)
      types.set(bibType!, (types.get(bibType!) ?? 0) + 1);
    const lengths = Object.fromEntries(
      ['journal', 'booktitle', 'publisher', 'abstract', 'title'].map((name) => [
        name,
        rows.reduce(
          (sum, row) => sum + (row.features[name + ' length'] ?? 0),
          0,
        ) / rows.length,
      ]),
    );
    process.stdout.write(
      'Profile ' +
        kind +
        ' ' +
        JSON.stringify({ types: Object.fromEntries(types), lengths }) +
        '\n',
    );
    const titleFeature = 'maximum title similarity to another entry';
    const nameFeature = 'maximum surnames shared with another entry';
    const mean = (feature: string) =>
      rows.reduce((sum, row) => sum + row.features[feature]!, 0) / rows.length;
    process.stdout.write(
      'Near-copy ' +
        kind +
        ' ' +
        JSON.stringify({
          titleMean: mean(titleFeature),
          surnameMean: mean(nameFeature),
          titleAtLeast03: rows.filter(
            ({ features }) => features[titleFeature]! >= 0.3,
          ).length,
          titleAtLeast04: rows.filter(
            ({ features }) => features[titleFeature]! >= 0.4,
          ).length,
          sharedMoreThanOne: rows.filter(
            ({ features }) => features[nameFeature]! > 1,
          ).length,
        }) +
        '\n',
    );
  }
  const identified = auditShortcuts(
    papers.map((paper) => ({
      ...paper,
      examples: paper.examples.filter(
        (row) =>
          row.kind === 'E2-id' ||
          (row.kind === 'control' &&
            (row.features['doi present'] || row.features['eprint present'])),
      ),
    })),
    { kinds: ['E2-id'] },
  );
  process.stdout.write(
    'E2-id vs controls with DOI or eprint ' +
      JSON.stringify(identified.perKind['E2-id']) +
      '\n',
  );
  if (values['null-reps'] !== undefined) {
    const reps = Number(values['null-reps']);
    if (!Number.isSafeInteger(reps) || reps < 1)
      throw new Error('SHORTCUT_INVALID_NULL_REPS');
    const {
      values: nullAucs,
      mean,
      p95,
      maximum,
    } = nullCalibration(papers, reps);
    const observed = perKind.E1?.models['logistic regression']?.auc ?? null;
    process.stdout.write(
      'Null E1 ' +
        JSON.stringify({
          reps,
          mean,
          p95,
          maximum,
          observed,
          atOrAbove:
            observed === null
              ? null
              : nullAucs.filter((score) => score >= observed).length,
        }) +
        '\n',
    );
  }
  if (values.ablate) {
    const targets = ['E1', 'E4'] as const;
    const models = ['logistic regression', 'depth-2 decision tree'] as const;
    process.stdout.write(
      '| Feature zeroed | E1 logistic | Change | E1 tree | Change | E4 logistic | Change | E4 tree | Change |\n| --- | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: |\n',
    );
    for (const feature of features) {
      const ablated = auditShortcuts(papers, {
        kinds: targets,
        zero: analysisOptions.zero ? [feature, analysisOptions.zero] : feature,
      });
      const values = targets.flatMap((kind) =>
        models.flatMap((model) => {
          const observed = perKind[kind]?.models[model]?.auc;
          const score = ablated.perKind[kind]?.models[model]?.auc;
          if (
            observed === null ||
            observed === undefined ||
            score === null ||
            score === undefined
          )
            throw new Error('SHORTCUT_UNDEFINED_ABLATION');
          return [score.toFixed(4), (score - observed).toFixed(4)];
        }),
      );
      process.stdout.write('| ' + [feature, ...values].join(' | ') + ' |\n');
    }
  }
  process.stdout.write(
    '| Kind | Items | Only multi-key | No pages |\n| --- | ---: | ---: | ---: |\n',
  );
  for (const kind of ['E1', 'E4', 'control'] as const) {
    const rows = samples.filter((row) => row.kind === kind);
    process.stdout.write(
      '| ' +
        [
          kind,
          rows.length,
          rows.filter((row) => row.multiOnly).length,
          rows.filter((row) => !row.features['pages present']).length,
        ].join(' | ') +
        ' |\n',
    );
  }
  process.stdout.write('\n');
  process.stdout.write(
    'Leave-one-paper-out on ' + papers.length + ' development papers\n\n',
  );
  process.stdout.write('Listed features: ' + features.join(', ') + '\n\n');
  process.stdout.write(
    '| Positive | Positives | Ordinary controls | AUC of logistic regression on the listed features | AUC of depth-2 decision tree on the listed features |\n| --- | ---: | ---: | ---: | ---: |\n',
  );
  for (const [kind, result] of Object.entries(perKind)) {
    const cells = modelNames.map((model) => {
      const row = result.models[model]!;
      return row.auc === null
        ? 'n/a'
        : row.auc.toFixed(4) + ' (n=' + row.n + ')';
    });
    process.stdout.write(
      '| ' +
        [kind, result.positives, result.controls, ...cells].join(' | ') +
        ' |\n',
    );
  }
  for (const [kind, result] of Object.entries(perKind))
    for (const model of modelNames) {
      const row = result.models[model]!;
      if (row.auc !== null && row.auc > 0.6)
        process.stdout.write(
          '\n' + kind + ', ' + model + ' > 0.6: ' + row.top.join(', ') + '\n',
        );
    }
}

if (
  process.argv[1] &&
  resolve(process.argv[1]) === fileURLToPath(import.meta.url)
)
  main().catch((error: unknown) => {
    process.stderr.write(
      error instanceof Error ? error.message + '\n' : 'SHORTCUT_AUDIT_FAILED\n',
    );
    process.exitCode = 1;
  });
