import { execFileSync } from 'node:child_process';
import { mkdir, readFile, writeFile } from 'node:fs/promises';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { parseArgs, isDeepStrictEqual } from 'node:util';
import { z } from 'zod';
import {
  additionsSchema,
  ADDITIONS_SCHEMA_VERSION,
} from '../../benchmarks/reference-check/additions/schema.js';
import {
  createReplayCache,
  withSnapshotCapture,
  type CaptureCache,
  type ReplayCache,
} from '../../benchmarks/reference-check/run/cache.js';
import {
  createGuardedResolver,
  denyListSchema,
  withIsolatedView,
} from '../../benchmarks/reference-check/run/leak-guard.js';
import { writeRunLog } from '../../benchmarks/reference-check/run/log.js';
import {
  systemsSchema,
  type SystemSpec,
} from '../../benchmarks/reference-check/run/systems.js';
import {
  paperIdSchema,
  systemVerdictsSchema,
  VERDICTS_SCHEMA_VERSION,
} from '../../benchmarks/reference-check/schema.js';
import { bm25Topical } from './bm25-topical.js';
import { cocitation, rank } from './cocitation.js';
import { publicMetadata } from './http/public.js';
import { readProject, references, type Query } from './input.js';
import { lookupAbstain } from './lookup-abstain.js';
import { lookupNaive } from './lookup-naive.js';
import { popular } from './popular.js';
import { uncitedClaim } from './uncited-claim.js';

const repo = fileURLToPath(new URL('../../../', import.meta.url));
const data = join(repo, '.tools/reference-check');
const viewSchema = z.enum(['V2', 'silent', 'control']);
const cacheModeSchema = z.enum(['cold', 'replay']);
const readJson = async (path: string): Promise<unknown> =>
  JSON.parse(await readFile(path, 'utf8'));
const json = (value: unknown) => JSON.stringify(value, null, 2) + '\n';

async function systems(cacheMode: SystemSpec['cacheMode']) {
  const template = z
    .array(z.record(z.string(), z.unknown()))
    .parse(
      await readJson(
        join(repo, 'evals/benchmarks/reference-check/run/systems.json'),
      ),
    );
  const commit = execFileSync('git', ['rev-parse', 'HEAD'], {
    cwd: repo,
    encoding: 'utf8',
  }).trim();
  return systemsSchema.parse(
    template.map((system) => ({ ...system, commit, cacheMode })),
  );
}

async function execute(
  path: string,
  spec: SystemSpec,
  paper: { id: string; version: number },
  view: z.infer<typeof viewSchema>,
  request: Query,
  started: number,
) {
  const project = await readProject(path);
  const entries = references(project);
  const shared = {
    system: { name: spec.name, version: spec.version },
    paper,
    run: 1,
  };
  const usage = () => ({
    inputTokens: 0,
    cachedInputTokens: 0,
    outputTokens: 0,
    searches: 0,
    usd: 0,
    seconds: (performance.now() - started) / 1000,
    fetchedUrls: [],
  });

  if (view === 'V2') {
    const references =
      spec.name === 'lookup-abstain'
        ? await lookupAbstain(entries, request)
        : spec.name === 'lookup-naive'
          ? await lookupNaive(entries, request)
          : bm25Topical(entries, project.citations);
    return systemVerdictsSchema.parse({
      ...shared,
      schemaVersion: VERDICTS_SCHEMA_VERSION,
      view,
      references,
      usage: usage(),
    });
  }
  const cited = new Set(
    project.citations.filter(({ inText }) => inText).map(({ key }) => key),
  );
  const candidates = await cocitation(
    entries.filter(({ key }) => cited.has(key)),
    request,
  );
  const ranked = rank(candidates, 'count');
  return additionsSchema.parse({
    ...shared,
    schemaVersion: ADDITIONS_SCHEMA_VERSION,
    mode: view,
    paperWide:
      spec.name === 'popular'
        ? popular(candidates)
        : spec.name === 'cocitation'
          ? ranked
          : [],
    gaps: spec.name === 'uncited-claim' ? uncitedClaim(project, ranked) : [],
    usage: usage(),
  });
}

async function main() {
  const { values } = parseArgs({
    options: {
      system: { type: 'string' },
      'gold-root': { type: 'string' },
      'mask-root': { type: 'string' },
      paper: { type: 'string' },
      view: { type: 'string' },
      cache: { type: 'string' },
      snapshot: { type: 'string' },
      resume: { type: 'boolean' },
      out: { type: 'string' },
    },
  });
  if (!values.system || !values['gold-root'] || !values.snapshot)
    throw new Error(
      'Usage: --system <name|all> --gold-root <dir> --paper <id> --view <V2|silent|control> --cache <cold|replay> --snapshot <path>',
    );
  const cacheMode = cacheModeSchema.parse(values.cache);
  const requestedView = viewSchema.parse(values.view);
  const id = paperIdSchema.parse(values.paper);
  const corpus = z
    .object({
      papers: z.array(
        z.object({
          id: paperIdSchema,
          version: z.number().int().positive(),
          split: z.string(),
        }),
      ),
    })
    .parse(
      await readJson(
        join(repo, 'evals/benchmarks/reference-check/corpus.json'),
      ),
    );
  const record = corpus.papers.find((paper) => paper.id === id);
  if (!record || record.split !== 'development')
    throw new Error('BASELINE_REQUIRES_DEVELOPMENT_PAPER');

  const paper = { id, version: record.version };
  const registry = await systems(cacheMode);
  const all = values.system === 'all';
  const selected = all
    ? registry
    : registry.filter(({ name }) => name === values.system);
  if (!selected.length) throw new Error('UNKNOWN_BASELINE');
  const goldRoot = resolve(values['gold-root']);
  const maskRoot = values['mask-root']
    ? resolve(values['mask-root'])
    : requestedView === 'V2'
      ? join(data, 'benchmark-mask')
      : goldRoot;
  const deny = denyListSchema.parse(
    await readJson(join(maskRoot, id, 'gold', 'deny.json')),
  );
  const injectionRoot =
    requestedView === 'V2' ? goldRoot : join(data, 'benchmark');
  const out = resolve(values.out ?? join(data, 'baseline-runs'));
  const snapshot = resolve(values.snapshot);
  const live = cacheMode === 'cold' ? publicMetadata() : undefined;
  const modeOut = join(out, cacheMode);
  const registryPath = join(modeOut, 'systems.json');
  let matches = 0;
  async function run(cache: CaptureCache | ReplayCache) {
    for (const spec of selected) {
      const additions = spec.outputs.includes('additions');
      const view = all
        ? additions
          ? requestedView === 'V2'
            ? 'silent'
            : requestedView
          : 'V2'
        : requestedView;
      if (additions === (view === 'V2'))
        throw new Error('BASELINE_VIEW_MISMATCH');
      const input = join(
        view === 'V2' ? injectionRoot : maskRoot,
        id,
        view.toLowerCase(),
      );
      const started = performance.now();
      const guard = createGuardedResolver({
        deny,
        cache,
        ...(live
          ? {
              resolver: live.resolver,
              signal: live.signal,
              openAlexAuthenticated: live.openAlexAuthenticated,
            }
          : {}),
      });
      const output = await withIsolatedView(input, (path) =>
        execute(
          path,
          spec,
          paper,
          view,
          live ? (query) => live.request(query, guard.resolve) : guard.resolve,
          started,
        ),
      );
      await guard.finish();
      const log = guard.runLog({
        system: output.system,
        paper,
        run: output.run,
      });
      const outputSuffix = join(spec.name, id, view, 'run-1.json');
      const outputPath = join(modeOut, outputSuffix);
      await mkdir(dirname(outputPath), { recursive: true });
      await writeFile(outputPath, json(output));
      await writeRunLog(outputPath, log);
      const count =
        'references' in output
          ? output.references.length
          : output.paperWide.length + output.gaps.length;
      process.stdout.write(
        spec.name +
          ' ' +
          count +
          ' records ' +
          JSON.stringify(log.requests) +
          (spec.name === 'lookup-naive' ? ' ' + output.system.version : '') +
          '\n',
      );

      if (cacheMode === 'replay' && all) {
        const schema =
          'references' in output ? systemVerdictsSchema : additionsSchema;
        const cold = schema.parse(
          await readJson(join(out, 'cold', outputSuffix)),
        );
        if (
          !isDeepStrictEqual(
            { ...cold, usage: null },
            { ...output, usage: null },
          )
        )
          throw new Error('REPLAY_OUTPUT_DIFFERS ' + spec.name);
        matches++;
      }
    }
    await writeFile(registryPath, json(registry));
    if (matches)
      process.stdout.write(
        'Replay records matched for ' + matches + ' systems.\n',
      );
  }
  try {
    if (cacheMode === 'cold') {
      await withSnapshotCapture(snapshot, run, {
        resume: values.resume ?? false,
        openAlexAuthenticated: live?.openAlexAuthenticated ?? false,
      });
      const { snapshot: captured } = createReplayCache(
        await readJson(snapshot),
      );
      process.stdout.write(
        'Snapshot ' +
          snapshot +
          ' ' +
          captured.sha256 +
          ' ' +
          JSON.stringify(captured.outages) +
          '\n',
      );
    } else {
      await run(createReplayCache(await readJson(snapshot)));
    }
  } finally {
    if (live) {
      process.stdout.write('HTTP ' + JSON.stringify(live.counts()) + '\n');
      if (live.rateLimits().length)
        process.stdout.write(
          'HTTP 429 ' + JSON.stringify(live.rateLimits()) + '\n',
        );
    }
  }
}

if (
  process.argv[1] &&
  resolve(process.argv[1]) === fileURLToPath(import.meta.url)
) {
  main().catch((error: unknown) => {
    // Error messages from untrusted responses may contain titles. Print only our codes.
    const code =
      error instanceof Error &&
      /^[A-Z][A-Z0-9_]*(?: [a-z0-9-]+)?$/.test(error.message)
        ? error.message
        : 'BASELINE_RUN_FAILED';
    process.stderr.write(code + '\n');
    process.exitCode = 1;
  });
}
