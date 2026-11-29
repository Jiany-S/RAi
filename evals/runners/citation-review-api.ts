import { execFile } from 'node:child_process';
import { createHash, randomUUID } from 'node:crypto';
import {
  lstat,
  mkdir,
  mkdtemp,
  readFile,
  readdir,
  rmdir,
  stat,
  unlink,
  writeFile,
} from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { dirname, isAbsolute, join } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { promisify } from 'node:util';
import { Client } from '@modelcontextprotocol/sdk/client/index.js';
import { InMemoryTransport } from '@modelcontextprotocol/sdk/inMemory.js';
import { z } from 'zod';
import type {
  ReferenceResolver,
  ResolvedRecord,
} from '../../src/connectors/resolver.js';
import { createCitationReviewServer } from '../../src/mcp/tools/citation-review.js';
import type { ModelAdapter } from '../../src/models/contracts.js';
import {
  createOpenRouterModel,
  OPENROUTER_INPUT_TOKEN_CEILING,
  OPENROUTER_MAX_BODY_BYTES,
} from '../../src/models/openrouter.js';
import { createProjectSpendLedger } from '../../src/models/project-spend.js';
import type {
  ProjectSpendLedger,
  ProjectSpendSnapshot,
} from '../../src/models/project-spend.js';
import {
  candidateFromRecord,
  workIdentifiers,
} from '../../src/references/audit/evidence.js';
import { normalizeText } from '../../src/references/match/index.js';
import { draftInput } from '../../src/review-ui/contracts.js';
import {
  deterministicEvidencePort,
  ReviewSessions,
} from '../../src/review-ui/service.js';
import { runCitationReviewAgent } from '../agents/citation-review.js';
import { genericCitationReviewInstruction } from '../agents/citation-review-instruction.js';
import { citationReviewViewVersion } from '../agents/citation-review-views.js';
import {
  matchedSettings,
  offlinePairVersion,
  pairDigest,
} from '../benchmarks/citation-review/pair-provenance.js';
import {
  capacityProfiles,
  packagedInstruction,
} from './citation-review-capacity.js';

import {
  createSnapshotSearch,
  snapshotDiscoveryConfig,
} from './citation-review-search.js';

const version = 'citation-review-api-run@1';
export const PRIVATE_ARTIFACT_VERSION = 'citation-review-api-private@1';
const repoRoot = fileURLToPath(new URL('../../', import.meta.url));
const git = promisify(execFile);
const inputTokenCeiling = OPENROUTER_INPUT_TOKEN_CEILING;
const hash = (value: Uint8Array) =>
  createHash('sha256').update(value).digest('hex');
const sha256 = z.string().regex(/^[a-f0-9]{64}$/u);
const note = z.string().trim().min(1).max(4000);
const spend = z.number().finite().nonnegative();
// Ignore one floating-point unit when comparing sums of USD amounts.
const exceedsUsd = (value: number, limit: number) =>
  value - limit > Number.EPSILON * Math.max(value, limit);
const windowsDevice = /^(?:con|prn|aux|nul|com[1-9]|lpt[1-9])(?:[.]|$)/iu;
const repoPath = z
  .string()
  .min(1)
  .max(240)
  .refine(
    (path) =>
      !/[\\:%*?"<>|\p{Cc}]/u.test(path) &&
      path
        .split('/')
        .every(
          (name) =>
            name.length > 0 &&
            name === name.trim() &&
            !name.endsWith('.') &&
            name.toLowerCase() !== 'gold' &&
            !windowsDevice.test(name),
        ),
  );
const filePath = repoPath.refine((path) => /\.(?:tex|bib)$/iu.test(path));
const price = z.strictObject({
  usdPerMillionTokens: z.number().finite().positive().max(1000),
  verifiedAt: z.iso.date(),
  priceSource: z.url({ protocol: /^https?$/u }),
});

const limitsSchema = z.strictObject({
  maxModelSteps: z.int().min(1).max(400),
  maxToolCalls: z.int().min(3).max(800),
  deadlineMs: z.int().min(1).max(1_800_000),
  maxContextBytes: z.int().min(1000).max(96_000),
  maxObservationBytes: z.int().min(1000).max(64_000),
  maxBatchParagraphs: z.int().min(1).max(20),
  maxToolResultBytes: z.int().min(1000).max(4_000_000),
  maxOutputTokens: z.int().min(16).max(4096),
});

const defaults = {
  maxModelSteps: 20,
  maxToolCalls: 40,
  deadlineMs: 60_000,
  maxContextBytes: 24_000,
  maxObservationBytes: 4_500,
  maxBatchParagraphs: 4,
  maxToolResultBytes: 2_000_000,
  maxOutputTokens: 2048,
};

const caseSchema = z
  .strictObject({
    caseId: z
      .string()
      .regex(/^[a-zA-Z0-9][a-zA-Z0-9._-]{0,127}$/u)
      .refine((id) => !windowsDevice.test(id)),
    caseDir: repoPath.refine((path) => /^(?:evals|results)\//u.test(path)),
    rootFile: filePath.refine((path) => /\.tex$/iu.test(path)),
    files: z
      .array(z.strictObject({ path: filePath, sha256 }))
      .min(1)
      .max(40),
  })
  .refine(
    ({ rootFile, files }) =>
      files.some(({ path }) => path === rootFile) &&
      new Set(files.map(({ path }) => path.toLowerCase())).size ===
        files.length,
  );

export const apiRunManifestSchema = z
  .strictObject({
    schemaVersion: z.literal(version),
    comparison: z.literal(offlinePairVersion).optional(),
    model: z.strictObject({
      id: z
        .string()
        .max(200)
        .regex(/^[a-z0-9-]+\/[a-zA-Z0-9._-]+$/u)
        .refine((id) => !id.startsWith('openrouter/')),
      provider: z.string().regex(/^[a-zA-Z0-9._/-]{1,150}$/u),
    }),
    pricing: z.strictObject({ input: price, output: price }),
    profile: z.enum(['default', 'whole-paper-40k']),
    limits: limitsSchema.partial().optional(),
    maxBodyBytes: z.int().min(4_000).max(OPENROUTER_MAX_BODY_BYTES).optional(),
    perCaseUsdCeiling: spend,
    ledger: z
      .strictObject({
        path: note.refine(isAbsolute),
        projectCapUsd: spend.lt(100),
        recordedPriorSpendUsd: spend.max(100_000),
        priorSpendProvenance: note,
        allocationUsd: spend.positive(),
        allocationProvenance: note,
        create: z.boolean().default(false),
      })
      .refine(
        ({ allocationUsd, projectCapUsd, recordedPriorSpendUsd }) =>
          recordedPriorSpendUsd < projectCapUsd &&
          !exceedsUsd(recordedPriorSpendUsd + allocationUsd, projectCapUsd),
      ),
    sourceAccess: z.discriminatedUnion('mode', [
      z.strictObject({ mode: z.literal('none') }),
      z.strictObject({
        mode: z.literal('frozen-snapshot'),
        path: repoPath,
        sha256,
      }),
    ]),
    template: z.strictObject({
      id: z.string().regex(/^[a-zA-Z0-9._-]{1,160}$/u),
      citationCommand: z.enum(['cite', 'citep', 'parencite', 'autocite']),
      punctuation: z.enum(['before', 'after']),
      required: z
        .array(z.enum(['authors', 'year', 'venue']))
        .max(3)
        .refine((fields) => new Set(fields).size === fields.length),
    }),
    condition: z.enum(['generic', 'rai']),
    cases: z.array(caseSchema).min(1).max(1000),
    outputDir: repoPath.refine(
      (path) => path === 'results' || path.startsWith('results/'),
    ),
  })
  .refine(
    ({ cases }) =>
      new Set(cases.map(({ caseId }) => caseId.toLowerCase())).size ===
      cases.length,
  );

/** Comparison-critical financial settings, recorded without changing admission or model calls. */
export const apiRunComparisonSchema = z.strictObject({
  schemaVersion: z.literal('citation-review-comparison@1'),
  pricing: apiRunManifestSchema.shape.pricing,
  perCaseUsdCeiling: apiRunManifestSchema.shape.perCaseUsdCeiling,
});

type Manifest = z.infer<typeof apiRunManifestSchema>;

export function runComparisonSettings(
  manifest: Manifest,
): z.infer<typeof apiRunComparisonSchema> {
  return {
    schemaVersion: 'citation-review-comparison@1',
    pricing: manifest.pricing,
    perCaseUsdCeiling: manifest.perCaseUsdCeiling,
  };
}
type Draft = z.infer<typeof draftInput>;

export const frozenRecords = z.strictObject({
  schemaVersion: z.literal('citation-review-sources@1'),
  records: z
    .array(
      z.strictObject({
        title: note,
        authors: z.array(note).max(500),
        year: z.int().nullable(),
        venue: note.nullable(),
        type: note,
        doi: note.nullable(),
        arxivId: note.nullable(),
        source: note,
        sourceUrl: z.url({ protocol: /^https?$/u }),
        retrievedAt: z.iso.datetime({ offset: true }),
        abstract: z.string().nullable().optional(),
      }),
    )
    .max(10_000),
});

class RunnerError extends Error {}
const fail = (code: string): never => {
  throw new RunnerError(code);
};

function existsError(error: unknown, code: string) {
  return error instanceof Error && 'code' in error && error.code === code;
}

function json(bytes: Uint8Array): unknown {
  return JSON.parse(new TextDecoder('utf-8', { fatal: true }).decode(bytes));
}

function contains(
  value: unknown,
  predicate: (text: string, isKey: boolean) => boolean,
): boolean {
  if (typeof value === 'string') return predicate(value, false);
  if (value === null || typeof value !== 'object') return false;
  return Object.entries(value).some(
    ([name, child]) => predicate(name, true) || contains(child, predicate),
  );
}

function secretIn(value: unknown, key: string) {
  return contains(value, (text) => text.includes(key));
}

async function loadManifest(path: string, key: string) {
  try {
    const bytes = await readFile(path);
    const raw = json(bytes);
    if (
      contains(
        raw,
        (text, isKey) =>
          text.includes(key) ||
          (isKey &&
            /(?:apikey|openrouterkey|accesskey|secret|password|credential|token|authorization|bearer)/iu.test(
              text.replace(/[^a-z]/giu, ''),
            ) &&
            text !== 'maxOutputTokens' &&
            text !== 'usdPerMillionTokens'),
      )
    )
      fail('INVALID_API_RUN_MANIFEST');
    const manifest = apiRunManifestSchema.parse(raw);
    return { manifest, manifestSha256: hash(bytes) };
  } catch {
    return fail('INVALID_API_RUN_MANIFEST');
  }
}

/** Verify every directory component without following links outside the input or output tree. */
async function directory(
  path: string,
  mode: 'read' | 'create' | 'validate' = 'read',
) {
  let location = repoRoot;
  for (const segment of path.split('/').filter(Boolean)) {
    location = join(location, segment);
    if (mode === 'create') {
      try {
        await mkdir(location, { mode: 0o700 });
      } catch (error) {
        if (!existsError(error, 'EEXIST')) throw error;
      }
    }
    try {
      if (!(await lstat(location)).isDirectory()) fail('INVALID_RUN_DIRECTORY');
    } catch (error) {
      if (mode === 'validate' && existsError(error, 'ENOENT')) return location;
      throw error;
    }
  }
  return location;
}

async function verifyDraft(item: Manifest['cases'][number]): Promise<Draft> {
  try {
    const root = await directory(item.caseDir);
    const remaining = new Map(
      item.files.map(({ path, sha256 }) => [path, sha256]),
    );
    const sources: Record<string, string> = {};
    async function scan(folder: string, prefix: string) {
      for (const entry of await readdir(folder, { withFileTypes: true })) {
        const file = prefix + entry.name;
        if (!repoPath.safeParse(file).success || entry.isSymbolicLink())
          fail('INVALID_API_RUN_DRAFT');
        const full = join(folder, entry.name);
        if (entry.isDirectory()) {
          await scan(full, file + '/');
          continue;
        }
        const expected = remaining.get(file);
        if (
          !entry.isFile() ||
          !expected ||
          (await lstat(full)).size > 1_000_000
        )
          fail('INVALID_API_RUN_DRAFT');
        const bytes = await readFile(full);
        if (hash(bytes) !== expected) fail('INVALID_API_RUN_DRAFT');
        sources[file] = new TextDecoder('utf-8', {
          fatal: true,
          ignoreBOM: true,
        }).decode(bytes);
        remaining.delete(file);
      }
    }
    await scan(root, '');
    if (remaining.size) fail('INVALID_API_RUN_DRAFT');
    return draftInput.parse({ root: item.rootFile, sources });
  } catch {
    return fail('INVALID_API_RUN_DRAFT');
  }
}

async function loadEvidence(access: Manifest['sourceAccess'], key: string) {
  if (access.mode === 'none') return undefined;
  try {
    const segments = access.path.split('/');
    const basename = segments.pop()!;
    const path = join(await directory(segments.join('/')), basename);
    if (!(await lstat(path)).isFile()) fail('INVALID_API_SOURCE_SNAPSHOT');
    const bytes = await readFile(path);
    if (hash(bytes) !== access.sha256) fail('INVALID_API_SOURCE_SNAPSHOT');
    const snapshot = frozenRecords.parse(json(bytes));
    const records: ResolvedRecord[] = snapshot.records.map(
      ({ abstract, ...record }) =>
        abstract === undefined ? record : { ...record, abstract },
    );
    if (secretIn(records, key)) fail('INVALID_API_SOURCE_SNAPSHOT');

    const byIdentifier = records.map((record) => ({
      record,
      ids: workIdentifiers(record),
    }));
    const result = (matches: typeof records) =>
      matches.length
        ? { status: 'found' as const, records: structuredClone(matches) }
        : { status: 'not-found' as const };
    const resolver: ReferenceResolver = {
      async lookupById(input) {
        const requested = workIdentifiers(input);
        const exactArxiv = requested.find(
          (id) => id.startsWith('arxiv:') && /v\d+$/u.test(id),
        );
        const ids = exactArxiv
          ? requested.filter(
              (id) => !id.startsWith('arxiv:') || id === exactArxiv,
            )
          : requested;
        return result(
          byIdentifier
            .filter(
              ({ ids: observed }) =>
                ids.length > 0 && ids.every((id) => observed.includes(id)),
            )
            .map(({ record }) => record),
        );
      },
      async lookupByEntry({ title }) {
        const wanted = title ? normalizeText(title) : '';
        return result(
          records.filter(
            (record) => wanted && normalizeText(record.title) === wanted,
          ),
        );
      },
    };
    const search = createSnapshotSearch(records);
    return deterministicEvidencePort({
      resolution: {
        resolvers: { crossref: resolver, arxiv: resolver },
        cache: { read: async () => undefined, write: async () => {} },
      },
      async discover(terms, signal) {
        signal.throwIfAborted();
        return search(terms).map(candidateFromRecord);
      },
    });
  } catch {
    return fail('INVALID_API_SOURCE_SNAPSHOT');
  }
}

async function ledgerFile(path: string) {
  try {
    const entry = await lstat(path);
    if (!entry.isFile()) fail('INVALID_API_LEDGER_FILE');
    return entry;
  } catch (error) {
    if (!existsError(error, 'ENOENT')) return fail('INVALID_API_LEDGER_FILE');
    return undefined;
  }
}

async function openLedger(settings: Manifest['ledger']) {
  const exists = await ledgerFile(settings.path);
  if (settings.create && exists) fail('API_LEDGER_ALREADY_EXISTS');
  if (!settings.create && !exists) fail('API_LEDGER_MISSING');
  return constructLedger(settings);
}

async function constructLedger(settings: Manifest['ledger']) {
  try {
    return await createProjectSpendLedger({
      path: settings.path,
      capUsd: settings.projectCapUsd,
      priorSpentUsd: settings.recordedPriorSpendUsd,
    });
  } catch {
    // The ledger intentionally sanitizes underlying configuration and I/O errors.
    return fail('API_LEDGER_OPEN_FAILED');
  }
}

function ready(snapshot: ProjectSpendSnapshot, recordedPriorSpendUsd: number) {
  if (snapshot.priorSpentUsd < recordedPriorSpendUsd)
    fail('API_LEDGER_PRIOR_SPEND_MISMATCH');
  if (
    snapshot.blocked ||
    snapshot.spentUsd === null ||
    snapshot.entries.some(
      ({ state }) =>
        state === 'reserved' || state === 'dispatched' || state === 'uncertain',
    )
  )
    fail('API_LEDGER_NOT_READY');
  return snapshot;
}

async function ledgerSnapshot(ledger: ProjectSpendLedger) {
  try {
    return await ledger.snapshot();
  } catch {
    return fail('API_LEDGER_SNAPSHOT_FAILED');
  }
}

async function dryRunLedger(settings: Manifest['ledger']) {
  const existing = await ledgerFile(settings.path);
  const prior = settings.recordedPriorSpendUsd;
  if (settings.create) {
    if (existing) fail('API_LEDGER_ALREADY_EXISTS');
    try {
      if (!(await stat(dirname(settings.path))).isDirectory())
        fail('API_LEDGER_PARENT_MISSING');
    } catch {
      return fail('API_LEDGER_PARENT_MISSING');
    }
    return {
      ledger: 'would-create',
      remainingProjectHeadroomUsd: settings.projectCapUsd - prior,
      remainingAllocationHeadroomUsd: settings.allocationUsd,
    };
  }
  if (!existing) return fail('API_LEDGER_MISSING');
  if (existing.size > 2_000_000) return fail('API_LEDGER_OPEN_FAILED');

  // The existing constructor rewrites its input, so validate a private copy.
  let temporary: string | undefined;
  let copy: string | undefined;
  try {
    const bytes = await readFile(settings.path);
    if (bytes.length > 2_000_000) fail('API_LEDGER_OPEN_FAILED');
    temporary = await mkdtemp(join(tmpdir(), 'rai-ledger-check-'));
    copy = join(temporary, 'state.json');
    await writeFile(copy, bytes, { flag: 'wx', mode: 0o600 });
    const ledger = await constructLedger({ ...settings, path: copy });
    const snapshot = ready(await ledgerSnapshot(ledger), prior);
    return {
      ledger: 'existing',
      remainingProjectHeadroomUsd: snapshot.capUsd - snapshot.committedUsd,
      remainingAllocationHeadroomUsd:
        settings.allocationUsd -
        (snapshot.committedUsd - snapshot.priorSpentUsd),
    };
  } catch (error) {
    if (error instanceof RunnerError) throw error;
    return fail('API_LEDGER_OPEN_FAILED');
  } finally {
    if (copy) await unlink(copy).catch(() => {});
    if (temporary) await rmdir(temporary).catch(() => {});
  }
}

type Selection = Parameters<
  typeof createOpenRouterModel
>[0]['configuration']['models']['small'];
const reservation = (selection: Selection, outputTokens: number) =>
  (selection.inputTokenCeiling * selection.inputUsdPerMillionTokens +
    outputTokens * selection.outputUsdPerMillionTokens) /
  1_000_000;

function meteredModel(options: {
  apiKey: string;
  selection: Selection;
  ledger: ProjectSpendLedger;
  maxBodyBytes: number;
  perCaseUsdCeiling: number;
  transport: typeof fetch;
}) {
  type Step = {
    reservationUsd: number;
    dispatched: boolean;
    usd: number | null;
  };
  const steps: Step[] = [];
  let pending: Promise<unknown> | undefined;
  let ledgerError = false;
  let known = 0;
  const wrapped =
    <Args extends unknown[], Result>(
      action: (...args: Args) => Promise<Result>,
    ) =>
    async (...args: Args) => {
      try {
        return await action(...args);
      } catch {
        ledgerError = true;
        return fail('API_LEDGER_TRANSITION_FAILED');
      }
    };
  const ledger: ProjectSpendLedger = {
    reserve: wrapped(options.ledger.reserve),
    markDispatched: wrapped(options.ledger.markDispatched),
    releaseUndispatched: wrapped(options.ledger.releaseUndispatched),
    markUncertain: wrapped(options.ledger.markUncertain),
    settle: wrapped(async (id, usd, breach) => {
      await options.ledger.settle(id, usd, breach);
      steps.at(-1)!.usd = usd;
    }),
    snapshot: wrapped(options.ledger.snapshot),
  };
  const adapter = createOpenRouterModel({
    apiKey: options.apiKey,
    configuration: {
      models: {
        small: options.selection,
        mid: options.selection,
        flagship: options.selection,
      },
    },
    ledger,
    maxBodyBytes: options.maxBodyBytes,
    fetch: async (...args) => {
      steps.at(-1)!.dispatched = true;
      return options.transport(...args);
    },
  });
  const model: ModelAdapter = {
    async complete(request) {
      const step: Step = {
        reservationUsd: reservation(options.selection, request.maxOutputTokens),
        dispatched: false,
        usd: 0,
      };
      steps.push(step);
      if (known + step.reservationUsd > options.perCaseUsdCeiling)
        return { status: 'budget-exhausted' };
      step.usd = null;
      const dispatch = adapter.complete(request).then((result) => {
        if (!step.dispatched) step.usd = 0;
        if (step.usd !== null) known += step.usd;
        if (
          result.status === 'completed' &&
          (step.usd === null || result.text.includes(options.apiKey))
        )
          return { status: 'unavailable', reason: 'invalid-response' } as const;
        return result;
      });
      pending = dispatch;
      return dispatch;
    },
  };
  return {
    model,
    steps,
    async settled() {
      // The controller can return on its deadline while the adapter finalizes the ledger.
      await pending;
    },
    usd: () => (steps.some(({ usd }) => usd === null) ? null : known),
    ledgerError: () => ledgerError,
  };
}

async function runCase(input: {
  draft: Draft;
  evidence: Awaited<ReturnType<typeof loadEvidence>>;
  manifest: Manifest;
  instruction: Parameters<typeof runCitationReviewAgent>[0]['instruction'];
  limits: typeof defaults;
  meter: ReturnType<typeof meteredModel>;
}) {
  const sessions = new ReviewSessions({
    template: input.manifest.template,
    ...(input.evidence ? { evidence: input.evidence } : {}),
  });
  const server = createCitationReviewServer(sessions);
  const client = new Client({
    name: 'citation-review-api-runner',
    version: '1',
  });
  const [left, right] = InMemoryTransport.createLinkedPair();
  try {
    await server.connect(right);
    await client.connect(left);
    return await runCitationReviewAgent({
      draft: input.draft,
      model: input.meter.model,
      tools: {
        listTools: (signal) => client.listTools({}, { signal }),
        callTool: (request, signal) =>
          client.callTool(request, undefined, { signal }),
      },
      instruction: input.instruction,
      capturePairProvenance: Boolean(input.manifest.comparison),
      limits: input.limits,
    });
  } finally {
    await input.meter.settled();
    await Promise.allSettled([client.close(), server.close()]);
    sessions.close();
  }
}

async function gitOutput(args: string[]) {
  try {
    const result = await git('git', args, {
      cwd: repoRoot,
      windowsHide: true,
      timeout: 10_000,
    });
    return result.stdout.trim();
  } catch {
    return fail('API_GIT_CHECK_FAILED');
  }
}

async function pairImplementationSha256() {
  const paths = [
    ...new Set(
      (
        await gitOutput([
          'ls-files',
          '--cached',
          '--others',
          '--exclude-standard',
          '-z',
          '--',
          'src',
          'evals/agents',
          'evals/runners',
          'evals/benchmarks/citation-review/pair-provenance.ts',
          'plugins/rai-citation-review/skills/review-citations',
          'package.json',
          'tsconfig.json',
        ])
      )
        .split('\0')
        .filter(
          (path) =>
            /\.(?:ts|json)$/u.test(path) ||
            path.startsWith(
              'plugins/rai-citation-review/skills/review-citations/',
            ),
        ),
    ),
  ].sort();
  // The inventory excludes dataset, label, secret and result directories.
  const files: [string, string][] = [];
  for (const path of paths) {
    if (!repoPath.safeParse(path).success)
      fail('API_PAIR_IMPLEMENTATION_UNVERIFIED');
    const file = join(repoRoot, path);
    if (!(await lstat(file)).isFile())
      fail('API_PAIR_IMPLEMENTATION_UNVERIFIED');
    files.push([path, hash(await readFile(file))]);
  }
  return pairDigest(files);
}

function safeJson(value: unknown, key: string) {
  if (secretIn(value, key)) return fail('API_CREDENTIAL_IN_OUTPUT');
  return JSON.stringify(value, null, 2) + '\n';
}

async function saveArtifacts(
  outputDir: string,
  runId: string,
  caseId: string,
  shared: Record<string, unknown>,
  report: unknown,
  key: string,
) {
  const privateBytes = Buffer.from(
    safeJson(
      {
        schemaVersion: PRIVATE_ARTIFACT_VERSION,
        runId,
        caseId,
        report,
      },
      key,
    ),
    'utf8',
  );
  const sharedJson = safeJson(
    { ...shared, privateArtifactSha256: hash(privateBytes) },
    key,
  );
  try {
    const [sharedDir, privateDir] = await Promise.all([
      directory(outputDir + '/runs/' + runId, 'create'),
      directory(outputDir + '/private/' + runId, 'create'),
    ]);
    const filename = caseId + '.json';
    await writeFile(join(privateDir, filename), privateBytes, {
      flag: 'wx',
      mode: 0o600,
    });
    await writeFile(join(sharedDir, filename), sharedJson, {
      flag: 'wx',
      mode: 0o600,
    });
  } catch {
    fail('API_ARTIFACT_WRITE_FAILED');
  }
}

export function effectiveRunSettings(manifest: Manifest) {
  const profile = capacityProfiles[manifest.profile];
  const limits = limitsSchema.parse({
    ...defaults,
    ...profile.limits,
    ...manifest.limits,
  });
  return {
    limits,
    maxBodyBytes: manifest.maxBodyBytes ?? profile.maxBodyBytes,
    bodyAdmissionCeilingBytes: OPENROUTER_MAX_BODY_BYTES,
    viewVersion: citationReviewViewVersion,
  };
}

async function execute(options: {
  manifestPath: string;
  apiKey?: string;
  dryRun?: boolean;
  transport?: typeof fetch;
  stdout?: (text: string) => void;
}) {
  const key = options.apiKey;
  if (!key || !/^[\x21-\x7e]{1,512}$/u.test(key))
    return fail('OPENROUTER_API_KEY_REQUIRED');
  const { manifest, manifestSha256 } = await loadManifest(
    options.manifestPath,
    key,
  );
  if (manifest.comparison && manifest.sourceAccess.mode !== 'frozen-snapshot')
    fail('API_OFFLINE_PAIR_REQUIRES_FROZEN_SNAPSHOT');
  if (manifest.comparison && !options.dryRun && !options.transport)
    fail('API_OFFLINE_PAIR_REQUIRES_INJECTED_TRANSPORT');
  if (!options.dryRun && manifest.sourceAccess.mode === 'none')
    fail('API_SOURCE_SNAPSHOT_REQUIRED');
  const effective = effectiveRunSettings(manifest);
  const { limits, maxBodyBytes } = effective;
  if (limits.maxObservationBytes > limits.maxContextBytes)
    fail('INVALID_API_RUN_LIMITS');
  if (limits.maxContextBytes > maxBodyBytes) fail('INVALID_API_RUN_LIMITS');
  const maxOutputTokens = limits.maxOutputTokens;
  const selection = {
    model: manifest.model.id,
    provider: manifest.model.provider,
    inputUsdPerMillionTokens: manifest.pricing.input.usdPerMillionTokens,
    outputUsdPerMillionTokens: manifest.pricing.output.usdPerMillionTokens,
    inputTokenCeiling,
  } as const;
  const perCallReservationUsd = reservation(selection, maxOutputTokens);
  if (manifest.perCaseUsdCeiling < perCallReservationUsd)
    fail('API_CASE_CEILING_BELOW_ONE_RESERVATION');
  const evidence = await loadEvidence(manifest.sourceAccess, key);
  for (const item of manifest.cases) {
    if (secretIn(await verifyDraft(item), key)) fail('INVALID_API_RUN_DRAFT');
  }
  const packed =
    manifest.condition === 'rai' ? await packagedInstruction() : undefined;
  const instruction = packed
    ? { mode: 'rai' as const, version: packed.version, text: packed.text }
    : { mode: 'generic' as const };
  if (secretIn(instruction, key)) fail('INVALID_API_RUN_INSTRUCTION');
  const instructionMetadata = packed
    ? {
        version: packed.version,
        sha256: packed.sha256,
        sources: packed.sources,
      }
    : { version: genericCitationReviewInstruction.version };
  await directory(manifest.outputDir, 'validate');
  await directory(manifest.outputDir + '/runs', 'validate');
  await directory(manifest.outputDir + '/private', 'validate');
  const runId = randomUUID();
  const paths = manifest.cases.flatMap(({ caseId }) => [
    manifest.outputDir + '/runs/' + runId + '/' + caseId + '.json',
    manifest.outputDir + '/private/' + runId + '/' + caseId + '.json',
  ]);
  for (const path of paths)
    await gitOutput(['check-ignore', '--quiet', '--', path]);
  const perCaseUpperBoundUsd = Math.min(
    manifest.perCaseUsdCeiling,
    limits.maxModelSteps * perCallReservationUsd,
  );
  if (options.dryRun) {
    const headroom = await dryRunLedger(manifest.ledger);
    (options.stdout ?? ((text) => process.stdout.write(text)))(
      safeJson(
        {
          condition: manifest.condition,
          model: manifest.model,
          cases: manifest.cases.map(({ caseId }) => caseId),
          ...effective,
          perCallReservationUsd,
          perCaseUpperBoundUsd,
          totalUpperBoundUsd: manifest.cases.length * perCaseUpperBoundUsd,
          ...headroom,
        },
        key,
      ),
    );
    return;
  }

  const ledger = await openLedger(manifest.ledger);
  const prior = manifest.ledger.recordedPriorSpendUsd;
  const allocationUsd = manifest.ledger.allocationUsd;
  const gitCommit = await gitOutput(['rev-parse', 'HEAD']);
  if (!/^[a-f0-9]{40}$/u.test(gitCommit)) fail('API_GIT_CHECK_FAILED');
  const pnpmVersion = /\bpnpm\/(\d+\.\d+\.\d+)\b/u.exec(
    process.env.npm_config_user_agent ?? '',
  )?.[1];
  if (!pnpmVersion) fail('API_PNPM_RUNTIME_REQUIRED');
  const matchedPair = manifest.comparison
    ? {
        version: offlinePairVersion,
        settingsSha256: pairDigest(matchedSettings(manifest)),
        implementationSha256: await pairImplementationSha256(),
      }
    : undefined;
  const metadata = {
    manifestSha256,
    gitCommit,
    pnpmLockSha256: hash(await readFile(join(repoRoot, 'pnpm-lock.yaml'))),
    nodeVersion: process.version,
    pnpmVersion,
    instruction: instructionMetadata,
    ...snapshotDiscoveryConfig,
    profile: manifest.profile,
    ...effective,
    model: manifest.model,
    comparison: runComparisonSettings(manifest),
    template: manifest.template,
    sourceAccess:
      manifest.sourceAccess.mode === 'frozen-snapshot'
        ? {
            mode: manifest.sourceAccess.mode,
            sha256: manifest.sourceAccess.sha256,
          }
        : { mode: manifest.sourceAccess.mode },
  };

  for (const item of manifest.cases) {
    const ledgerBefore = ready(await ledgerSnapshot(ledger), prior);
    if (
      exceedsUsd(
        ledgerBefore.committedUsd + manifest.perCaseUsdCeiling,
        ledgerBefore.priorSpentUsd + allocationUsd,
      )
    )
      fail('API_LEDGER_ALLOCATION_EXCEEDED');
    const draft = await verifyDraft(item);
    if (secretIn(draft, key)) fail('INVALID_API_RUN_DRAFT');
    const meter = meteredModel({
      apiKey: key,
      selection,
      ledger,
      maxBodyBytes,
      perCaseUsdCeiling: manifest.perCaseUsdCeiling,
      transport: options.transport ?? fetch,
    });
    const started = performance.now();
    const result = await runCase({
      draft,
      evidence,
      manifest,
      instruction,
      limits,
      meter,
    });
    const elapsedMs = performance.now() - started;
    let ledgerAfter: ProjectSpendSnapshot | null = null;
    let ledgerFailure: RunnerError | undefined;
    try {
      ledgerAfter = await ledgerSnapshot(ledger);
      if (meter.ledgerError()) fail('API_LEDGER_TRANSITION_FAILED');
      ready(ledgerAfter, prior);
    } catch (error) {
      ledgerFailure =
        error instanceof RunnerError
          ? error
          : new RunnerError('API_LEDGER_SNAPSHOT_FAILED');
    }

    const modelTrace = result.trace.filter(({ kind }) => kind === 'model');
    const steps = meter.steps.map((step, index) => ({
      ...step,
      usage: modelTrace[index]?.usage ?? null,
    }));
    const usage = steps.reduce(
      (sum, step) => ({
        inputTokens: sum.inputTokens + (step.usage?.inputTokens ?? 0),
        outputTokens: sum.outputTokens + (step.usage?.outputTokens ?? 0),
      }),
      { inputTokens: 0, outputTokens: 0 },
    );
    const toolErrors =
      result.controllerErrors +
      result.trace.filter(
        ({ kind, status }) => kind === 'tool' && status === 'error',
      ).length;
    const listLength = (name: string) => {
      const value = result.report?.[name];
      return Array.isArray(value) ? value.length : 0;
    };
    const runRecordForScorer = {
      condition: manifest.condition,
      reason: result.reason,
      usage,
      usd: meter.usd(),
      elapsedMs,
      toolCalls: result.toolCalls,
      toolErrors,
    };
    await saveArtifacts(
      manifest.outputDir,
      runId,
      item.caseId,
      {
        schemaVersion: version,
        runId,
        caseId: item.caseId,
        files: item.files,
        metadata: matchedPair
          ? { ...metadata, offlinePair: { ...matchedPair, ...result.pair } }
          : metadata,
        status: result.status,
        reason: result.reason,
        coverage: result.report?.coverage ?? null,
        counts: {
          findings: listLength('findings'),
          evidence: listLength('evidence'),
          previews: listLength('previews'),
        },
        context: result.context,
        trace: result.trace,
        modelSteps: steps,
        toolCalls: result.toolCalls,
        toolErrors,
        elapsedMs,
        allocationUsd,
        ledgerBefore,
        ledgerAfter,
        ...(ledgerFailure ? { ledgerError: ledgerFailure.message } : {}),
        runRecordForScorer,
      },
      result.report,
      key,
    );
    if (ledgerFailure) throw ledgerFailure;
  }
  (options.stdout ?? ((text) => process.stdout.write(text)))(
    safeJson(
      {
        runId,
        cases: manifest.cases.length,
      },
      key,
    ),
  );
}

export async function runCitationReviewApi(
  options: Parameters<typeof execute>[0],
) {
  try {
    await execute(options);
  } catch (error) {
    if (error instanceof RunnerError) throw error;
    return fail('API_RUN_FAILED');
  }
}

async function main(args: string[]) {
  const paths = args.filter((arg) => !arg.startsWith('--'));
  const flags = args.filter((arg) => arg.startsWith('--'));
  if (
    paths.length !== 1 ||
    flags.length > 1 ||
    (flags.length && flags[0] !== '--dry-run')
  )
    fail('API_RUN_USAGE');
  const apiKey = process.env.OPENROUTER_API_KEY;
  await runCitationReviewApi({
    manifestPath: paths[0]!,
    ...(apiKey === undefined ? {} : { apiKey }),
    dryRun: flags.length === 1,
  });
}

if (
  process.argv[1] &&
  import.meta.url === pathToFileURL(process.argv[1]).href
) {
  main(process.argv.slice(2)).catch((error: unknown) => {
    process.stderr.write(
      (error instanceof RunnerError ? error.message : 'API_RUN_FAILED') + '\n',
    );
    process.exitCode = 1;
  });
}
