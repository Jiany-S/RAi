import { z } from 'zod';
import { projectSchema } from '../domain/project-profile/contracts.js';
import {
  proposalSchema,
  reviewResultSchema,
  digestSchema,
} from '../domain/project-memory/contracts.js';
import { eventReceiptSchema } from '../scout/contracts.js';
import { workflowOutputs } from '../workflows/contracts.js';

const connection = z.strictObject({
  id: z.uuid(),
  epoch: z.number().int().positive().optional(),
  provider: z.enum(['google-drive', 'overleaf', 'onedrive']),
  status: z.enum([
    'pending',
    'active',
    'expired',
    'reconnect_required',
    'revoking',
    'revoked',
    'error',
  ]),
  scopes: z.array(z.string().max(128)).max(20),
  syncEnabled: z.boolean(),
  jobState: z.enum([
    'queued',
    'running',
    'succeeded',
    'partial',
    'paused',
    'failed',
    'cancelled',
  ]),
  lastSuccessAt: z.iso.datetime().nullable(),
  errorCode: z
    .string()
    .regex(/^[A-Z_]{1,64}$/)
    .nullable(),
});
const document = z.strictObject({
  id: z.uuid(),
  connectionId: z.uuid().nullable(),
  title: z.string().max(256),
  revision: z.string().max(128),
  selected: z.boolean(),
  available: z.boolean(),
});
const fixtureRun = z.strictObject({
  mode: z.literal('synthetic_fixture'),
  durable: z.literal(false),
  status: z.enum(['completed', 'pending_review']),
  projectVersion: z.number().int().positive(),
  summary: z.string().max(1000).optional(),
  executionMode: z.literal('synthetic_fixture').optional(),
  runId: z.uuid().optional(),
  projectId: z.uuid().optional(),
  contentHash: digestSchema.optional(),
  recommendations: z
    .array(
      z.strictObject({
        id: z.string().max(80),
        researcherId: z.string().max(256),
        fit: z.string().max(80),
        uncertainty: z.array(z.string().max(500)).max(10),
      }),
    )
    .max(3)
    .optional(),
  verifiedOutcomes: z.literal(0).optional(),
});
/** Radar in the explicit live fixture: real retrieval output, labelled live or recorded. */
const liveRadarRun = workflowOutputs.radar.extend({
  mode: z.enum(['live', 'recorded']),
  durable: z.literal(false),
  status: z.enum(['complete', 'partial']),
  summary: z.string().max(1000),
});
/** Runtime allowlists prevent an adapter's accidental credential fields reaching the client. */
export function workspaceResponseSchema(
  path: string,
  method: string,
  mode: 'live' | 'fixture',
  kind: unknown,
  liveRadar = false,
): z.ZodType {
  if (path === '/session')
    return z.strictObject({
      name: z.string().max(200),
      csrfToken: z.string().regex(/^[A-Za-z0-9_-]{32,256}$/),
      expiresAt: z.iso.datetime(),
      mode: z.enum(['live', 'fixture']),
    });
  if (path === '/projects')
    return method === 'GET' ? z.array(projectSchema).max(100) : projectSchema;
  if (path === '/projects/:projectId')
    return method === 'DELETE'
      ? z.strictObject({ deleted: z.literal(true) })
      : projectSchema;
  if (path === '/connections') return z.array(connection).max(20);
  if (path === '/projects/:projectId/documents')
    return z.array(document).max(100);
  if (path === '/projects/:projectId/proposals')
    return z.array(proposalSchema.extend({ available: z.boolean() })).max(500);
  if (path === '/projects/:projectId/ingest')
    return z.strictObject({
      proposals: z.array(proposalSchema).max(30),
      status: z.enum(['review_required', 'no_structured_facts']),
    });
  if (path === '/projects/:projectId/reviews') return reviewResultSchema;
  if (path === '/projects/:projectId/search')
    return z
      .array(
        proposalSchema.extend({
          available: z.literal(true),
          score: z.number().int().min(1).max(20),
        }),
      )
      .max(20);
  if (path === '/projects/:projectId/run/:kind')
    return mode === 'fixture'
      ? liveRadar && kind === 'radar'
        ? liveRadarRun
        : fixtureRun
      : kind === 'radar'
        ? workflowOutputs.radar
        : kind === 'scout'
          ? workflowOutputs.scout
          : z.strictObject({
              email: workflowOutputs.importEmail,
              draft: workflowOutputs.draftReply,
            });
  if (path === '/scout/:kind')
    return mode === 'fixture'
      ? eventReceiptSchema.extend({
          mode: z.literal('synthetic_fixture'),
          durable: z.literal(false),
          verifiedOutcomes: z.literal(0),
        })
      : eventReceiptSchema;
  if (path === '/logout')
    return z.strictObject({
      loggedOut: z.literal(true),
      redirect: z.url({ protocol: /^https$/ }).optional(),
    });
  return z.strictObject({ updated: z.literal(true) });
}
