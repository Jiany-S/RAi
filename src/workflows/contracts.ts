import { z } from 'zod';
import type { RequestContext } from '../domain/context.js';
import { sourceSchema } from '../domain/project-profile/contracts.js';
import type { projectSchema } from '../domain/project-profile/contracts.js';
import { scoutInputSchema, scoutOutputSchema } from '../scout/contracts.js';

export {
  untrustedTextSchema,
  usageSchema,
  paperSchema,
  retrievalStatusSchema,
  emailSchema,
} from './common.js';
import {
  untrustedTextSchema,
  usageSchema,
  paperSchema,
  retrievalStatusSchema,
  emailSchema,
} from './common.js';
const bound = z.strictObject({
  projectId: z.uuid(),
  projectVersion: z.number().int().positive(),
});
export const workflowInputs = {
  scout: scoutInputSchema,
  radar: z.strictObject({
    projectId: z.uuid(),
    mode: z.enum(['offline', 'live']),
    limit: z.number().int().min(1).max(50).default(10),
  }),
  importEmail: z.strictObject({
    projectId: z.uuid(),
    authorized: z.literal(true),
    eml: z.string().min(1).max(256_000),
  }),
  draftReply: z.strictObject({
    projectId: z.uuid(),
    emailId: z.uuid(),
    expectedProjectVersion: z.number().int().positive(),
    mode: z.enum(['pretrained', 'offline_template']),
  }),
  reviewDraft: z.strictObject({
    projectId: z.uuid(),
    draftId: z.uuid(),
    expectedProjectVersion: z.number().int().positive(),
    contentHash: z.string().regex(/^[a-f0-9]{64}$/),
    decisionId: z.uuid(),
    decision: z.enum(['approve', 'reject']),
    // Issued only through an authenticated human review channel; never exposed to an agent.
    humanReviewToken: z.string().regex(/^[A-Za-z0-9_-]{32,256}$/),
  }),
};
export const workflowOutputs = {
  scout: scoutOutputSchema,
  radar: bound.extend({
    mode: z.enum(['offline', 'live']),
    strategyVersion: z.string().min(1).max(128),
    retrieval: retrievalStatusSchema.optional(),
    recommendations: z
      .array(
        z.strictObject({
          paper: paperSchema,
          score: z.number().finite(),
          explanation: untrustedTextSchema,
          evidence: z.array(sourceSchema).min(1).max(50),
        }),
      )
      .max(50),
    usage: usageSchema,
  }),
  importEmail: bound.extend({
    email: emailSchema,
    duplicate: z.boolean(),
    category: z.enum(['research', 'administrative', 'opportunity', 'other']),
    priority: z.enum(['low', 'normal', 'high']),
    projectMatch: z.strictObject({
      matched: z.boolean(),
      signals: z
        .array(
          z.strictObject({
            field: z.enum(['title', 'aims', 'methods', 'keywords', 'context']),
            index: z.number().int().nonnegative(),
            terms: z.array(z.string().min(1).max(100)).min(1).max(10),
            source: sourceSchema.optional(),
          }),
        )
        .max(20),
    }),
    explanation: untrustedTextSchema,
    usage: usageSchema,
  }),
  draftReply: bound.extend({
    draftId: z.uuid(),
    emailId: z.uuid(),
    content: untrustedTextSchema,
    contentHash: z.string().regex(/^[a-f0-9]{64}$/),
    status: z.literal('pending_review'),
    mode: z.enum(['pretrained', 'offline_template']),
    expiresAt: z.iso.datetime(),
    usage: usageSchema,
  }),
  reviewDraft: bound.extend({
    draftId: z.uuid(),
    contentHash: z.string().regex(/^[a-f0-9]{64}$/),
    decisionId: z.uuid(),
    status: z.enum(['approved', 'rejected']),
    delivery: z.literal('internal_only'),
    usage: usageSchema,
  }),
};
export type WorkflowName = keyof typeof workflowInputs;
export type WorkflowInput<K extends WorkflowName> = z.infer<
  (typeof workflowInputs)[K]
>;
export type WorkflowOutput<K extends WorkflowName> = z.infer<
  (typeof workflowOutputs)[K]
>;
export type WorkflowBindings = {
  [K in WorkflowName]?: (
    context: RequestContext,
    project: z.infer<typeof projectSchema>,
    input: WorkflowInput<K>,
  ) => Promise<WorkflowOutput<K>>;
};
// Providers own retries and degradation within the supplied cancellation deadline.
// There is deliberately no send method or external-document mutation capability.
