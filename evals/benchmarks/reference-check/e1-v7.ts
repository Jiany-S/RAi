import { createHash } from 'node:crypto';
import { mkdir, readFile, writeFile } from 'node:fs/promises';
import { join, resolve } from 'node:path';
import { isDeepStrictEqual } from 'node:util';
import {
  parse,
  setField,
  type Entry,
} from '../../../src/references/bibtex/index.js';
import { locate } from '../../../src/references/latex/index.js';
import {
  assertSpotCheckWritable,
  carrySpotCheck,
  checkBenchmarkLock,
  fabricatedEntries,
  loadFromDisk,
  lockSplit,
  readBenchmarkLock,
  spotCheckSheet,
  summaryTable,
  writeBenchmarkLock,
  writePaper,
  type BuiltPaper,
} from './build.js';
import { corpusSchema } from './corpus/sample.js';
import {
  buildE1Text,
  scrubContext,
  type E1Request,
  type E1Text,
} from './e1-generation.js';
import { decodeValue, encodeValue } from './inject/bibvalue.js';
import { poolFrom, readSources } from './inject/cli.js';
import { fabricationEvidence, literalField } from './inject/fabricate.js';
import { normalizeText, splitAuthors } from './inject/metadata.js';
import { parsePerson } from './inject/names.js';
import { createRng, type Rng } from './inject/rng.js';
import { goldManifestSchema, type GoldItem } from './schema.js';

const data = '.tools/reference-check';
const priorRoot = join(data, 'benchmark-v6');
const out = join(data, 'benchmark-v7');
const lockPath = join(out, 'benchmark.lock.json');
const json = (value: unknown) => JSON.stringify(value, null, 2) + '\n';
const loadJson = async (path: string): Promise<unknown> =>
  JSON.parse(await readFile(path, 'utf8'));

function entryFrom(source: string | null): Entry {
  if (source === null) throw new Error('E1_PRIOR_ENTRY_INVALID');
  const parsed = parse(source);
  if (!parsed.ok || parsed.document.entries.length !== 1)
    throw new Error('E1_PRIOR_ENTRY_INVALID');
  return parsed.document.entries[0]!;
}

function knownTitles(raw: unknown): string[] {
  if (Array.isArray(raw)) return raw.flatMap(knownTitles);
  if (!raw || typeof raw !== 'object') return [];
  return Object.entries(raw).flatMap(([key, value]) => {
    if (!/^(?:title|display_name)$/i.test(key)) return knownTitles(value);
    if (typeof value === 'string') return [value];
    return Array.isArray(value)
      ? value.filter((title): title is string => typeof title === 'string')
      : [];
  });
}

function citingSentence(
  files: BuiltPaper['v0']['files'],
  item: GoldItem,
  root?: string,
) {
  const original = locate(files, root ? { root } : {});
  if (!original.ok) throw new Error('E1_PRIOR_CITATIONS_INVALID');
  const target = original.project.citations.find(
    (cite) =>
      cite.key === item.citeKey &&
      isDeepStrictEqual(cite.keyLocation, item.location),
  );
  if (!target) throw new Error('E1_PRIOR_CITATION_MISSING');
  const source = files[target.file]!;
  const commands = new Map(
    original.project.citations
      .filter(
        (cite) =>
          cite.file === target.file &&
          cite.commandSpan.start !== target.commandSpan.start,
      )
      .map((cite) => [cite.commandSpan.start, cite.commandSpan.end]),
  );
  let masked = source;
  for (const [start, end] of [...commands].sort((a, b) => b[0] - a[0]))
    masked =
      masked.slice(0, start) +
      source.slice(start, end).replace(/[^\r\n]/g, ' ') +
      masked.slice(end);
  const located = locate(
    { ...files, [target.file]: masked },
    { root: original.project.root },
  );
  if (!located.ok) throw new Error('E1_MASKED_CITATIONS_INVALID');
  const cleaned = located.project.citations.find(
    (cite) =>
      cite.file === target.file && cite.keySpan.start === target.keySpan.start,
  );
  if (!cleaned) throw new Error('E1_MASKED_CITATION_MISSING');
  return cleaned.sentence;
}

const legacyId =
  /\b([a-z]+(?:[-.][a-z]+)*\/(\d{2})(?:0[1-9]|1[0-2])\d{3})(?:v\d+)?\b/gi;
const legacyMatches = (text: string) =>
  [...text.matchAll(legacyId)].map((match) => match[1]!.toLowerCase());

export function legacyReplacement(entry: Entry, seen: Set<string>, rng: Rng) {
  const originals = [
    ...new Set(
      entry.fields.flatMap(({ expression }) => legacyMatches(expression)),
    ),
  ];
  if (!originals.length) return undefined;
  if (originals.length !== 1) throw new Error('E1_MULTIPLE_LEGACY_IDS');
  const [archive] = originals[0]!.split('/');
  const year = Number(literalField(entry, 'year'));
  if (year < 1991 || year > 2007)
    throw new Error('E1_LEGACY_YEAR_OUT_OF_RANGE');
  for (let trial = 0; trial < 1000; trial++) {
    const month = rng.between(year === 1991 ? 8 : 1, year === 2007 ? 3 : 12);
    const id =
      archive +
      '/' +
      String(year).slice(-2) +
      String(month).padStart(2, '0') +
      String(rng.between(1, 999)).padStart(3, '0');
    if (id === originals[0] || seen.has(id)) continue;
    seen.add(id);
    return { original: originals[0]!, id };
  }
  throw new Error('E1_LEGACY_ID_RANGE_EXHAUSTED');
}

function rewriteView(
  view: BuiltPaper['v0'],
  texts: ReadonlyMap<string, E1Text>,
  legacy: ReadonlyMap<string, ReturnType<typeof legacyReplacement>>,
) {
  const files = { ...view.files };
  const excerpts = new Map<string, string>();
  for (const [file, source] of Object.entries(files)) {
    if (!/\.bib$/i.test(file)) continue;
    let parsed = parse(source);
    if (!parsed.ok) throw new Error('E1_PRIOR_BIB_INVALID');
    for (const entry of parsed.document.entries) {
      const text = texts.get(entry.key);
      if (!text) continue;
      const patch = legacy.get(entry.key);
      for (const field of entry.allFields) {
        const name = field.name.toLowerCase();
        const fieldValue = decodeValue(field.expression);
        const generated = text[name as keyof E1Text];
        const replacement =
          patch && fieldValue
            ? fieldValue.value.replace(legacyId, (match, base: string) =>
                base.toLowerCase() === patch.original ? patch.id : match,
              )
            : fieldValue?.value;
        if (!generated && replacement === fieldValue?.value) continue;
        if (!fieldValue) throw new Error('E1_FIELD_NOT_LITERAL');
        const depth =
          name === 'title'
            ? (/^\{+/u.exec(fieldValue.value)?.[0].length ?? 0)
            : 0;
        const value = generated
          ? '{'.repeat(depth) + generated + '}'.repeat(depth)
          : replacement!;
        parsed = setField(
          parsed.document,
          entry.key,
          field.name,
          encodeValue(value, fieldValue.style),
        );
        if (!parsed.ok) throw new Error('E1_FIELD_EDIT_FAILED');
      }
      const final = parsed.document.entries.find(
        ({ key }) => key === entry.key,
      )!;
      excerpts.set(
        entry.key,
        parsed.document.source.slice(final.span.start, final.span.end),
      );
    }
    files[file] = parsed.document.source;
  }
  const items = view.manifest.items.map((item) => {
    if (item.kind !== 'E1') return item;
    const injected = excerpts.get(item.citeKey);
    if (!injected) throw new Error('E1_PRIOR_BIB_ENTRY_MISSING');
    const updated = { ...item, injected };
    delete updated.note;
    return updated;
  });
  return {
    files,
    manifest: goldManifestSchema.parse({ ...view.manifest, items }),
  };
}

export async function runE1V7(file: string, mode: 'cold' | 'replay') {
  if (resolve(file) !== resolve(out, 'e1-generated.json'))
    throw new Error('E1_LEDGER_PATH_INVALID');
  const corpus = corpusSchema.parse(
    await loadJson('evals/benchmarks/reference-check/corpus.json'),
  );
  const development = corpus.papers
    .filter(({ split }) => split === 'development')
    .sort((a, b) => a.id.localeCompare(b.id));
  if (development.length !== 10) throw new Error('E1_DEVELOPMENT_INCOMPLETE');
  const inputs = await Promise.all(
    development.map(async ({ id }) => {
      const sources = await loadFromDisk(join(data, 'sources', id));
      const own = poolFrom(id, sources.sources).map(({ source }) =>
        entryFrom(source),
      );
      const dir = join(priorRoot, id);
      const [v0, v2] = await Promise.all(
        ['v0', 'v2'].map(async (view) => ({
          files: await readSources(join(dir, view)),
          manifest: goldManifestSchema.parse(
            await loadJson(join(dir, 'gold', view + '.json')),
          ),
        })),
      );
      const report = (await loadJson(
        join(dir, 'gold/report.json'),
      )) as BuiltPaper['reports'] & Pick<BuiltPaper, 'seed' | 'controls'>;
      const keymap = (await loadJson(
        join(dir, 'gold/keymap.json'),
      )) as BuiltPaper['keymap'];
      const prior: BuiltPaper = {
        ok: true,
        id,
        v0: v0!,
        v2: v2!,
        seed: report.seed,
        reports: { inject: report.inject, blind: report.blind },
        ...(report.controls ? { controls: report.controls } : {}),
        keymap,
      };
      return { prior, own, root: sources.root };
    }),
  );
  await checkBenchmarkLock(
    join(priorRoot, 'benchmark.lock.json'),
    'development',
    lockSplit(
      corpus.seed,
      inputs.map(({ prior }) => prior),
    ),
  );
  const snapshots = await Promise.all(
    ['ev06-hard-development-empirical.json', 'ev06-ev07-empirical.json'].map(
      (name) => loadJson(join(data, 'cache', name)),
    ),
  );
  const entries = inputs.flatMap(({ own }) => own);
  const evidence = fabricationEvidence(entries, snapshots);
  const known = new Set(
    [
      ...entries.map((entry) => literalField(entry, 'title')),
      ...snapshots.flatMap(knownTitles),
    ].map(normalizeText),
  );
  const names = new Set(
    entries.flatMap((entry) =>
      splitAuthors(literalField(entry, 'author')).flatMap(({ text }) => {
        const author = parsePerson(text);
        return author
          ? [author.family, author.given]
              .flatMap((name) => normalizeText(name).split(' '))
              .filter((word) => word.length > 2)
          : [];
      }),
    ),
  );
  const requests: E1Request[] = inputs.flatMap(({ prior, own, root }) => {
    const ownTitles = own
      .map((entry) => scrubContext(literalField(entry, 'title'), names))
      .filter(Boolean);
    return prior.v0.manifest.items
      .filter(({ kind }) => kind === 'E1')
      .map((item) => {
        const templateKey = /; template (.*?); field drops /.exec(
          item.note ?? '',
        )?.[1];
        const template = own.find(({ key }) => key === templateKey);
        if (!template) throw new Error('E1_PRIOR_TEMPLATE_MISSING');
        const current = entryFrom(item.injected);
        return {
          entry: prior.id + '/' + item.id,
          seed: prior.seed,
          sentence: scrubContext(
            citingSentence(prior.v0.files, item, root),
            names,
          ),
          ownTitles,
          templateTitle: literalField(template, 'title'),
          abstract: Boolean(
            literalField(template, 'abstract') &&
            literalField(current, 'abstract'),
          ),
          keywords: Boolean(
            literalField(template, 'keywords') &&
            literalField(current, 'keywords'),
          ),
        };
      });
  });
  if (requests.length !== 20) throw new Error('E1_DEVELOPMENT_INCOMPLETE');
  const generation = await buildE1Text(requests, file, mode, evidence, known);
  const legacySeen = new Set([
    ...entries.flatMap((entry) =>
      entry.fields.flatMap(({ expression }) => legacyMatches(expression)),
    ),
    ...snapshots.flatMap((snapshot) => legacyMatches(JSON.stringify(snapshot))),
  ]);
  const unchanged = new Set<string>();
  const results = inputs.map(({ prior }): BuiltPaper => {
    const v0Text = new Map<string, E1Text>();
    const v2Text = new Map<string, E1Text>();
    const v0Legacy = new Map<string, ReturnType<typeof legacyReplacement>>();
    const v2Legacy = new Map<string, ReturnType<typeof legacyReplacement>>();
    for (const item of prior.v0.manifest.items) {
      const id = prior.id + '/' + item.id;
      if (item.kind !== 'E1') {
        unchanged.add(id);
        continue;
      }
      const opaque = prior.keymap[item.citeKey]!;
      const content = generation.accepted.get(id)!;
      v0Text.set(item.citeKey, content);
      v2Text.set(opaque, content);
      const legacy = legacyReplacement(
        entryFrom(item.injected),
        legacySeen,
        createRng(prior.seed, 'EV05R5:legacy:' + item.id),
      );
      v0Legacy.set(item.citeKey, legacy);
      v2Legacy.set(opaque, legacy);
    }
    return {
      ...prior,
      v0: rewriteView(prior.v0, v0Text, v0Legacy),
      v2: rewriteView(prior.v2, v2Text, v2Legacy),
    };
  });
  const model =
    generation.model ??
    (await readBenchmarkLock(lockPath)).splits.development?.e1Generation?.model;
  if (!model) throw new Error('E1_LOCK_MODEL_MISSING');
  const lock = {
    ...lockSplit(corpus.seed, results),
    e1Generation: { model, existenceSnapshot: generation.snapshot },
  };
  const sheet = carrySpotCheck(
    await readFile(join(priorRoot, 'development-spotcheck.md'), 'utf8'),
    spotCheckSheet(results, corpus.seed),
    unchanged,
    false,
    await readFile(join(priorRoot, 'spotcheck-redo-development.md'), 'utf8'),
  );
  if (
    sheet.carried !== 26 ||
    sheet.redo.length !== 4 ||
    sheet.redo.some(({ kind }) => kind !== 'E1')
  )
    throw new Error('E1_SPOT_CHECK_MISMATCH');
  const artifacts = {
    'development-spotcheck.md': sheet.text,
    'spotcheck-redo-development.md': sheet.redoSheet,
    'spotcheck-redo-items.json': json({ items: sheet.redo }),
    'development-summary.md': summaryTable(results) + '\n',
    'development-e1-to-check.jsonl':
      fabricatedEntries(results)
        .map((entry) => JSON.stringify(entry))
        .join('\n') + '\n',
  };
  if (mode === 'replay') {
    await checkBenchmarkLock(lockPath, 'development', lock);
    for (const [id, paper] of Object.entries(lock.papers)) {
      for (const [name, expected] of Object.entries(paper.files)) {
        const bytes = await readFile(join(out, id, name));
        if (createHash('sha256').update(bytes).digest('hex') !== expected)
          throw new Error('E1_REPLAY_PAPER_MISMATCH ' + id + '/' + name);
      }
    }
    for (const [name, expected] of Object.entries(artifacts))
      if ((await readFile(join(out, name), 'utf8')) !== expected)
        throw new Error('E1_REPLAY_ARTIFACT_MISMATCH ' + name);
    console.log(
      'EV05R5 replay matched the development lock and generated sheets.',
    );
  } else {
    await assertSpotCheckWritable(
      join(out, 'development-spotcheck.md'),
      false,
      3,
    );
    await mkdir(out, { recursive: true });
    for (const result of results)
      await writePaper(join(out, result.id), result);
    for (const [name, value] of Object.entries(artifacts))
      await writeFile(join(out, name), value);
    await writeBenchmarkLock(lockPath, 'development', lock);
  }
  console.log(
    'EV05R5 ' +
      mode +
      ' carried=' +
      sheet.carried +
      ' redo=' +
      sheet.redo.length,
  );
  console.log('EV05R5 usage ' + JSON.stringify(generation.totals));
}
