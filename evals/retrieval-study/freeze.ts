import { mkdir, readFile, readdir, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { z } from 'zod';
import { verifyArmAAttachments } from './arm-a-attachments.js';
import { decode, receipt } from './capture.js';
import { DUAL_COPY_ROUTE, readDualCopyApproval } from './dual-copy-capture.js';
import { bindScoringInputs } from './freeze-binding.js';
import {
  checkPacketPins,
  packetManifest,
  targetStatusPath,
} from './check-packets.js';
import {
  armOrder,
  developmentPlan,
  instructionParts,
  isCli,
  limits,
  protocolPaths,
  recipeSchema,
  referenceToolHashes,
  rulePaths,
  selectionPath,
  studyEnvironment,
} from './freeze-config.js';
import type { Recipe, StudyEnvironment } from './freeze-config.js';
import {
  digest,
  jsonHash,
  lf,
  name,
  pinExact,
  pinLf,
  readStudyJson,
  safeFile,
} from './study-pins.js';
import { results, worktree } from './workspace.js';

const bootstrap = z.object({
  kind: z.literal('relay-bootstrap'),
  condition: z.enum(['mcp-generic', 'mcp-rai']),
  catalog: z
    .object({
      tools: z.array(z.object({ name: z.string() }).loose()).length(13),
    })
    .loose(),
  actionSchema: z.object({}).loose(),
  limits: z.object({
    turns: z.literal(10),
    mcpCalls: z.literal(60),
    requestsPerTurn: z.literal(6),
    deadlineMs: z.literal(3600000),
  }),
  configuration: z.object({
    previewTemplate: z.object({
      id: z.literal('study-latex-cite@1'),
      citationCommand: z.literal('cite'),
      punctuation: z.literal('before'),
      required: z.tuple([z.literal('authors'), z.literal('year')]),
    }),
    hostConfirmedTemplate: z.literal(true),
    reviewLimits: z.object({
      maxBatchParagraphs: z.literal(limits.batchParagraphs),
      maxBatchBytes: z.literal(limits.batchBytes),
    }),
  }),
  runtime: z.object({ modelCalls: z.literal(0) }),
  bindings: z.object({
    catalogSha256: digest,
    actionSchemaSha256: digest,
    inputFileHashes: z.object({ draft: digest, sourceSnapshot: digest }),
  }),
});

async function codeFiles(root: string, path: string): Promise<string[]> {
  const entries = await readdir(join(root, path), { withFileTypes: true });
  const children = await Promise.all(
    entries.map((entry) => {
      if (entry.isSymbolicLink()) throw new Error('SYMLINK_IN_CODE_INVENTORY');
      const selected = path + '/' + entry.name;
      if (entry.isDirectory()) return codeFiles(root, selected);
      return entry.isFile() && /\.(?:ts|ps1)$/u.test(entry.name)
        ? [selected]
        : [];
    }),
  );
  return children.flat();
}

export function recipeOrder(families: Recipe['families']) {
  return families.flatMap((family, index) =>
    armOrder[index]!.map((arm) => ({ familyId: family.id, arm })),
  );
}

function validateOrder(recipe: Recipe) {
  const development = recipe.scope === 'development-only';
  if (recipe.mode === 'measured' && !development)
    throw new Error('MEASURED_DEVELOPMENT_SCOPE_REQUIRED');
  const expectedFamilies = development ? 1 : armOrder.length;
  if (
    recipe.families.length !== expectedFamilies ||
    (development && recipe.families[0]?.id !== developmentPlan.familyId)
  )
    throw new Error('INVALID_FAMILY_SCOPE');
  const expected = recipeOrder(recipe.families);
  const ordered = recipe.attempts.every(
    (attempt, index) =>
      attempt.arm === expected[index]?.arm &&
      attempt.familyId === expected[index]?.familyId,
  );
  if (
    !ordered ||
    recipe.attempts.length !== expected.length ||
    new Set(recipe.attempts.map((attempt) => attempt.id.toLowerCase())).size !==
      expected.length ||
    new Set(recipe.families.map(({ id }) => id)).size !== expectedFamilies
  )
    throw new Error('INVALID_ATTEMPT_ORDER');
  const expectedFrames = expected
    .filter(({ arm }) => arm !== 'A')
    .map(({ familyId, arm }) => familyId + ':' + arm)
    .sort();
  if (
    JSON.stringify(
      recipe.toolFrames.map(({ familyId, arm }) => familyId + ':' + arm).sort(),
    ) !== JSON.stringify(expectedFrames)
  ) {
    throw new Error('INVALID_TOOL_FRAME_INVENTORY');
  }
}

async function measuredPackets(
  recipe: Recipe,
  root: string,
  environment: StudyEnvironment,
  selectionSha256: string,
) {
  if (recipe.mode !== 'measured') return null;
  if (environment.dirty) throw new Error('MEASURED_TREE_DIRTY');
  const { routes, scoring, settings } = recipe;
  if (
    routes.capture === 'undecided' ||
    routes.delivery === 'undecided' ||
    !routes.captureEvidence ||
    !routes.deliveryEvidence
  ) {
    throw new Error('MEASURED_ROUTES_UNDECIDED');
  }
  // Only dual-copy capture has the bound Arm A timing receipt required by
  // measured conversion. Reject other routes before an operator starts a run.
  if (routes.capture !== DUAL_COPY_ROUTE)
    throw new Error('MEASURED_CAPTURE_ROUTE_UNSUPPORTED');
  if (scoring.status !== 'agreed' || !scoring.agreement)
    throw new Error('MEASURED_SCORING_UNAGREED');
  if (!routes.uploadAuthorization)
    throw new Error('MEASURED_UPLOAD_AUTHORIZATION_REQUIRED');
  if (
    !settings.temporaryChat ||
    settings.personalization !== 'off' ||
    settings.web !== 'off' ||
    settings.research !== 'off' ||
    settings.reasoningEffort !== 'Medium' ||
    /^(?:unknown|undecided|synthetic)$/iu.test(settings.model) ||
    /^(?:unknown|undecided|synthetic)$/iu.test(settings.visibleMode)
  ) {
    throw new Error('MEASURED_SETTINGS_INCOMPLETE');
  }
  if (recipe.families.some(({ armAManifest }) => !armAManifest))
    throw new Error('MEASURED_ARM_A_MANIFEST_REQUIRED');
  const manifestText = lf(
    await readFile(await safeFile(root, targetStatusPath)),
  );
  const manifest = {
    path: targetStatusPath,
    ...receipt(Buffer.from(manifestText)),
  };
  const parsed = packetManifest(JSON.parse(manifestText) as unknown);
  if (parsed.selectionSha256 !== selectionSha256)
    throw new Error('MEASURED_SELECTION_PIN_MISMATCH');
  const packetRoot = recipe.packetRoot
    ? await safeFile(root, recipe.packetRoot)
    : root;
  const required = [
    'draft.json',
    'paragraph-inventory.json',
    'source-snapshot.json',
  ];
  if (
    parsed.families.length !== 3 ||
    parsed.families[0]?.familyId !== developmentPlan.familyId ||
    recipe.families.some((family) => {
      const expected = parsed.families[0]!;
      const selected = [family.draft, family.inventory, family.snapshot];
      return (
        family.id !== expected.familyId ||
        selected.some(
          (path, position) =>
            !expected.files.some(
              (file) =>
                file.path.endsWith('/' + required[position]) &&
                path ===
                  (recipe.packetRoot ? recipe.packetRoot + '/' : '') +
                    file.path,
            ),
        )
      );
    })
  )
    throw new Error('MEASURED_PACKET_BINDINGS');
  const pins = [
    ...parsed.families[0]!.files,
    ...Object.values(parsed.evaluatorOnlyArtifacts),
  ];
  const checks = await checkPacketPins(pins, packetRoot);
  if (checks.some((check) => !check.pass))
    throw new Error('MEASURED_PACKETS_MISSING_OR_MISMATCHED');
  return {
    manifest,
    files: pins,
  };
}

export async function pinStudyConfiguration(root: string) {
  const files = [
    ...new Set([
      ...(await codeFiles(root, 'src')),
      ...(await codeFiles(root, 'evals/retrieval-study')),
      'scripts/citation-review-relay.ts',
      'package.json',
      'pnpm-lock.yaml',
      ...rulePaths,
    ]),
  ].sort();
  const implementation = await Promise.all(
    files.map((file) => pinLf(root, file)),
  );

  const texts = new Map<string, string>();
  for (const path of new Set([
    ...Object.values(instructionParts).flat(),
    ...Object.values(protocolPaths),
  ])) {
    texts.set(path, lf(await readFile(await safeFile(root, path))));
  }
  const textPin = (path: string) => ({
    path,
    ...receipt(Buffer.from(texts.get(path)!)),
  });
  const protocol = textPin(protocolPaths.protocol);
  const quoted = /canonical LF SHA256\s*`([a-f0-9]{64})`/u.exec(
    texts.get(protocolPaths.amendments)!,
  )?.[1];
  if (quoted !== protocol.sha256)
    throw new Error('PROTOCOL_AMENDMENT_HASH_MISMATCH');
  const assemblies = Object.fromEntries(
    (['A', 'B', 'C'] as const).map((arm) => [
      arm,
      instructionParts[arm].map((part) => texts.get(part)!).join('\n\n'),
    ]),
  );
  const instructions = (['A', 'B', 'C'] as const).map((arm) => ({
    arm,
    sources: instructionParts[arm].map(textPin),
    ...receipt(Buffer.from(assemblies[arm]!)),
  }));
  return {
    assemblies,
    implementation,
    instructions,
    protocols: {
      protocol,
      amendments: textPin(protocolPaths.amendments),
      assemblyRecipe: textPin(protocolPaths.assemblyRecipe),
      quotedProtocolSha256: quoted,
    },
  };
}

export async function materialize(
  rawRecipe: unknown,
  root: string,
  environment: StudyEnvironment,
) {
  const recipe = recipeSchema.parse(rawRecipe);
  validateOrder(recipe);
  const { capture, captureApproval } = recipe.routes;
  let captureApprovalPin;
  if (
    recipe.mode === 'measured' &&
    captureApproval &&
    capture !== DUAL_COPY_ROUTE
  )
    throw new Error('MEASURED_CAPTURE_APPROVAL_REQUIRED_OR_MISMATCHED');
  if (recipe.mode === 'measured' && capture === DUAL_COPY_ROUTE) {
    const approval = captureApproval
      ? await safeFile(root, captureApproval)
          .then(readDualCopyApproval)
          .catch(() => undefined)
      : undefined;
    if (!approval || !captureApproval)
      throw new Error('MEASURED_CAPTURE_APPROVAL_REQUIRED_OR_MISMATCHED');
    if (approval.allowIdenticalBareJson)
      throw new Error('MEASURED_BARE_JSON_NOT_ALLOWED');
    captureApprovalPin = { path: captureApproval, ...receipt(approval.bytes) };
  }
  const selectionText = lf(await readFile(await safeFile(root, selectionPath)));
  const selectionPin = {
    path: selectionPath,
    ...receipt(Buffer.from(selectionText)),
  };
  const packets = await measuredPackets(
    recipe,
    root,
    environment,
    selectionPin.sha256,
  );
  const selectionRuntime = z
    .object({
      runtime: z.object({
        node: z.string(),
        pnpm: z.string(),
        python: z.string(),
        pypdf: z.string(),
      }),
    })
    .parse(JSON.parse(selectionText) as unknown).runtime;
  const configuration = await pinStudyConfiguration(root);

  const families = await Promise.all(
    recipe.families.map(async (family) => ({
      id: family.id,
      draft: await pinExact(root, family.draft),
      inventory: await pinExact(root, family.inventory),
      snapshot: await pinExact(root, family.snapshot),
    })),
  );
  const armAAttachments = await Promise.all(
    recipe.families.flatMap((family) => {
      if (family.armAManifest) {
        return [
          verifyArmAAttachments(root, family.armAManifest, family).then(
            (bundle) => ({ familyId: family.id, ...bundle }),
          ),
        ];
      }
      return [];
    }),
  );
  const toolFrames = await Promise.all(
    recipe.toolFrames.map(async (frame) => {
      const bytes = await readFile(await safeFile(root, frame.path));
      const raw: unknown = JSON.parse(decode(bytes));
      const parsed = bootstrap.parse(raw);
      // Hash the catalog and action schema in their actual relay JSON property order.
      const fields = raw as { catalog: unknown; actionSchema: unknown };
      const toolHashes = {
        catalog: jsonHash(fields.catalog),
        actionSchema: jsonHash(fields.actionSchema),
      };
      const family = families.find(({ id }) => id === frame.familyId)!;
      if (
        parsed.condition !== (frame.arm === 'B' ? 'mcp-generic' : 'mcp-rai') ||
        toolHashes.catalog !== parsed.bindings.catalogSha256 ||
        toolHashes.actionSchema !== parsed.bindings.actionSchemaSha256 ||
        parsed.bindings.inputFileHashes.draft !== family.draft.sha256 ||
        parsed.bindings.inputFileHashes.sourceSnapshot !==
          family.snapshot.sha256
      )
        throw new Error('TOOL_FRAME_BINDING_MISMATCH');
      return { ...frame, ...receipt(bytes), ...toolHashes };
    }),
  );
  const comparison = toolFrames.map(
    ({ familyId, arm, catalog, actionSchema }) => ({
      familyId,
      arm,
      catalog: catalog === referenceToolHashes.catalog,
      actionSchema: actionSchema === referenceToolHashes.actionSchema,
    }),
  );
  const consistent = toolFrames.every(
    ({ catalog, actionSchema }) =>
      catalog === toolFrames[0]?.catalog &&
      actionSchema === toolFrames[0]?.actionSchema,
  );
  const chosen = recipe.toolApproval;
  let approval = null;
  if (chosen) {
    const bytes = await readFile(await safeFile(root, chosen.record));
    const record = z
      .object({
        kind: z.literal('citation-review-tool-approval@1'),
        approved: z.literal(true),
        catalog: digest,
        actionSchema: digest,
      })
      .parse(JSON.parse(decode(bytes)));
    if (
      record.catalog !== chosen.catalog ||
      record.actionSchema !== chosen.actionSchema
    ) {
      throw new Error('TOOL_APPROVAL_RECORD_MISMATCH');
    }
    approval = {
      ...chosen,
      receipt: { path: chosen.record, ...receipt(bytes) },
    };
  }
  const approvedMatches =
    !!approval &&
    toolFrames.every(
      ({ catalog, actionSchema }) =>
        catalog === approval.catalog && actionSchema === approval.actionSchema,
    );
  if (recipe.mode === 'measured' && (!consistent || !approvedMatches)) {
    throw new Error('MEASURED_TOOL_APPROVAL_REQUIRED_OR_MISMATCHED');
  }
  const scoringInputs = await bindScoringInputs(recipe, root, families);
  const evidencePaths = [
    recipe.routes.captureEvidence,
    recipe.routes.deliveryEvidence,
    recipe.routes.uploadAuthorization,
    recipe.scoring.agreement,
  ].filter((value): value is string => value !== undefined);
  return {
    assemblies: configuration.assemblies,
    manifest: {
      kind: 'citation-review-retrieval-freeze@1',
      mode: recipe.mode,
      recipe,
      environment,
      limits,
      ...(recipe.scope === 'development-only' ? { developmentPlan } : {}),
      selection: {
        pin: selectionPin,
        runtime: selectionRuntime,
      },
      protocols: configuration.protocols,
      hashing: {
        text: 'utf-8-lf',
        packetsAndReplies: 'exact-bytes',
        assemblySeparator: 'two-lf',
      },
      instructions: configuration.instructions,
      implementation: configuration.implementation,
      families,
      packets,
      ...(armAAttachments.length ? { armAAttachments } : {}),
      scoringInputs,
      tools: {
        candidates: referenceToolHashes,
        frames: toolFrames,
        comparison,
        consistent,
        approval,
        approvedMatches,
      },
      evidence: [
        ...(await Promise.all(
          evidencePaths.map((path) => pinExact(root, path)),
        )),
        ...(captureApprovalPin ? [captureApprovalPin] : []),
      ],
      replies: await Promise.all(
        recipe.replies.map((path) => pinExact(root, path)),
      ),
    },
  };
}

export async function buildFreeze(
  raw: unknown,
  directory: string,
  root = worktree,
  environment = studyEnvironment(root),
) {
  const value = await materialize(raw, root, environment);
  await mkdir(directory);
  const bytes = Buffer.from(JSON.stringify(value.manifest, null, 2) + '\n');
  await writeFile(join(directory, 'freeze.json'), bytes, { flag: 'wx' });
  await writeFile(
    join(directory, 'freeze.sha256'),
    receipt(bytes).sha256 + '\n',
    { flag: 'wx' },
  );
  for (const [arm, text] of Object.entries(value.assemblies)) {
    await writeFile(join(directory, 'instructions-' + arm + '.txt'), text, {
      flag: 'wx',
    });
  }
  return value.manifest;
}

export async function verifyFreezeReceipt(
  directory: string,
  root = worktree,
  environment = studyEnvironment(root),
) {
  const manifest = await readFile(join(directory, 'freeze.json'));
  if (
    (await readFile(join(directory, 'freeze.sha256'), 'utf8')) !==
    receipt(manifest).sha256 + '\n'
  ) {
    throw new Error('FREEZE_MANIFEST_DRIFT');
  }
  const previous = z
    .object({ recipe: z.unknown() })
    .parse(JSON.parse(decode(manifest)));
  const regenerated = await materialize(previous.recipe, root, environment);
  if (
    !manifest.equals(
      Buffer.from(JSON.stringify(regenerated.manifest, null, 2) + '\n'),
    )
  ) {
    throw new Error('FROZEN_INPUT_DRIFT');
  }
  for (const [arm, text] of Object.entries(regenerated.assemblies)) {
    if (
      !(await readFile(join(directory, 'instructions-' + arm + '.txt'))).equals(
        Buffer.from(text),
      )
    ) {
      throw new Error('ASSEMBLED_INSTRUCTIONS_DRIFT:' + arm);
    }
  }
  return { manifest: regenerated.manifest, sha256: receipt(manifest).sha256 };
}

export async function verifyFreeze(
  directory: string,
  root = worktree,
  environment = studyEnvironment(root),
) {
  return (await verifyFreezeReceipt(directory, root, environment)).manifest;
}

if (isCli(import.meta.url)) {
  const [action, id, recipe, ...extra] = process.argv.slice(2);
  try {
    name.parse(id);
    const directory =
      action === 'verify-rehearsal'
        ? join(results, 'rehearsals', id!, 'freeze')
        : join(results, 'freezes', id!);
    if (extra.length) throw new Error('INVALID_ARGUMENTS');
    if (action === 'build' && recipe) {
      await mkdir(join(results, 'freezes'), { recursive: true });
      const manifest = await buildFreeze(
        await readStudyJson(worktree, recipe),
        directory,
      );
      console.log(manifest.mode, 'PASS');
    } else if (
      (action === 'verify' || action === 'verify-rehearsal') &&
      !recipe
    ) {
      const manifest = await verifyFreeze(directory);
      console.log(manifest.mode, 'PASS');
    } else
      throw new Error(
        'USAGE: freeze.ts build <id> <relative-recipe> | verify <id> | verify-rehearsal <id>',
      );
  } catch (error) {
    console.error('FAIL', (error as Error).message);
    process.exitCode = 1;
  }
}
