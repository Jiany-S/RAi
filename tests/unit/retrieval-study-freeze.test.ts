import assert from 'node:assert/strict';
import { writeArmAAttachments } from '../../evals/retrieval-study/arm-a-attachments.js';
import { randomUUID } from 'node:crypto';
import {
  convertDiagnostic,
  reconvertFrozen,
} from '../../evals/retrieval-study/convert.js';
import { captureDualCopy } from '../../evals/retrieval-study/dual-copy-capture.js';
import { prepareCitationParagraphs } from '../../src/references/audit/scan.js';
import {
  mkdir,
  mkdtemp,
  readFile,
  rename,
  unlink,
  writeFile,
} from 'node:fs/promises';
import { dirname, join } from 'node:path';
import { beforeAll, test } from 'vitest';
import * as scoring from '../../evals/retrieval-study/score.js';
import type { ObservationReport } from '../../evals/retrieval-study/score.js';
import { receipt } from '../../evals/retrieval-study/capture.js';
import {
  buildFreeze,
  materialize,
  recipeOrder,
  verifyFreeze,
  verifyFreezeReceipt,
} from '../../evals/retrieval-study/freeze.js';
import {
  instructionParts,
  limits,
  protocolPaths,
  rulePaths,
  selectionPath,
} from '../../evals/retrieval-study/freeze-config.js';
import type {
  Recipe,
  StudyEnvironment,
} from '../../evals/retrieval-study/freeze-config.js';
import { jsonHash, pinLf } from '../../evals/retrieval-study/study-pins.js';
import { targetStatusPath } from '../../evals/retrieval-study/check-packets.js';
import { results } from '../../evals/retrieval-study/workspace.js';

const environment: StudyEnvironment = {
  commit: 'a'.repeat(40),
  dirty: false,
  runtime: {
    node: 'v24.22.2',
    python: '3.14.3',
    pypdf: '6.15.0',
    platform: 'synthetic',
    arch: 'synthetic',
  },
};
let root: string;
let frozen: string;
const scoringInputs = {
  targets: 'targets.json',
  citedPairs: 'pairs.json',
  operatorPlan: 'operator-plan.json',
};
let targetPlan: unknown;
let developmentRecipe: Recipe;
let adjudication: {
  kind: string;
  familyId: string;
  targetPlanSha256: string;
  entries: unknown[];
};
let observations: ObservationReport;
let approval: { catalog: string; actionSchema: string; record: string };
const recipe: Recipe = {
  mode: 'rehearsal',
  settings: {
    model: 'synthetic',
    visibleMode: 'synthetic',
    reasoningEffort: 'Medium',
    temporaryChat: false,
    personalization: 'unknown',
    web: 'unknown',
    research: 'unknown',
  },
  routes: {
    capture: 'undecided',
    delivery: 'undecided',
    captureEvidence: 'capture.txt',
    deliveryEvidence: 'delivery.txt',
    uploadAuthorization: 'upload.txt',
  },
  scoring: { status: 'unagreed', agreement: 'agreement.txt' },
  scoringInputs,
  families: [],
  attempts: [],
  toolFrames: [],
  replies: ['reply.txt'],
};

async function create(path: string, text: string) {
  const selected = join(root, path);
  await mkdir(dirname(selected), { recursive: true });
  await writeFile(selected, text, { flag: 'wx' });
}

beforeAll(async () => {
  const parent = join(results, 'test-inputs');
  await mkdir(parent, { recursive: true });
  root = await mkdtemp(join(parent, 'freeze-fixture-'));
  frozen = join(root, 'freeze');
  const protocol = 'Synthetic protocol.\n';
  await create(protocolPaths.protocol, protocol.replace(/\n/gu, '\r\n'));
  await create(
    protocolPaths.amendments,
    'canonical LF SHA256 `' + receipt(Buffer.from(protocol)).sha256 + '`\n',
  );
  await create(protocolPaths.assemblyRecipe, 'Assembly recipe.\n');
  await create(
    selectionPath,
    JSON.stringify({
      runtime: {
        node: 'v24.21.0',
        pnpm: '10.32.1',
        python: '3.13.5',
        pypdf: '6.1.3',
      },
    }),
  );
  for (const file of new Set([
    ...Object.values(instructionParts).flat(),
    ...rulePaths,
    'src/core.ts',
    'evals/retrieval-study/convert.ts',
    'evals/retrieval-study/score.ts',
    'scripts/citation-review-relay.ts',
    'package.json',
    'pnpm-lock.yaml',
  ])) {
    await create(
      file,
      file.endsWith('.ts') ? '// Pinned text.\n' : 'Pinned text.\n',
    );
  }
  const exact = 'Synthetic packet.\r\n';
  const claim = 'A synthetic result needs a source.';
  const draft = {
    root: 'main.tex',
    sources: { 'main.tex': claim + '\n\nA second synthetic paragraph.\n' },
  };
  const inventory = prepareCitationParagraphs(draft);
  assert.equal(inventory.paragraphs.length, 2);
  const inputs: Record<string, string> = {
    'draft.json': JSON.stringify(draft),
    'paragraph-inventory.json': JSON.stringify(inventory),
    'source-snapshot.json': JSON.stringify({
      schemaVersion: 'rai-source-snapshot@1',
      records: [],
      documents: [],
    }),
  };
  const packet = (path: string) => inputs[path.split('/').at(-1)!] ?? exact;
  const draftHash = receipt(Buffer.from(inputs['draft.json']!)).sha256;
  const snapshotHash = receipt(
    Buffer.from(inputs['source-snapshot.json']!),
  ).sha256;
  const catalog = {
    tools: Array.from({ length: 13 }, (_, i) => ({ name: 'fixture-' + i })),
  };
  const actionSchema = { type: 'object', title: 'fixture' };
  for (const id of ['paper-01', 'fixture-two', 'fixture-three']) {
    const family = {
      id,
      draft: id + '/draft.json',
      inventory: id + '/paragraph-inventory.json',
      snapshot: id + '/source-snapshot.json',
      armAManifest: id + '/arm-a/manifest.json',
    };
    recipe.families.push(family);
    for (const file of [family.draft, family.inventory, family.snapshot])
      await create(file, packet(file));
    await writeArmAAttachments(join(root, id), join(root, id, 'arm-a'));
    for (const arm of ['B', 'C'] as const) {
      const path = id + '/' + arm + '-bootstrap.json';
      recipe.toolFrames.push({ familyId: id, arm, path });
      await create(
        path,
        JSON.stringify({
          kind: 'relay-bootstrap',
          condition: arm === 'B' ? 'mcp-generic' : 'mcp-rai',
          catalog,
          actionSchema,
          limits: {
            turns: 10,
            mcpCalls: 60,
            requestsPerTurn: 6,
            deadlineMs: limits.deadlineMs,
          },
          configuration: {
            previewTemplate: limits.template,
            hostConfirmedTemplate: true,
            reviewLimits: { maxBatchParagraphs: 20, maxBatchBytes: 40_000 },
          },
          runtime: { modelCalls: 0 },
          bindings: {
            catalogSha256: jsonHash(catalog),
            actionSchemaSha256: jsonHash(actionSchema),
            inputFileHashes: { draft: draftHash, sourceSnapshot: snapshotHash },
          },
        }) + '\n',
      );
    }
  }
  recipe.attempts = recipeOrder(recipe.families).map((row, index) => ({
    ...row,
    id: 'attempt-' + (index + 1),
  }));
  const pin = (path: string) => ({
    path,
    ...receipt(Buffer.from(packet(path))),
  });
  await create(
    targetStatusPath,
    JSON.stringify({
      schemaVersion: 'citation-review-retrieval-target-status@1',
      selectionSha256: (await pinLf(root, selectionPath)).sha256,
      families: recipe.families.map((family) => ({
        familyId: family.id,
        files: [family.draft, family.inventory, family.snapshot].map(pin),
      })),
      evaluatorOnlyArtifacts: { labels: pin('absent/evaluator.json') },
    }),
  );
  for (const file of [
    'capture.txt',
    'delivery.txt',
    'upload.txt',
    'agreement.txt',
    'reply.txt',
  ])
    await create(file, exact);
  await create(
    'approved-capture-route.json',
    JSON.stringify({
      route: 'whole-message-code-copy-exact',
      approved: true,
      record: 'synthetic-fixture',
    }),
  );
  targetPlan = {
    kind: 'citation-review-proposed-target-plan@1',
    labelBasis: 'citation-review-cases@1',
    families: recipe.families.map((family) => ({
      id: family.id,
      draftId: family.id,
      revision: inventory.revision,
      draftSha256: draftHash,
      sourceSnapshotSha256: snapshotHash,
      split: 'validation',
      slots: [{ id: 'absent', status: 'inapplicable', reason: 'synthetic' }],
    })),
  };
  await create(scoringInputs.targets, JSON.stringify(targetPlan));
  await create(
    scoringInputs.citedPairs,
    JSON.stringify({
      kind: 'citation-review-cited-pair-inventory@1',
      families: recipe.families.map(({ id }) => ({ id, pairs: [] })),
    }),
  );
  const operatorPlan = JSON.stringify({
    kind: 'citation-review-observation-plan@1',
    drafts: recipe.families.map((family) => ({
      id: family.id,
      draft: pin(family.draft),
      snapshot: pin(family.snapshot),
      revision: inventory.revision,
      citedPairs: [],
    })),
    attempts: recipe.attempts.map(({ familyId, arm, id }) => ({
      id,
      draftId: familyId,
      arm,
      ...(arm === 'A'
        ? { reply: id + '.reply' }
        : { relayRun: id + '/relay', operatorSession: id }),
    })),
  });
  await create(scoringInputs.operatorPlan, operatorPlan);
  const developmentTargets = JSON.stringify({
    ...(targetPlan as object),
    families: [
      {
        id: 'paper-01',
        draftId: 'paper-01',
        revision: inventory.revision,
        draftSha256: draftHash,
        sourceSnapshotSha256: snapshotHash,
        split: 'development',
        slots: [
          {
            id: 'synthetic-control',
            status: 'applicable',
            label: {
              kind: 'own-result',
              file: 'main.tex',
              start: 0,
              end: claim.length,
              claimText: claim,
              annotator: 'fixture-1',
              adjudication: 'agreed',
              disagreementNotes: [],
              acceptableAlternatives: [],
            },
          },
          {
            id: 'synthetic-gap',
            status: 'applicable',
            label: {
              kind: 'unmarked-removal',
              file: 'main.tex',
              start: 0,
              end: claim.length,
              claimText: claim,
              annotator: 'fixture-1',
              adjudication: 'adjudicated',
              disagreementNotes: ['Fixture disagreement.'],
              expectedSource: { kind: 'doi', doi: '10.1234/synthetic' },
              acceptableAlternatives: [],
              removedCitation: { key: 'fixture', text: '\\cite{fixture}' },
            },
          },
        ],
      },
    ],
  });
  adjudication = {
    kind: 'citation-review-adjudication@1',
    familyId: 'paper-01',
    targetPlanSha256: receipt(Buffer.from(developmentTargets)).sha256,
    entries: ['synthetic-gap', 'synthetic-control'].map((slotId) => ({
      slotId,
      ruling: 'Fixture ruling.',
      annotations: ['fixture-1', 'fixture-2'].map((annotatorId) => ({
        annotatorId,
        position: 'Fixture assessment.',
        inspected: [
          {
            artifact: 'fixture material',
            scope: 'fixture span',
            limitations: [],
          },
        ],
      })),
      disputes: [
        { issue: 'Fixture disagreement.', disposition: 'Fixture resolution.' },
      ],
    })),
  };
  await create('development-targets.json', developmentTargets);
  await create('adjudication.json', JSON.stringify(adjudication));
  const operator = JSON.parse(operatorPlan) as {
    drafts: unknown[];
    attempts: unknown[];
  };
  await create(
    'development-operator.json',
    JSON.stringify({
      ...operator,
      drafts: operator.drafts.slice(0, 1),
      attempts: operator.attempts.slice(0, 3),
    }),
  );
  await create(
    'development-pairs.json',
    JSON.stringify({
      kind: 'citation-review-cited-pair-inventory@1',
      families: [{ id: 'paper-01', pairs: [] }],
    }),
  );
  developmentRecipe = {
    ...recipe,
    scope: 'development-only',
    families: recipe.families.slice(0, 1),
    attempts: recipe.attempts.slice(0, 3),
    toolFrames: recipe.toolFrames.filter(
      ({ familyId }) => familyId === 'paper-01',
    ),
    scoringInputs: {
      targets: 'development-targets.json',
      citedPairs: 'development-pairs.json',
      operatorPlan: 'development-operator.json',
      adjudication: 'adjudication.json',
    },
  };
  approval = {
    catalog: jsonHash(catalog),
    actionSchema: jsonHash(actionSchema),
    record: 'approval.json',
  };
  await create(
    approval.record,
    JSON.stringify({
      kind: 'citation-review-tool-approval@1',
      catalog: approval.catalog,
      actionSchema: approval.actionSchema,
      approved: true,
    }),
  );
  await create(
    'attempt-1.reply',
    JSON.stringify({
      kind: 'final-review',
      coverage: {
        basis: 'self-reported',
        reportedAssessed: 2,
        reportedTotal: 2,
        assessedParagraphIds: inventory.paragraphs.map(({ id }) => id),
        deferredParagraphIds: [],
        limitations: [],
      },
      checks: [
        {
          file: 'main.tex',
          claim: { text: claim },
          issueType: 'uncited-claim',
          disposition: 'problem',
          identity: 'not-checked',
          support: 'not-enough-evidence',
          sourceEvidence: [],
          reason: 'Synthetic check.',
          proposedFix: null,
          remainingDecision: null,
        },
      ],
      limitations: [],
    }),
  );
  recipe.replies.push('attempt-1.reply');
  recipe.toolApproval = approval;
  developmentRecipe.toolApproval = approval;
  const manifest = await buildFreeze(recipe, frozen, root, environment);
  const converted = await convertDiagnostic(
    join(root, scoringInputs.operatorPlan),
    'freeze-fixture-' + randomUUID().slice(0, 8),
  );
  observations = {
    ...converted.report,
    mode: 'rehearsal',
    freezeSha256: receipt(await readFile(join(frozen, 'freeze.json'))).sha256,
    attempts: converted.report.attempts.map((row) => ({
      ...row,
      paragraphInventorySha256: manifest.families.find(
        ({ id }) => id === row.draftId,
      )!.inventory.sha256,
    })),
  };
  assert.equal(manifest.recipe.attempts.length, 9);
});

test('rehearsal pins all ordered assemblies, separate protocol and ten/sixty settings', async () => {
  const result = await verifyFreeze(frozen, root, environment);
  assert.equal(result.mode, 'rehearsal');
  assert.deepEqual(
    result.instructions.map((row) => row.sources.length),
    [2, 2, 7],
  );
  assert.equal(
    result.protocols.protocol.sha256,
    result.protocols.quotedProtocolSha256,
  );
  assert.equal(result.limits.responses, 10);
  assert.equal(result.limits.calls, 60);
  assert.equal(result.limits.batchBytes, 40000);
  assert.equal(
    result.recipe.attempts.map(({ arm }) => arm).join(''),
    'ABCBCACAB',
  );
});

async function change(
  path: string,
  mutate: (bytes: Buffer) => Buffer,
  verify = () => verifyFreeze(frozen, root, environment),
) {
  const selected = join(root, path);
  const original = await readFile(selected);
  const altered = mutate(Buffer.from(original));
  assert.equal(altered.length, original.length);
  assert.equal(
    altered.filter((byte, index) => byte !== original[index]).length,
    1,
  );
  await writeFile(selected, altered);
  try {
    await assert.rejects(verify);
  } finally {
    await writeFile(selected, original);
  }
}

for (const [description, path] of [
  ['instruction', instructionParts.C[6]!],
  ['assembly recipe', protocolPaths.assemblyRecipe],
  ['protocol', protocolPaths.protocol],
  ['amendment', protocolPaths.amendments],
  ['selection provenance', selectionPath],
  ['draft packet', 'paper-01/draft.json'],
  ['inventory packet', 'paper-01/paragraph-inventory.json'],
  ['snapshot packet', 'paper-01/source-snapshot.json'],
  ['retained reply', 'reply.txt'],
  ['converter', 'evals/retrieval-study/convert.ts'],
  ['scorer', 'evals/retrieval-study/score.ts'],
  ['matching rules', 'docs/retrieval-study/SCORING.md'],
  ['relay implementation', 'src/core.ts'],
  ['capture receipt', 'capture.txt'],
  ['delivery receipt', 'delivery.txt'],
  ['upload authorization receipt', 'upload.txt'],
  ['scoring agreement', 'agreement.txt'],
  ['tool approval record', 'approval.json'],
  ['delivered instruction assembly', 'freeze/instructions-C.txt'],
] as const) {
  test('verifier rejects a one-byte change in ' + description, async () => {
    await change(path, (bytes) => {
      const index = path.endsWith('.ts') ? 3 : 0;
      bytes[index] = bytes[index]! ^ 1;
      return bytes;
    });
  });
}

for (const [description, from, to] of [
  ['catalog', 'fixture-0', 'fixture-X'],
  ['action schema', '"title":"fixture"', '"title":"fixturX"'],
] as const) {
  test('verifier rejects one-byte ' + description + ' drift', async () => {
    await change('paper-01/B-bootstrap.json', (bytes) =>
      Buffer.from(bytes.toString().replace(from, to)),
    );
  });
}

for (const [description, from, to] of [
  ['model settings', '"model": "synthetic"', '"model": "synthetiX"'],
  ['response ceiling', '"responses": 10', '"responses": 11'],
  ['attempt ID', '"attempt-1"', '"attempt-X"'],
  ['arm order', '"arm": "B"', '"arm": "C"'],
  ['capture route', '"capture": "undecided"', '"capture": "Undecided"'],
  ['delivery route', '"delivery": "undecided"', '"delivery": "Undecided"'],
  ['scoring rules disposition', '"status": "unagreed"', '"status": "Unagreed"'],
] as const) {
  test(
    'verifier rejects a one-byte change to pinned ' + description,
    async () => {
      await change('freeze/freeze.json', (bytes) =>
        Buffer.from(bytes.toString().replace(from, to)),
      );
    },
  );
}

test('binding regression 1 freezes exact target, cited-pair and operator plans', async () => {
  for (const file of Object.values(scoringInputs)) {
    await change(file, (bytes) => {
      bytes[0] = bytes[0]! ^ 1;
      return bytes;
    });
  }
});

test('binding regression 2 rejects an observation report that drops one frozen attempt', async () => {
  const changed = {
    ...observations,
    plannedAttempts: 8,
    attempts: observations.attempts.slice(0, 8),
  };
  const bytePlan = Buffer.from(JSON.stringify(targetPlan));
  const run = (report: ObservationReport) =>
    scoring.scoreFrozen(report, bytePlan, frozen, root, environment);
  const good = await run(observations);
  assert.equal(good.plannedAttempts, 9);
  assert.equal(good.freezeSha256, observations.freezeSha256);
  await assert.rejects(run(changed), /FROZEN_ATTEMPT_INVENTORY/);
  await assert.rejects(
    run({
      ...observations,
      plannedAttempts: 10,
      attempts: [...observations.attempts, observations.attempts[0]!],
    }),
    /FROZEN_ATTEMPT_INVENTORY/,
  );
  const swapped = structuredClone(observations);
  swapped.attempts[0]!.arm = 'B';
  await assert.rejects(run(swapped), /FROZEN_ATTEMPT_INVENTORY/);
  swapped.attempts[0]!.arm = 'A';
  swapped.attempts[0]!.draftId = 'fixture-two';
  await assert.rejects(run(swapped), /FROZEN_ATTEMPT_INVENTORY/);
  const mismatched = structuredClone(observations);
  mismatched.attempts[0]!.citedPairsSha256 = 'b'.repeat(64);
  await assert.rejects(run(mismatched), /FROZEN_OBSERVATION_BINDING/);
  mismatched.attempts[0]!.citedPairsSha256 = jsonHash([]);
  mismatched.attempts[0]!.paragraphInventorySha256 = 'b'.repeat(64);
  await assert.rejects(run(mismatched), /FROZEN_OBSERVATION_BINDING/);
  await assert.rejects(
    scoring.scoreFrozen(
      observations,
      Buffer.concat([bytePlan, Buffer.from(' ')]),
      frozen,
      root,
      environment,
    ),
    /FROZEN_TARGET_PLAN_DRIFT/,
  );
  assert.equal(scoring.score(changed, targetPlan).mode, 'diagnostic');
});

test('capture provenance regression rejects edited paragraph denominators under a valid freeze', async () => {
  const changed = structuredClone(observations);
  const family = changed.attempts[0]!.draftId;
  for (const attempt of changed.attempts.filter(
    (row) => row.draftId === family,
  ))
    attempt.planned.paragraphs = 1;
  assert.equal(
    changed.attempts[0]!.firstFinal?.observations.paragraphs?.assessed,
    2,
  );
  await assert.rejects(
    scoring.scoreFrozen(
      changed,
      Buffer.from(JSON.stringify(targetPlan)),
      frozen,
      root,
      environment,
    ),
    /FROZEN_OBSERVATIONS_DIFFER_FROM_CAPTURES/,
  );
});

test('capture provenance regression rejects deletion of a retained reply check', async () => {
  const changed = structuredClone(observations);
  const view = changed.attempts[0]!.firstFinal?.observations;
  assert.ok(view?.status === 'valid');
  assert.equal(view.checks.length, 1);
  view.checks.splice(0, 1);
  await assert.rejects(
    scoring.scoreFrozen(
      changed,
      Buffer.from(JSON.stringify(targetPlan)),
      frozen,
      root,
      environment,
    ),
    /FROZEN_OBSERVATIONS_DIFFER_FROM_CAPTURES/,
  );
});

test.each(['native-exact', 'clipboard-exact', 'clipboard-crlf-approved'])(
  'rejects unsupported measured capture route %s before sealing a run',
  async (capture) => {
    await create('absent/evaluator.json', 'Synthetic packet.\r\n');
    try {
      await assert.rejects(
        buildFreeze(
          {
            ...developmentRecipe,
            mode: 'measured',
            settings: {
              model: 'visible-label',
              visibleMode: 'visible-mode',
              reasoningEffort: 'Medium',
              temporaryChat: true,
              personalization: 'off',
              web: 'off',
              research: 'off',
            },
            routes: { ...recipe.routes, capture, delivery: 'attach' },
            scoring: { status: 'agreed', agreement: 'agreement.txt' },
          },
          join(root, 'unsupported-' + capture),
          root,
          environment,
        ),
        /MEASURED_CAPTURE_ROUTE_UNSUPPORTED/,
      );
    } finally {
      await unlink(join(root, 'absent/evaluator.json'));
    }
  },
);

test('binding regression 3 accepts approved equal tool hashes different from the candidates', async () => {
  await create('absent/evaluator.json', 'Synthetic packet.\r\n');
  const measured = {
    ...developmentRecipe,
    mode: 'measured',
    settings: {
      model: 'visible-label',
      visibleMode: 'visible-mode',
      reasoningEffort: 'Medium',
      temporaryChat: true,
      personalization: 'off',
      web: 'off',
      research: 'off',
    },
    routes: {
      ...recipe.routes,
      capture: 'whole-message-code-copy-exact',
      captureApproval: 'approved-capture-route.json',
      delivery: 'attach',
    },
    scoring: { status: 'agreed', agreement: 'agreement.txt' },
  };
  try {
    const result = await materialize(measured, root, environment);
    const statusPath = join(root, targetStatusPath);
    const original = await readFile(statusPath);
    const status = JSON.parse(original.toString()) as {
      selectionSha256: string;
    };
    // The metadata declares the canonical LF selection digest.
    const selection = join(root, selectionPath);
    const selectionBytes = await readFile(selection);
    await writeFile(selection, selectionBytes.toString() + '\n');
    status.selectionSha256 = (await pinLf(root, selectionPath)).sha256;
    await writeFile(statusPath, JSON.stringify(status));
    await writeFile(selection, selectionBytes.toString() + '\r\n');
    await materialize(measured, root, environment);
    status.selectionSha256 = '0'.repeat(64);
    await writeFile(statusPath, JSON.stringify(status));
    try {
      await assert.rejects(
        materialize(measured, root, environment),
        /MEASURED_SELECTION_PIN_MISMATCH/,
      );
    } finally {
      await writeFile(statusPath, original);
      await writeFile(selection, selectionBytes);
    }
    assert.equal(result.manifest.armAAttachments?.length, 1);
    assert.equal(result.manifest.recipe.attempts.length, 3);
    const adjudicationPath = join(root, 'adjudication.json');
    const adjudicationBytes = await readFile(adjudicationPath);
    assert.deepEqual(result.manifest.scoringInputs.adjudication, {
      path: 'adjudication.json',
      ...receipt(adjudicationBytes),
    });
    for (const [changes, code] of [
      [
        { entries: adjudication.entries.slice(0, 1) },
        /MEASURED_ADJUDICATION_COVERAGE/,
      ],
      [
        { entries: [adjudication.entries[0], adjudication.entries[0]] },
        /MEASURED_ADJUDICATION_COVERAGE/,
      ],
      [
        { targetPlanSha256: '0'.repeat(64) },
        /MEASURED_ADJUDICATION_TARGET_DRIFT/,
      ],
    ] as const) {
      await writeFile(
        adjudicationPath,
        JSON.stringify({ ...adjudication, ...changes }),
      );
      try {
        await assert.rejects(materialize(measured, root, environment), code);
      } finally {
        await writeFile(adjudicationPath, adjudicationBytes);
      }
    }
    await assert.rejects(
      materialize(
        { ...measured, attempts: recipe.attempts },
        root,
        environment,
      ),
      /INVALID_ATTEMPT_ORDER/,
    );
    for (const bundle of result.manifest.armAAttachments!) {
      assert.equal(bundle.files.length, 3);
      assert.match(bundle.manifest.path, /\/arm-a\/manifest\.json$/u);
    }
    await assert.rejects(
      materialize(
        {
          ...measured,
          families: measured.families.map((family) => ({
            ...family,
            armAManifest: undefined,
          })),
        },
        root,
        environment,
      ),
      /MEASURED_ARM_A_MANIFEST_REQUIRED/,
    );
    assert.ok(
      result.manifest.tools.consistent && result.manifest.tools.approvedMatches,
    );
    assert.ok(
      result.manifest.tools.comparison.every(
        (row) => !row.catalog && !row.actionSchema,
      ),
    );
    const withoutApproval = { ...measured };
    delete withoutApproval.toolApproval;
    await assert.rejects(
      materialize(withoutApproval, root, environment),
      /MEASURED_TOOL_APPROVAL_REQUIRED_OR_MISMATCHED/,
    );
    const changed = join(root, developmentRecipe.toolFrames[0]!.path);
    const before = await readFile(changed);
    const frame = JSON.parse(before.toString()) as {
      catalog: { tools: { name: string }[] };
      bindings: { catalogSha256: string };
    };
    frame.catalog.tools[0]!.name = 'disagrees';
    frame.bindings.catalogSha256 = jsonHash(frame.catalog);
    await writeFile(changed, JSON.stringify(frame));
    try {
      await assert.rejects(
        materialize(measured, root, environment),
        /MEASURED_TOOL_APPROVAL_REQUIRED_OR_MISMATCHED/,
      );
    } finally {
      await writeFile(changed, before);
    }
  } finally {
    await rename(
      join(root, 'absent/evaluator.json'),
      join(root, 'evaluator-retained.json'),
    );
  }
});

test('change of commit or individual runtimes rejects verification', async () => {
  await assert.rejects(
    verifyFreeze(frozen, root, {
      ...environment,
      commit: 'b' + environment.commit.slice(1),
    }),
  );
  for (const [key, value] of [
    ['node', 'v24.22.3'],
    ['python', '3.14.4'],
    ['pypdf', '6.15.1'],
  ] as const) {
    await assert.rejects(
      verifyFreeze(frozen, root, {
        ...environment,
        runtime: { ...environment.runtime, [key]: value },
      }),
    );
  }
});

test('LF-equivalent code and instructions still verify', async () => {
  const file = join(root, instructionParts.A[0]!);
  const original = await readFile(file);
  await writeFile(file, original.toString().replace(/\n/gu, '\r\n'));
  try {
    await verifyFreeze(frozen, root, environment);
  } finally {
    await writeFile(file, original);
  }
});

test('measured refuses dirty tree, undecided routes, unagreed scoring, and missing packets', async () => {
  const measured = {
    ...developmentRecipe,
    mode: 'measured',
    settings: {
      model: 'visible-label',
      visibleMode: 'visible-mode',
      reasoningEffort: 'Medium',
      temporaryChat: true,
      personalization: 'off',
      web: 'off',
      research: 'off',
    },
  };
  await assert.rejects(
    materialize(measured, root, { ...environment, dirty: true }),
    /MEASURED_TREE_DIRTY/,
  );
  await assert.rejects(
    materialize(measured, root, environment),
    /MEASURED_ROUTES_UNDECIDED/,
  );
  const routes = {
    ...recipe.routes,
    capture: 'whole-message-code-copy-exact',
    captureApproval: 'approved-capture-route.json',
    delivery: 'attach',
  };
  await assert.rejects(
    materialize({ ...measured, routes }, root, environment),
    /MEASURED_SCORING_UNAGREED/,
  );
  const withScoring = {
    ...measured,
    routes,
    scoring: { status: 'agreed', agreement: 'agreement.txt' },
  };
  await assert.rejects(
    materialize(
      { ...withScoring, routes: { ...routes, uploadAuthorization: undefined } },
      root,
      environment,
    ),
    /MEASURED_UPLOAD_AUTHORIZATION_REQUIRED/,
  );
  await assert.rejects(
    materialize(withScoring, root, environment),
    /MEASURED_PACKETS_MISSING_OR_MISMATCHED/,
  );
});

test('measured dual-copy freeze requires and pins a separate approval naming the exact route', async () => {
  const route = 'whole-message-code-copy-exact';
  const measured = {
    ...developmentRecipe,
    mode: 'measured',
    settings: {
      model: 'visible-label',
      visibleMode: 'visible-mode',
      reasoningEffort: 'Medium',
      temporaryChat: true,
      personalization: 'off',
      web: 'off',
      research: 'off',
    },
    routes: { ...recipe.routes, capture: route, delivery: 'attach' },
    scoring: { status: 'agreed', agreement: 'agreement.txt' },
  };
  for (const captureApproval of [undefined, 'missing.json', 'capture.txt']) {
    await assert.rejects(
      materialize(
        { ...measured, routes: { ...measured.routes, captureApproval } },
        root,
        environment,
      ),
      /MEASURED_CAPTURE_APPROVAL_REQUIRED_OR_MISMATCHED/,
    );
  }
  const path = 'synthetic-capture-gate.json';
  await create('absent/evaluator.json', 'Synthetic packet.\r\n');
  try {
    const wrongRoute = JSON.stringify({
      route: 'native-exact',
      approved: true,
      record: 'fixture',
    });
    await create(path, wrongRoute);
    const withApproval = {
      ...measured,
      routes: { ...measured.routes, captureApproval: path },
    };
    await assert.rejects(
      materialize(withApproval, root, environment),
      /MEASURED_CAPTURE_APPROVAL_REQUIRED_OR_MISMATCHED/,
    );
    const strict = JSON.stringify({ route, approved: true, record: 'fixture' });
    await writeFile(join(root, path), strict);
    const strictDirectory = join(root, 'synthetic-strict-capture-freeze');
    const strictFreeze = await buildFreeze(
      withApproval,
      strictDirectory,
      root,
      environment,
    );
    assert.equal(
      strictFreeze.developmentPlan?.gatesDueUtc,
      '2026-12-03T13:00:00Z',
    );
    assert.deepEqual(
      strictFreeze.evidence.find((entry) => entry.path === path),
      { path, ...receipt(Buffer.from(strict)) },
    );
    const evidence = 'capture.txt';
    assert.deepEqual(
      strictFreeze.evidence.find((entry) => entry.path === evidence),
      {
        path: evidence,
        ...receipt(await readFile(join(root, evidence))),
      },
    );
    await verifyFreeze(strictDirectory, root, environment);
    const planPath = join(root, developmentRecipe.scoringInputs.operatorPlan);
    const originalPlan = await readFile(planPath);
    const plan = JSON.parse(originalPlan.toString()) as { attempts: object[] };
    plan.attempts[0] = {
      id: developmentRecipe.attempts[0]!.id,
      arm: 'A',
      draftId: 'paper-01',
      captureDirectory: 'arm-a-selected',
    };
    const reply = await readFile(join(root, 'attempt-1.reply'), 'utf8');
    await create(
      'arm-a-whole.reply',
      '\x60\x60\x60json\n' + reply + '\n\x60\x60\x60',
    );
    await captureDualCopy({
      approvalPath: join(root, path),
      wholePath: join(root, 'arm-a-whole.reply'),
      codePath: join(root, 'attempt-1.reply'),
      outDir: join(root, 'arm-a-selected'),
    });
    await writeFile(planPath, JSON.stringify(plan));
    try {
      const unpinned = await materialize(withApproval, root, environment);
      await assert.rejects(
        reconvertFrozen(
          { manifest: unpinned.manifest, sha256: '0'.repeat(64) },
          root,
        ),
        /ARM_A_TIMING_REQUIRED/,
      );
      const timing = 'arm-a-selected/arm-a-timing.json';
      await create(
        timing,
        JSON.stringify({
          kind: 'citation-review-arm-a-timing@1',
          startedAt: '2026-12-03T08:00:00.000Z',
          deadlineAt: '2026-12-03T09:00:00.000Z',
          capturedAt: '2026-12-03T08:30:00.000Z',
          captureRecord: receipt(
            await readFile(join(root, 'arm-a-selected/capture.json')),
          ),
        }),
      );
      await assert.rejects(
        reconvertFrozen(
          { manifest: unpinned.manifest, sha256: '0'.repeat(64) },
          root,
        ),
        /ARM_A_TIMING_PIN_REQUIRED/,
      );
      const timedDir = join(root, 'synthetic-arm-a-timing-freeze');
      await buildFreeze(
        { ...withApproval, replies: [timing] },
        timedDir,
        root,
        environment,
      );
      const verified = await verifyFreezeReceipt(timedDir, root, environment);
      const observed = await reconvertFrozen(verified, root);
      assert.equal(
        observed.attempts[0]?.armATiming?.capturedAt,
        '2026-12-03T08:30:00.000Z',
      );
      assert.equal(
        observed.attempts[0]?.firstFinal?.observations.status,
        'valid',
      );
    } finally {
      await writeFile(planPath, originalPlan);
    }
    const wrongOption = JSON.stringify({
      route,
      approved: true,
      record: 'fixture',
      allowIdenticalBareJson: 'true',
    });
    await writeFile(join(root, path), wrongOption);
    await assert.rejects(
      materialize(withApproval, root, environment),
      /MEASURED_CAPTURE_APPROVAL_REQUIRED_OR_MISMATCHED/,
    );
    const bytes = JSON.stringify({
      route,
      approved: true,
      record: 'fixture',
      allowIdenticalBareJson: true,
    });
    await writeFile(join(root, path), bytes);
    await assert.rejects(
      materialize(withApproval, root, environment),
      /MEASURED_BARE_JSON_NOT_ALLOWED/,
    );
    await writeFile(join(root, path), strict + '\n');
    await assert.rejects(
      verifyFreeze(strictDirectory, root, environment),
      /FROZEN_INPUT_DRIFT/,
    );
  } finally {
    await rename(
      join(root, 'absent/evaluator.json'),
      join(root, 'evaluator-retained.json'),
    );
    await unlink(join(root, path));
  }
});
