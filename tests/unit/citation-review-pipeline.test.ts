import { createHash, randomUUID } from 'node:crypto';
import {
  mkdir,
  mkdtemp,
  readFile,
  readdir,
  rm,
  writeFile,
} from 'node:fs/promises';
import { join, relative, sep } from 'node:path';
import { fileURLToPath } from 'node:url';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { z } from 'zod';
import {
  caseLabelsSchema,
  caseSchema,
  splitManifestSchema,
} from '../../evals/benchmarks/citation-review/schema.js';
import { runCitationReviewApi } from '../../evals/runners/citation-review-api.js';
import type { apiRunManifestSchema } from '../../evals/runners/citation-review-api.js';
import { scoreCitationReviewRuns } from '../../evals/runners/citation-review-score-runs.js';
import { buildCitationReviewSources } from '../../evals/runners/citation-review-sources.js';
import type { ResolvedRecord } from '../../src/connectors/resolver.js';
import { createDiskResolutionCache } from '../../src/references/resolution-cache.js';

const root = fileURLToPath(new URL('../../', import.meta.url));
const prefix = join(root, 'results', 'citation-review-pipeline-');
const fixture = 'evals/benchmarks/citation-review/synthetic/';
const caseFile = fixture + 'inputs/case.json';
const labelsFile = fixture + 'gold/labels.json';
const hash = (value: Uint8Array | string) =>
  createHash('sha256').update(value).digest('hex');
const repoPath = (path: string) => relative(root, path).split(sep).join('/');
const parsed = async (path: string): Promise<unknown> =>
  JSON.parse(await readFile(path, 'utf8'));
const save = async (path: string, value: unknown) =>
  writeFile(path, JSON.stringify(value) + '\n');
const time = '2026-11-28T00:00:00Z';
const model = 'example/offline-pipeline-fixture';
const key = 'PIPELINE-OFFLINE-SENTINEL';

let folder: string;
let reviewCase: z.infer<typeof caseSchema>;
let labels: z.infer<typeof caseLabelsSchema>;
let draftFiles: { path: string; sha256: string }[];
let splitManifest: string;

beforeEach(async () => {
  folder = await mkdtemp(prefix);
  reviewCase = caseSchema.parse(await parsed(join(root, caseFile)));
  labels = caseLabelsSchema.parse(await parsed(join(root, labelsFile)));
  const inputDir = join(folder, 'inputs');
  await mkdir(inputDir);
  // Stage only manuscript files. Case metadata and gold stay in their evaluator-side fixture paths.
  draftFiles = await Promise.all(
    [reviewCase.draft, ...reviewCase.companionFiles].map(
      async ({ path, sha256 }) => {
        const name = path.split('/').at(-1)!;
        const bytes = await readFile(join(root, path));
        expect(hash(bytes)).toBe(sha256);
        await writeFile(join(inputDir, name), bytes);
        return { path: name, sha256 };
      },
    ),
  );
  const manifest = splitManifestSchema.parse(
    await parsed(join(root, fixture + 'manifest.json')),
  );
  splitManifest = join(folder, 'split.json');
  await save(splitManifest, { ...manifest, frozen: true });
});

afterEach(async () => {
  if (folder?.startsWith(prefix))
    await rm(folder, { recursive: true, force: true });
});

const evidenceTitle = 'Prewetting paper strips and dye front spread';
const evidenceText =
  'In the synthetic trials, damp strips reduced the distance reached by the dye.';
async function sourceSnapshot() {
  const removal = labels.labels.find(
    (item) => item.kind === 'unmarked-removal',
  );
  if (!removal || removal.expectedSource.kind !== 'doi')
    throw new Error('Missing synthetic DOI label');
  // Only the evaluator creates the pool. The scripted reviewer sees ordinary discovery results.
  const expectedDoi = removal.expectedSource.doi;
  const pool: ResolvedRecord[] = [
    [expectedDoi, evidenceTitle, evidenceText],
    [
      '10.0000/distractor-1',
      'Paper bleaching with dry chemicals',
      'Quartz is added to pulp.',
    ],
    [
      '10.0000/distractor-2',
      'Fish behaviour during daylight',
      'Schools disperse in summer.',
    ],
    [
      '10.0000/distractor-3',
      'Geology of sediment',
      'Sand layers were separated.',
    ],
    [
      '10.0000/distractor-4',
      'Railway braking inspection',
      'Brake pads were measured.',
    ],
    [
      '10.0000/distractor-5',
      'Dye manufacture from clay',
      'Pigment is collected from mineral samples.',
    ],
  ].map(([doi, title, abstract]) => ({
    doi: doi!,
    title: title!,
    abstract: abstract!,
    authors: ['Example, Ana'],
    year: 1999,
    venue: 'Synthetic Fixture Journal',
    type: 'journal-article',
    arxivId: null,
    source: 'offline-pipeline-index',
    sourceUrl: 'https://example.invalid/synthetic-paper',
    retrievedAt: time,
  }));
  const cacheDir = join(folder, 'cache');
  await mkdir(cacheDir);
  const cache = createDiskResolutionCache(cacheDir);
  for (const record of pool) {
    const input = { method: 'id' as const, input: { doi: record.doi! } };
    await cache.write('crossref', input, {
      retrievedAt: time,
      result: { status: 'found', records: [record] },
    });
    await cache.write('arxiv', input, {
      retrievedAt: time,
      result: { status: 'unreachable', reason: 'unsupported-id' },
    });
  }
  const candidatePool = join(folder, 'pool.json');
  await save(
    candidatePool,
    pool.map(({ doi }) => ({ doi })),
  );
  const path = repoPath(join(folder, 'snapshot.json'));
  const spec = join(folder, 'source-spec.json');
  await save(spec, {
    schemaVersion: 'citation-review-sources-build@1',
    case: {
      caseDir: repoPath(join(folder, 'inputs')),
      rootFile: 'draft.tex',
      files: draftFiles,
    },
    candidatePool: {
      path: repoPath(candidatePool),
      sha256: hash(await readFile(candidatePool)),
    },
    cacheDir: repoPath(cacheDir),
    output: {
      snapshotPath: path,
      reportPath: repoPath(join(folder, 'build-report.json')),
    },
    declaredCounts: { nonBibGoldCandidates: 1, distractors: 5 },
  });
  const rejectDispatch = vi.fn(async () => {
    throw new Error('Offline resolver dispatch');
  });
  const offline = { lookupById: rejectDispatch, lookupByEntry: rejectDispatch };
  const { sha256 } = await buildCitationReviewSources({
    specPath: spec,
    resolvers: { crossref: offline, arxiv: offline },
    stdout: () => {},
  });
  expect(rejectDispatch).not.toHaveBeenCalled();
  const frozen = z
    .object({ records: z.array(z.unknown()) })
    .parse(await parsed(join(root, path)));
  expect(frozen.records).toHaveLength(6);
  return { mode: 'frozen-snapshot' as const, path, sha256 };
}

const dialogue = z.object({
  sessionId: z.string(),
  revision: z.string(),
  recent: z.array(z.object({ tool: z.string(), result: z.unknown() })).min(1),
});
const messageInput = z.object({
  messages: z.array(z.object({ content: z.string() })).min(1),
});
const attribution = {
  host: 'offline-pipeline-fixture',
  model: 'scripted-fixture',
};
const finish = JSON.stringify({
  action: 'finish',
  tool: '',
  argumentsJson: '{}',
  summary: '',
});
const call = (tool: string, args: object) =>
  JSON.stringify({
    action: 'call',
    tool,
    argumentsJson: JSON.stringify(args),
    summary: '',
  });

function scriptedReview(overflow = false) {
  let claim: { id: string; claim: string } | undefined;
  let evidenceId: string | undefined;
  return (content: string) => {
    const context = dialogue.parse(JSON.parse(content));
    const ref = { sessionId: context.sessionId, revision: context.revision };
    const latest = context.recent.at(-1)!;
    switch (latest.tool) {
      case 'rai_review_open':
        return call('rai_review_next_batch', ref);
      case 'rai_review_next_batch': {
        const batch = z
          .object({
            id: z.string(),
            paragraphs: z.array(z.object({ id: z.string(), text: z.string() })),
          })
          .parse(latest.result);
        return call('rai_review_record_assessment', {
          ...ref,
          assessment: {
            batchId: batch.id,
            revision: ref.revision,
            attribution,
            paragraphs: batch.paragraphs.map((paragraph) => {
              const sentence = /\bPrewetting[^.]+\./u.exec(paragraph.text)?.[0];
              return {
                paragraphId: paragraph.id,
                findings: sentence
                  ? [
                      {
                        claim: sentence,
                        kind: 'uncited-claim',
                        reason: 'Scripted example flag',
                        ambiguous: false,
                      },
                    ]
                  : [],
              };
            }),
          },
        });
      }
      case 'rai_review_record_assessment': {
        const result = z
          .object({
            findings: z
              .array(
                z.object({
                  gap: z.object({ id: z.string(), claim: z.string() }),
                }),
              )
              .min(1),
          })
          .parse(latest.result);
        claim = result.findings[0]!.gap;
        return call('rai_review_inspect_evidence', {
          ...ref,
          claimId: claim.id,
          input: {
            searchTerms: overflow
              ? 'xyz '.repeat(49).trim()
              : 'paper dye front prewetting evidence',
          },
        });
      }
      case 'rai_review_inspect_evidence': {
        if (overflow) {
          expect(latest.result).toMatchObject({
            limitations: expect.arrayContaining(['discovery-unavailable']),
          });
          return finish;
        }
        const result = z
          .object({
            complete: z.array(
              z.object({
                id: z.string(),
                identity: z.string(),
                inspectedText: z.string().optional(),
              }),
            ),
          })
          .parse(latest.result);
        const inspected = result.complete.find(
          ({ identity, inspectedText }) =>
            identity === 'verified' && inspectedText,
        );
        if (!claim || !inspected?.inspectedText)
          throw new Error('Missing scripted evidence');
        evidenceId = inspected.id;
        const quote = (text: string) => [{ text, start: 0, end: text.length }];
        // Scripted support only exercises the evidence and preview contracts.
        return call('rai_review_record_evidence_assessment', {
          ...ref,
          claimId: claim.id,
          evidenceId,
          assessment: {
            attribution,
            answer: {
              label: 'supported',
              explanation: 'Synthetic plumbing test.',
              sentenceQuotes: quote(claim.claim),
              abstractQuotes: quote(inspected.inspectedText),
            },
          },
        });
      }
      case 'rai_review_record_evidence_assessment':
        return call('rai_review_preview_citation', {
          ...ref,
          claimId: claim!.id,
          evidenceId,
          templateId: 'fixture',
        });
      case 'rai_review_preview_citation':
        return finish;
      default:
        throw new Error('Unexpected fixture action');
    }
  };
}

function fakeTransport(driver: ReturnType<typeof scriptedReview>) {
  return vi.fn<typeof fetch>(async (_url, init) => {
    expect(new Headers(init?.headers).get('authorization')).toBe(
      'Bearer ' + key,
    );
    const wire = messageInput.parse(JSON.parse(String(init?.body)));
    return Response.json({
      model,
      choices: [
        {
          finish_reason: 'stop',
          message: {
            role: 'assistant',
            content: driver(wire.messages.at(-1)!.content),
          },
        },
      ],
      usage: {
        prompt_tokens: 10,
        completion_tokens: 5,
        total_tokens: 15,
        cost: 0,
      },
    });
  });
}

async function runCase(
  condition: 'generic' | 'rai',
  sourceAccess: Awaited<ReturnType<typeof sourceSnapshot>>,
  transport: typeof fetch,
  limits: NonNullable<z.input<typeof apiRunManifestSchema>['limits']> = {},
) {
  const spec = join(folder, condition + '-api.json');
  const outputDir = join(folder, condition);
  const price = {
    usdPerMillionTokens: 1,
    verifiedAt: '2026-11-28',
    priceSource: 'https://example.invalid/pricing',
  };
  await save(spec, {
    schemaVersion: 'citation-review-api-run@1',
    model: { id: model, provider: 'Example/offline' },
    pricing: { input: price, output: price },
    profile: 'whole-paper-40k',
    limits: { maxModelSteps: 10, ...limits },
    perCaseUsdCeiling: 0.5,
    ledger: {
      path: join(folder, condition + '-ledger.json'),
      projectCapUsd: 5,
      recordedPriorSpendUsd: 0,
      priorSpendProvenance: 'Synthetic fixture',
      allocationUsd: 2,
      allocationProvenance: 'Synthetic fixture',
      create: true,
    },
    sourceAccess,
    condition,
    template: {
      id: 'fixture',
      citationCommand: 'cite',
      punctuation: 'before',
      required: ['authors', 'year', 'venue'],
    },
    cases: [
      {
        caseId: reviewCase.caseId,
        caseDir: repoPath(join(folder, 'inputs')),
        rootFile: 'draft.tex',
        files: draftFiles,
      },
    ],
    outputDir: repoPath(outputDir),
  });
  await runCitationReviewApi({
    manifestPath: spec,
    apiKey: key,
    transport,
    stdout: () => {},
  });
  const [runId] = await readdir(join(outputDir, 'runs'));
  return {
    condition,
    caseFile,
    labelsFile,
    sharedArtifact: repoPath(
      join(outputDir, 'runs', runId!, reviewCase.caseId + '.json'),
    ),
    privateArtifact: repoPath(
      join(outputDir, 'private', runId!, reviewCase.caseId + '.json'),
    ),
  };
}

const scoringOptions = {
  seed: 57,
  resamples: 20,
  overlapThreshold: 0.5,
  includeDisputed: false,
};
async function scoringSpec(
  runs: readonly Awaited<ReturnType<typeof runCase>>[],
  extra: object = {},
) {
  const spec = join(folder, 'score-spec.json');
  await save(spec, {
    schemaVersion: 'citation-review-score-runs@1',
    runs,
    splitManifest: repoPath(splitManifest),
    ...scoringOptions,
    output: repoPath(join(folder, 'aggregate.json')),
    ...extra,
  });
  return spec;
}
const metric = (numerator: number, denominator: number) => ({
  numerator,
  denominator,
  value: denominator ? numerator / denominator : null,
});

describe('offline citation-review pipeline', () => {
  it('rehearses plumbing only from cached sources through discovery, preview and paired scoring', async () => {
    const snapshot = await sourceSnapshot();
    const genericTransport = fakeTransport(scriptedReview());
    const raiTransport = fakeTransport(scriptedReview());
    const generic = await runCase('generic', snapshot, genericTransport);
    const rai = await runCase('rai', snapshot, raiTransport);
    const spec = await scoringSpec([generic, rai]);
    const scored = await scoreCitationReviewRuns(spec);
    const aggregate = await readFile(join(folder, 'aggregate.json'), 'utf8');
    expect(JSON.parse(aggregate)).toEqual(scored);
    expect(scored.options).toEqual(scoringOptions);
    expect(scored.inputSha256).toMatchObject({
      scoreSpec: hash(await readFile(spec)),
      splitManifest: hash(await readFile(splitManifest)),
    });
    for (const [index, run] of [generic, rai].entries()) {
      const result = scored.conditions[run.condition];
      expect(result.paragraphCoverage).toEqual(metric(2, 2));
      expect(result.gap.recall.endToEnd.kindCorrect).toEqual(metric(1, 1));
      expect(result.gap.falseAlarms).toEqual(metric(0, 1));
      expect(result.supportedSuggestions.exactRecovery).toEqual(metric(1, 1));
      expect(result.reportSources).toEqual({
        artifact: 1,
        'reconstructed-unassessed': 0,
      });
      expect(result.usage.usd).toEqual({
        knownTotal: 0,
        knownRuns: 1,
        unknownRuns: 0,
      });
      const shared = await readFile(join(root, run.sharedArtifact), 'utf8');
      const privateBytes = await readFile(join(root, run.privateArtifact));
      const privateText = privateBytes.toString('utf8');
      expect(privateText).toContain(labels.labels[0]!.claimText);
      expect(scored.inputSha256.runs[index]).toMatchObject({
        reportSource: 'artifact',
        sharedArtifactSha256: hash(shared),
        privateArtifactSha256: hash(privateBytes),
      });
      expect(JSON.parse(shared)).toMatchObject({
        privateArtifactSha256: hash(privateBytes),
        ledgerBefore: { spentUsd: 0, committedUsd: 0 },
        ledgerAfter: {
          spentUsd: 0,
          committedUsd: 0,
          blocked: false,
          entries: expect.arrayContaining([
            expect.objectContaining({ state: 'settled', chargedUsd: 0 }),
          ]),
        },
      });
      const state = z
        .object({
          entries: z
            .array(
              z.object({
                state: z.string(),
                chargedMicros: z.number().nullable(),
              }),
            )
            .min(1),
        })
        .parse(await parsed(join(folder, run.condition + '-ledger.json')));
      expect(
        state.entries.every(
          ({ state, chargedMicros }) =>
            state === 'settled' && chargedMicros === 0,
        ),
      ).toBe(true);
      for (const secret of [
        ...labels.labels.map(({ claimText }) => claimText),
        evidenceTitle,
        evidenceText,
      ]) {
        expect(shared).not.toContain(secret);
        expect(aggregate).not.toContain(secret);
      }
    }
    expect(genericTransport).toHaveBeenCalled();
    expect(raiTransport).toHaveBeenCalled();
    expect(scored.pairedRaiMinusGeneric).toMatchObject({
      paperFamilies: 1,
      sampleNote: 'small sample',
      recall: { estimate: 0, lower: 0, upper: 0 },
    });
    expect(scored.pairedCompatibility).toMatchObject({
      version: 'citation-review-pairing@1',
      sharedFamilies: 1,
      compatibleFamilies: 1,
      excludedFamilies: 0,
    });
    await expect(scoreCitationReviewRuns(spec)).rejects.toThrow(
      /^SCORE_RUNS_OUTPUT_EXISTS$/u,
    );
    expect(await readFile(join(folder, 'aggregate.json'), 'utf8')).toBe(
      aggregate,
    );
  });

  it('excludes actual 6000/5000 observation-budget runs from pairing without losing condition denominators', async () => {
    const snapshot = await sourceSnapshot();
    const generic = await runCase(
      'generic',
      snapshot,
      fakeTransport(scriptedReview()),
      { maxObservationBytes: 6000 },
    );
    const rai = await runCase(
      'rai',
      snapshot,
      fakeTransport(scriptedReview()),
      { maxObservationBytes: 5000 },
    );
    for (const [run, bytes] of [
      [generic, 6000],
      [rai, 5000],
    ] as const)
      expect(await parsed(join(root, run.sharedArtifact))).toMatchObject({
        metadata: { limits: { maxObservationBytes: bytes } },
      });
    const scored = await scoreCitationReviewRuns(
      await scoringSpec([generic, rai]),
    );
    for (const condition of ['generic', 'rai'] as const) {
      expect(
        scored.conditions[condition].gap.recall.endToEnd.kindCorrect,
      ).toEqual(metric(1, 1));
      expect(scored.conditions[condition].paragraphCoverage).toEqual(
        metric(2, 2),
      );
      expect(scored.conditions[condition].bootstrap.paperFamilies).toBe(1);
    }
    expect(scored.pairedRaiMinusGeneric.paperFamilies).toBe(0);
    expect(scored.pairedRaiMinusGeneric.recall.estimate).toBeNull();
    expect(scored.pairedCompatibility.exclusions['settings-mismatch']).toBe(1);
  });

  it('excludes comparison-critical pin mismatches while retaining every condition run', async () => {
    const snapshot = await sourceSnapshot();
    const generic = await runCase(
      'generic',
      snapshot,
      fakeTransport(scriptedReview()),
    );
    const rai = await runCase('rai', snapshot, fakeTransport(scriptedReview()));
    const original = await parsed(join(root, rai.sharedArtifact));
    const variants = [
      ['model', ['metadata', 'model', 'id'], 'example/different'],
      ['provider', ['metadata', 'model', 'provider'], 'Different/provider'],
      [
        'source snapshot',
        ['metadata', 'sourceAccess', 'sha256'],
        'a'.repeat(64),
      ],
      ['source access', ['metadata', 'sourceAccess'], { mode: 'none' }],
      ['discovery', ['metadata', 'k'], 4],
      [
        'tool/view version',
        ['metadata', 'viewVersion'],
        'citation-review-views@different',
      ],
      ['code pin', ['metadata', 'gitCommit'], 'a'.repeat(40)],
      ['lock pin', ['metadata', 'pnpmLockSha256'], 'a'.repeat(64)],
      ['runtime', ['metadata', 'nodeVersion'], 'v24.0.0'],
      ['context budget', ['metadata', 'limits', 'maxContextBytes'], 39999],
      ['output budget', ['metadata', 'limits', 'maxOutputTokens'], 1024],
      ['step budget', ['metadata', 'limits', 'maxModelSteps'], 9],
      ['tool budget', ['metadata', 'limits', 'maxToolCalls'], 39],
      ['deadline', ['metadata', 'limits', 'deadlineMs'], 59999],
      ['batch budget', ['metadata', 'limits', 'maxBatchParagraphs'], 3],
      ['result budget', ['metadata', 'limits', 'maxToolResultBytes'], 1999999],
      ['body budget', ['metadata', 'maxBodyBytes'], 63999],
      ['allocation', ['allocationUsd'], 1.5],
      [
        'pricing',
        ['metadata', 'comparison', 'pricing', 'input', 'usdPerMillionTokens'],
        2,
      ],
      [
        'per-case ceiling',
        ['metadata', 'comparison', 'perCaseUsdCeiling'],
        0.4,
      ],
    ] as const;
    for (const [index, [name, path, value]] of variants.entries()) {
      function change(input: unknown, keys: readonly string[]): unknown {
        if (!keys.length) return value;
        const record = z.record(z.string(), z.unknown()).parse(input);
        return {
          ...record,
          [keys[0]!]: change(record[keys[0]!], keys.slice(1)),
        };
      }
      await save(join(root, rai.sharedArtifact), change(original, path));
      const scored = await scoreCitationReviewRuns(
        await scoringSpec([generic, rai], {
          output: repoPath(join(folder, `aggregate-drift-${index}.json`)),
        }),
      );
      expect(scored.conditions.generic.gap.recall.endToEnd.kindCorrect).toEqual(
        metric(1, 1),
      );
      expect(scored.conditions.rai.gap.recall.endToEnd.kindCorrect).toEqual(
        metric(1, 1),
      );
      expect(scored.pairedRaiMinusGeneric.paperFamilies, name).toBe(0);
      expect(
        scored.pairedCompatibility.exclusions['settings-mismatch'],
        name,
      ).toBe(1);
    }
  }, 60_000);

  it.each(['historical', 'invalid'] as const)(
    'keeps %s comparison metadata per-condition but unpaired',
    async (kind) => {
      const snapshot = await sourceSnapshot();
      const generic = await runCase(
        'generic',
        snapshot,
        fakeTransport(scriptedReview()),
      );
      const rai = await runCase(
        'rai',
        snapshot,
        fakeTransport(scriptedReview()),
      );
      const shared = z
        .object({ metadata: z.record(z.string(), z.unknown()) })
        .passthrough()
        .parse(await parsed(join(root, rai.sharedArtifact)));
      if (kind === 'historical') delete shared.metadata.comparison;
      else
        shared.metadata.comparison = {
          schemaVersion: 'citation-review-comparison@1',
          perCaseUsdCeiling: -1,
        };
      await save(join(root, rai.sharedArtifact), shared);
      const scored = await scoreCitationReviewRuns(
        await scoringSpec([generic, rai]),
      );
      expect(scored.conditions.rai.paragraphCoverage).toEqual(metric(2, 2));
      expect(
        scored.pairedCompatibility.exclusions['unverifiable-settings'],
      ).toBe(1);
      expect(scored.pairedRaiMinusGeneric.paperFamilies).toBe(0);
    },
  );

  it('retains a failed condition in a compatible paired family instead of excluding its outcome', async () => {
    const snapshot = await sourceSnapshot();
    const generic = await runCase(
      'generic',
      snapshot,
      fakeTransport(scriptedReview()),
    );
    // A known-cost malformed response produces a stopped run, without an unknown-charge ledger block.
    const rai = await runCase(
      'rai',
      snapshot,
      fakeTransport(() => 'not-json'),
    );
    const scored = await scoreCitationReviewRuns(
      await scoringSpec([generic, rai]),
    );
    expect(scored.conditions.rai.failures.failedRuns).toEqual(metric(1, 1));
    expect(scored.conditions.rai.gap.recall.endToEnd.kindCorrect).toEqual(
      metric(0, 1),
    );
    expect(scored.pairedCompatibility.compatibleFamilies).toBe(1);
    expect(scored.pairedRaiMinusGeneric.paperFamilies).toBe(1);
    expect(scored.pairedRaiMinusGeneric.recall.estimate).toBe(-1);
  });

  it('requires identical case/attempt multisets for a whole family rather than pairing a convenient subset', async () => {
    const snapshot = await sourceSnapshot();
    const generic = await runCase(
      'generic',
      snapshot,
      fakeTransport(scriptedReview()),
    );
    const rai = await runCase('rai', snapshot, fakeTransport(scriptedReview()));
    const runId = randomUUID();
    const extra = {
      ...generic,
      sharedArtifact: repoPath(join(folder, 'extra-shared.json')),
      privateArtifact: repoPath(join(folder, 'extra-private.json')),
    };
    const envelope = z
      .record(z.string(), z.unknown())
      .parse(await parsed(join(root, generic.privateArtifact)));
    await save(join(root, extra.privateArtifact), { ...envelope, runId });
    const shared = z
      .record(z.string(), z.unknown())
      .parse(await parsed(join(root, generic.sharedArtifact)));
    await save(join(root, extra.sharedArtifact), {
      ...shared,
      runId,
      privateArtifactSha256: hash(
        await readFile(join(root, extra.privateArtifact)),
      ),
    });
    const scored = await scoreCitationReviewRuns(
      await scoringSpec([generic, rai, extra]),
    );
    expect(scored.conditions.generic.gap.recall.endToEnd.kindCorrect).toEqual(
      metric(2, 2),
    );
    expect(scored.conditions.rai.gap.recall.endToEnd.kindCorrect).toEqual(
      metric(1, 1),
    );
    expect(
      scored.pairedCompatibility.exclusions['case-inventory-mismatch'],
    ).toBe(1);
    expect(scored.pairedRaiMinusGeneric.paperFamilies).toBe(0);
  });

  it('reconstructs an unassessed report for a real null controller report and retains recall denominators', async () => {
    const snapshot = await sourceSnapshot();
    const transport = vi.fn<typeof fetch>(async () => {
      throw new Error('Unexpected fixture dispatch');
    });
    // The list-tools response exceeds this bound, so no review session has opened.
    const generic = await runCase('generic', snapshot, transport, {
      maxToolResultBytes: 1000,
    });
    expect(transport).not.toHaveBeenCalled();
    expect(await parsed(join(root, generic.privateArtifact))).toMatchObject({
      report: null,
    });
    const scored = await scoreCitationReviewRuns(await scoringSpec([generic]));
    expect(scored.inputSha256.runs[0]?.reportSource).toBe(
      'reconstructed-unassessed',
    );
    expect(scored.conditions.generic).toMatchObject({
      reportSources: { artifact: 0, 'reconstructed-unassessed': 1 },
      paragraphCoverage: metric(0, 2),
      gap: {
        recall: {
          endToEnd: { detected: metric(0, 1), kindCorrect: metric(0, 1) },
        },
        falseAlarms: metric(0, 1),
      },
      failures: { failedRuns: metric(1, 1) },
    });
  });

  it('keeps search overflow distinguishable from an empty discovery result', async () => {
    const snapshot = await sourceSnapshot();
    const transport = fakeTransport(scriptedReview(true));
    const generic = await runCase('generic', snapshot, transport);
    // A script assertion failure would be converted to a stopped run by the transport boundary.
    expect(await parsed(join(root, generic.sharedArtifact))).toMatchObject({
      reason: 'finished',
    });
  });

  it('rejects a private byte change and each mismatched identity even when the hash is updated', async () => {
    const snapshot = await sourceSnapshot();
    const run = await runCase(
      'generic',
      snapshot,
      fakeTransport(() => finish),
    );
    const shared = z
      .record(z.string(), z.unknown())
      .parse(await parsed(join(root, run.sharedArtifact)));
    const privatePath = join(root, run.privateArtifact);
    const originalBytes = await readFile(privatePath);
    const reported = z
      .record(z.string(), z.unknown())
      .parse(JSON.parse(originalBytes.toString('utf8')));
    await writeFile(
      privatePath,
      Buffer.concat([originalBytes, Buffer.from(' ')]),
    );
    const spec = await scoringSpec([run]);
    await expect(scoreCitationReviewRuns(spec)).rejects.toThrow(
      /^SCORE_RUNS_ARTIFACT_PAIR_MISMATCH$/u,
    );
    for (const delta of [
      { runId: '945ed50a-b42c-4e78-a11b-78699a254c62' },
      { caseId: 'other-case' },
    ]) {
      await save(privatePath, { ...reported, ...delta });
      await save(join(root, run.sharedArtifact), {
        ...shared,
        privateArtifactSha256: hash(await readFile(privatePath)),
      });
      await expect(scoreCitationReviewRuns(spec)).rejects.toThrow(
        /^SCORE_RUNS_ARTIFACT_PAIR_MISMATCH$/u,
      );
    }
    await expect(
      readFile(join(folder, 'aggregate.json')),
    ).rejects.toMatchObject({ code: 'ENOENT' });
  });

  it('checks exact gold spans and requires a frozen manifest for held-out scoring', async () => {
    const changedCase = join(folder, 'held-out-case.json');
    await save(changedCase, { ...reviewCase, split: 'held-out' });
    const run = {
      condition: 'generic' as const,
      caseFile: repoPath(changedCase),
      labelsFile,
      sharedArtifact: repoPath(join(folder, 'unused-shared.json')),
      privateArtifact: repoPath(join(folder, 'unused-private.json')),
    };
    await expect(
      scoreCitationReviewRuns(
        await scoringSpec([run], { splitManifest: undefined }),
      ),
    ).rejects.toThrow(/^SCORE_RUNS_HELD_OUT_REQUIRES_FROZEN_MANIFEST$/u);
    const changedLabels = join(folder, 'changed-labels.json');
    await save(changedLabels, {
      ...labels,
      labels: labels.labels.map((label) => ({
        ...label,
        claimText: 'Synthetic mismatched span.',
      })),
    });
    await expect(
      scoreCitationReviewRuns(
        await scoringSpec([{ ...run, labelsFile: repoPath(changedLabels) }]),
      ),
    ).rejects.toThrow(/^LABEL_SPAN_MISMATCH$/u);
  });
});
