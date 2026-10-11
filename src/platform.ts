import { createHash } from 'node:crypto';
import { ApplicationError } from './domain/errors.js';
import type { RequestContext } from './domain/context.js';
import { requireActor } from './domain/context.js';
import type { ProjectService } from './domain/project-profile/service.js';
import { validated } from './domain/project-profile/service.js';
import type { MetricsRecorder } from './observability/metrics.js';
import { runOperation } from './observability/operation.js';
import { workflowInputs, workflowOutputs } from './workflows/contracts.js';
import type {
  WorkflowBindings,
  WorkflowName,
  WorkflowInput,
  WorkflowOutput,
} from './workflows/contracts.js';

export function createPlatform(
  projects: ProjectService,
  options: {
    metrics: MetricsRecorder;
    timeoutMs: number;
    workflows?: WorkflowBindings;
  },
) {
  function execute<T>(
    context: RequestContext,
    name: string,
    work: (context: RequestContext) => Promise<T>,
  ) {
    requireActor(context);
    return runOperation(
      context,
      name,
      options.timeoutMs,
      options.metrics,
      work,
    );
  }
  return {
    create: (context: RequestContext, input: unknown) =>
      execute(context, 'project_create', (ctx) => projects.create(ctx, input)),
    get: (context: RequestContext, input: unknown) =>
      execute(context, 'project_get', (ctx) => projects.get(ctx, input)),
    list: (context: RequestContext, input: unknown) =>
      execute(context, 'project_list', (ctx) => projects.list(ctx, input)),
    update: (context: RequestContext, id: unknown, input: unknown) =>
      execute(context, 'project_update', (ctx) =>
        projects.update(ctx, id, input),
      ),
    run<K extends WorkflowName>(
      context: RequestContext,
      name: K,
      raw: unknown,
    ): Promise<WorkflowOutput<K>> {
      return execute(context, name, async (ctx) => {
        const input = validated<WorkflowInput<WorkflowName>>(
          workflowInputs[name],
          raw,
        ) as WorkflowInput<K>;
        const project = await projects.get(ctx, { projectId: input.projectId });
        if (
          'expectedProjectVersion' in input &&
          input.expectedProjectVersion !== project.version
        )
          throw new ApplicationError('STALE_PROJECT');
        const binding = options.workflows?.[name];
        if (!binding) throw new ApplicationError('WORKFLOW_UNAVAILABLE');
        ctx.signal.throwIfAborted();
        const providerStarted = performance.now();
        const rawOutput = await binding(ctx, project, input);
        ctx.signal.throwIfAborted();
        const parsed = workflowOutputs[name].safeParse(rawOutput);
        if (!parsed.success) throw new ApplicationError('OUTPUT_INVALID');
        const output = parsed.data;
        if (
          output.projectId !== project.id ||
          output.projectVersion !== project.version
        )
          throw new ApplicationError('OUTPUT_INVALID');
        if ('mode' in input && 'mode' in output && input.mode !== output.mode)
          throw new ApplicationError('OUTPUT_INVALID');
        if (
          name === 'radar' &&
          'mode' in output &&
          output.usage.provider !==
            (output.mode === 'live' ? 'openalex' : 'offline_fixture')
        )
          throw new ApplicationError('OUTPUT_INVALID');
        if (
          name === 'draftReply' &&
          'mode' in output &&
          output.usage.provider !==
            (output.mode === 'pretrained' ? 'pretrained' : 'offline_template')
        )
          throw new ApplicationError('OUTPUT_INVALID');
        if (name === 'draftReply') {
          const draft = workflowOutputs.draftReply.parse(output);
          const request = workflowInputs.draftReply.parse(input);
          if (
            draft.emailId !== request.emailId ||
            draft.contentHash !==
              createHash('sha256').update(draft.content.text).digest('hex')
          )
            throw new ApplicationError('OUTPUT_INVALID');
        }
        if (name === 'reviewDraft') {
          const review = workflowOutputs.reviewDraft.parse(output);
          const request = workflowInputs.reviewDraft.parse(input);
          if (
            review.draftId !== request.draftId ||
            review.contentHash !== request.contentHash ||
            review.decisionId !== request.decisionId ||
            review.status !==
              (request.decision === 'approve' ? 'approved' : 'rejected')
          )
            throw new ApplicationError('OUTPUT_INVALID');
        }
        const current = await projects.get(ctx, { projectId: project.id });
        if (current.version !== project.version)
          throw new ApplicationError('STALE_PROJECT');
        // Validated usage only; never infer absent token counts or cost.
        const usage = output.usage;
        try {
          options.metrics.record({
            runId: ctx.runId,
            correlationId: ctx.correlationId,
            kind: 'tool',
            operation: name,
            durationMs: performance.now() - providerStarted,
            outcome: 'success',
            provider: usage.provider,
            retries: usage.retries,
            ...(usage.model !== undefined
              ? {
                  modelHash: createHash('sha256')
                    .update(usage.model)
                    .digest('hex'),
                }
              : {}),
            ...(usage.inputTokens !== undefined
              ? { inputTokens: usage.inputTokens }
              : {}),
            ...(usage.outputTokens !== undefined
              ? { outputTokens: usage.outputTokens }
              : {}),
            ...(usage.costUsd !== undefined ? { costUsd: usage.costUsd } : {}),
            sourceHashes: createSourceHashes(output),
          });
        } catch {
          /* best effort */
        }
        return output as WorkflowOutput<K>;
      });
    },
  };
}
export type Platform = ReturnType<typeof createPlatform>;

function createSourceHashes(output: WorkflowOutput<WorkflowName>): string[] {
  const sources =
    'recommendations' in output
      ? output.recommendations.flatMap((r) => r.evidence)
      : 'email' in output
        ? [output.email.source]
        : [];
  return sources.map((source) =>
    createHash('sha256').update(JSON.stringify(source)).digest('hex'),
  );
}
