import { randomUUID } from 'node:crypto';
import { rename, rm, writeFile } from 'node:fs/promises';
import { z } from 'zod';
import { systemVerdictsSchema } from '../schema.js';
import { LEGACY_BUDGET_PROFILE_ID } from './budget.js';
import { BUDGET_PROFILE_ID } from './systems.js';
import {
  captureWindowSchema,
  sha256Schema,
  snapshotOutagesSchema,
} from './cache.js';
import { resolverIndexSchema, unreachableReasonSchema } from './types.js';

export const RUN_LOG_VERSION = 'reference-check-runlog@1';
const count = z.number().int().nonnegative().safe();

const fields = {
  schemaVersion: z.literal(RUN_LOG_VERSION),
  system: systemVerdictsSchema.shape.system,
  paper: systemVerdictsSchema.shape.paper,
  run: systemVerdictsSchema.shape.run,
  requests: z.record(resolverIndexSchema, count),
  unreachable: z.partialRecord(unreachableReasonSchema, count),
  blocked: count,
  leakFlags: z.array(z.literal('content-fingerprint')),
  budgetExhausted: z.boolean(),
  overBudget: z.boolean(),
  budgetProfile: z
    .enum([BUDGET_PROFILE_ID, LEGACY_BUDGET_PROFILE_ID])
    .optional(),
  openAlexAuthenticated: z.boolean().optional(),
};

export const runLogSchema = z.discriminatedUnion('cacheMode', [
  z.strictObject({
    ...fields,
    cacheMode: z.literal('cold'),
    snapshotHash: z.null(),
    captureWindow: z.null(),
    snapshotOutages: z.null(),
  }),
  z.strictObject({
    ...fields,
    cacheMode: z.literal('replay'),
    snapshotHash: sha256Schema,
    captureWindow: captureWindowSchema.nullable(),
    snapshotOutages: snapshotOutagesSchema,
  }),
]);
export type RunLog = z.infer<typeof runLogSchema>;
export type RunIdentity = Pick<RunLog, 'system' | 'paper' | 'run'>;

export function runLogPath(outputPath: string): string {
  if (!outputPath.endsWith('.json')) throw new Error('OUTPUT_MUST_BE_JSON');
  return outputPath.replace(/\.json$/, '.runlog.json');
}

/** The caller supplies the trusted path used for the run's output. */
export async function writeRunLog(outputPath: string, log: RunLog) {
  const path = runLogPath(outputPath);
  const temporary = `${path}.${randomUUID()}.tmp`;
  const text =
    JSON.stringify(
      runLogSchema.parse({
        openAlexAuthenticated: false,
        budgetProfile: BUDGET_PROFILE_ID,
        ...log,
      }),
      null,
      2,
    ) + '\n';
  try {
    await writeFile(temporary, text, { flag: 'wx' });
    await rename(temporary, path);
  } finally {
    await rm(temporary, { force: true });
  }
}
