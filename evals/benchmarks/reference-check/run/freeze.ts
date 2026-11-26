import { createHash } from 'node:crypto';
import { readFile, writeFile } from 'node:fs/promises';
import { z } from 'zod';
import { budgetProfile } from './budget.js';
import { sha256Schema } from './cache.js';
import { systemsSchema } from './systems.js';
import { TARGET_RECALL, thresholdsSchema } from './thresholds.js';

const contentsSchema = z.strictObject({
  schemaVersion: z.literal('reference-check-freeze@1'),
  registry: sha256Schema,
  thresholds: sha256Schema,
  budget: sha256Schema,
  systems: z.array(
    z.strictObject({
      name: z.string(),
      commit: z.string().regex(/^[a-f0-9]{40}$/),
      codeSha256: sha256Schema,
      promptSha256: sha256Schema.nullable(),
    }),
  ),
});
export const freezeSchema = contentsSchema.extend({ sha256: sha256Schema });
export type Freeze = z.infer<typeof freezeSchema>;
export interface FreezeInputs {
  registry: string;
  thresholds: string;
  prompts?: Readonly<Record<string, string>>;
}
const hash = (value: string | Buffer) =>
  createHash('sha256').update(value).digest('hex');
const hashObject = (value: unknown) => hash(JSON.stringify(value));

async function protocol(inputs: FreezeInputs) {
  const [registryFile, thresholdsFile] = await Promise.all([
    readFile(inputs.registry),
    readFile(inputs.thresholds),
  ]);
  const registry = systemsSchema.parse(
    JSON.parse(registryFile.toString('utf8')),
  );
  const thresholds = thresholdsSchema.parse(
    JSON.parse(thresholdsFile.toString('utf8')),
  );
  if (thresholds.split !== 'validation')
    throw new Error('FREEZE_REQUIRES_VALIDATION_THRESHOLDS');
  if (thresholds.targetRecall !== TARGET_RECALL)
    throw new Error('FREEZE_TARGET_RECALL_MISMATCH');
  const declared = new Map(registry.map((system) => [system.name, system]));
  if (
    thresholds.systems.some(
      ({ name, scoreType }) => declared.get(name)?.scoreType !== scoreType,
    ) ||
    registry.some(
      ({ name, outputs }) =>
        outputs.includes('verdicts') &&
        !thresholds.systems.some((row) => row.name === name),
    ) ||
    Object.keys(inputs.prompts ?? {}).some((name) => !declared.has(name))
  )
    throw new Error('FREEZE_SYSTEM_MISMATCH');
  const systems = await Promise.all(
    [...registry]
      .sort((a, b) => a.name.localeCompare(b.name))
      .map(async ({ name, commit }) => {
        const prompt = inputs.prompts?.[name];
        return {
          name,
          commit,
          codeSha256: hash(commit),
          promptSha256: prompt ? hash(await readFile(prompt)) : null,
        };
      }),
  );
  const contents = contentsSchema.parse({
    schemaVersion: 'reference-check-freeze@1',
    registry: hash(registryFile),
    thresholds: hash(thresholdsFile),
    budget: hashObject(budgetProfile),
    systems,
  });
  return { contents, registry, thresholds };
}

export async function writeFreeze(
  path: string,
  inputs: FreezeInputs,
): Promise<Freeze> {
  const { contents } = await protocol(inputs);
  const freeze = freezeSchema.parse({
    ...contents,
    sha256: hashObject(contents),
  });
  await writeFile(path, JSON.stringify(freeze, null, 2) + '\n', { flag: 'wx' });
  return freeze;
}

/** Verify the freeze before either scorer opens a held-out artifact. */
export async function verifyFreeze(
  path: string | undefined,
  inputs: Partial<FreezeInputs>,
) {
  if (!path) throw new Error('FREEZE_REQUIRED');
  let bytes: string;
  try {
    bytes = await readFile(path, 'utf8');
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code === 'ENOENT')
      throw new Error('FREEZE_REQUIRED');
    throw error;
  }
  try {
    const saved = freezeSchema.parse(JSON.parse(bytes));
    const { sha256, ...frozen } = saved;
    if (!inputs.registry || !inputs.thresholds || sha256 !== hashObject(frozen))
      throw new Error('INVALID_FREEZE_INPUT');
    const current = await protocol({
      registry: inputs.registry,
      thresholds: inputs.thresholds,
      ...(inputs.prompts ? { prompts: inputs.prompts } : {}),
    });
    if (hashObject(current.contents) !== sha256)
      throw new Error('CHANGED_FREEZE_INPUT');
    return { ...current, sha256 };
  } catch {
    throw new Error('FREEZE_MISMATCH');
  }
}
