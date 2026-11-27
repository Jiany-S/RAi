import { createHash } from 'node:crypto';
import { mkdir, readFile, writeFile } from 'node:fs/promises';
import { join, resolve } from 'node:path';
import { isDeepStrictEqual } from 'node:util';
import {
  parse,
  removeField,
  setField,
  type Entry,
} from '../../../src/references/bibtex/index.js';
import { locate } from '../../../src/references/latex/index.js';
import {
  assertSpotCheckWritable,
  buildSplit,
  carrySpotCheck,
  checkBenchmarkLock,
  fabricatedEntries,
  loadFromDisk,
  lockSplit,
  readBenchmarkLock,
  renameFabricatedV0,
  spotCheckSheet,
  summaryTable,
  writeBenchmarkLock,
  writePaper,
  type BuiltPaper,
  type BuildOptions,
} from './build.js';
import { corpusSchema } from './corpus/sample.js';
import {
  correctedGivenNames,
  expectedVolume,
  finalE1Key,
  identifierYears,
  organizationTokens,
  replaceGivenNames,
  validGivenName,
} from './e1-consistency.js';
import {
  buildE1Text,
  scrubContext,
  titleTokens,
  type E1Request,
  type E1Text,
} from './e1-generation.js';
import { decodeValue, encodeValue } from './inject/bibvalue.js';
import { poolFrom, readSources } from './inject/cli.js';
import {
  fabricationEvidence,
  literalField,
  surnamesOf,
} from './inject/fabricate.js';
import { normalizeText, splitAuthors } from './inject/metadata.js';
import { keyPart, parsePerson } from './inject/names.js';
import { createRng, type Rng } from './inject/rng.js';
import {
  goldManifestSchema,
  type GoldItem,
  type GoldManifest,
} from './schema.js';

const data = '.tools/reference-check';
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
  extras: ReadonlyMap<
    string,
    { fields: ReadonlyMap<string, string>; names: ReadonlyMap<number, string> }
  > = new Map(),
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
      const extra = extras.get(entry.key);
      for (const field of entry.allFields) {
        const name = field.name.toLowerCase();
        const fieldValue = decodeValue(field.expression);
        const generated =
          name === 'author' && fieldValue && extra?.names.size
            ? replaceGivenNames(fieldValue.value, extra.names)
            : (text[name as keyof E1Text] ?? extra?.fields.get(name));
        const replacement =
          patch && fieldValue
            ? fieldValue.value.replace(legacyId, (match, base: string) =>
                base.toLowerCase() === patch.original ? patch.id : match,
              )
            : fieldValue?.value;
        if (generated === undefined && replacement === fieldValue?.value)
          continue;
        if (generated === '') {
          parsed = removeField(parsed.document, entry.key, field.name);
          if (!parsed.ok) throw new Error('E1_FIELD_EDIT_FAILED');
          continue;
        }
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

export async function runE1V7(
  file: string,
  mode: 'cold' | 'replay',
  version: 'v7' | 'v7b' | 'v8',
) {
  const v8 = version === 'v8';
  const v7b = version === 'v7b';
  const fixFields = v8 || v7b;
  const priorRoot = join(data, fixFields ? 'benchmark-v7' : 'benchmark-v6');
  const templateRoot = join(data, 'benchmark-v6');
  const out = join(data, 'benchmark-' + version);
  const lockPath = join(out, 'benchmark.lock.json');
  if (v7b && mode !== 'replay') throw new Error('E1_V7B_REQUIRES_REPLAY');
  if (resolve(file) !== resolve(v7b ? priorRoot : out, 'e1-generated.json'))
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
      const templateManifest = fixFields
        ? goldManifestSchema.parse(
            await loadJson(join(templateRoot, id, 'gold/v0.json')),
          )
        : prior.v0.manifest;
      return { prior, own, root: sources.root, sources, templateManifest };
    }),
  );
  const priorLockPath = join(priorRoot, 'benchmark.lock.json');
  const priorGeneration = fixFields
    ? (await readBenchmarkLock(priorLockPath)).splits.development?.e1Generation
    : undefined;
  await checkBenchmarkLock(priorLockPath, 'development', {
    ...lockSplit(
      corpus.seed,
      inputs.map(({ prior }) => prior),
    ),
    ...(priorGeneration ? { e1Generation: priorGeneration } : {}),
  });
  const snapshots = await Promise.all(
    ['ev06-hard-development-empirical.json', 'ev06-ev07-empirical.json'].map(
      (name) => loadJson(join(data, 'cache', name)),
    ),
  );
  const entries = inputs.flatMap(({ own }) => own);
  const titleSnapshots = v8
    ? [
        ...snapshots,
        await loadJson(join(data, 'cache', 'ev05r5-e1-existence.json')),
      ]
    : snapshots;
  const evidence = fabricationEvidence(entries, titleSnapshots);
  const known = new Set(
    [
      ...entries.map((entry) => literalField(entry, 'title')),
      ...titleSnapshots.flatMap(knownTitles),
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
  const donors = new Map<string, string>();
  if (fixFields) {
    const first = new Map<
      string,
      NonNullable<BuildOptions['templateFirst']> extends ReadonlyMap<
        string,
        infer T
      >
        ? T
        : never
    >();
    for (const paper of development) {
      const base = join(data, 'benchmark-v3', paper.id, 'gold');
      const manifest = goldManifestSchema.parse(
        await loadJson(join(base, 'v2.json')),
      );
      const map = (await loadJson(
        join(base, 'keymap.json'),
      )) as BuiltPaper['keymap'];
      const ordinary = new Set(
        manifest.items
          .filter(({ kind }) => kind === 'control')
          .map(({ citeKey }) => citeKey),
      );
      first.set(paper.id, {
        ordinary: new Set(
          Object.entries(map)
            .filter(([, opaque]) => ordinary.has(opaque))
            .map(([key]) => key),
        ),
        manuscriptYear: Number(paper.created.slice(0, 4)),
        manuscriptDate: paper.created,
      });
    }
    const rebuilt = await buildSplit(corpus, {
      split: 'development',
      realistic: true,
      fluentContent: true,
      templateFirst: first,
      fabricationSnapshots: snapshots,
      load: (paper) =>
        Promise.resolve(
          inputs.find(({ prior }) => prior.id === paper.id)!.sources,
        ),
      e1Donor: (paper, key, donor) => {
        donors.set(paper + '/' + key, donor);
      },
    });
    for (const result of rebuilt) {
      if (!result.ok) throw new Error('E1_DONOR_REPLAY_FAILED ' + result.id);
      const { templateManifest } = inputs.find(
        ({ prior }) => prior.id === result.id,
      )!;
      const select = (manifest: GoldManifest) =>
        manifest.items.filter(({ kind }) => kind === 'E1');
      if (
        !isDeepStrictEqual(select(templateManifest), select(result.v0.manifest))
      )
        throw new Error('E1_DONOR_PROVENANCE_MISMATCH ' + result.id);
    }
  }
  const organizations = organizationTokens(entries);
  const corrections = new Map<
    string,
    { fields: Map<string, string>; names: Map<number, string> }
  >();
  const requests: E1Request[] = inputs.flatMap(
    ({ prior, own, root, templateManifest }) => {
      const ownTitles = v8
        ? []
        : own
            .map((entry) => scrubContext(literalField(entry, 'title'), names))
            .filter(Boolean);
      return prior.v0.manifest.items
        .filter(({ kind }) => kind === 'E1')
        .map((item) => {
          const templateKey = /; template (.*?); field drops /.exec(
            templateManifest.items.find(({ id }) => id === item.id)?.note ?? '',
          )?.[1];
          const template = own.find(({ key }) => key === templateKey);
          if (!template) throw new Error('E1_PRIOR_TEMPLATE_MISSING');
          const current = entryFrom(item.injected);
          if (fixFields) {
            const donor = own.find(
              ({ key }) => key === donors.get(prior.id + '/' + item.citeKey),
            );
            if (!donor)
              throw new Error('E1_DONOR_MISSING ' + prior.id + '/' + item.id);
            const fields = new Map<string, string>();
            const volume = expectedVolume(current, donor, entries);
            if (literalField(current, 'volume') !== volume)
              fields.set('volume', volume);
            const issueFields = v8
              ? ['number', 'articleno', 'article-number', 'eid']
              : ['number'];
            for (const field of issueFields) {
              const actual = literalField(current, field);
              const original = literalField(donor, field);
              if (actual && actual !== original) fields.set(field, original);
            }
            const names = correctedGivenNames(
              current,
              own,
              entries,
              organizations,
              createRng(prior.seed, 'EV05R5d:given:' + item.id),
            );
            corrections.set(prior.id + '/' + item.id, { fields, names });
          }
          return {
            entry: prior.id + '/' + item.id,
            seed: prior.seed,
            sentence: scrubContext(
              citingSentence(prior.v0.files, item, root),
              names,
            ),
            ownTitles,
            ...(v8
              ? {
                  venueContext: {
                    type: current.type,
                    venue:
                      [
                        'journal',
                        'booktitle',
                        'howpublished',
                        'institution',
                        'school',
                        'publisher',
                      ]
                        .map((field) => literalField(current, field))
                        .find(Boolean) ?? '',
                    year: Number(literalField(current, 'year')),
                  },
                }
              : {}),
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
    },
  );
  if (requests.length !== 20) throw new Error('E1_DEVELOPMENT_INCOMPLETE');
  if (v8 && mode === 'cold') {
    await mkdir(out, { recursive: true });
    try {
      await writeFile(
        file,
        await readFile(join(priorRoot, 'e1-generated.json')),
        { flag: 'wx' },
      );
    } catch (error) {
      if ((error as NodeJS.ErrnoException).code !== 'EEXIST') throw error;
    }
  }
  const generation = await buildE1Text(
    requests,
    file,
    mode,
    evidence,
    known,
    v8 ? join(data, 'cache', 'ev05r5d-e1-existence.json') : undefined,
  );
  const legacySeen = new Set([
    ...entries.flatMap((entry) =>
      entry.fields.flatMap(({ expression }) => legacyMatches(expression)),
    ),
    ...snapshots.flatMap((snapshot) => legacyMatches(JSON.stringify(snapshot))),
  ]);
  const unchanged = new Set<string>();
  const retainAssisted = new Set<string>();
  const consistency: {
    item: string;
    volumeYear: boolean;
    arxivYear: boolean;
    givenNames: boolean;
    keyTitle: boolean;
  }[] = [];
  const results = inputs.map(({ prior, own, root }): BuiltPaper => {
    const v0Text = new Map<string, E1Text>();
    const v2Text = new Map<string, E1Text>();
    const v0Legacy = new Map<string, ReturnType<typeof legacyReplacement>>();
    const v2Legacy = new Map<string, ReturnType<typeof legacyReplacement>>();
    const v0Extras = new Map<
      string,
      NonNullable<ReturnType<typeof corrections.get>>
    >();
    const v2Extras = new Map<
      string,
      NonNullable<ReturnType<typeof corrections.get>>
    >();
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
      if (fixFields) {
        const extra = corrections.get(id)!;
        v0Extras.set(item.citeKey, extra);
        v2Extras.set(opaque, extra);
        continue;
      }
      const legacy = legacyReplacement(
        entryFrom(item.injected),
        legacySeen,
        createRng(prior.seed, 'EV05R5:legacy:' + item.id),
      );
      v0Legacy.set(item.citeKey, legacy);
      v2Legacy.set(opaque, legacy);
    }
    const patched = {
      ...prior,
      v0: rewriteView(prior.v0, v0Text, v0Legacy, v0Extras),
      v2: rewriteView(prior.v2, v2Text, v2Legacy, v2Extras),
    };
    if (!fixFields) return patched;
    const project = locate(patched.v0.files, root ? { root } : {});
    if (!project.ok) throw new Error('E1_PRIOR_CITATIONS_INVALID');
    const taken = new Set([
      ...Object.keys(prior.keymap),
      ...own.map(({ key }) => key),
      ...project.project.citations.map(({ key }) => key),
    ]);
    const renames: Record<string, string> = {};
    for (const item of patched.v0.manifest.items.filter(
      ({ kind }) => kind === 'E1',
    )) {
      const entry = entryFrom(item.injected);
      if (v7b) {
        const original = entryFrom(
          prior.v0.manifest.items.find(({ id }) => id === item.id)!.injected,
        );
        const fields = (record: Entry) =>
          record.allFields
            .filter(({ name }) => !/^(?:author|volume|number)$/i.test(name))
            .map(({ name, expression }) => [name, expression]);
        if (
          entry.type === original.type &&
          isDeepStrictEqual(fields(entry), fields(original)) &&
          isDeepStrictEqual(
            surnamesOf(literalField(entry, 'author')),
            surnamesOf(literalField(original, 'author')),
          )
        )
          retainAssisted.add(prior.id + '/' + item.id);
      }
      const donor = own.find(
        ({ key }) => key === donors.get(prior.id + '/' + item.citeKey),
      )!;
      const cite = project.project.citations.find(
        ({ key }) => key === item.citeKey,
      )!;
      const canWiden = !project.project.citations.some(
        (other) =>
          other.file === cite.file &&
          other.keyLocation.line === cite.keyLocation.line &&
          other.keySpan.start > cite.keySpan.start,
      );
      const title = literalField(entry, 'title');
      const next = finalE1Key(item.citeKey, title, taken, canWiden);
      taken.add(next.key);
      renames[item.citeKey] = next.key;
      consistency.push({
        item: prior.id + '/' + item.id,
        volumeYear:
          literalField(entry, 'volume') ===
          expectedVolume(entry, donor, entries),
        arxivYear: identifierYears(entry, Number(literalField(entry, 'year'))),
        givenNames: splitAuthors(literalField(entry, 'author')).every(
          ({ text }) =>
            /^\s*others\s*$/i.test(text) ||
            validGivenName(parsePerson(text)?.given ?? '', organizations),
        ),
        keyTitle:
          next.key.slice(next.prefix.length).startsWith(next.word) &&
          titleTokens(title).map(keyPart).includes(next.word),
      });
    }
    return {
      ...patched,
      ...renameFabricatedV0(
        patched.v0.files,
        patched.v0.manifest,
        patched.keymap,
        renames,
        root,
        true,
      ),
    };
  });
  const model =
    generation.model ??
    (v7b ? priorGeneration?.model : undefined) ??
    (await readBenchmarkLock(lockPath)).splits.development?.e1Generation?.model;
  if (!model) throw new Error('E1_LOCK_MODEL_MISSING');
  const lock = {
    ...lockSplit(corpus.seed, results),
    e1Generation: {
      model,
      existenceSnapshot: generation.snapshot,
      ...(v7b
        ? { method: 'v7-bibliography-context-with-field-fixes' as const }
        : {}),
      ...(v8 ? { fallbacks: generation.fallbacks } : {}),
      ...(generation.fallbackSnapshot
        ? { fallbackSnapshot: generation.fallbackSnapshot }
        : {}),
    },
  };
  const sheet = carrySpotCheck(
    await readFile(join(priorRoot, 'development-spotcheck.md'), 'utf8'),
    spotCheckSheet(results, corpus.seed),
    unchanged,
    false,
    await readFile(join(priorRoot, 'spotcheck-redo-development.md'), 'utf8'),
    v7b ? retainAssisted : undefined,
  );
  if (
    sheet.carried !== 26 ||
    sheet.redo.length !== 4 ||
    sheet.redo.some(({ kind }) => kind !== 'E1')
  )
    throw new Error('E1_SPOT_CHECK_MISMATCH');
  const artifacts = {
    ...(fixFields
      ? {
          'e1-consistency.json': json({
            disagreements: Object.fromEntries(
              (
                ['volumeYear', 'arxivYear', 'givenNames', 'keyTitle'] as const
              ).map((check) => [
                check,
                consistency.filter((row) => !row[check]).length,
              ]),
            ),
            entries: consistency,
          }),
        }
      : {}),
    'development-spotcheck.md': sheet.text,
    'spotcheck-redo-development.md': sheet.redoSheet,
    'spotcheck-redo-items.json': json({ items: sheet.redo }),
    'development-summary.md': summaryTable(results) + '\n',
    'development-e1-to-check.jsonl':
      fabricatedEntries(results)
        .map((entry) => JSON.stringify(entry))
        .join('\n') + '\n',
  };
  const firstV7bReplay =
    v7b &&
    (await readBenchmarkLock(lockPath).then(
      () => false,
      (error: unknown) => {
        if ((error as NodeJS.ErrnoException).code === 'ENOENT') return true;
        throw error;
      },
    ));
  if (mode === 'replay' && !firstV7bReplay) {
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
  if (
    consistency.some(
      ({ volumeYear, arxivYear, givenNames, keyTitle }) =>
        !volumeYear || !arxivYear || !givenNames || !keyTitle,
    )
  )
    throw new Error('E1_CONSISTENCY_GATE_FAILED');
}
