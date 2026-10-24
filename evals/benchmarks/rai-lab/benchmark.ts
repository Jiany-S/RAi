import { readFile } from 'node:fs/promises';
import { createHash } from 'node:crypto';
import { z } from 'zod';
import {
  projectSchema,
  sourceSchema,
} from '../../../src/domain/project-profile/contracts.js';
import { researcherFixtureSchema } from '../../../src/connectors/openalex/researcher-offline.js';
import {
  runStatusSchema,
  stopReasonSchema,
} from '../../../src/workflows/collaborator-scout/contracts.js';
import type { ScoutRunResult } from '../../../src/workflows/collaborator-scout/baseline.js';
import { ndcgAtK } from '../../metrics/ranking.js';

export const LAB_ROOT = new URL('./', import.meta.url);
export const sha256 = (text: string) =>
  createHash('sha256').update(text.replace(/\r\n/g, '\n')).digest('hex');
const caseId = z.string().regex(/^[dh][1-8]$/);
export const labInputSchema = z.strictObject({
  id: caseId,
  family: z.string().min(1),
  project: projectSchema,
  fixture: researcherFixtureSchema,
  contactFacts: z
    .array(
      z.strictObject({
        value: z.enum(['contacted', 'excluded_by_user']),
        authorId: z.string(),
        source: sourceSchema,
      }),
    )
    .max(10),
  fault: z.enum(['none', 'first_search_outage']),
});
export type LabInput = z.infer<typeof labInputSchema>;
export function assertLabIsolation(inputs: readonly LabInput[]) {
  const seen = new Map<string, string>();
  for (const input of inputs) {
    const keys = new Set([
      `project:${input.project.id}`,
      `family:${input.family}`,
    ]);
    const visit = (v: unknown): void => {
      if (Array.isArray(v)) {
        v.forEach(visit);
        return;
      }
      if (!v || typeof v !== 'object') return;
      for (const [key, value] of Object.entries(v)) {
        if (typeof value === 'string' && key === 'orcid')
          keys.add(`orcid:${value.replace(/^https:\/\/orcid.org\//, '')}`);
        if (
          typeof value === 'string' &&
          key === 'id' &&
          /^https:\/\/openalex.org\/[AW]/.test(value)
        )
          keys.add(value);
        visit(value);
      }
    };
    visit(input.fixture);
    for (const key of keys) {
      if (seen.has(key) && seen.get(key) !== input.id)
        throw new Error('LAB_FAMILY_LEAKAGE');
      seen.set(key, input.id);
    }
  }
}
export const labLabelSchema = z.strictObject({
  id: caseId,
  category: z.string().min(1),
  allowedStatuses: z.array(runStatusSchema.exclude(['running'])).min(1),
  allowedStopReasons: z.array(stopReasonSchema).min(1),
  relevant: z
    .array(
      z.strictObject({
        authorId: z.string(),
        grade: z.number().int().min(1).max(2),
        fit: z.enum(['similar', 'complementary']),
      }),
    )
    .max(3),
  justification: z.string().min(1),
});
export type LabLabel = z.infer<typeof labLabelSchema>;
const manifestSchema = z.strictObject({
  schemaVersion: z.literal(1),
  id: z.literal('rai-lab@2'),
  supersedes: z.literal('rai-lab@1'),
  provenance: z.literal('synthetic'),
  frozenAt: z.iso.datetime(),
  asOf: z.iso.date(),
  license: z.literal('CC0-1.0'),
  origin: z.string(),
  files: z
    .array(
      z.strictObject({
        path: z
          .string()
          .regex(/^(development|held-out)-(inputs|labels)\.json$/),
        sha256: z.string().regex(/^[a-f0-9]{64}$/),
      }),
    )
    .length(4),
  splits: z
    .array(
      z.strictObject({
        id: caseId,
        split: z.enum(['development', 'held-out']),
        family: z.string(),
        category: z.string(),
      }),
    )
    .length(12),
  protocol: z.strictObject({
    deterministicRepetitions: z.literal(1),
    replayRepetitions: z.literal(1),
    realModelRepetitions: z.literal(3),
    timeoutMs: z.literal(60000),
    httpAttempts: z.literal(10),
    modelInvocations: z.literal(8),
    combinedAttempts: z.literal(18),
    tokens: z.literal(8000),
    spendMicroUsd: z.literal(100000),
    limit: z.literal(3),
    modelComparisons: z.string(),
  }),
});
export async function loadLab(split: 'development' | 'held-out') {
  const manifestText = await readFile(
    new URL('manifest.json', LAB_ROOT),
    'utf8',
  );
  const manifest = manifestSchema.parse(JSON.parse(manifestText));
  const members = manifest.splits.filter((m) => m.split === split);
  if (
    new Set(manifest.splits.map((m) => m.id)).size !== 12 ||
    new Set(manifest.splits.map((m) => m.family)).size !== 12 ||
    members.length !== (split === 'development' ? 8 : 4)
  )
    throw new Error('INVALID_LAB_SPLITS');
  const load = async (kind: 'inputs' | 'labels') => {
    const path = `${split}-${kind}.json`,
      pin = manifest.files.find((f) => f.path === path);
    const text = await readFile(new URL(path, LAB_ROOT), 'utf8');
    if (!pin || sha256(text) !== pin.sha256)
      throw new Error('LAB_HASH_MISMATCH');
    return JSON.parse(text) as unknown;
  };
  const inputs = z
    .strictObject({
      schemaVersion: z.literal(1),
      provenance: z.literal('synthetic'),
      split: z.literal(split),
      cases: z.array(labInputSchema),
    })
    .parse(await load('inputs')).cases;
  const labels = z
    .strictObject({
      schemaVersion: z.literal(1),
      provenance: z.literal('synthetic'),
      split: z.literal(split),
      cases: z.array(labLabelSchema),
    })
    .parse(await load('labels')).cases;
  assertLabIsolation(inputs);
  if (split === 'held-out') {
    const text = await readFile(
      new URL('development-inputs.json', LAB_ROOT),
      'utf8',
    );
    if (
      sha256(text) !==
      manifest.files.find((f) => f.path === 'development-inputs.json')?.sha256
    )
      throw new Error('LAB_HASH_MISMATCH');
    const development = z
      .object({ cases: z.array(labInputSchema) })
      .parse(JSON.parse(text)).cases;
    assertLabIsolation([...development, ...inputs]);
  }
  if (
    inputs.length !== members.length ||
    labels.length !== members.length ||
    new Set(inputs.map((i) => i.id)).size !== members.length ||
    new Set(labels.map((i) => i.id)).size !== members.length ||
    members.some(
      (m) =>
        !inputs.some((i) => i.id === m.id && i.family === m.family) ||
        !labels.some((l) => l.id === m.id && l.category === m.category),
    )
  )
    throw new Error('INVALID_LAB_MEMBERSHIP');
  return { manifest, manifestSha256: sha256(manifestText), inputs, labels };
}

export function scoreLab(run: ScoutRunResult | undefined, label: LabLabel) {
  const recs = run?.recommendations ?? [],
    references = new Map(run?.evidence.map((e) => [e.id, e]) ?? []);
  let validIdentities = 0,
    supported = 0,
    factualErrors = 0;
  const grades: number[] = [];
  for (const r of recs) {
    const expected = label.relevant.find((x) => x.authorId === r.researcherId);
    const candidate = run?.considered.find(
      (c) => c.researcherId === r.researcherId,
    );
    const identity = Boolean(
      expected &&
      candidate?.identity === 'supported' &&
      candidate.inspected &&
      candidate.priorContact !== 'excluded_by_user',
    );
    const backed =
      r.evidenceIds.length > 0 &&
      r.evidenceIds.every((id) =>
        references.get(id)?.authorIds.includes(r.researcherId),
      );
    const fit = expected?.fit === r.fit.class;
    validIdentities += Number(identity);
    supported += Number(backed);
    factualErrors += Number(!identity) + Number(!backed) + Number(!fit);
    grades.push(identity && backed && fit ? expected!.grade : 0);
  }
  const exact =
    recs.length === label.relevant.length &&
    label.relevant.every(
      (e) => recs.filter((r) => r.researcherId === e.authorId).length === 1,
    );
  const taskSuccess = Boolean(
    run &&
    label.allowedStatuses.includes(run.status) &&
    label.allowedStopReasons.includes(run.stopReason) &&
    exact &&
    factualErrors === 0,
  );
  return {
    taskSuccess,
    factualErrors,
    recommendations: recs.length,
    validIdentities,
    supported,
    identityPrecision: recs.length ? validIdentities / recs.length : null,
    sourceSupport: recs.length ? supported / recs.length : null,
    fitGrade: label.relevant.length
      ? grades.reduce((a, b) => a + b, 0) /
        Math.max(recs.length, label.relevant.length)
      : null,
    ndcg: label.relevant.length
      ? ndcgAtK(
          grades,
          label.relevant.map((r) => r.grade),
          3,
        )
      : null,
  };
}
