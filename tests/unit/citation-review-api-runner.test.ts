import { execFileSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import {
  mkdir,
  mkdtemp,
  readFile,
  readdir,
  rm,
  writeFile,
} from 'node:fs/promises';
import { dirname, join, relative, sep } from 'node:path';
import { fileURLToPath } from 'node:url';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { z } from 'zod';
import { syntheticPaper } from '../../evals/fixtures/synthetic-paper.js';
import { runCitationReviewApi } from '../../evals/runners/citation-review-api.js';
import type { apiRunManifestSchema } from '../../evals/runners/citation-review-api.js';
import {
  capacityDriver,
  packagedInstruction,
} from '../../evals/runners/citation-review-capacity.js';
import { createProjectSpendLedger } from '../../src/models/project-spend.js';

const testKey = 'OFFLINE-RUNNER-SENTINEL-7d148124';
const model = 'example/offline-fixture';
const repo = fileURLToPath(new URL('../../', import.meta.url));
const prefix = join(repo, 'results', 'citation-api-test-');
const repoPath = (path: string) => relative(repo, path).split(sep).join('/');
const hash = (text: string) => createHash('sha256').update(text).digest('hex');
const finish = JSON.stringify({
  action: 'finish',
  tool: '',
  argumentsJson: '{}',
  summary: '',
});
const snapshotSource = {
  title: 'Frozen Source for Citation Review',
  authors: ['Sample, Avery'],
  year: 2026,
  venue: 'Fixture Journal',
  type: 'journal-article',
  doi: '10.0000/frozen-fixture',
  arxivId: null,
  source: 'snapshot-test',
  sourceUrl: 'https://example.invalid/snapshot',
  retrievedAt: '2026-11-28T00:00:00Z',
  abstract: 'Frozen evidence text resides only in the private report.',
};
const fixturePaper = syntheticPaper('conference');

type Manifest = z.input<typeof apiRunManifestSchema>;
let folder: string;
let manifestPath: string;
let manifest: Manifest;
let stdout: ReturnType<typeof vi.fn<(text: string) => void>>;

beforeEach(async () => {
  folder = await mkdtemp(prefix);
  manifestPath = join(folder, 'manifest.json');
  stdout = vi.fn<(text: string) => void>();
  const caseDir = join(folder, 'inputs');
  const files = Object.entries(fixturePaper.draft.sources).map(
    ([path, text]) => ({ path, text, sha256: hash(text) }),
  );
  for (const { path, text } of files) {
    const target = join(caseDir, path);
    await mkdir(dirname(target), { recursive: true });
    await writeFile(target, text);
  }
  const snapshotPath = join(folder, 'snapshot.json');
  const snapshot = JSON.stringify({
    schemaVersion: 'citation-review-sources@1',
    records: [snapshotSource],
  });
  await writeFile(snapshotPath, snapshot);
  const price = {
    usdPerMillionTokens: 1,
    verifiedAt: '2026-11-28',
    priceSource: 'https://example.invalid/pricing',
  };
  manifest = {
    schemaVersion: 'citation-review-api-run@1',
    model: { id: model, provider: 'Example/offline' },
    pricing: { input: price, output: price },
    profile: 'whole-paper-40k',
    limits: { maxModelSteps: 5 },
    perCaseUsdCeiling: 1,
    ledger: {
      path: join(folder, 'ledger.json'),
      projectCapUsd: 5,
      recordedPriorSpendUsd: 0.25,
      priorSpendProvenance: 'Synthetic temporary ledger',
      allocationUsd: 2,
      allocationProvenance: 'Synthetic development allocation',
      create: true,
    },
    sourceAccess: {
      mode: 'frozen-snapshot',
      path: repoPath(snapshotPath),
      sha256: hash(snapshot),
    },
    template: {
      id: 'fixture',
      citationCommand: 'cite',
      punctuation: 'before',
      required: [],
    },
    condition: 'generic',
    cases: [
      {
        caseId: 'fixture-case',
        caseDir: repoPath(caseDir),
        rootFile: fixturePaper.draft.root!,
        files: files.map(({ path, sha256 }) => ({ path, sha256 })),
      },
    ],
    outputDir: repoPath(join(folder, 'artifacts')),
  };
});

afterEach(async () => {
  if (folder?.startsWith(prefix))
    await rm(folder, { recursive: true, force: true });
});

const incoming = z.object({
  messages: z.array(z.object({ content: z.string() })).min(1),
});
function fake(
  options: {
    cost?: number;
    unknown?: boolean;
    action?: (context: string) => string;
  } = {},
) {
  return vi.fn<typeof fetch>(async (_url, request) => {
    expect(new Headers(request?.headers).get('authorization')).toBe(
      'Bearer ' + testKey,
    );
    const { messages } = incoming.parse(JSON.parse(String(request?.body)));
    return Response.json({
      model,
      choices: [
        {
          finish_reason: 'stop',
          message: {
            role: 'assistant',
            content: options.action?.(messages.at(-1)!.content) ?? finish,
          },
        },
      ],
      usage: {
        prompt_tokens: 17,
        completion_tokens: 3,
        total_tokens: 20,
        ...(options.unknown ? {} : { cost: options.cost ?? 0.01 }),
      },
    });
  });
}

async function run(
  options: Partial<Parameters<typeof runCitationReviewApi>[0]> = {},
  input: unknown = manifest,
) {
  await writeFile(manifestPath, JSON.stringify(input));
  return runCitationReviewApi({
    manifestPath,
    apiKey: testKey,
    stdout,
    ...options,
  });
}

async function artifacts() {
  const output = join(repo, manifest.outputDir);
  const runs = join(output, 'runs');
  const [runId] = await readdir(runs);
  const filename = manifest.cases[0]!.caseId + '.json';
  const sharedPath = join(runs, runId!, filename);
  const privatePath = join(output, 'private', runId!, filename);
  return {
    sharedPath,
    privatePath,
    sharedText: await readFile(sharedPath, 'utf8'),
    privateText: await readFile(privatePath, 'utf8'),
    files: await readdir(dirname(sharedPath)),
  };
}

async function ledger() {
  manifest.ledger.create = false;
  return createProjectSpendLedger({
    path: manifest.ledger.path,
    capUsd: manifest.ledger.projectCapUsd,
    priorSpentUsd: manifest.ledger.recordedPriorSpendUsd,
  });
}

describe('citation-review API runner', () => {
  it.each(['generic', 'rai'] as const)(
    'shares the adapter admission ceiling and records the view protocol for %s',
    async (condition) => {
      manifest.condition = condition;
      manifest.maxBodyBytes = 64_001;
      const transport = fake();
      await expect(run({ transport, dryRun: true })).rejects.toThrow(
        'INVALID_API_RUN_MANIFEST',
      );
      expect(transport).not.toHaveBeenCalled();
      await expect(readFile(manifest.ledger.path)).rejects.toMatchObject({
        code: 'ENOENT',
      });
      manifest.maxBodyBytes = 64_000;
      manifest.limits = { ...manifest.limits, maxContextBytes: 64_001 };
      await expect(run({ transport, dryRun: true })).rejects.toThrow(
        'INVALID_API_RUN_LIMITS',
      );
      manifest.limits = { ...manifest.limits, maxContextBytes: 40_000 };
      await run({ transport, dryRun: true });
      expect(JSON.parse(stdout.mock.calls.at(-1)![0])).toMatchObject({
        maxBodyBytes: 64_000,
        bodyAdmissionCeilingBytes: 64_000,
        viewVersion: 'citation-review-views@2',
        perCallReservationUsd: 0.102048,
      });
      expect(transport).not.toHaveBeenCalled();
      await run({ transport });
      const { sharedText } = await artifacts();
      expect(JSON.parse(sharedText)).toMatchObject({
        metadata: {
          maxBodyBytes: 64_000,
          bodyAdmissionCeilingBytes: 64_000,
          viewVersion: 'citation-review-views@2',
        },
      });
    },
  );
  it('refuses missing credentials before accessing transport or creating a ledger', async () => {
    const transport = fake();
    await writeFile(manifestPath, JSON.stringify(manifest));
    await expect(
      runCitationReviewApi({ manifestPath, stdout, transport }),
    ).rejects.toThrow(/^OPENROUTER_API_KEY_REQUIRED$/u);
    expect(transport).not.toHaveBeenCalled();
    expect(stdout).not.toHaveBeenCalled();
    await expect(readFile(manifest.ledger.path)).rejects.toMatchObject({
      code: 'ENOENT',
    });
  });

  it('filters a credential echoed by the response and keeps it out of both artifacts and output', async () => {
    const stderr = vi.spyOn(process.stderr, 'write');
    try {
      const transport = fake({
        action: () =>
          JSON.stringify({
            action: 'finish',
            tool: '',
            argumentsJson: '{}',
            summary: testKey,
          }),
      });
      await run({ transport });
      const { sharedText, privateText } = await artifacts();
      expect(transport).toHaveBeenCalledTimes(1);
      expect(JSON.parse(sharedText)).toMatchObject({
        reason: 'model-unavailable',
        runRecordForScorer: { usd: 0.01 },
      });
      expect(
        [
          sharedText,
          privateText,
          ...stdout.mock.calls.flat(),
          ...stderr.mock.calls.map(([chunk]) => String(chunk)),
        ].join('\n'),
      ).not.toContain(testKey);
      manifest.ledger.create = false;
      await expect(
        run(
          { transport },
          { ...manifest, pricing: { ...manifest.pricing, api_key: testKey } },
        ),
      ).rejects.toThrow(/^INVALID_API_RUN_MANIFEST$/u);
      expect(transport).toHaveBeenCalledTimes(1);
    } finally {
      stderr.mockRestore();
    }
  });

  it.each(['blocked', 'uncertain', 'reserved'] as const)(
    'refuses a %s ledger before dispatch',
    async (state) => {
      const existing = await ledger();
      const id = (await existing.reserve(0.1))!;
      if (state !== 'reserved') {
        await existing.markDispatched(id);
        if (state === 'uncertain') await existing.markUncertain(id);
        else await existing.settle(id, 0.2);
      }
      const transport = fake();
      await expect(run({ transport })).rejects.toThrow(
        /^API_LEDGER_NOT_READY$/u,
      );
      expect(transport).not.toHaveBeenCalled();
    },
  );

  it('refuses incompatible recorded prior spend and preserves the existing ledger bytes', async () => {
    await ledger();
    const previous = await readFile(manifest.ledger.path, 'utf8');
    manifest.ledger.recordedPriorSpendUsd = 0.75;
    const transport = fake();
    await expect(run({ transport })).rejects.toThrow(
      /^API_LEDGER_OPEN_FAILED$/u,
    );
    expect(transport).not.toHaveBeenCalled();
    expect(await readFile(manifest.ledger.path, 'utf8')).toBe(previous);
  });

  it('requires a deliberate create setting for a missing ledger and refuses create over an existing file', async () => {
    const transport = fake();
    manifest.ledger.create = false;
    await expect(run({ transport, dryRun: true })).rejects.toThrow(
      /^API_LEDGER_MISSING$/u,
    );
    await ledger();
    manifest.ledger.create = true;
    await expect(run({ transport, dryRun: true })).rejects.toThrow(
      /^API_LEDGER_ALREADY_EXISTS$/u,
    );
    expect(transport).not.toHaveBeenCalled();
  });

  it('refuses a per-case ceiling below one reservation before opening the ledger', async () => {
    manifest.perCaseUsdCeiling = 0.01;
    const transport = fake();
    await expect(run({ transport })).rejects.toThrow(
      /^API_CASE_CEILING_BELOW_ONE_RESERVATION$/u,
    );
    expect(transport).not.toHaveBeenCalled();
    await expect(readFile(manifest.ledger.path)).rejects.toMatchObject({
      code: 'ENOENT',
    });
  });

  it.each([0, 4.76])(
    'rejects an invalid development allocation of %s USD',
    async (allocationUsd) => {
      manifest.ledger.allocationUsd = allocationUsd;
      const transport = fake();
      await expect(run({ transport, dryRun: true })).rejects.toThrow(
        /^INVALID_API_RUN_MANIFEST$/u,
      );
      expect(transport).not.toHaveBeenCalled();
    },
  );

  it.each([
    [0.02, false],
    [0.01, true],
  ] as const)(
    'checks whether the next case ceiling fits after a %s USD charge',
    async (cost, fits) => {
      manifest.ledger.allocationUsd = 0.15;
      manifest.perCaseUsdCeiling = 0.14;
      manifest.cases.push({ ...manifest.cases[0]!, caseId: 'second-case' });
      const transport = fake({ cost });
      const started = run({ transport });
      if (fits) await started;
      else
        await expect(started).rejects.toThrow(
          /^API_LEDGER_ALLOCATION_EXCEEDED$/u,
        );
      expect(transport).toHaveBeenCalledTimes(fits ? 2 : 1);
      const artifact = await artifacts();
      expect(artifact.files.sort()).toEqual(
        fits
          ? ['fixture-case.json', 'second-case.json']
          : ['fixture-case.json'],
      );
      expect(JSON.parse(artifact.sharedText)).toMatchObject({
        allocationUsd: 0.15,
      });
    },
  );

  it('includes earlier known case charges in the next reservation check', async () => {
    manifest.perCaseUsdCeiling = 0.14;
    const transport = fake({ cost: 0.05, action: capacityDriver(0) });
    await run({ transport });
    expect(transport).toHaveBeenCalledTimes(1);
    expect(JSON.parse((await artifacts()).sharedText)).toMatchObject({
      reason: 'budget-exhausted',
      runRecordForScorer: {
        usd: 0.05,
        usage: { inputTokens: 17, outputTokens: 3 },
      },
      modelSteps: [
        { dispatched: true, usd: 0.05 },
        { dispatched: false, usd: 0 },
      ],
      ledgerAfter: { blocked: false },
    });
  });

  it('retains an unknown charge, writes the stopped case and prevents the next dispatch', async () => {
    manifest.cases.push({ ...manifest.cases[0]!, caseId: 'second-case' });
    const transport = fake({ unknown: true });
    await expect(run({ transport })).rejects.toThrow(/^API_LEDGER_NOT_READY$/u);
    expect(transport).toHaveBeenCalledTimes(1);
    const artifact = await artifacts();
    expect(artifact.files).toEqual(['fixture-case.json']);
    expect(JSON.parse(artifact.sharedText)).toMatchObject({
      reason: 'model-unavailable',
      status: 'stopped',
      runRecordForScorer: { usd: null },
      modelSteps: [{ dispatched: true, usd: null }],
      ledgerAfter: {
        blocked: true,
        spentUsd: null,
        entries: [{ state: 'uncertain' }],
      },
    });
  });

  it('validates a dry run, prints reservation-based planning bounds and dispatches nothing', async () => {
    manifest.sourceAccess = { mode: 'none' };
    manifest.perCaseUsdCeiling = 0.14;
    manifest.limits = { maxModelSteps: 2 };
    manifest.cases.push({ ...manifest.cases[0]!, caseId: 'second-case' });
    const transport = fake();
    await run({ transport, dryRun: true });
    expect(transport).not.toHaveBeenCalled();
    expect(JSON.parse(stdout.mock.calls[0]![0])).toMatchObject({
      cases: ['fixture-case', 'second-case'],
      perCallReservationUsd: 0.102048,
      perCaseUpperBoundUsd: 0.14,
      totalUpperBoundUsd: 0.28,
      remainingProjectHeadroomUsd: 4.75,
      remainingAllocationHeadroomUsd: 2,
      ledger: 'would-create',
    });
    await expect(readFile(manifest.ledger.path)).rejects.toMatchObject({
      code: 'ENOENT',
    });
    await expect(run({ transport })).rejects.toThrow(
      /^API_SOURCE_SNAPSHOT_REQUIRED$/u,
    );
    expect(transport).not.toHaveBeenCalled();
  });

  it('requires an existing parent for a dry-run ledger creation plan', async () => {
    manifest.ledger.path = join(folder, 'missing', 'ledger.json');
    const transport = fake();
    await expect(run({ transport, dryRun: true })).rejects.toThrow(
      /^API_LEDGER_PARENT_MISSING$/u,
    );
    expect(transport).not.toHaveBeenCalled();
    await expect(readdir(dirname(manifest.ledger.path))).rejects.toMatchObject({
      code: 'ENOENT',
    });
  });

  it('validates an existing dry-run ledger without rewriting it and reports both balances', async () => {
    const existing = await ledger();
    const id = (await existing.reserve(0.1))!;
    await existing.markDispatched(id);
    await existing.settle(id, 0.05);
    const before =
      JSON.stringify(
        JSON.parse(await readFile(manifest.ledger.path, 'utf8')),
        null,
        2,
      ) + '\n';
    await writeFile(manifest.ledger.path, before);
    const transport = fake();
    await run({ transport, dryRun: true });
    expect(transport).not.toHaveBeenCalled();
    expect(await readFile(manifest.ledger.path, 'utf8')).toBe(before);
    expect(JSON.parse(stdout.mock.calls[0]![0])).toMatchObject({
      ledger: 'existing',
      remainingProjectHeadroomUsd: 4.7,
      remainingAllocationHeadroomUsd: 1.95,
    });
  });

  it('uses the same frozen BM25 discovery in both conditions and keeps source text private', async () => {
    const access = manifest.sourceAccess;
    if (access.mode !== 'frozen-snapshot')
      throw new Error('Missing frozen fixture');
    const secondary = {
      ...snapshotSource,
      title: 'Citation review of bibliographies',
      doi: '10.0000/secondary-fixture',
      abstract: 'Bibliography review can involve several steps.',
    };
    const distractor = {
      ...snapshotSource,
      title: 'Urban transport planning',
      doi: '10.0000/unrelated-fixture',
      abstract: 'Bus networks connect suburbs to the city.',
    };
    const snapshot = JSON.stringify({
      schemaVersion: 'citation-review-sources@1',
      records: [distractor, secondary, snapshotSource],
    });
    await writeFile(join(repo, access.path), snapshot);
    manifest.sourceAccess = { ...access, sha256: hash(snapshot) };
    manifest.limits = { maxModelSteps: 10 };
    const inspectable = z.object({
      sessionId: z.string(),
      revision: z.string(),
      recent: z.array(z.object({ tool: z.string(), result: z.unknown() })),
    });
    const finding = z.object({
      findings: z.array(z.object({ gap: z.object({ id: z.string() }) })).min(1),
    });
    const matches = [];
    for (const condition of ['generic', 'rai'] as const) {
      const drive = capacityDriver(0);
      manifest.condition = condition;
      manifest.ledger.path = join(folder, condition + '-ledger.json');
      manifest.outputDir = repoPath(join(folder, condition));
      const transport = fake({
        action(content) {
          const context = inspectable.parse(JSON.parse(content));
          const latest = context.recent.at(-1);
          if (latest?.tool === 'rai_review_inspect_evidence') return finish;
          const found = finding.safeParse(latest?.result);
          if (!found.success) return drive(content);
          return JSON.stringify({
            action: 'call',
            tool: 'rai_review_inspect_evidence',
            argumentsJson: JSON.stringify({
              sessionId: context.sessionId,
              revision: context.revision,
              claimId: found.data.findings[0]!.gap.id,
              input: { searchTerms: 'citation evidence from the frozen pool' },
            }),
            summary: '',
          });
        },
      });
      await run({ transport });
      const { sharedPath, privatePath, sharedText, privateText } =
        await artifacts();
      const privateEnvelope = z
        .strictObject({
          schemaVersion: z.literal('citation-review-api-private@1'),
          runId: z.uuid(),
          caseId: z.string(),
          report: z.object({
            findings: z
              .array(z.object({ gap: z.object({ claim: z.string() }) }))
              .min(1),
            evidence: z
              .array(
                z.object({
                  record: z.object({ doi: z.string().nullable() }).optional(),
                }),
              )
              .min(1),
          }),
        })
        .parse(JSON.parse(privateText));
      const { report: privateReport, runId, caseId } = privateEnvelope;
      const claim = privateReport.findings[0]!.gap.claim;
      expect(
        Object.values(fixturePaper.draft.sources).some((text) =>
          text.includes(claim),
        ),
      ).toBe(true);
      expect(privateText).toContain(snapshotSource.abstract);
      expect(sharedText).not.toContain(claim);
      expect(sharedText).not.toContain(snapshotSource.abstract);
      expect(sharedText).not.toContain(snapshotSource.title);
      const matched = privateReport.evidence.flatMap(({ record }) =>
        record?.doi ? [record.doi] : [],
      );
      expect(matched).toEqual([snapshotSource.doi, secondary.doi]);
      matches.push(matched);
      expect(JSON.parse(sharedText)).toMatchObject({
        runId,
        caseId,
        privateArtifactSha256: hash(privateText),
        files: manifest.cases[0]!.files,
        metadata: {
          template: manifest.template,
          sourceAccess: { mode: 'frozen-snapshot', sha256: hash(snapshot) },
          discovery: 'snapshot-bm25@1',
          k: 5,
          k1: 1.2,
          b: 0.75,
        },
        runRecordForScorer: { condition, reason: 'finished' },
      });
      const ignored = execFileSync(
        'git',
        ['check-ignore', '--', repoPath(sharedPath), repoPath(privatePath)],
        { cwd: repo, encoding: 'utf8' },
      )
        .trim()
        .split(/\r?\n/u);
      expect(ignored).toEqual([repoPath(sharedPath), repoPath(privatePath)]);
    }
    expect(matches[0]).toEqual(matches[1]);
  });

  it.each(['generic', 'rai'] as const)(
    'records the effective %s instruction metadata',
    async (condition) => {
      manifest.condition = condition;
      const transport = fake();
      await run({ transport });
      const packed = await packagedInstruction();
      const instruction =
        condition === 'generic'
          ? { version: 'generic@2' }
          : {
              version: packed.version,
              sha256: packed.sha256,
              sources: packed.sources,
            };
      expect(JSON.parse((await artifacts()).sharedText)).toMatchObject({
        metadata: {
          instruction,
          gitCommit: expect.stringMatching(/^[a-f0-9]{40}$/u),
          manifestSha256: expect.stringMatching(/^[a-f0-9]{64}$/u),
          pnpmLockSha256: expect.stringMatching(/^[a-f0-9]{64}$/u),
          nodeVersion: process.version,
          pnpmVersion: '10.32.1',
          comparison: {
            schemaVersion: 'citation-review-comparison@1',
            pricing: manifest.pricing,
            perCaseUsdCeiling: manifest.perCaseUsdCeiling,
          },
        },
      });
    },
  );

  it.each([
    'ledger',
    'output',
    'input traversal',
    'gold',
    'absolute draft',
    'key-like field',
  ] as const)('rejects an invalid %s manifest field', async (kind) => {
    const entry = manifest.cases[0]!;
    let input: unknown = manifest;
    if (kind === 'ledger') manifest.ledger.path = 'ledger.json';
    if (kind === 'output') manifest.outputDir = 'evals/results-outside';
    if (kind === 'input traversal') entry.caseDir += '/../inputs';
    if (kind === 'gold') entry.caseDir += '/GoLd';
    if (kind === 'absolute draft')
      entry.files[0]!.path = join(folder, 'draft.tex');
    if (kind === 'key-like field')
      input = {
        ...manifest,
        pricing: { ...manifest.pricing, access_token: 'inert' },
      };
    const transport = fake();
    await expect(run({ transport, dryRun: true }, input)).rejects.toThrow(
      /^INVALID_API_RUN_MANIFEST$/u,
    );
    expect(transport).not.toHaveBeenCalled();
  });

  it('rejects a changed frozen snapshot before opening the ledger', async () => {
    const access = manifest.sourceAccess;
    if (access.mode !== 'frozen-snapshot')
      throw new Error('Missing frozen fixture');
    await writeFile(
      join(repo, access.path),
      JSON.stringify({
        schemaVersion: 'citation-review-sources@1',
        records: [],
      }),
    );
    const transport = fake();
    await expect(run({ transport })).rejects.toThrow(
      /^INVALID_API_SOURCE_SNAPSHOT$/u,
    );
    expect(transport).not.toHaveBeenCalled();
    await expect(readFile(manifest.ledger.path)).rejects.toMatchObject({
      code: 'ENOENT',
    });
  });

  it.each(['extra', 'missing', 'modified'] as const)(
    'refuses %s draft files before dispatch',
    async (kind) => {
      const entry = manifest.cases[0]!;
      if (kind === 'extra')
        await writeFile(join(repo, entry.caseDir, 'extra.tex'), 'Unexpected');
      if (kind === 'missing')
        entry.files.push({ path: 'missing.bib', sha256: hash('expected') });
      if (kind === 'modified') entry.files[0]!.sha256 = hash('different bytes');
      const transport = fake();
      await expect(run({ transport, dryRun: true })).rejects.toThrow(
        /^INVALID_API_RUN_DRAFT$/u,
      );
      expect(transport).not.toHaveBeenCalled();
    },
  );
});
