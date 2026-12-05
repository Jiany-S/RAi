import { createHmac, hkdfSync } from 'node:crypto';
import { appendFile, mkdir } from 'node:fs/promises';
import { dirname } from 'node:path';
import { z } from 'zod';

const pseudonym = z.string().regex(/^[a-f0-9]{24}$/u);
const count = z.int().nonnegative();

// Trusted hosted tool labels only. Request spelling is not proof of registration.
const usageTools = new Set([
  'rai_profile',
  'rai_project_list',
  'rai_project_get',
  'rai_project_read_text',
  'rai_project_import_file',
  'rai_project_import_status',
  'rai_project_review_cited_context',
  'rai_project_review_source_text',
  'rai_project_review_inspect_cited',
  'rai_project_review_record_cited_assessment',
  'rai_project_review_cited_report',
  'rai_project_review_save',
  'rai_project_review_inspect_evidence',
  'rai_project_review_record_evidence_assessment',
  'rai_project_review_preview_citation',
  'rai_project_review_open',
  'rai_project_review_next_batch',
  'rai_project_review_record_assessment',
  'rai_project_review_report',
  'rai_project_review_export',
  'rai_review_panel',
  'rai_review_list',
  'rai_review_open',
  'rai_review_work',
  'rai_review_record',
  'rai_review_source',
  'rai_review_propose',
  'rai_review_panel_read',
  'rai_review_decide',
  'rai_review_download',
  'rai_review_import_file',
  'rai_review_import_files',
  'rai_review_import_repository',
  'rai_review_import_github_files',
  'rai_review_import_source',
]);

export function usageToolName(name: string): string {
  return usageTools.has(name) ? name : 'rai_unknown_tool';
}

/** Developer usage event. Metadata only: no manuscript text, names, raw IDs or tokens. */
export const usageEventSchema = z.strictObject({
  schema: z.literal('rai-usage@1'),
  at: z.iso.datetime(),
  tool: z.string().regex(/^rai_[a-z_]{1,60}$/u),
  outcome: z.enum(['success', 'failure']),
  durationMs: z.number().nonnegative().max(3_600_000),
  errorCode: z
    .string()
    .regex(/^[A-Z][A-Z0-9_]{0,63}$/u)
    .optional(),
  user: pseudonym.optional(),
  review: pseudonym.optional(),
  format: z.enum(['pdf', 'latex']).optional(),
  state: z
    .enum([
      'preparing',
      'reviewing',
      'ready',
      'partial',
      'needs-input',
      'stale',
      'failed',
    ])
    .optional(),
  progress: z
    .strictObject({
      assessed: count,
      total: count,
      prepared: count.optional(),
    })
    .optional(),
  counts: z
    .strictObject({
      accepted: count,
      rejected: count,
      unresolved: count,
      pending: count,
    })
    .optional(),
  findings: count.optional(),
  batchUnits: count.optional(),
  decision: z.enum(['accept', 'reject', 'unresolved', 'undo']).optional(),
  exportKind: z
    .enum(['review-report', 'accepted-source-zip', 'corrected-project-zip'])
    .optional(),
});
export type UsageEvent = z.infer<typeof usageEventSchema>;

/** Structural view of a review panel, so this module stays independent of review contracts. */
export interface UsagePanelView {
  ref: { handle: string };
  state: string;
  manuscript: { format: string };
  progress: { assessed: number; total: number; prepared?: number | undefined };
  counts: UsageEvent['counts'];
  findings: readonly unknown[];
}

export interface UsageObservation {
  tool: string;
  startedAt: number;
  durationMs: number;
  subject?: string | undefined;
  errorCode?: string | undefined;
  panel?: UsagePanelView | undefined;
  /** Raw review identifier when no panel is available; stored only as a pseudonym. */
  reviewRef?: string | undefined;
  batchUnits?: number | undefined;
  decision?: unknown;
  exportKind?: unknown;
}

export interface UsageMetrics {
  /** Fire-and-forget. Must never throw into, delay or change the observed operation. */
  observe(observation: UsageObservation): void;
}

export interface UsageSink {
  write(event: UsageEvent): Promise<void>;
}

/** Separate the pseudonym key from encryption material with HKDF (RFC 5869). */
export function deriveUsagePseudonymKey(secret: Uint8Array): Buffer {
  return Buffer.from(
    hkdfSync('sha256', secret, 'rai-usage-metrics', 'pseudonym@1', 32),
  );
}

export function usagePseudonym(
  key: Uint8Array,
  kind: 'user' | 'review',
  value: string,
): string {
  return createHmac('sha256', key)
    .update(kind + '\0' + value)
    .digest('hex')
    .slice(0, 24);
}

/** Build a validated event, dropping any field that does not meet the allowlist. */
export function toUsageEvent(
  observation: UsageObservation,
  key: Uint8Array,
): UsageEvent | undefined {
  const { panel } = observation;
  const candidate = {
    schema: 'rai-usage@1',
    at: new Date(observation.startedAt).toISOString(),
    tool: usageToolName(observation.tool),
    outcome: observation.errorCode ? 'failure' : 'success',
    durationMs: Math.max(0, Math.round(observation.durationMs)),
    ...(observation.errorCode ? { errorCode: observation.errorCode } : {}),
    ...(observation.subject
      ? { user: usagePseudonym(key, 'user', observation.subject) }
      : {}),
    ...(panel
      ? {
          review: usagePseudonym(key, 'review', panel.ref.handle),
          format: panel.manuscript.format,
          state: panel.state,
          progress: {
            assessed: panel.progress.assessed,
            total: panel.progress.total,
            ...(panel.progress.prepared === undefined
              ? {}
              : { prepared: panel.progress.prepared }),
          },
          counts: panel.counts,
          findings: panel.findings.length,
        }
      : observation.reviewRef
        ? { review: usagePseudonym(key, 'review', observation.reviewRef) }
        : {}),
    ...(observation.batchUnits === undefined
      ? {}
      : { batchUnits: observation.batchUnits }),
    ...(observation.decision === undefined
      ? {}
      : { decision: observation.decision }),
    ...(observation.exportKind === undefined
      ? {}
      : { exportKind: observation.exportKind }),
  };
  const parsed = usageEventSchema.safeParse(candidate);
  if (parsed.success) return parsed.data;
  // Keep the timing/outcome record when an optional detail is out of contract.
  const minimal = usageEventSchema.safeParse({
    schema: candidate.schema,
    at: candidate.at,
    tool: candidate.tool,
    outcome: candidate.outcome,
    durationMs: candidate.durationMs,
    ...(observation.subject
      ? { user: usagePseudonym(key, 'user', observation.subject) }
      : {}),
  });
  return minimal.success ? minimal.data : undefined;
}

export function createUsageMetrics(options: {
  key: Uint8Array;
  sink: UsageSink;
}): UsageMetrics {
  return {
    observe(observation) {
      try {
        const event = toUsageEvent(observation, options.key);
        if (event) void options.sink.write(event).catch(() => undefined);
      } catch {
        /* Telemetry must not change the result of a tool call. */
      }
    },
  };
}

/** Append-only JSONL writer. Writes are serialized so lines never interleave. */
export function createJsonlUsageSink(path: string): UsageSink {
  let queue: Promise<void> = mkdir(dirname(path), { recursive: true }).then(
    () => undefined,
    () => undefined,
  );
  return {
    write(event) {
      const line = JSON.stringify(event) + '\n';
      queue = queue.then(
        () => appendFile(path, line, { encoding: 'utf8', mode: 0o600 }),
        () => appendFile(path, line, { encoding: 'utf8', mode: 0o600 }),
      );
      return queue;
    },
  };
}

export function parseUsageJsonl(text: string): {
  events: UsageEvent[];
  rejected: number;
} {
  const events: UsageEvent[] = [];
  let rejected = 0;
  for (const line of text.replace(/^﻿/u, '').split(/\r?\n/u)) {
    if (!line.trim()) continue;
    try {
      const parsed = usageEventSchema.safeParse(JSON.parse(line));
      if (parsed.success) events.push(parsed.data);
      else rejected++;
    } catch {
      rejected++;
    }
  }
  return { events, rejected };
}
