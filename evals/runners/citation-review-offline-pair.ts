import { createHash } from 'node:crypto';
import { mkdir, mkdtemp, readFile, readdir, writeFile } from 'node:fs/promises';
import { basename, join, relative, sep } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { z } from 'zod';
import { fairmetaSmokeTemplate } from '../../src/references/audit/format.js';
import {
  caseLabelsSchema,
  caseSchema,
} from '../benchmarks/citation-review/schema.js';
import {
  matchedSettings,
  offlinePairVersion,
  pairDigest,
} from '../benchmarks/citation-review/pair-provenance.js';
import {
  apiRunManifestSchema,
  runCitationReviewApi,
} from './citation-review-api.js';
import { scoreCitationReviewRuns } from './citation-review-score-runs.js';

const repo = fileURLToPath(new URL('../../', import.meta.url));
const original = 'evals/benchmarks/citation-review/synthetic/';
const model = 'fixture/citation-review';
const provider = 'Fixture/offline';
const fixtureCredential = 'OFFLINE-PAIRED-REVIEW-SENTINEL';
const sha256 = (bytes: string | Uint8Array) =>
  createHash('sha256').update(bytes).digest('hex');
const read = (path: string) => readFile(join(repo, path), 'utf8');
const save = (path: string, data: unknown) =>
  writeFile(join(repo, path), JSON.stringify(data, null, 2) + '\n', {
    flag: 'wx',
  });
const ref = async (path: string) => ({
  path,
  sha256: sha256(await readFile(join(repo, path))),
});

async function stageCase(output: string) {
  const sample = caseSchema.parse(
    JSON.parse(await read(original + 'inputs/case.json')),
  );
  const labels = caseLabelsSchema.parse(
    JSON.parse(await read(original + 'gold/labels.json')),
  );
  if (sample.split !== 'development' || sample.provenance.kind !== 'synthetic')
    throw new Error('OFFLINE_PAIR_REQUIRES_SYNTHETIC_DEVELOPMENT_CASE');
  const caseDir = output + '/manuscript';
  const evaluator = output + '/evaluator';
  await Promise.all([mkdir(join(repo, caseDir)), mkdir(join(repo, evaluator))]);
  const paper = (await read(sample.draft.path))
    .replace('\\documentclass{article}', '\\documentclass[]{fairmeta}')
    .replace(
      '\\bibliographystyle{plain}',
      '\\bibliographystyle{assets/plainnat}',
    );
  const draftPath = caseDir + '/paper.tex';
  const bibPath = caseDir + '/references.bib';
  await Promise.all([
    writeFile(join(repo, draftPath), paper, { flag: 'wx' }),
    writeFile(join(repo, bibPath), await read(sample.companionFiles[0]!.path), {
      flag: 'wx',
    }),
  ]);
  const [draft, bib] = await Promise.all([ref(draftPath), ref(bibPath)]);
  const caseFile = evaluator + '/case.json';
  const labelsFile = evaluator + '/labels.json';
  await Promise.all([
    save(caseFile, { ...sample, draft, companionFiles: [bib] }),
    save(labelsFile, {
      ...labels,
      labels: labels.labels.map((label) => {
        const start = paper.indexOf(label.claimText);
        if (start < 0 || paper.indexOf(label.claimText, start + 1) >= 0)
          throw new Error('OFFLINE_PAIR_LABEL_NOT_UNIQUE');
        return {
          ...label,
          file: draftPath,
          start,
          end: start + label.claimText.length,
        };
      }),
    }),
  ]);
  const splitManifest = evaluator + '/split.json';
  const pinned = await Promise.all([
    ref(caseFile),
    ref(labelsFile),
    Promise.resolve(draft),
    Promise.resolve(bib),
  ]);
  await save(splitManifest, {
    schemaVersion: sample.schemaVersion,
    frozen: true,
    splits: { development: [sample.caseId], validation: [], 'held-out': [] },
    files: Object.fromEntries(pinned.map(({ path, sha256 }) => [path, sha256])),
  });
  const snapshot = output + '/source-snapshot.json';
  await save(snapshot, {
    schemaVersion: 'citation-review-sources@1',
    records: [
      {
        title: 'Prewetting paper strips and dye front spread',
        authors: ['A. Fixture'],
        year: 2024,
        venue: 'Fixture Journal',
        type: 'journal-article',
        doi: '10.0000/synthetic-strips.1999',
        arxivId: null,
        source: 'synthetic-fixture',
        sourceUrl: 'https://example.invalid/paper-strips',
        retrievedAt: '2026-11-28T00:00:00Z',
        abstract:
          'In the synthetic trials, damp strips reduced the distance reached by the dye.',
      },
    ],
  });
  return {
    caseFile,
    labelsFile,
    splitManifest,
    sourceAccess: {
      mode: 'frozen-snapshot' as const,
      ...(await ref(snapshot)),
    },
    paper: {
      caseId: sample.caseId,
      caseDir,
      rootFile: 'paper.tex',
      files: [draft, bib].map(({ path, sha256 }) => ({
        path: basename(path),
        sha256,
      })),
    },
  };
}

const dialogue = z.object({
  sessionId: z.string(),
  revision: z.string(),
  recent: z.array(z.object({ tool: z.string(), result: z.unknown() })).min(1),
});
const wire = z.object({
  model: z.literal(model),
  max_completion_tokens: z.literal(2048),
  stream: z.literal(false),
  response_format: z.object({
    type: z.literal('json_schema'),
    json_schema: z.object({ strict: z.literal(true) }),
  }),
  provider: z.object({
    only: z.tuple([z.literal(provider)]),
    order: z.tuple([z.literal(provider)]),
    require_parameters: z.literal(true),
    data_collection: z.literal('deny'),
    zdr: z.literal(true),
    max_price: z.object({
      prompt: z.literal(1),
      completion: z.literal(5),
      request: z.literal(0),
    }),
    allow_fallbacks: z.literal(false),
  }),
  messages: z.array(z.object({ content: z.string() })).min(2),
});
const action = (tool = '', args: object = {}) =>
  JSON.stringify({
    action: tool ? 'call' : 'finish',
    tool,
    argumentsJson: JSON.stringify(args),
    summary: '',
  });

function fixtureTransport(outcome: 'complete' | 'partial' | 'unknown-usage') {
  let claim: { id: string; claim: string } | undefined;
  let evidenceId: string | undefined;
  let calls = 0;
  function respond(context: string) {
    const { sessionId, revision, recent } = dialogue.parse(JSON.parse(context));
    const ref = { sessionId, revision };
    const last = recent.at(-1)!;
    switch (last.tool) {
      case 'rai_review_open':
        return action('rai_review_next_batch', ref);
      case 'rai_review_next_batch': {
        if (outcome === 'partial') return action();
        const batch = z
          .object({
            id: z.string(),
            paragraphs: z.array(z.object({ id: z.string(), text: z.string() })),
          })
          .parse(last.result);
        return action('rai_review_record_assessment', {
          ...ref,
          assessment: {
            batchId: batch.id,
            revision,
            attribution: { host: 'offline-pair', model },
            paragraphs: batch.paragraphs.map(({ id, text }) => {
              const sentence = /Prewetting[^\n.]+\./u.exec(text)?.[0];
              return {
                paragraphId: id,
                findings: sentence
                  ? [
                      {
                        claim: sentence,
                        kind: 'uncited-claim',
                        reason: 'Scripted synthetic claim.',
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
        claim = z
          .object({
            findings: z
              .array(
                z.object({
                  gap: z.object({ id: z.string(), claim: z.string() }),
                }),
              )
              .min(1),
          })
          .parse(last.result).findings[0]!.gap;
        return action('rai_review_inspect_evidence', {
          ...ref,
          claimId: claim.id,
          input: { searchTerms: 'paper dye prewetting strips' },
        });
      }
      case 'rai_review_inspect_evidence': {
        const evidence = z
          .object({
            complete: z.array(
              z.object({
                id: z.string(),
                identity: z.string(),
                inspectedText: z.string().optional(),
              }),
            ),
          })
          .parse(last.result)
          .complete.find(
            ({ identity, inspectedText }) =>
              identity === 'verified' && inspectedText,
          );
        if (!claim || !evidence?.inspectedText)
          throw new Error('OFFLINE_PAIR_FIXTURE_EVIDENCE_MISSING');
        evidenceId = evidence.id;
        const quote = (text: string) => [{ text, start: 0, end: text.length }];
        return action('rai_review_record_evidence_assessment', {
          ...ref,
          claimId: claim.id,
          evidenceId: evidence.id,
          assessment: {
            attribution: { host: 'offline-pair', model },
            answer: {
              label: 'supported',
              explanation: 'Scripted synthetic support.',
              sentenceQuotes: quote(claim.claim),
              abstractQuotes: quote(evidence.inspectedText),
            },
          },
        });
      }
      case 'rai_review_record_evidence_assessment':
        if (!claim || !evidenceId)
          throw new Error('OFFLINE_PAIR_FIXTURE_EVIDENCE_MISSING');
        return action('rai_review_preview_citation', {
          ...ref,
          claimId: claim.id,
          evidenceId,
          templateId: fairmetaSmokeTemplate.id,
        });
      case 'rai_review_preview_citation':
        return action();
      default:
        throw new Error('OFFLINE_PAIR_FIXTURE_UNEXPECTED_ACTION');
    }
  }
  const fetch: typeof globalThis.fetch = async (url, request) => {
    calls++;
    if (
      url !== 'https://openrouter.ai/api/v1/chat/completions' ||
      request?.method !== 'POST' ||
      request.redirect !== 'error'
    )
      throw new Error('OFFLINE_PAIR_FIXTURE_ROUTE_MISMATCH');
    const message = wire
      .parse(JSON.parse(String(request.body)))
      .messages.at(-1)!.content;
    return Response.json({
      model,
      choices: [
        {
          finish_reason: 'stop',
          message: { role: 'assistant', content: respond(message) },
        },
      ],
      usage: {
        prompt_tokens: 10,
        completion_tokens: 5,
        total_tokens: 15,
        ...(outcome === 'unknown-usage' ? {} : { cost: 0 }),
      },
    });
  };
  return { fetch, calls: () => calls };
}

export async function runOfflineCitationPair(
  options: { raiOutcome?: 'complete' | 'partial' | 'unknown-usage' } = {},
) {
  await mkdir(join(repo, 'results'), { recursive: true });
  const folder = await mkdtemp(
    join(repo, 'results', 'citation-review-offline-pair-'),
  );
  const output = relative(repo, folder).split(sep).join('/');
  const staged = await stageCase(output);
  const frozenSplit = await ref(staged.splitManifest);
  const price = {
    usdPerMillionTokens: 1,
    verifiedAt: '2026-11-28',
    priceSource: 'https://example.invalid/synthetic-rates',
  };
  const base = {
    schemaVersion: 'citation-review-api-run@1',
    comparison: offlinePairVersion,
    model: { id: model, provider },
    pricing: { input: price, output: { ...price, usdPerMillionTokens: 5 } },
    profile: 'whole-paper-40k',
    limits: {
      maxModelSteps: 150,
      maxToolCalls: 300,
      deadlineMs: 1_200_000,
      maxOutputTokens: 2048,
    },
    perCaseUsdCeiling: 2,
    ledger: {
      path: join(folder, 'fixture-ledger.json'),
      projectCapUsd: 5,
      recordedPriorSpendUsd: 0,
      priorSpendProvenance: 'Isolated synthetic fixture only.',
      allocationUsd: 4,
      allocationProvenance: 'Isolated synthetic fixture only.',
    },
    sourceAccess: staged.sourceAccess,
    template: fairmetaSmokeTemplate,
    cases: [staged.paper],
  };
  const lanes = ['generic', 'rai'] as const;
  const manifests = await Promise.all(
    lanes.map(async (condition) => {
      const manifest = apiRunManifestSchema.parse({
        ...base,
        condition,
        outputDir: output + '/' + condition,
        ledger: { ...base.ledger, create: condition === 'generic' },
      });
      const path = output + '/' + condition + '.manifest.json';
      await save(path, manifest);
      return { manifest, file: await ref(path) };
    }),
  );
  if (
    pairDigest(matchedSettings(manifests[0]!.manifest)) !==
    pairDigest(matchedSettings(manifests[1]!.manifest))
  )
    throw new Error('OFFLINE_PAIR_SETTINGS_MISMATCH');

  const runs = [];
  const syntheticCalls = { generic: 0, rai: 0 };
  for (const { manifest, file } of manifests) {
    if ((await ref(file.path)).sha256 !== file.sha256)
      throw new Error('OFFLINE_PAIR_MANIFEST_CHANGED');
    const condition = manifest.condition;
    const outcome =
      condition === 'generic' ? 'complete' : (options.raiOutcome ?? 'complete');
    const fixture = fixtureTransport(outcome);
    try {
      await runCitationReviewApi({
        manifestPath: join(repo, file.path),
        apiKey: fixtureCredential,
        transport: fixture.fetch,
        stdout: () => {},
      });
    } catch (error) {
      if (!(
        outcome === 'unknown-usage' &&
        error instanceof Error &&
        error.message === 'API_LEDGER_NOT_READY'
      ))
        throw error;
    }
    syntheticCalls[condition] = fixture.calls();
    const [runId] = await readdir(join(repo, manifest.outputDir, 'runs'));
    if (!runId) throw new Error('OFFLINE_PAIR_ARTIFACT_MISSING');
    const name = '/' + runId + '/' + staged.paper.caseId + '.json';
    runs.push({
      condition,
      sharedArtifact: manifest.outputDir + '/runs' + name,
      privateArtifact: manifest.outputDir + '/private' + name,
      caseFile: staged.caseFile,
      labelsFile: staged.labelsFile,
    });
  }
  const specPath = output + '/score-spec.json';
  const scorePath = output + '/score.json';
  await save(specPath, {
    schemaVersion: 'citation-review-score-runs@1',
    runs,
    splitManifest: staged.splitManifest,
    output: scorePath,
    matchedPair: {
      generic: manifests[0]!.file,
      rai: manifests[1]!.file,
      splitManifestSha256: frozenSplit.sha256,
    },
  });
  const score = await scoreCitationReviewRuns(join(repo, specPath));
  return { output, specPath, scorePath, runs, syntheticCalls, score };
}

if (
  process.argv[1] &&
  import.meta.url === pathToFileURL(process.argv[1]).href
) {
  runOfflineCitationPair()
    .then(({ output, scorePath, syntheticCalls }) => {
      process.stdout.write(
        JSON.stringify(
          {
            evidence: 'synthetic-fixture-transport-no-inference',
            output,
            scorePath,
            syntheticCalls,
            networkCalls: 0,
            credentialLookups: 0,
          },
          null,
          2,
        ) + '\n',
      );
    })
    .catch(() => {
      process.stderr.write('OFFLINE_PAIR_FAILED\n');
      process.exitCode = 1;
    });
}
