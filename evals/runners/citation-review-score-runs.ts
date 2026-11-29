import { createHash } from 'node:crypto';
import { lstat, mkdir, readFile, writeFile } from 'node:fs/promises';
import { join, resolve } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { isDeepStrictEqual } from 'node:util';
import { z } from 'zod';
import { draftRevision, gapTypes } from '../../src/references/audit/scan.js';
import type { Draft } from '../../src/references/audit/scan.js';
import { draftInput } from '../../src/review-ui/contracts.js';
import { ReviewSessions } from '../../src/review-ui/service.js';
import {
  caseLabelsSchema,
  caseSchema,
  splitManifestSchema,
} from '../benchmarks/citation-review/schema.js';
import type { CitationReviewCase } from '../benchmarks/citation-review/schema.js';
import {
  matchedSettings,
  offlinePairVersion,
  pairDigest,
  pairProvenance,
} from '../benchmarks/citation-review/pair-provenance.js';
import {
  aggregateCitationReview,
  SPAN_OVERLAP_THRESHOLD,
} from '../benchmarks/citation-review/score.js';
import type {
  CaseRun,
  RunRecord,
} from '../benchmarks/citation-review/score.js';
import {
  validateCaseInputs,
  validateCaseSplits,
  validateLabelSpans,
  validateSplitManifest,
} from '../benchmarks/citation-review/validation.js';
import {
  apiRunManifestSchema,
  apiRunComparisonSchema,
  effectiveRunSettings,
  PRIVATE_ARTIFACT_VERSION,
  runComparisonSettings,
} from './citation-review-api.js';
import { snapshotDiscoveryConfig } from './citation-review-search.js';
import { genericCitationReviewInstruction } from '../agents/citation-review-instruction.js';

const version = 'citation-review-score-runs@1';
const repoRoot = fileURLToPath(new URL('../../', import.meta.url));
const sha256 = z.string().regex(/^[a-f0-9]{64}$/u);
const hash = (bytes: Uint8Array) =>
  createHash('sha256').update(bytes).digest('hex');
const count = z.int().nonnegative();
const condition = z.enum(['generic', 'rai']);
const repoPath = z
  .string()
  .min(1)
  .max(500)
  .refine(
    (path) =>
      !/[\\:%*?"<>|\p{Cc}]/u.test(path) &&
      path
        .split('/')
        .every(
          (segment) =>
            segment &&
            segment === segment.trim() &&
            !segment.endsWith('.') &&
            !/^(?:con|prn|aux|nul|com[1-9]|lpt[1-9])(?:[.]|$)/iu.test(segment),
        ),
  );
const jsonPath = repoPath.refine((path) => path.endsWith('.json'));
const template = apiRunManifestSchema.shape.template;
const fileRef = z.strictObject({ path: repoPath, sha256 });

const specSchema = z.strictObject({
  schemaVersion: z.literal(version),
  runs: z
    .array(
      z.strictObject({
        condition,
        sharedArtifact: jsonPath,
        privateArtifact: jsonPath,
        caseFile: jsonPath,
        labelsFile: jsonPath,
      }),
    )
    .min(1),
  splitManifest: jsonPath.optional(),
  matchedPair: z
    .strictObject({
      generic: fileRef.extend({ path: jsonPath }),
      rai: fileRef.extend({ path: jsonPath }),
      splitManifestSha256: sha256,
    })
    .optional(),
  seed: count.max(0xffffffff).default(145),
  resamples: z.int().positive().default(2_000),
  overlapThreshold: z
    .number()
    .finite()
    .min(0)
    .max(1)
    .default(SPAN_OVERLAP_THRESHOLD),
  includeDisputed: z.boolean().default(false),
  output: jsonPath.refine((path) => path.startsWith('results/')),
});

type ScoreSpec = z.infer<typeof specSchema>;
// Only fixed controller reason codes may appear as keys in aggregate failure counts.
const reason = z.enum([
  'finished',
  'model-limit',
  'tool-limit',
  'context-limit',
  'tool-output-limit',
  'cancelled',
  'timeout',
  'tool-unavailable',
  'tool-error',
  'invalid-tool-output',
  'invalid-action',
  'forbidden-tool',
  'foreign-session',
  'model-unavailable',
  'budget-exhausted',
]);
const coverage = z
  .strictObject({
    status: z.enum(['complete', 'partial']),
    assessed: count,
    total: count,
    remaining: count,
  })
  .refine(
    (value) =>
      value.assessed + value.remaining === value.total &&
      (value.status !== 'complete' || value.remaining === 0),
  );
const artifactId = z.string().min(1).max(128);
const sharedSchema = z.object({
  schemaVersion: z.literal('citation-review-api-run@1'),
  runId: z.uuid(),
  caseId: artifactId,
  privateArtifactSha256: sha256,
  files: z.array(fileRef).min(1).max(40),
  metadata: z.object({ template }).passthrough(),
  allocationUsd: z.unknown().optional(),
  status: z.enum(['finished', 'stopped']),
  reason,
  coverage: coverage.nullable(),
  runRecordForScorer: z.strictObject({
    condition,
    reason,
    usage: z.strictObject({ inputTokens: count, outputTokens: count }),
    usd: z.number().finite().nonnegative().nullable(),
    elapsedMs: z.number().finite().nonnegative(),
    toolCalls: count,
    toolErrors: count,
  }),
});

// Parse separately so older/unverifiable pins exclude pairing without dropping run denominators.
const comparisonSchema = z.object({
  metadata: z.object({
    gitCommit: z.string().regex(/^[a-f0-9]{40}$/u),
    pnpmLockSha256: sha256,
    nodeVersion: z.string().regex(/^v\d+\.\d+\.\d+$/u),
    pnpmVersion: z.string().regex(/^\d+\.\d+\.\d+$/u),
    profile: apiRunManifestSchema.shape.profile,
    maxBodyBytes: apiRunManifestSchema.shape.maxBodyBytes.unwrap(),
    bodyAdmissionCeilingBytes: apiRunManifestSchema.shape.maxBodyBytes.unwrap(),
    viewVersion: z.string().min(1).max(128),
    limits: apiRunManifestSchema.shape.limits.unwrap().required(),
    model: apiRunManifestSchema.shape.model,
    template,
    sourceAccess: z.discriminatedUnion('mode', [
      z.strictObject({ mode: z.literal('none') }),
      z.strictObject({ mode: z.literal('frozen-snapshot'), sha256 }),
    ]),
    discovery: z.string().min(1).max(128),
    k: z.int().positive(),
    k1: z.number().finite().positive(),
    b: z.number().finite().min(0).max(1),
    comparison: apiRunComparisonSchema,
  }),
  allocationUsd: apiRunManifestSchema.shape.ledger.shape.allocationUsd,
});

const id = z.string().regex(/^[a-f0-9]{64}$/u);
const privateSchema = z
  .strictObject({
    schemaVersion: z.literal(PRIVATE_ARTIFACT_VERSION),
    runId: z.uuid(),
    caseId: artifactId,
    report: z.unknown(),
  })
  .refine((value) => Object.hasOwn(value, 'report'));

const reportSchema = z
  .object({
    sessionId: z.string().regex(/^[a-f0-9]{32}$/u),
    revision: id,
    template,
    coverage,
    findings: z.array(
      z
        .object({
          gap: z
            .object({
              id,
              revision: id,
              file: repoPath,
              start: count,
              end: count,
              claim: z.string().min(1),
              kind: z.enum(gapTypes),
            })
            .passthrough(),
        })
        .passthrough(),
    ),
    evidence: z.array(
      z
        .object({
          id,
          revision: id,
          claimId: id,
          identity: z.enum(['verified', 'ambiguous', 'unverified']),
          scope: z.enum(['abstract-only', 'full-text-passage', 'none']),
          support: z.enum([
            'supported',
            'partially-supported',
            'unsupported',
            'not-enough-evidence',
            'not-assessed',
          ]),
          record: z
            .object({
              doi: z.string().nullable(),
              arxivId: z.string().nullable(),
            })
            .passthrough()
            .optional(),
          inspectedWork: z.string().optional(),
        })
        .passthrough(),
    ),
    previews: z.array(z.object({ claimId: id, evidenceId: id }).passthrough()),
  })
  .passthrough();

class ScoreRunsError extends Error {}
const fail = (code: string): never => {
  throw new ScoreRunsError(code);
};
const ioCode = (error: unknown, code: string) =>
  error instanceof Error && 'code' in error && error.code === code;
const text = (bytes: Uint8Array) =>
  new TextDecoder('utf-8', { fatal: true, ignoreBOM: true }).decode(bytes);
const json = (bytes: Uint8Array): unknown =>
  JSON.parse(new TextDecoder('utf-8', { fatal: true }).decode(bytes));

async function directory(path: string, create = false) {
  let current = repoRoot;
  for (const part of path.split('/').filter(Boolean)) {
    current = join(current, part);
    if (create) {
      try {
        await mkdir(current, { mode: 0o700 });
      } catch (error) {
        if (!ioCode(error, 'EEXIST')) throw error;
      }
    }
    if (!(await lstat(current)).isDirectory())
      fail('SCORE_RUNS_INVALID_DIRECTORY');
  }
  return current;
}

async function fileBytes(path: string) {
  if (!(await lstat(path)).isFile()) fail('SCORE_RUNS_INVALID_FILE');
  return readFile(path);
}

function repositoryFiles() {
  const stored = new Map<string, Promise<Buffer>>();
  return (path: string) => {
    repoPath.parse(path);
    let pending = stored.get(path);
    if (!pending) {
      const at = path.lastIndexOf('/');
      const name = path.slice(at + 1);
      pending = directory(at < 0 ? '' : path.slice(0, at)).then((parent) =>
        fileBytes(join(parent, name)),
      );
      stored.set(path, pending);
    }
    return pending;
  };
}
type ReadFile = ReturnType<typeof repositoryFiles>;

async function loadCase(run: ScoreSpec['runs'][number], read: ReadFile) {
  const [caseBytes, labelsBytes] = await Promise.all([
    read(run.caseFile),
    read(run.labelsFile),
  ]);
  const reviewCase = caseSchema.parse(json(caseBytes));
  const labels = caseLabelsSchema.parse(json(labelsBytes));
  if (labels.caseId !== reviewCase.caseId)
    fail('SCORE_RUNS_CASE_LABEL_MISMATCH');
  const draftFiles = [reviewCase.draft, ...reviewCase.companionFiles];
  const caseReferences = [
    ...draftFiles,
    ...reviewCase.sourceAccess.flatMap(({ source }) =>
      'path' in source ? [source] : [],
    ),
  ];
  const visible = new Map(
    await Promise.all(
      caseReferences.map(async ({ path }) => [path, await read(path)] as const),
    ),
  );
  validateCaseInputs(reviewCase, visible, new Map([[run.labelsFile, labels]]));

  // The current API runner accepts a TeX/BibTeX draft. PDF annotations need a text snapshot contract.
  if (reviewCase.format !== 'tex')
    return fail('SCORE_RUNS_UNSUPPORTED_DRAFT_FORMAT');
  const draftTexts = new Map(
    draftFiles.map(({ path }) => [path, text(visible.get(path)!)]),
  );
  validateLabelSpans(labels, draftTexts);
  const hashes = {
    caseFileSha256: hash(caseBytes),
    labelsFileSha256: hash(labelsBytes),
  };
  return {
    reviewCase,
    labels,
    draftFiles,
    draftTexts,
    hashes,
    inventory: new Map([
      ...visible,
      [run.caseFile, caseBytes],
      [run.labelsFile, labelsBytes],
    ]),
    verifiedCaseFileHashes: [...visible.values()].map(hash).sort(),
  };
}
type LoadedCase = Awaited<ReturnType<typeof loadCase>>;

function verifiedProject(loaded: LoadedCase, files: z.infer<typeof fileRef>[]) {
  const { draft } = loaded.reviewCase;
  const declared = new Map(
    loaded.draftFiles.map(({ path, sha256 }) => [path, sha256]),
  );
  if (
    declared.size !== files.length ||
    new Set(files.map(({ path }) => path.toLowerCase())).size !== files.length
  )
    return fail('SCORE_RUNS_DRAFT_INVENTORY_MISMATCH');
  const roots = files
    .filter(
      ({ path, sha256 }) =>
        sha256 === draft.sha256 &&
        (draft.path === path || draft.path.endsWith('/' + path)),
    )
    .flatMap(({ path }) => {
      const prefix = draft.path.slice(0, -path.length);
      if (
        files.every(
          ({ path, sha256 }) => declared.get(prefix + path) === sha256,
        )
      )
        return [{ root: path, prefix }];
      return [];
    });
  if (roots.length !== 1) return fail('SCORE_RUNS_DRAFT_INVENTORY_MISMATCH');
  const { root, prefix } = roots[0]!;
  const repoToLocal = new Map(files.map(({ path }) => [prefix + path, path]));
  const { sources } = draftInput.parse({
    root,
    sources: Object.fromEntries(
      files.map(({ path }) => [path, loaded.draftTexts.get(prefix + path)!]),
    ),
  });
  return { project: { root, sources }, repoToLocal };
}

function unassessedReport(
  project: Draft,
  chosenTemplate: z.infer<typeof template>,
) {
  const sessions = new ReviewSessions({ template: chosenTemplate });
  try {
    const { sessionId, revision } = sessions.open(project);
    return sessions.report({ sessionId, revision });
  } finally {
    sessions.close();
  }
}

function artifactReport(
  raw: unknown,
  project: Draft,
  shared: z.infer<typeof sharedSchema>,
): RunRecord['report'] {
  const report = reportSchema.parse(raw);
  if (
    report.revision !== draftRevision(project) ||
    !isDeepStrictEqual(report.coverage, shared.coverage) ||
    !isDeepStrictEqual(report.template, shared.metadata.template)
  )
    return fail('SCORE_RUNS_REPORT_DRAFT_MISMATCH');
  for (const { gap } of report.findings) {
    const source = project.sources[gap.file];
    if (
      gap.revision !== report.revision ||
      source === undefined ||
      gap.end > source.length ||
      source.slice(gap.start, gap.end) !== gap.claim
    )
      return fail('SCORE_RUNS_REPORT_DRAFT_MISMATCH');
  }
  // The schema checks the fields consumed by the scorer. Preserve the verified private report intact.
  return raw as RunRecord['report'];
}

async function loadRun(
  run: ScoreSpec['runs'][number],
  loaded: LoadedCase,
  read: ReadFile,
) {
  const [sharedBytes, privateBytes] = await Promise.all([
    read(run.sharedArtifact),
    read(run.privateArtifact),
  ]);
  const shared = sharedSchema.parse(json(sharedBytes));
  const privateSha256 = hash(privateBytes);
  if (privateSha256 !== shared.privateArtifactSha256)
    fail('SCORE_RUNS_ARTIFACT_PAIR_MISMATCH');
  const privateArtifact = privateSchema.parse(json(privateBytes));
  if (
    shared.runId !== privateArtifact.runId ||
    shared.caseId !== privateArtifact.caseId ||
    shared.caseId !== loaded.reviewCase.caseId
  )
    fail('SCORE_RUNS_ARTIFACT_PAIR_MISMATCH');

  const { runRecordForScorer: accounting } = shared;
  if (
    accounting.condition !== run.condition ||
    accounting.reason !== shared.reason ||
    (shared.reason === 'finished') !== (shared.status === 'finished')
  )
    fail('SCORE_RUNS_ARTIFACT_OUTCOME_MISMATCH');

  const { project, repoToLocal } = verifiedProject(loaded, shared.files);
  const reconstructed = privateArtifact.report === null;
  if (
    reconstructed &&
    (shared.coverage !== null || shared.reason === 'finished')
  )
    fail('SCORE_RUNS_ARTIFACT_OUTCOME_MISMATCH');
  const report = reconstructed
    ? unassessedReport(project, shared.metadata.template)
    : artifactReport(privateArtifact.report, project, shared);
  const entry: CaseRun = {
    reviewCase: loaded.reviewCase,
    // Span validation uses repository paths. The report uses paths relative to its draft root directory.
    labels: {
      ...loaded.labels,
      labels: loaded.labels.labels.map((label) => ({
        ...label,
        file: repoToLocal.get(label.file)!,
      })),
    },
    run: { ...accounting, report },
  };
  const reportSource: 'reconstructed-unassessed' | 'artifact' = reconstructed
    ? 'reconstructed-unassessed'
    : 'artifact';
  const comparison = comparisonSchema.safeParse(shared);
  const comparisonSettings = comparison.success ? comparison.data : null;
  return {
    entry,
    comparisonSettings,
    identity: shared.runId + '/' + shared.caseId,
    reportSource,
    shared,
    hashes: {
      condition: run.condition,
      reportSource,
      ...loaded.hashes,
      sharedArtifactSha256: hash(sharedBytes),
      privateArtifactSha256: privateSha256,
      caseInputSha256: loaded.verifiedCaseFileHashes,
      comparisonSha256: comparisonSettings
        ? hash(Buffer.from(JSON.stringify(comparisonSettings)))
        : null,
    },
  };
}

function pairing(runs: Awaited<ReturnType<typeof loadRun>>[]) {
  const families = new Map<string, typeof runs>();
  for (const run of runs) {
    const id = run.entry.reviewCase.paperFamilyId;
    const family = families.get(id) ?? [];
    family.push(run);
    families.set(id, family);
  }
  const compatible = new Set<string>();
  const exclusions = {
    'case-inventory-mismatch': 0,
    'unverifiable-settings': 0,
    'settings-mismatch': 0,
  };
  let sharedFamilies = 0;
  for (const [id, family] of families) {
    const generic = family.filter(
      ({ entry }) => entry.run.condition === 'generic',
    );
    const rai = family.filter(({ entry }) => entry.run.condition === 'rai');
    if (!generic.length || !rai.length) continue;
    sharedFamilies++;
    const cases = (rows: typeof runs) =>
      rows.map(({ entry }) => entry.reviewCase.caseId).sort();
    if (!isDeepStrictEqual(cases(generic), cases(rai))) {
      exclusions['case-inventory-mismatch']++;
    } else if (family.some(({ comparisonSettings }) => !comparisonSettings)) {
      exclusions['unverifiable-settings']++;
    } else {
      // Match the complete case/settings multiset, including repeated attempts, within each family.
      const pins = (rows: typeof runs) =>
        rows
          .map(
            ({ entry, hashes }) =>
              entry.reviewCase.caseId + '/' + hashes.comparisonSha256,
          )
          .sort();
      if (isDeepStrictEqual(pins(generic), pins(rai))) compatible.add(id);
      else exclusions['settings-mismatch']++;
    }
  }
  return {
    compatible,
    summary: {
      version: 'citation-review-pairing@1',
      sharedFamilies,
      compatibleFamilies: compatible.size,
      excludedFamilies: sharedFamilies - compatible.size,
      unpairedFamilies: families.size - sharedFamilies,
      exclusions,
    },
  };
}

const legacyOfflinePairMarker = z.object({
  version: z.literal(offlinePairVersion),
});
const matchedMetadata = z.object({
  manifestSha256: sha256,
  instruction: z.object({ version: z.string(), sha256: sha256.optional() }),
  offlinePair: pairProvenance,
});

async function verifyMatchedPair(
  plan: NonNullable<ScoreSpec['matchedPair']>,
  runs: readonly Awaited<ReturnType<typeof loadRun>>[],
  read: ReadFile,
) {
  async function frozenManifest(lane: 'generic' | 'rai') {
    const bytes = await read(plan[lane].path);
    if (hash(bytes) !== plan[lane].sha256)
      fail('SCORE_RUNS_PAIR_MANIFEST_HASH_MISMATCH');
    const manifest = apiRunManifestSchema.parse(json(bytes));
    if (
      manifest.condition !== lane ||
      manifest.comparison !== offlinePairVersion
    )
      fail('SCORE_RUNS_PAIR_CONDITION_MISMATCH');
    return manifest;
  }
  const [generic, rai] = await Promise.all([
    frozenManifest('generic'),
    frozenManifest('rai'),
  ]);
  const settingsSha256 = pairDigest(matchedSettings(generic));
  if (settingsSha256 !== pairDigest(matchedSettings(rai)) || rai.ledger.create)
    fail('SCORE_RUNS_PAIR_SETTINGS_MISMATCH');
  const source = generic.sourceAccess;
  if (source.mode !== 'frozen-snapshot')
    return fail('SCORE_RUNS_PAIR_SOURCE_MISMATCH');
  if (hash(await read(source.path)) !== source.sha256)
    fail('SCORE_RUNS_PAIR_SOURCE_MISMATCH');

  const expectedSettings = {
    model: generic.model,
    profile: generic.profile,
    template: generic.template,
    sourceAccess: { mode: source.mode, sha256: source.sha256 },
    ...effectiveRunSettings(generic),
    ...snapshotDiscoveryConfig,
    comparison: runComparisonSettings(generic),
  };
  const cases = new Map(generic.cases.map((item) => [item.caseId, item]));
  const visited = new Set<string>();
  const instructionByLane = new Map<
    string,
    { systemSha256: string; provenanceSha256: string }
  >();
  let commonSha256: string | undefined;
  for (const { shared, entry, comparisonSettings, hashes } of runs) {
    const lane = entry.run.condition;
    const item = cases.get(shared.caseId);
    const key = lane + '/' + shared.caseId;
    if (!item || visited.has(key)) fail('SCORE_RUNS_PAIR_CASE_MISMATCH');
    visited.add(key);
    const result = matchedMetadata.safeParse(shared.metadata);
    if (!result.success || !comparisonSettings || !hashes.comparisonSha256)
      return fail('SCORE_RUNS_PAIR_PROVENANCE_MISSING');
    const meta = result.data;
    if (
      meta.manifestSha256 !== plan[lane].sha256 ||
      meta.offlinePair.settingsSha256 !== settingsSha256 ||
      comparisonSettings.allocationUsd !== generic.ledger.allocationUsd ||
      !isDeepStrictEqual(shared.files, item!.files) ||
      Object.entries(expectedSettings).some(
        ([name, value]) =>
          pairDigest(shared.metadata[name] ?? null) !== pairDigest(value),
      )
    )
      fail('SCORE_RUNS_PAIR_ARTIFACT_SETTINGS_MISMATCH');
    const { instructionSha256, ...sharedProvenance } = meta.offlinePair;
    const laneInstruction = pairDigest({
      instructionSha256,
      bundle: meta.instruction,
    });
    if (
      (lane === 'generic' &&
        (meta.instruction.version !==
          genericCitationReviewInstruction.version ||
          meta.instruction.sha256 !== undefined)) ||
      (lane === 'rai' &&
        (!meta.instruction.sha256 ||
          meta.instruction.version !==
            'review-citations-api@1:' + meta.instruction.sha256)) ||
      (instructionByLane.has(lane) &&
        instructionByLane.get(lane)?.provenanceSha256 !== laneInstruction)
    )
      fail('SCORE_RUNS_PAIR_INSTRUCTION_MISMATCH');
    instructionByLane.set(lane, {
      systemSha256: instructionSha256,
      provenanceSha256: laneInstruction,
    });
    const currentCommon = pairDigest({
      ...sharedProvenance,
      comparisonSha256: hashes.comparisonSha256,
    });
    if (commonSha256 && commonSha256 !== currentCommon)
      fail('SCORE_RUNS_PAIR_PROVENANCE_MISMATCH');
    commonSha256 = currentCommon;
  }
  if (visited.size !== 2 * cases.size || !commonSha256)
    return fail('SCORE_RUNS_PAIR_CASE_MISMATCH');
  if (
    instructionByLane.get('generic')?.systemSha256 ===
    instructionByLane.get('rai')?.systemSha256
  )
    fail('SCORE_RUNS_PAIR_INSTRUCTION_MISMATCH');
  return {
    version: offlinePairVersion,
    settingsSha256,
    commonSha256,
    genericManifestSha256: plan.generic.sha256,
    raiManifestSha256: plan.rai.sha256,
    instructionByCondition: Object.fromEntries(instructionByLane),
  };
}

async function execute(specPath: string) {
  const specBytes = await fileBytes(resolve(specPath));
  const spec = specSchema.parse(json(specBytes));
  const read = repositoryFiles();
  const cases = new Map<string, LoadedCase>();
  const prepared: LoadedCase[] = [];
  const inventory = new Map<string, Buffer>();
  for (const run of spec.runs) {
    const loaded = await loadCase(run, read);
    const prior = cases.get(loaded.reviewCase.caseId);
    if (prior && !isDeepStrictEqual(prior.hashes, loaded.hashes))
      fail('SCORE_RUNS_CASE_FILES_DIFFER');
    cases.set(loaded.reviewCase.caseId, loaded);
    for (const [path, bytes] of loaded.inventory) inventory.set(path, bytes);
    prepared.push(loaded);
  }
  const scoreCases: CitationReviewCase[] = [...cases.values()].map(
    ({ reviewCase }) => reviewCase,
  );
  validateCaseSplits(scoreCases);
  const splitBytes = spec.splitManifest
    ? await read(spec.splitManifest)
    : undefined;
  const splitManifest = splitBytes
    ? splitManifestSchema.parse(json(splitBytes))
    : undefined;
  if (
    scoreCases.some(({ split }) => split === 'held-out') &&
    !splitManifest?.frozen
  )
    fail('SCORE_RUNS_HELD_OUT_REQUIRES_FROZEN_MANIFEST');
  if (
    spec.matchedPair &&
    (!splitBytes ||
      !splitManifest?.frozen ||
      hash(splitBytes) !== spec.matchedPair.splitManifestSha256)
  )
    fail('SCORE_RUNS_PAIR_SPLIT_MISMATCH');
  if (splitManifest)
    validateSplitManifest(splitManifest, scoreCases, inventory);

  const runs: Awaited<ReturnType<typeof loadRun>>[] = [];
  const identities = new Set<string>();
  for (const [index, run] of spec.runs.entries()) {
    const loaded = await loadRun(run, prepared[index]!, read);
    if (identities.has(loaded.identity)) fail('SCORE_RUNS_DUPLICATE_ARTIFACT');
    identities.add(loaded.identity);
    runs.push(loaded);
  }

  if (
    !spec.matchedPair &&
    runs.some(
      ({ shared }) =>
        Object.hasOwn(shared.metadata, 'offlinePair') ||
        legacyOfflinePairMarker.safeParse(shared.metadata.comparison).success,
    )
  )
    fail('SCORE_RUNS_PAIR_PLAN_REQUIRED');
  const comparison =
    spec.matchedPair && (await verifyMatchedPair(spec.matchedPair, runs, read));
  const options = {
    seed: spec.seed,
    resamples: spec.resamples,
    overlapThreshold: spec.overlapThreshold,
    includeDisputed: spec.includeDisputed,
  };
  const eligibility = pairing(runs);
  const score = aggregateCitationReview(
    runs.map(({ entry }) => entry),
    { ...options, pairedPaperFamilies: eligibility.compatible },
  );
  function reportSources(condition: RunRecord['condition']) {
    const counts = { artifact: 0, 'reconstructed-unassessed': 0 };
    for (const { entry, reportSource } of runs)
      if (entry.run.condition === condition) counts[reportSource]++;
    return counts;
  }
  const output = {
    schemaVersion: version,
    scoreVersion: score.schemaVersion,
    ...(comparison ? { comparison } : {}),
    options,
    inputSha256: {
      scoreSpec: hash(specBytes),
      ...(splitBytes ? { splitManifest: hash(splitBytes) } : {}),
      runs: runs.map(({ hashes }) => hashes),
    },
    conditions: {
      generic: {
        ...score.conditions.generic,
        reportSources: reportSources('generic'),
      },
      rai: { ...score.conditions.rai, reportSources: reportSources('rai') },
    },
    pairedRaiMinusGeneric: score.pairedRaiMinusGeneric,
    pairedCompatibility: eligibility.summary,
  };
  const at = spec.output.lastIndexOf('/');
  const path = join(
    await directory(spec.output.slice(0, at), true),
    spec.output.slice(at + 1),
  );
  try {
    await writeFile(path, JSON.stringify(output, null, 2) + '\n', {
      flag: 'wx',
      mode: 0o600,
    });
  } catch (error) {
    if (ioCode(error, 'EEXIST')) return fail('SCORE_RUNS_OUTPUT_EXISTS');
    throw error;
  }
  return output;
}

const validationErrors = new Set([
  'DUPLICATE_CASE_ID',
  'PAPER_FAMILY_SPLIT_CONFLICT',
  'LABEL_SPAN_MISMATCH',
  'MANIFEST_SPLIT_MISMATCH',
  'MANIFEST_FILE_HASH_MISMATCH',
  'INVALID_CASE_INPUT',
  'GOLD_IN_CASE_INPUT',
  'CASE_FILE_HASH_MISMATCH',
]);

export async function scoreCitationReviewRuns(specPath: string) {
  try {
    return await execute(specPath);
  } catch (error) {
    if (error instanceof ScoreRunsError) throw error;
    if (error instanceof Error && validationErrors.has(error.message))
      fail(error.message);
    if (error instanceof z.ZodError || error instanceof SyntaxError)
      return fail('SCORE_RUNS_INVALID_INPUT');
    return fail('SCORE_RUNS_FAILED');
  }
}

async function main(args: string[]) {
  if (args.length !== 1 || args[0]!.startsWith('-')) fail('SCORE_RUNS_USAGE');
  const result = await scoreCitationReviewRuns(args[0]!);
  process.stdout.write('Scored ' + result.inputSha256.runs.length + ' runs.\n');
}

if (import.meta.url === pathToFileURL(process.argv[1] ?? '').href)
  main(process.argv.slice(2)).catch((error: unknown) => {
    process.stderr.write(
      (error instanceof ScoreRunsError ? error.message : 'SCORE_RUNS_FAILED') +
        '\n',
    );
    process.exitCode = 1;
  });
