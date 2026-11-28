import { createHash } from 'node:crypto';
import {
  lstat,
  mkdir,
  readFile,
  readdir,
  realpath,
  unlink,
  writeFile,
} from 'node:fs/promises';
import { join, resolve } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { parseArgs } from 'node:util';
import { z } from 'zod';
import { createArxivResolver } from '../../src/connectors/arxiv/index.js';
import { createCrossrefResolver } from '../../src/connectors/crossref/index.js';
import type {
  ReferenceResolver,
  ResolvedRecord,
} from '../../src/connectors/resolver.js';
import { workIdentifiers } from '../../src/references/audit/evidence.js';
import { parse as parseBibtex } from '../../src/references/bibtex/index.js';
import {
  matchRecord,
  normalizeText,
  referenceFromBibtex,
} from '../../src/references/match/index.js';
import type { ReferenceEntry } from '../../src/references/match/index.js';
import { createDiskResolutionCache } from '../../src/references/resolution-cache.js';
import { resolveReferences } from '../../src/references/resolve.js';
import type {
  PaperResolution,
  ReferenceInput,
  ResolutionAttempt,
} from '../../src/references/resolve.js';
import { draftInput } from '../../src/review-ui/contracts.js';
import { frozenRecords } from './citation-review-api.js';

const repoRoot = fileURLToPath(new URL('../../', import.meta.url));
const schemaVersion = 'citation-review-sources-build@1';
const hash = (value: Uint8Array | string) =>
  createHash('sha256').update(value).digest('hex');
const sha256 = z.string().regex(/^[a-f0-9]{64}$/u);
const protectedPath = (path: string) =>
  path
    .replaceAll('\\', '/')
    .split('/')
    .some((segment) => /^(?:gold|labels(?:[._-].*)?)$/iu.test(segment));
const windowsDevice = /^(?:con|prn|aux|nul|com[1-9]|lpt[1-9])(?:[.]|$)/iu;
const repoPath = z
  .string()
  .min(1)
  .max(240)
  .refine(
    (path) =>
      !protectedPath(path) &&
      !/[\\:%*?"<>|\p{Cc}]/u.test(path) &&
      path
        .split('/')
        .every(
          (segment) =>
            segment &&
            segment === segment.trim() &&
            !segment.endsWith('.') &&
            !windowsDevice.test(segment),
        ),
  );
const draftPath = repoPath.refine((path) => /\.(?:tex|bib)$/iu.test(path));
const outputPath = repoPath.refine(
  (path) => path.startsWith('results/') && path.endsWith('.json'),
);
const hashedFile = z.strictObject({ path: repoPath, sha256 });
const candidate = z.union([
  z.strictObject({
    doi: z
      .string()
      .regex(/^10\.\d{4,9}\/[^\s\\\x00-\x1f]+$/iu)
      .max(2048),
  }),
  z
    .strictObject({
      arxivId: z
        .string()
        .regex(
          /^(?:\d{4}\.\d{4,5}|[a-z-]+(?:\.[a-z]{2})?\/\d{7})(?:v[1-9]\d{0,4})?$/iu,
        ),
      version: z.int().min(1).max(99_999).optional(),
    })
    .refine(
      ({ arxivId, version }) =>
        version === undefined || !/v\d+$/iu.test(arxivId),
    ),
  z.strictObject({
    title: z
      .string()
      .min(1)
      .max(4000)
      .refine((title) => Boolean(normalizeText(title))),
  }),
]);

const buildSpec = z.strictObject({
  schemaVersion: z.literal(schemaVersion),
  case: z
    .strictObject({
      caseDir: repoPath.refine((path) => /^(?:evals|results)\//u.test(path)),
      rootFile: draftPath.refine((path) => /\.tex$/iu.test(path)),
      files: z
        .array(hashedFile.extend({ path: draftPath }))
        .min(1)
        .max(40),
    })
    .refine(
      ({ rootFile, files }) =>
        files.some(({ path }) => path === rootFile) &&
        new Set(files.map(({ path }) => path.toLowerCase())).size ===
          files.length,
    ),
  candidatePool: hashedFile.optional(),
  mode: z.enum(['cache-only', 'live']).default('cache-only'),
  cacheDir: repoPath.default('.tools/reference-check/cache'),
  output: z
    .strictObject({ snapshotPath: outputPath, reportPath: outputPath })
    .refine(
      ({ snapshotPath, reportPath }) =>
        snapshotPath.toLowerCase() !== reportPath.toLowerCase(),
    ),
  minimumDistractorRatio: z.number().finite().positive().default(5),
  declaredCounts: z
    .strictObject({
      nonBibGoldCandidates: z.int().nonnegative(),
      distractors: z.int().nonnegative(),
    })
    .optional(),
});

type BuildSpec = z.infer<typeof buildSpec>;
type SpecFile = BuildSpec['case']['files'][number];
type Exclusion =
  | 'ambiguous'
  | 'conflicting'
  | 'not-found'
  | 'cache-miss'
  | 'cache-error'
  | 'unreachable'
  | 'invalid-record';

class BuildError extends Error {}
const fail = (code: string): never => {
  throw new BuildError(code);
};
const errorCode = (error: unknown, code: string) =>
  error instanceof Error && 'code' in error && error.code === code;

async function directory(path: string, create = false) {
  let here = repoRoot;
  for (const segment of path.split('/').filter(Boolean)) {
    here = join(here, segment);
    if (create) {
      try {
        await mkdir(here, { mode: 0o700 });
      } catch (error) {
        if (!errorCode(error, 'EEXIST')) throw error;
      }
    }
    if (!(await lstat(here)).isDirectory())
      fail('SOURCE_BUILD_INVALID_DIRECTORY');
  }
  return here;
}

async function regularFile(path: string, maximumBytes: number) {
  const stats = await lstat(path);
  if (!stats.isFile() || stats.size > maximumBytes)
    fail('SOURCE_BUILD_INVALID_FILE');
  const bytes = await readFile(path);
  if (bytes.length > maximumBytes) fail('SOURCE_BUILD_INVALID_FILE');
  return bytes;
}

const decode = (bytes: Uint8Array, ignoreBOM = false) =>
  new TextDecoder('utf-8', { fatal: true, ignoreBOM }).decode(bytes);
const json = (bytes: Uint8Array): unknown => JSON.parse(decode(bytes));

async function checkedFile(path: string, item: SpecFile, limit: number) {
  const bytes = await regularFile(path, limit);
  if (hash(bytes) !== item.sha256) fail('SOURCE_BUILD_HASH_MISMATCH');
  return bytes;
}

async function loadSpec(path: string) {
  const absolute = resolve(path);
  if (protectedPath(absolute) || protectedPath(await realpath(absolute)))
    fail('SOURCE_BUILD_PROTECTED_PATH');
  return buildSpec.parse(json(await regularFile(absolute, 2_000_000)));
}

async function loadBib(item: BuildSpec['case']): Promise<ReferenceInput[]> {
  const root = await directory(item.caseDir);
  const remaining = new Map(item.files.map((file) => [file.path, file]));
  const sources: Record<string, string> = {};
  let size = 0;
  async function scan(folder: string, prefix: string) {
    for (const entry of await readdir(folder, { withFileTypes: true })) {
      const path = prefix + entry.name;
      if (!repoPath.safeParse(path).success || entry.isSymbolicLink())
        fail('SOURCE_BUILD_INVALID_CASE');
      const absolute = join(folder, entry.name);
      if (entry.isDirectory()) {
        await scan(absolute, path + '/');
        continue;
      }
      const listed = remaining.get(path);
      if (!listed || !entry.isFile()) return fail('SOURCE_BUILD_INVALID_CASE');
      const bytes = await checkedFile(absolute, listed, 1_000_000);
      size += bytes.length;
      if (size > 1_000_000) return fail('SOURCE_BUILD_INVALID_CASE');
      sources[path] = decode(bytes, true);
      remaining.delete(path);
    }
  }
  await scan(root, '');
  if (
    remaining.size ||
    !draftInput.safeParse({ root: item.rootFile, sources }).success
  )
    fail('SOURCE_BUILD_INVALID_CASE');

  return item.files.flatMap(({ path }) => {
    if (!/\.bib$/iu.test(path)) return [];
    const parsed = parseBibtex(sources[path]!);
    if (!parsed.ok || parsed.document.warnings.length)
      return fail('SOURCE_BUILD_INVALID_BIB');
    return parsed.document.entries.map((entry) => ({
      key: entry.key,
      file: path,
      reference: referenceFromBibtex(entry),
    }));
  });
}

async function loadPool(
  item: BuildSpec['candidatePool'],
): Promise<ReferenceInput[]> {
  if (!item) return [];
  const parent = await directory(
    item.path.substring(0, item.path.lastIndexOf('/') + 1),
  );
  const bytes = await checkedFile(
    join(parent, item.path.split('/').at(-1)!),
    item,
    4_194_304,
  );
  const pool = z.array(candidate).max(1000).parse(json(bytes));
  return pool.map((entry, index) => {
    let reference: ReferenceEntry;
    if ('arxivId' in entry) {
      const { arxivId, version } = entry;
      reference = {
        arxivId: version === undefined ? arxivId : arxivId + 'v' + version,
      };
    } else reference = entry;
    return { key: String(index + 1), file: 'candidate-pool', reference };
  });
}

function identity(value: { doi?: string | null; arxivId?: string | null }) {
  const ids = workIdentifiers(value);
  const doi = ids.find((id) => id.startsWith('doi:'));
  const arxiv = ids.filter((id) => id.startsWith('arxiv:'));
  return {
    doi,
    arxivBase: arxiv[0],
    arxivPin: arxiv[1],
    aliases: [doi, arxiv[0]].filter((id): id is string => id !== undefined),
  };
}
type Identity = ReturnType<typeof identity>;
const different = (
  a: string | number | null | undefined,
  b: string | number | null | undefined,
) => a !== undefined && a !== null && b !== undefined && b !== null && a !== b;
const identifiersConflict = (a: Identity, b: Identity) =>
  different(a.doi, b.doi) ||
  different(a.arxivBase, b.arxivBase) ||
  different(a.arxivPin, b.arxivPin);
const sharesIdentity = (a: Identity, b: Identity) =>
  a.aliases.some((id) => b.aliases.includes(id));
function exact(requested: Identity, observed: Identity) {
  return (
    requested.aliases.length > 0 &&
    requested.aliases.every((id) => observed.aliases.includes(id)) &&
    (!requested.arxivPin || requested.arxivPin === observed.arxivPin)
  );
}

type VerifiedRecord = {
  record: ResolvedRecord;
  identity: Identity;
  oversizeAbstract: string | undefined;
};
function projectRecord(record: ResolvedRecord): VerifiedRecord | undefined {
  const ids = identity(record);
  if (!ids.aliases.length || (record.arxivId && !ids.arxivBase)) return;
  const {
    title,
    authors,
    year,
    venue,
    type,
    doi,
    arxivId,
    source,
    sourceUrl,
    retrievedAt,
    abstract,
  } = record;
  const large =
    typeof abstract === 'string' &&
    Buffer.byteLength(abstract, 'utf8') > 12_000;
  const projection = frozenRecords.shape.records.element.safeParse({
    title,
    authors,
    year,
    venue,
    type,
    doi,
    arxivId: ids.arxivPin ? ids.arxivPin.slice('arxiv:'.length) : arxivId,
    source,
    sourceUrl,
    retrievedAt,
    ...(!large && abstract !== undefined ? { abstract } : {}),
  });
  if (!projection.success) return;
  const { abstract: checkedAbstract, ...validated } = projection.data;
  return {
    record:
      checkedAbstract === undefined
        ? validated
        : { ...validated, abstract: checkedAbstract },
    identity: ids,
    oversizeAbstract:
      large && typeof abstract === 'string' ? hash(abstract) : undefined,
  };
}

function groupWorks<T extends VerifiedRecord>(records: readonly T[]): T[][] {
  const roots = records.map((_, index) => index);
  function root(index: number) {
    while (roots[index] !== index) {
      roots[index] = roots[roots[index]!]!;
      index = roots[index]!;
    }
    return index;
  }
  const byAlias = new Map<string, number>();
  records.forEach(({ identity }, index) => {
    for (const alias of identity.aliases) {
      const previous = byAlias.get(alias);
      if (previous !== undefined) roots[root(index)] = root(previous);
      else byAlias.set(alias, index);
    }
  });
  const groups = new Map<number, T[]>();
  records.forEach((record, index) => {
    const id = root(index);
    const group = groups.get(id);
    if (group) group.push(record);
    else groups.set(id, [record]);
  });
  return [...groups.values()];
}

function conflicting(records: readonly VerifiedRecord[]) {
  const known = new Map<number, string | number>();
  for (const { identity, record } of records) {
    const fields = [
      identity.doi,
      identity.arxivBase,
      identity.arxivPin,
      normalizeText(record.title),
      record.authors.length
        ? record.authors.map(normalizeText).join('|')
        : undefined,
      record.year,
    ];
    for (const [index, field] of fields.entries()) {
      if (field === undefined || field === null) continue;
      const previous = known.get(index);
      if (different(previous, field)) return true;
      known.set(index, field);
    }
  }
  return false;
}

const compare = (left: string, right: string) =>
  left < right ? -1 : left > right ? 1 : 0;
function choose(records: readonly VerifiedRecord[]) {
  return [...records].sort(
    (a, b) =>
      Number(Boolean(b.identity.arxivPin)) -
        Number(Boolean(a.identity.arxivPin)) ||
      b.identity.aliases.length - a.identity.aliases.length ||
      Number(typeof b.record.abstract === 'string') -
        Number(typeof a.record.abstract === 'string') ||
      compare(JSON.stringify(a.record), JSON.stringify(b.record)),
  )[0]!;
}

function noCandidates(attempts: readonly ResolutionAttempt[]): Exclusion {
  if (attempts.some(({ cache }) => cache === 'error')) return 'cache-error';
  if (attempts.some(({ problem }) => problem === 'cache-miss'))
    return 'cache-miss';
  if (
    attempts.some(
      ({ result }) =>
        result?.status === 'unreachable' && result.reason !== 'unsupported-id',
    )
  )
    return 'unreachable';
  return 'not-found';
}

type Resolution =
  { records: VerifiedRecord[] } | { reason: Exclusion; blocked?: string[] };

function verify(
  reference: ReferenceEntry,
  indexes: PaperResolution['entries'][number]['indexes'],
): Resolution {
  const attempts = indexes.flatMap(({ attempts }) => attempts);
  const requested = identity(reference);
  const records: VerifiedRecord[] = [];
  const observed: VerifiedRecord[] = [];
  let found = false;
  let invalid = false;
  let idConflict = false;
  for (const attempt of attempts) {
    if (attempt.result?.status !== 'found') continue;
    found = true;
    for (const record of attempt.result.records) {
      const projected = projectRecord(record);
      if (!projected) {
        invalid = true;
        continue;
      }
      const ids = projected.identity;
      const match = matchRecord(reference, record);
      const overlaps = sharesIdentity(requested, ids);
      const relevant = overlaps || match.classification !== 'no-match';
      if (
        (attempt.query.method === 'id' &&
          identifiersConflict(identity(attempt.query.input), ids)) ||
        (relevant && identifiersConflict(requested, ids))
      ) {
        idConflict = true;
      }
      observed.push(projected);
      const exactId = exact(requested, ids);
      const verified =
        (exactId && match.differences.length === 0) ||
        (match.classification === 'match' && requested.aliases.length === 0);
      if (verified && !identifiersConflict(requested, ids))
        records.push(projected);
    }
  }
  if (idConflict) return { reason: 'conflicting' };
  if (!records.length)
    return {
      reason: invalid
        ? 'invalid-record'
        : found
          ? 'ambiguous'
          : noCandidates(attempts),
    };
  const groups = groupWorks(records);
  if (groups.length > 1) return { reason: 'ambiguous' };
  const related = observed.filter((record) =>
    records.some((accepted) =>
      sharesIdentity(record.identity, accepted.identity),
    ),
  );
  if (conflicting(related))
    return {
      reason: 'conflicting',
      blocked: related.flatMap(({ identity }) => identity.aliases),
    };
  return { records };
}

type Origin = { track: 'bib' | 'pool'; input: ReferenceInput };
type Selected = VerifiedRecord & { origin: Origin };
type Excluded = { origin: Origin; reason: Exclusion };

function collect(
  report: PaperResolution,
  input: readonly ReferenceInput[],
  track: Origin['track'],
) {
  return report.entries.map(({ indexes }, index) => {
    const origin: Origin = { track, input: input[index]! };
    return { origin, result: verify(origin.input.reference, indexes) };
  });
}

const offlineResolver: ReferenceResolver = {
  async lookupById() {
    throw new Error('SOURCE_BUILD_CACHE_ONLY_DISPATCH');
  },
  async lookupByEntry() {
    throw new Error('SOURCE_BUILD_CACHE_ONLY_DISPATCH');
  },
};
type Resolvers = { crossref: ReferenceResolver; arxiv: ReferenceResolver };

async function outputFile(path: string) {
  const parent = await directory(
    path.substring(0, path.lastIndexOf('/')),
    true,
  );
  const absolute = join(parent, path.split('/').at(-1)!);
  try {
    await lstat(absolute);
    return fail('SOURCE_BUILD_OUTPUT_EXISTS');
  } catch (error) {
    if (!errorCode(error, 'ENOENT')) throw error;
    return absolute;
  }
}

const encode = (value: unknown) => JSON.stringify(value, null, 2) + '\n';

async function execute(options: {
  specPath: string;
  live?: boolean;
  resolvers?: Resolvers;
  stdout?: (text: string) => void;
}) {
  const spec = await loadSpec(options.specPath);
  if ((spec.mode === 'live') !== (options.live === true))
    fail('SOURCE_BUILD_LIVE_FLAG_MISMATCH');

  const bib = await loadBib(spec.case);
  const pool = await loadPool(spec.candidatePool);
  const cacheOnly = spec.mode === 'cache-only';
  const cache = createDiskResolutionCache(
    await directory(spec.cacheDir, !cacheOnly),
  );
  const resolvers =
    options.resolvers ??
    (cacheOnly
      ? { crossref: offlineResolver, arxiv: offlineResolver }
      : { crossref: createCrossrefResolver(), arxiv: createArxivResolver() });
  const dependencies = { resolvers, cache };
  const fromBib = await resolveReferences(bib, dependencies, { cacheOnly });
  const fromPool = await resolveReferences(pool, dependencies, { cacheOnly });
  const choices = [
    ...collect(fromBib, bib, 'bib'),
    ...collect(fromPool, pool, 'pool'),
  ];

  const excluded: Excluded[] = [];
  const selected: Selected[] = [];
  const blocked = new Set<string>();
  for (const { origin, result } of choices) {
    if ('records' in result)
      selected.push(...result.records.map((record) => ({ ...record, origin })));
    else {
      excluded.push({ origin, reason: result.reason });
      for (const id of result.blocked ?? []) blocked.add(id);
    }
  }

  const resolved = new Set<Origin>();
  const final: { canonicalId: string; record: ResolvedRecord }[] = [];
  const oversized = new Set<string>();
  const bibAliases = new Set(
    bib.flatMap(({ reference }) => identity(reference).aliases),
  );
  let addedByPool = 0;
  for (const group of groupWorks(selected)) {
    const origins = [...new Set(group.map(({ origin }) => origin))];
    if (
      conflicting(group) ||
      group.some(({ identity }) =>
        identity.aliases.some((id) => blocked.has(id)),
      )
    ) {
      excluded.push(
        ...origins.map((origin) => ({
          origin,
          reason: 'conflicting' as const,
        })),
      );
      continue;
    }
    for (const origin of origins) resolved.add(origin);
    for (const { record, oversizeAbstract } of group)
      if (oversizeAbstract)
        oversized.add(JSON.stringify(record) + '\n' + oversizeAbstract);
    const selected = choose(group);
    const canonicalId =
      selected.identity.doi ??
      selected.identity.arxivPin ??
      selected.identity.arxivBase!;
    final.push({ canonicalId, record: selected.record });
    const alreadyCited =
      origins.some(({ track }) => track === 'bib') ||
      group.some(
        ({ identity, record }) =>
          identity.aliases.some((id) => bibAliases.has(id)) ||
          bib.some(
            ({ reference }) =>
              matchRecord(reference, record).classification === 'match',
          ),
      );
    if (!alreadyCited) addedByPool++;
  }
  final.sort((a, b) => compare(a.canonicalId, b.canonicalId));

  const declarations = spec.declaredCounts;
  const poolTooSmall =
    Boolean(
      spec.candidatePool || (declarations?.nonBibGoldCandidates ?? 0) > 0,
    ) && addedByPool === 0;
  const warnings: string[] = [];
  if (spec.candidatePool && !declarations)
    warnings.push('DISTRACTOR_COUNTS_UNDECLARED');
  if (
    declarations &&
    declarations.distractors <
      declarations.nonBibGoldCandidates * spec.minimumDistractorRatio
  )
    warnings.push('DISTRACTOR_RATIO_BELOW_MINIMUM');
  if (oversized.size) warnings.push('OVERSIZED_ABSTRACTS_DROPPED');

  function trackCounts(track: Origin['track'], total: number) {
    const entries = excluded.filter(({ origin }) => origin.track === track);
    const excludedByReason: Partial<Record<Exclusion, number>> = {};
    for (const { reason } of entries)
      excludedByReason[reason] = (excludedByReason[reason] ?? 0) + 1;
    return {
      total,
      resolved: [...resolved].filter((origin) => origin.track === track).length,
      excludedByReason,
      exclusions: entries.map(({ origin, reason }) => ({
        ...(track === 'bib'
          ? { file: origin.input.file, key: origin.input.key }
          : { item: Number(origin.input.key) }),
        reason,
      })),
    };
  }

  const report = {
    schemaVersion,
    status: poolTooSmall ? 'refused' : 'built',
    ...(poolTooSmall
      ? { reason: 'SOURCE_BUILD_POOL_NO_ADDITIONAL_WORKS' }
      : {}),
    mode: spec.mode,
    bib: trackCounts('bib', bib.length),
    pool: { ...trackCounts('pool', pool.length), additionalWorks: addedByPool },
    finalRecordCount: final.length,
    oversizedAbstractsDropped: oversized.size,
    ...(declarations ? { declaredCounts: declarations } : {}),
    minimumDistractorRatio: spec.minimumDistractorRatio,
    warnings,
  };
  const reportPath = await outputFile(spec.output.reportPath);
  if (poolTooSmall) {
    await writeFile(reportPath, encode(report), { flag: 'wx', mode: 0o600 });
    return fail('SOURCE_BUILD_POOL_NO_ADDITIONAL_WORKS');
  }
  const bytes = encode(
    frozenRecords.parse({
      schemaVersion: 'citation-review-sources@1',
      records: final.map(({ record }) => record),
    }),
  );
  const snapshotSha256 = hash(bytes);
  const snapshotPath = await outputFile(spec.output.snapshotPath);
  await writeFile(snapshotPath, bytes, { flag: 'wx', mode: 0o600 });
  try {
    await writeFile(reportPath, encode({ ...report, snapshotSha256 }), {
      flag: 'wx',
      mode: 0o600,
    });
  } catch (error) {
    await unlink(snapshotPath).catch(() => {});
    throw error;
  }
  (options.stdout ?? ((text) => process.stdout.write(text)))(
    encode({ sha256: snapshotSha256 }),
  );
  return { sha256: snapshotSha256 };
}

export async function buildCitationReviewSources(
  options: Parameters<typeof execute>[0],
) {
  try {
    return await execute(options);
  } catch (error) {
    if (error instanceof BuildError) throw error;
    if (error instanceof z.ZodError || error instanceof SyntaxError)
      return fail('SOURCE_BUILD_INVALID_INPUT');
    return fail('SOURCE_BUILD_FAILED');
  }
}

async function main(args: string[]) {
  const { positionals, values } = parseArgs({
    args,
    options: { live: { type: 'boolean' } },
    strict: true,
    allowPositionals: true,
  });
  if (positionals.length !== 1) fail('SOURCE_BUILD_USAGE');
  const specPath = positionals[0]!;
  await buildCitationReviewSources({ specPath, live: values.live === true });
}

if (import.meta.url === pathToFileURL(process.argv[1] ?? '').href)
  main(process.argv.slice(2)).catch((error: unknown) => {
    process.stderr.write(
      (error instanceof BuildError ? error.message : 'SOURCE_BUILD_FAILED') +
        '\n',
    );
    process.exitCode = 1;
  });
