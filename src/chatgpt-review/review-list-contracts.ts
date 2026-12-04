import { z } from 'zod';

export const maxSavedReviewsPerProject = 20;
export const chatListInput = z.strictObject({
  projectId: z.uuid(),
  limit: z.int().min(1).max(maxSavedReviewsPerProject).optional(),
  after: z.string().max(1024).optional(),
});

export const reviewListProject = z.strictObject({
  id: z.uuid(),
  title: z.string().max(200),
  activeSnapshotId: z.uuid().nullable(),
  sourceGeneration: z.int().nonnegative(),
});

const reviewSummary = z.strictObject({
  handle: z.string().regex(/^[a-f0-9]{48}$/u),
  version: z.int().nonnegative(),
  savedAt: z.iso.datetime(),
  manuscript: z.strictObject({
    name: z.string().max(1000),
    format: z.enum(['pdf', 'latex']),
  }),
  sourceStatus: z.enum(['current', 'stale']),
});

export const reviewListSnapshot = z.strictObject({
  project: reviewListProject,
  reviews: z.array(reviewSummary).max(maxSavedReviewsPerProject),
});
export const reviewListPayload = reviewListSnapshot.extend({
  schemaVersion: z.literal('rai-review-list@1'),
  nextCursor: z.string().max(1024).nullable(),
});
export type ReviewListSnapshot = z.infer<typeof reviewListSnapshot>;
export type ReviewListPayload = z.infer<typeof reviewListPayload>;
export type ReviewListProject = z.infer<typeof reviewListProject>;
