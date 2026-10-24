import { z } from 'zod';
import type { RunContext } from '../observability/context.js';
import { ApplicationError } from './errors.js';

export const actorSchema = z.strictObject({ subject: z.uuid() });
export type Actor = z.infer<typeof actorSchema>;
export interface RequestContext extends RunContext {
  readonly deadlineAt?: number;
  readonly transport?: 'rest' | 'mcp' | 'internal';
  readonly actor: Actor;
  readonly signal: AbortSignal;
}
export function requireActor(context: RequestContext): Actor {
  const result = actorSchema.safeParse(context.actor);
  if (!result.success) throw new ApplicationError('UNAUTHORIZED');
  return result.data;
}
