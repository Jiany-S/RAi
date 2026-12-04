import {
  lstat,
  mkdir,
  readFile,
  realpath,
  stat,
  writeFile,
} from 'node:fs/promises';
import { basename, dirname, join, relative, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { z } from 'zod';
import { decode, receipt, writeJson } from './capture.js';
import {
  DUAL_COPY_ROUTE,
  readDualCopyApproval,
  verifyDualCopyCapture,
  type DualCopyApproval,
} from './dual-copy-capture.js';
import { pairInput, prepareInputs } from './observations.js';
import {
  collectRelay,
  optionalBytes,
  response,
  type Response,
} from './relay-input.js';

import { results, worktree } from './workspace.js';
import { verifyFreezeReceipt } from './freeze.js';
import {
  requireAttemptInventory,
  requirePinnedBytes,
} from './freeze-binding.js';
import { jsonHash, safeFile } from './study-pins.js';

const id = z.string().regex(/^[A-Za-z0-9][A-Za-z0-9-]{0,63}$/u);
const path = z.string().min(1);
const sha256 = z.string().regex(/^[a-f0-9]{64}$/u);
const pin = z.strictObject({ path, sha256, bytes: z.int().nonnegative() });
const armATimingFile = 'arm-a-timing.json';
const utc = z.iso.datetime({ precision: 3 });
const armATimingSchema = z.strictObject({
  kind: z.literal('citation-review-arm-a-timing@1'),
  startedAt: utc,
  deadlineAt: utc,
  capturedAt: utc,
  captureRecord: z.strictObject({ sha256, bytes: z.int().nonnegative() }),
});
type ArmATiming = z.infer<typeof armATimingSchema>;

async function readArmATiming(
  directory: string,
  captureRecord: ReturnType<typeof receipt>,
) {
  const path = join(directory, armATimingFile);
  const bytes = await optionalBytes(path);
  if (!bytes) return null;
  let parsed;
  try {
    parsed = armATimingSchema.safeParse(JSON.parse(decode(bytes)));
  } catch {
    throw new Error('ARM_A_TIMING_INVALID');
  }
  if (
    !parsed.success ||
    Date.parse(parsed.data.deadlineAt) - Date.parse(parsed.data.startedAt) !==
      3_600_000 ||
    parsed.data.capturedAt < parsed.data.startedAt ||
    parsed.data.captureRecord.sha256 !== captureRecord.sha256 ||
    parsed.data.captureRecord.bytes !== captureRecord.bytes
  )
    throw new Error('ARM_A_TIMING_INVALID');
  return { path, bytes, timing: parsed.data };
}

const slotBase = { id, draftId: id, reason: z.string().min(1).optional() };
const ordinary = z.union([
  z.strictObject({ ...slotBase, arm: z.literal('A'), reply: path }),
  z.strictObject({ ...slotBase, arm: z.literal('A'), captureDirectory: path }),
]);
const tool = z.strictObject({
  ...slotBase,
  arm: z.enum(['B', 'C']),
  relayRun: path,
  operatorSession: path,
  observedFinalTurns: z.array(z.int().min(1).max(10)).optional(),
  observedLockedCaptureFinal: z.boolean().optional(),
});
const planInput = z.strictObject({
  kind: z.literal('citation-review-observation-plan@1'),
  drafts: z
    .array(
      z.strictObject({
        id,
        draft: pin,
        revision: sha256,
        snapshot: pin,
        citedPairs: z.array(pairInput).optional(),
      }),
    )
    .min(1),
  attempts: z.array(z.union([ordinary, tool])).min(1),
});

function requireUnique(values: string[], kind: string) {
  if (
    new Set(values.map((value) => value.toLowerCase())).size !== values.length
  )
    throw new Error('DUPLICATE_' + kind);
}

async function capturePath(path: string): Promise<string> {
  try {
    return await realpath(path);
  } catch (error) {
    const parent = dirname(path);
    if ((error as NodeJS.ErrnoException).code !== 'ENOENT' || parent === path)
      throw error;
    return join(await capturePath(parent), basename(path));
  }
}

async function rejectReusedInputs(
  base: string,
  slots: z.infer<typeof planInput>['attempts'],
) {
  const owners = new Map<string, string>();
  for (const slot of slots) {
    const paths =
      slot.arm === 'A'
        ? 'captureDirectory' in slot
          ? [
              slot.captureDirectory,
              join(slot.captureDirectory, armATimingFile),
              join(slot.captureDirectory, 'whole.reply'),
              join(slot.captureDirectory, 'code.reply'),
              join(slot.captureDirectory, 'second-whole.reply'),
            ]
          : [slot.reply]
        : [slot.relayRun, slot.operatorSession];
    for (const path of paths) {
      const canonical = await capturePath(resolve(base, path));
      const pathKey =
        process.platform === 'win32' ? canonical.toLowerCase() : canonical;
      const entry = await stat(canonical, { bigint: true }).catch(
        (error: unknown) => {
          if ((error as NodeJS.ErrnoException).code === 'ENOENT')
            return undefined;
          throw error;
        },
      );
      const keys = ['path:' + pathKey];
      if (entry?.ino) keys.push('file:' + entry.dev + ':' + entry.ino);
      for (const key of keys) {
        const owner = owners.get(key);
        if (owner && owner !== slot.id)
          throw new Error('DUPLICATE_CAPTURE_INPUT: ' + owner + ', ' + slot.id);
        owners.set(key, slot.id);
      }
    }
  }
}

async function pinnedJson(base: string, binding: z.infer<typeof pin>) {
  const bytes = await readFile(resolve(base, binding.path));
  const actual = receipt(bytes);
  if (actual.bytes !== binding.bytes || actual.sha256 !== binding.sha256)
    throw new Error('PLAN_INPUT_HASH_MISMATCH');
  return JSON.parse(decode(bytes)) as unknown;
}

export async function convert(
  planPath: string,
  outputId: string,
  freezeDirectory: string,
  rehearsalId?: string,
) {
  return convertReport(
    planPath,
    outputId,
    await verifyFreezeReceipt(freezeDirectory),
    rehearsalId,
  );
}

export async function convertDiagnostic(planPath: string, outputId: string) {
  return convertReport(planPath, outputId);
}

type VerifiedFreeze = Awaited<ReturnType<typeof verifyFreezeReceipt>>;

async function convertReport(
  planPath: string,
  outputId: string,
  frozen?: VerifiedFreeze,
  rehearsalId?: string,
) {
  const root = rehearsalId
    ? join(results, 'rehearsals', id.parse(rehearsalId), 'observations')
    : join(results, 'observations');
  const directory = join(root, id.parse(outputId));
  const report = await deriveReport(planPath, worktree, frozen, directory);
  return { directory, report };
}

export function reconvertFrozen(frozen: VerifiedFreeze, root = worktree) {
  return deriveReport(
    join(root, frozen.manifest.scoringInputs.operatorPlan.path),
    root,
    frozen,
  );
}

async function deriveReport(
  planPath: string,
  repository: string,
  frozen?: VerifiedFreeze,
  directory?: string,
) {
  const planBytes = await readFile(planPath);
  const plan = planInput.parse(JSON.parse(decode(planBytes)));
  if (frozen) {
    const binding = frozen.manifest.scoringInputs.operatorPlan;
    if (
      (await realpath(planPath)) !== (await safeFile(repository, binding.path))
    )
      throw new Error('FROZEN_OPERATOR_PLAN_PATH');
    requirePinnedBytes(planBytes, binding, 'OPERATOR_PLAN');
    requireAttemptInventory(frozen.manifest.recipe.attempts, plan.attempts);
  }
  let expectedApproval: DualCopyApproval | false | undefined;
  if (frozen?.manifest.mode === 'measured') {
    const routes = frozen.manifest.recipe.routes;
    expectedApproval = false;
    if (routes.capture === DUAL_COPY_ROUTE) {
      const path = routes.captureApproval!;
      const approval = await readDualCopyApproval(
        await safeFile(repository, path),
      );
      const pin = frozen.manifest.evidence.find((item) => item.path === path);
      if (!approval || !pin) throw new Error('DUAL_COPY_RECORD_INVALID');
      requirePinnedBytes(approval.bytes, pin, 'CAPTURE_APPROVAL');
      expectedApproval = approval;
    }
  }
  const base = dirname(resolve(planPath));
  requireUnique(
    plan.drafts.map((draft) => draft.id),
    'DRAFT_ID',
  );
  requireUnique(
    plan.attempts.map((slot) => slot.id),
    'ATTEMPT_ID',
  );
  await rejectReusedInputs(base, plan.attempts);
  type BoundDraft = {
    pins: z.infer<typeof planInput>['drafts'][number];
    inputs: ReturnType<typeof prepareInputs>;
  };
  const drafts = new Map<string, BoundDraft>();
  for (const row of plan.drafts) {
    const draft = await pinnedJson(base, row.draft);
    const snapshot = await pinnedJson(base, row.snapshot);
    drafts.set(row.id, {
      pins: row,
      inputs: prepareInputs(draft, snapshot, row.revision, row.citedPairs),
    });
  }
  if (plan.attempts.some((item) => !drafts.has(item.draftId)))
    throw new Error('UNKNOWN_PLANNED_DRAFT');

  if (directory) {
    await mkdir(dirname(directory), { recursive: true });
    await mkdir(directory);
    await writeFile(join(directory, 'operator-plan.json'), planBytes, {
      flag: 'wx',
    });
  }

  const attempts = [];
  for (const slot of plan.attempts) {
    const bound = drafts.get(slot.draftId)!;
    if (directory) await mkdir(join(directory, slot.id));
    const { revision, draft, snapshot } = bound.pins;
    let responses: Response[] = [];
    let accepted: Response | null = null;
    let server: Awaited<ReturnType<typeof collectRelay>>['server'] = null;
    let terminal: Awaited<ReturnType<typeof collectRelay>>['terminal'] = {
      reason: null,
      code: null,
      relayReason: null,
      relayFinalReceived: null,
    };
    let present = false;
    let locked = false;
    let armATiming: ArmATiming | undefined;
    let lateCapture:
      | {
          timing: ArmATiming;
          original: string | null;
          path: string | null;
          reply: ReturnType<typeof receipt> | null;
        }
      | undefined;
    let issues: string[] = [];
    let integrityReasons: string[] = [];
    if (slot.arm === 'A') {
      if ('captureDirectory' in slot) {
        if (expectedApproval === false)
          throw new Error('DUAL_COPY_DISPOSITION_MISMATCH');
        const path = resolve(base, slot.captureDirectory);
        const exists = await lstat(path).catch(
          (error: NodeJS.ErrnoException) => {
            if (error.code === 'ENOENT') return null;
            throw error;
          },
        );
        if (exists) {
          if (!exists.isDirectory())
            throw new Error('DUAL_COPY_RECORD_INVALID');
          const { record, recordPin, selected } = await verifyDualCopyCapture(
            path,
            expectedApproval,
          );
          const timed = await readArmATiming(path, recordPin);
          if (frozen?.manifest.mode === 'measured') {
            if (!timed) throw new Error('ARM_A_TIMING_REQUIRED');
            const relativePath = relative(repository, timed.path).replaceAll(
              '\\',
              '/',
            );
            const pin = frozen.manifest.replies.find(
              (reply) => reply.path === relativePath,
            );
            if (!pin) throw new Error('ARM_A_TIMING_PIN_REQUIRED');
            requirePinnedBytes(timed.bytes, pin, 'ARM_A_TIMING');
          }
          armATiming = timed?.timing;
          if (armATiming && armATiming.capturedAt >= armATiming.deadlineAt) {
            terminal.reason = 'arm-a-capture-late';
            lateCapture = {
              timing: armATiming,
              original: selected
                ? join(slot.captureDirectory, basename(selected.path))
                : null,
              path: selected?.bytes ? slot.id + '/late-response.reply' : null,
              reply: selected?.pin ?? null,
            };
            if (directory && lateCapture.path && selected?.bytes)
              await writeFile(
                join(directory, lateCapture.path),
                selected.bytes,
                { flag: 'wx' },
              );
          } else {
            locked = record.status === 'capture-failure';
            present = true;
            if (record.status === 'capture-failure') {
              terminal.reason = 'capture-failure';
              terminal.code = record.reason;
            }
            if (selected?.bytes) {
              const captureError = locked
                ? 'DUAL_COPY_FAILURE'
                : record.status === 'format-failure'
                  ? 'INVALID_OUTER_BLOCK'
                  : undefined;
              const file = join(slot.captureDirectory, basename(selected.path));
              responses = [
                response(
                  'ordinary-file',
                  null,
                  file,
                  selected.bytes,
                  false,
                  captureError,
                ),
              ];
            }
          }
        }
      } else {
        if (expectedApproval) throw new Error('DUAL_COPY_DISPOSITION_MISMATCH');
        const bytes = await optionalBytes(resolve(base, slot.reply));
        if (bytes) {
          if (frozen?.manifest.mode === 'measured')
            throw new Error('ARM_A_TIMING_REQUIRED');
          present = true;
          responses = [response('ordinary-file', null, slot.reply, bytes)];
        }
      }
    } else {
      const collected = await collectRelay(
        resolve(base, slot.relayRun),
        resolve(base, slot.operatorSession),
        {
          arm: slot.arm,
          revision,
          draftSha256: draft.sha256,
          snapshotSha256: snapshot.sha256,
        },
        slot.observedFinalTurns ?? [],
        slot.observedLockedCaptureFinal ?? false,
        expectedApproval,
      );
      ({
        responses,
        accepted,
        server,
        terminal,
        present,
        locked,
        issues,
        integrityReasons,
      } = collected);
    }
    const raw = await Promise.all(
      responses.map(async (item, index) => {
        const path =
          slot.id +
          '/response-' +
          String(index + 1).padStart(2, '0') +
          '.reply';
        if (directory)
          await writeFile(join(directory, path), item.bytes, { flag: 'wx' });
        return {
          turn: item.turn,
          channel: item.channel,
          path,
          original: item.original,
          ...receipt(item.bytes),
          intent: item.intent,
          intentBasis: item.intentBasis,
          parseError: item.inspected.error,
        };
      }),
    );
    const firstIndex = responses.findIndex(
      (item) => item.intent === 'final-review',
    );
    const acceptedIndex = accepted ? responses.indexOf(accepted) : -1;
    const earlierUnclassified = raw.filter(
      (item, index) =>
        item.intent === 'unclassified' &&
        (firstIndex < 0 || index < firstIndex),
    );
    function final(index: number) {
      const candidate = responses[index];
      if (!candidate) return null;
      const observations =
        integrityReasons.length > 0
          ? {
              status: 'unscoreable' as const,
              reason: 'capture-integrity-failure',
              paragraphs: null,
              citedClaims: null,
              checks: [],
            }
          : bound.inputs.observe(candidate.inspected);
      return { capture: raw[index]!, observations };
    }
    const firstFinal = final(firstIndex);
    const relayAcceptedFinal = final(acceptedIndex);
    const differs = slot.arm !== 'A' && firstIndex !== acceptedIndex;
    const status =
      integrityReasons.length > 0
        ? 'integrity-failure'
        : locked
          ? 'locked'
          : !present
            ? 'missing'
            : slot.arm !== 'A' && !relayAcceptedFinal
              ? 'stopped'
              : differs
                ? 'final-disagreement'
                : firstFinal?.observations.status === 'valid'
                  ? 'completed'
                  : 'invalid';
    const fallbacks = {
      locked: 'capture-failure',
      missing: 'missing-capture',
      completed: 'final-review',
      invalid:
        firstFinal?.observations.status === 'invalid'
          ? firstFinal.observations.reason
          : 'invalid-review',
      stopped: 'relay-without-accepted-final',
      'integrity-failure': 'capture-integrity-failure',
      'final-disagreement': 'first-and-relay-final-differ',
    };
    attempts.push({
      id: slot.id,
      arm: slot.arm,
      draftId: slot.draftId,
      revision,
      draftSha256: draft.sha256,
      sourceSnapshotSha256: snapshot.sha256,
      paragraphInventorySha256:
        frozen?.manifest.families.find(({ id }) => id === slot.draftId)
          ?.inventory.sha256 ?? null,
      citedPairsSha256:
        bound.pins.citedPairs === undefined
          ? null
          : jsonHash(bound.pins.citedPairs),
      status,
      integrity: {
        status: integrityReasons.length
          ? ('failed' as const)
          : ('no-failure-recorded' as const),
        reasons: integrityReasons,
      },
      terminal: {
        ...terminal,
        reason: terminal.reason ?? slot.reason ?? fallbacks[status],
        operatorNote: slot.reason ?? null,
      },
      planned: bound.inputs.planned,
      raw,
      ...(armATiming ? { armATiming } : {}),
      ...(lateCapture ? { lateCapture } : {}),
      firstFinal,
      relayAcceptedFinal,
      finalComparison: {
        differs,
        status:
          slot.arm === 'A'
            ? 'ordinary-file-only'
            : differs
              ? accepted
                ? 'different-attempts'
                : 'first-final-not-accepted'
              : earlierUnclassified.length
                ? 'earlier-intent-unclassified'
                : accepted
                  ? 'same-attempt'
                  : 'no-final',
        earlierUnclassified,
        scoringRule: 'first-identifiable-final' as const,
      },
      issues,
      server,
    });
  }
  const report = {
    kind: 'citation-review-observations@1',
    mode: frozen?.manifest.mode ?? 'diagnostic',
    freezeSha256: frozen?.sha256 ?? null,
    rules: 'proposed-rules',
    plan: receipt(planBytes),
    plannedAttempts: plan.attempts.length,
    attempts,
  };
  if (directory) await writeJson(join(directory, 'observations.json'), report);
  return report;
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const [plan, run, flag, freeze, ...extra] = process.argv.slice(2);
  if (!plan || !run || flag !== '--freeze' || !freeze || extra.length) {
    console.error(
      'Usage: convert.ts <operator-plan.json> <new-run-id> --freeze <relative-freeze-dir>',
    );
    process.exitCode = 2;
  } else {
    try {
      const { directory, report } = await convert(
        plan,
        run,
        await safeFile(worktree, freeze),
      );
      console.log(
        JSON.stringify({
          directory,
          rules: report.rules,
          plannedAttempts: report.plannedAttempts,
          finalDisagreements: report.attempts.filter(
            (item) => item.finalComparison.differs,
          ).length,
        }),
      );
    } catch (error) {
      console.error('CONVERSION_FAILED', (error as Error).message);
      process.exitCode = 1;
    }
  }
}
