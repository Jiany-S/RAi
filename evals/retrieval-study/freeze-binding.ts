import { readFile } from 'node:fs/promises';
import { posix } from 'node:path';
import { z } from 'zod';
import { decode, receipt } from './capture.js';
import { pairInput } from './observations.js';
import type { Recipe } from './freeze-config.js';
import {
  digest,
  jsonHash,
  pinExact,
  pinMatches,
  pinSchema,
  safeFile,
} from './study-pins.js';
import type { Pin } from './study-pins.js';
import { adjudicationSchema, verifyAdjudication } from './adjudication.js';
import { targetPlan as targetPlanSchema } from './target-plan.js';

const pairs = z.array(pairInput);
const neutralInventory = z.object({
  kind: z.literal('citation-review-cited-pair-inventory@1'),
  families: z.array(z.object({ id: z.string(), pairs })),
});
const operatorInventory = z.object({
  kind: z.literal('citation-review-observation-plan@1'),
  drafts: z.array(
    z.object({
      id: z.string(),
      draft: pinSchema,
      snapshot: pinSchema,
      revision: digest,
      citedPairs: pairs,
    }),
  ),
  attempts: z.array(
    z.object({
      id: z.string(),
      draftId: z.string(),
      arm: z.enum(['A', 'B', 'C']),
    }),
  ),
});

async function pinnedJson(root: string, path: string) {
  const bytes = await readFile(await safeFile(root, path));
  return {
    pin: { path, ...receipt(bytes) },
    json: JSON.parse(decode(bytes)) as unknown,
  };
}

export async function bindScoringInputs(
  recipe: Recipe,
  root: string,
  families: { id: string; draft: Pin; snapshot: Pin }[],
) {
  const paths = recipe.scoringInputs;
  const measured = recipe.mode === 'measured';
  const target = measured ? await pinnedJson(root, paths.targets) : undefined;
  const targetPlan = target?.pin ?? (await pinExact(root, paths.targets));
  let adjudication;
  const measuredPlan = target && targetPlanSchema.parse(target.json);
  if (target && measuredPlan) {
    if (!paths.adjudication) throw new Error('MEASURED_ADJUDICATION_REQUIRED');
    const pinned = await pinnedJson(root, paths.adjudication);
    verifyAdjudication(
      adjudicationSchema.parse(pinned.json),
      measuredPlan,
      target.pin.sha256,
    );
    adjudication = pinned.pin;
  }
  const pairFile = await pinnedJson(root, paths.citedPairs);
  const planFile = await pinnedJson(root, paths.operatorPlan);
  const plan = operatorInventory.parse(planFile.json);
  const inventory = neutralInventory.parse(pairFile.json);
  requireAttemptInventory(recipe.attempts, plan.attempts);
  if (
    plan.drafts.length !== families.length ||
    inventory.families.length !== families.length
  ) {
    throw new Error('FROZEN_FAMILY_INVENTORY');
  }
  const base = posix.dirname(paths.operatorPlan);
  const boundFamilies = families.map((family) => {
    const matchingDrafts = plan.drafts.filter((row) => row.id === family.id);
    const matchingPairs = inventory.families.filter(
      (row) => row.id === family.id,
    );
    const [draft] = matchingDrafts;
    const [pairing] = matchingPairs;
    if (
      matchingDrafts.length !== 1 ||
      matchingPairs.length !== 1 ||
      !draft ||
      !pairing ||
      posix.join(base, draft.draft.path) !== family.draft.path ||
      posix.join(base, draft.snapshot.path) !== family.snapshot.path ||
      !pinMatches(draft.draft, family.draft) ||
      !pinMatches(draft.snapshot, family.snapshot) ||
      jsonHash(draft.citedPairs) !== jsonHash(pairing.pairs)
    ) {
      throw new Error('FROZEN_FAMILY_BINDING');
    }
    const citedPairIds = pairing.pairs.map((pair) => pair.id);
    if (new Set(citedPairIds).size !== citedPairIds.length)
      throw new Error('FROZEN_CITED_PAIR_INVENTORY');
    return {
      id: family.id,
      revision: draft.revision,
      draftSha256: family.draft.sha256,
      sourceSnapshotSha256: family.snapshot.sha256,
      citedPairsSha256: jsonHash(pairing.pairs),
      citedPairIds,
    };
  });
  if (measuredPlan) {
    const [selected] = measuredPlan.families;
    const [bound] = boundFamilies;
    if (
      !selected ||
      !bound ||
      selected.revision !== bound.revision ||
      selected.draftSha256 !== bound.draftSha256 ||
      selected.sourceSnapshotSha256 !== bound.sourceSnapshotSha256 ||
      selected.slots.some(
        (slot) =>
          slot.status === 'applicable' &&
          slot.citedPairIds.some((id) => !bound.citedPairIds.includes(id)),
      )
    )
      throw new Error('MEASURED_TARGET_PLAN_BINDING');
  }
  return {
    targets: targetPlan,
    ...(adjudication ? { adjudication } : {}),
    citedPairs: pairFile.pin,
    operatorPlan: planFile.pin,
    families: boundFamilies,
  };
}

export function requireAttemptInventory(
  expected: Recipe['attempts'],
  actual: { id: string; draftId: string; arm: string }[],
) {
  if (
    actual.length !== expected.length ||
    expected.some((slot, index) => {
      const row = actual[index];
      return (
        row?.id !== slot.id ||
        row.arm !== slot.arm ||
        row.draftId !== slot.familyId
      );
    })
  )
    throw new Error('FROZEN_ATTEMPT_INVENTORY');
}

export function requirePinnedBytes(bytes: Buffer, pin: Pin, category: string) {
  const actual = receipt(bytes);
  if (actual.sha256 !== pin.sha256 || actual.bytes !== pin.bytes)
    throw new Error('FROZEN_' + category + '_DRIFT');
}
