import { randomUUID } from 'node:crypto';
import { z } from 'zod';

const correlationSchema = z.string().regex(/^[A-Za-z0-9._-]{1,64}$/);

export interface RunContext {
  readonly runId: string;
  readonly correlationId: string;
}

export function correlationId(candidate: unknown): string {
  const parsed = correlationSchema.safeParse(candidate);
  return parsed.success ? parsed.data : randomUUID();
}

export function createRunContext(parentCorrelationId?: string): RunContext {
  return {
    runId: randomUUID(),
    correlationId: correlationId(parentCorrelationId),
  };
}
