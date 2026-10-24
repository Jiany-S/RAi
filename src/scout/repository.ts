import type { z } from 'zod';
import type { RequestContext } from '../domain/context.js';
import type {
  ScoutOutput,
  ScoutRunView,
  runMetadataSchema,
  storedStepSchema,
  presentationSchema,
  feedbackSchema,
  outcomeSchema,
} from './contracts.js';
export interface ScoutRef {
  projectId: string;
  runId: string;
}
export interface ScoutRepository {
  begin(
    context: RequestContext,
    input: ScoutRef & {
      projectVersion: number;
      deadlineAt: Date;
      metadata: z.infer<typeof runMetadataSchema>;
    },
  ): Promise<void>;
  step(
    context: RequestContext,
    ref: ScoutRef,
    step: z.infer<typeof storedStepSchema>,
  ): Promise<void>;
  finish(
    context: RequestContext,
    output: ScoutOutput,
    transport: 'rest' | 'mcp' | 'internal',
  ): Promise<ScoutOutput>;
  get(context: RequestContext, ref: ScoutRef): Promise<ScoutRunView>;
  present(
    context: RequestContext,
    input: z.infer<typeof presentationSchema>,
  ): Promise<void>;
  feedback(
    context: RequestContext,
    input: z.infer<typeof feedbackSchema>,
  ): Promise<void>;
  outcome(
    context: RequestContext,
    input: z.infer<typeof outcomeSchema>,
  ): Promise<void>;
  delete(context: RequestContext, ref: ScoutRef): Promise<void>;
  purgeExpired(context: RequestContext): Promise<number>;
}
