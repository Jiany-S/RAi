import { writeFile } from 'node:fs/promises';
import { z } from 'zod';
import type { ScoredItem } from '../score/match.js';
import {
  falseAlarmAtRecall,
  falseAlarmCounts,
  ratio,
  recallCounts,
} from '../score/metrics.js';
import { systemVerdictsSchema } from '../schema.js';
import { systemSpecSchema } from './systems.js';

export const TARGET_RECALL = 0.7;
const fraction = z.number().min(0).max(1);
const base = {
  name: systemVerdictsSchema.shape.system.shape.name,
  scoreType: systemSpecSchema.shape.scoreType,
};
const operatingSchema = z.discriminatedUnion('status', [
  z.strictObject({
    ...base,
    status: z.literal('single'),
    threshold: z.null(),
    recall: fraction.nullable(),
    falseAlarm: fraction.nullable(),
  }),
  z.strictObject({
    ...base,
    status: z.literal('fixed'),
    threshold: fraction.nullable(),
    recall: fraction,
    falseAlarm: fraction,
  }),
  z.strictObject({
    ...base,
    status: z.literal('unreachable'),
    threshold: z.null(),
    recall: z.null(),
    falseAlarm: z.null(),
  }),
]);
export const thresholdsSchema = z.strictObject({
  schemaVersion: z.literal('reference-check-thresholds@1'),
  split: z.enum(['development', 'validation']),
  targetRecall: fraction,
  systems: z
    .array(operatingSchema)
    .refine(
      (rows) => new Set(rows.map(({ name }) => name)).size === rows.length,
      'DUPLICATE_SYSTEM_NAME',
    ),
});
export type Thresholds = z.infer<typeof thresholdsSchema>;
export type OperatingThreshold = Thresholds['systems'][number];
export type ScoreType = OperatingThreshold['scoreType'];

export function hasScores(scoreType: ScoreType, items: readonly ScoredItem[]) {
  return (
    scoreType !== 'none' &&
    items.some(({ probability }) => probability !== null)
  );
}

export const decisionRates = (items: readonly ScoredItem[], threshold = 0) => {
  const recall = recallCounts(items, threshold);
  const alarms = falseAlarmCounts(items, threshold);
  return {
    recall: ratio(recall.num, recall.den),
    falseAlarm: ratio(alarms.num, alarms.den),
  };
};

/** A null fixed cutoff retains only decisions whose probability is null. */
export function cutoffOf(point: OperatingThreshold) {
  return point.status === 'single'
    ? 0
    : point.status === 'fixed'
      ? (point.threshold ?? Infinity)
      : null;
}

export function chooseOperatingThresholds(
  scored: readonly {
    name: string;
    scoreType: ScoreType;
    items: readonly ScoredItem[];
  }[],
  {
    split,
    targetRecall = TARGET_RECALL,
  }: {
    split: 'development' | 'validation' | 'held-out';
    targetRecall?: number;
  },
): Thresholds {
  if (split === 'held-out') throw new Error('THRESHOLD_SELECTION_HELD_OUT');
  const systems = scored
    .map(({ name, scoreType, items }): OperatingThreshold => {
      const base = { name, scoreType };
      if (!hasScores(scoreType, items))
        return {
          ...base,
          status: 'single',
          threshold: null,
          ...decisionRates(items),
        };
      const point = falseAlarmAtRecall(items, targetRecall);
      if (point.recall === null || point.falseAlarm === null)
        return {
          ...base,
          status: 'unreachable',
          threshold: null,
          recall: null,
          falseAlarm: null,
        };
      return {
        ...base,
        status: 'fixed',
        threshold: point.threshold,
        recall: point.recall,
        falseAlarm: point.falseAlarm,
      };
    })
    .sort((a, b) => a.name.localeCompare(b.name));
  return thresholdsSchema.parse({
    schemaVersion: 'reference-check-thresholds@1',
    split,
    targetRecall,
    systems,
  });
}

export async function writeThresholds(path: string, thresholds: Thresholds) {
  await writeFile(
    path,
    JSON.stringify(thresholdsSchema.parse(thresholds), null, 2) + '\n',
    { flag: 'wx' },
  );
}
