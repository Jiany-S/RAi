import { PublicWebSourceError } from './public-web-source.js';
import { createHash } from 'node:crypto';
import type { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js';
import { z } from 'zod';
import { actorSchema } from '../domain/context.js';
import type { Actor } from '../domain/context.js';
import { McpAuthorizationError } from '../mcp/authorization-error.js';
import type {
  UsageMetrics,
  UsageObservation,
} from '../observability/usage-metrics.js';
import type { CitationProjectService } from '../citation-projects/service.js';
import { CitationProjectError } from '../citation-projects/contracts.js';
import type { ImportReceipt } from '../citation-projects/contracts.js';
import {
  FileFetchError,
  fileFetchDiagnostic,
  createSelectedFileFetcher,
} from '../citation-projects/file-fetch.js';
import type { SelectedFileFetcher } from '../citation-projects/file-fetch.js';
import {
  selectedFileSchema as nativeFile,
  nativeFileContract,
} from '../citation-projects/native-file.js';
import { paperUploadInput } from '../citation-projects/supporting-papers.js';
import type { SupportingPaperService } from '../citation-projects/supporting-papers.js';
import type { ChatReviewService } from './service.js';
import { UiCapabilityError } from './capabilities.js';
import type { UiCapabilities } from './capabilities.js';
import { ReviewDownloadError } from './downloads.js';
import { PmlrSourceError } from './pmlr-source.js';
import type { ReviewDownloads, ReviewDownload } from './downloads.js';
import type { GitHubIntake } from './github-intake.js';
import { GitHubImportError, githubInputSchema } from './github.js';
import { GitHubFilesError, githubFilesInputSchema } from './github-files.js';
import type { createGitHubFilesFetcher } from './github-files.js';
import {
  prepareManuscriptFiles,
  ManuscriptFilesError,
  manuscriptFilesLimits,
} from './manuscript-files.js';
import {
  registerReviewUiResource,
  reviewUiResourceUri,
} from './ui-resource.js';
import { reviewPanelSchema } from './contracts.js';
import type { ReviewPanel } from './contracts.js';
import { chatListInput } from './review-list-contracts.js';
import {
  ChatReviewError,
  chatOpenInput,
  chatRefInput,
  chatWorkInput,
  chatAssessmentSizeRecovery,
  chatRecordInput,
  chatSourceInput,
  chatProposeInput,
  chatDecisionInput,
  chatExportInput,
  chatReviewTraversal,
} from './workflow-contracts.js';

export interface ChatReviewMcpOptions {
  authorize(scope: 'rai:read' | 'rai:write'): Promise<Actor>;
  origin?: string;
  html?: string;
  signal?: AbortSignal;
  reviews?: ChatReviewService;
  capabilities?: UiCapabilities;
  downloads?: ReviewDownloads;
  projects?: Pick<CitationProjectService, 'importFile'>;
  fileFetcher?: SelectedFileFetcher;
  onImport?: (actor: Actor, receipt: ImportReceipt) => void | Promise<void>;
  github?: GitHubIntake;
  githubFiles?: ReturnType<typeof createGitHubFilesFetcher>;
  papers?: Pick<SupportingPaperService, 'context' | 'add'>;
  /** Opt-in developer usage metrics. Observes metadata only; never changes a result. */
  usage?: UsageMetrics;
}
const nativeImportInput = z.strictObject({
  file: nativeFile,
  title: z.string().trim().min(1).max(200).optional(),
});
const nativeFilesImportInput = z.strictObject({
  files: z.array(nativeFile).min(1).max(manuscriptFilesLimits.files),
  title: z.string().trim().min(1).max(200).optional(),
});
const sourceImportInput = z
  .strictObject({
    projectId: z.uuid(),
    file: nativeFile,
    bibliographyKey: paperUploadInput.shape.bibliographyKey,
    metadata: paperUploadInput.shape.metadata,
  })
  .refine((v) => !!v.bibliographyKey !== !!v.metadata);
const uiToken = z.string().max(2048).optional();
const uiReadInput = chatRefInput.extend({ uiCapability: uiToken });
const uiDecisionInput = chatDecisionInput.extend({ uiCapability: uiToken });
const uiExportInput = chatExportInput.extend({ uiCapability: uiToken });
const toolOutput = z.strictObject({
  status: z.literal('ok'),
  result: z.record(z.string(), z.unknown()),
});
const renderOutput = z.strictObject({
  status: z.literal('ok'),
  view: z.enum(['intake', 'review']),
  message: z.string(),
  review: z.record(z.string(), z.unknown()).optional(),
});
class HostReviewError extends Error {
  constructor(readonly code: 'UI_CAPABILITY_REQUIRED' | 'REVIEW_UNAVAILABLE') {
    super(code);
  }
}
function summary(
  panel: ReviewPanel,
  findings = false,
  issuedBatch?: { id: string; singleUnit?: boolean },
  context:
    | 'operation'
    | 'rendered'
    | 'evidence-read'
    | 'next-batch-blocked' = 'operation',
): Record<string, unknown> {
  return {
    ref: panel.ref,
    state: panel.state,
    manuscript: panel.manuscript,
    progress: panel.progress,
    counts: panel.counts,
    saved: panel.saved,
    limitations: panel.limitations,
    traversal: chatReviewTraversal(panel, issuedBatch, context),
    ...(findings
      ? {
          findings: panel.findings.map((f) => ({
            id: f.id,
            kind: f.kind,
            claim: f.manuscript.text,
            reason: f.reason,
            ...(f.evidenceStatus ? { evidenceStatus: f.evidenceStatus } : {}),
            decision: f.decision,
            proposalReady: f.proposal?.canAccept ?? false,
            ...(f.proposal?.blockedReason
              ? { blockedReason: f.proposal.blockedReason }
              : {}),
          })),
        }
      : {}),
  };
}
function errorCode(error: unknown): string {
  return error instanceof ChatReviewError ||
    error instanceof UiCapabilityError ||
    error instanceof HostReviewError ||
    error instanceof CitationProjectError ||
    error instanceof FileFetchError ||
    error instanceof GitHubImportError ||
    error instanceof GitHubFilesError ||
    error instanceof ManuscriptFilesError ||
    error instanceof PmlrSourceError ||
    error instanceof PublicWebSourceError ||
    error instanceof ReviewDownloadError
    ? error.code
    : error instanceof McpAuthorizationError
      ? 'UNAUTHORIZED'
      : 'REVIEW_UNAVAILABLE';
}
function errorResult(error: unknown) {
  const diagnostic =
    error instanceof FileFetchError
      ? { contract: nativeFileContract, ...fileFetchDiagnostic(error) }
      : undefined;
  const deniedFile =
    error instanceof FileFetchError && error.code === 'FILE_HOST_DENIED';
  const code = errorCode(error);
  return {
    isError: true as const,
    content: [
      {
        type: 'text' as const,
        text: JSON.stringify({
          status: 'error',
          code,
          ...(error instanceof PmlrSourceError && code === 'PMLR_URL_REFUSED'
            ? {
                sourceLookup: {
                  expectedInput: 'exact-canonical-pmlr-publication-url',
                  recovery:
                    'Pass the exact PMLR .html publication URL already supplied by the researcher or bibliography, alone in searchTerms. Keep unavailable evidence unresolved if no permitted original URL is available. Never invent a publication URL.',
                },
              }
            : {}),
          ...(code === 'WEB_SOURCE_URL_REFUSED'
            ? {
                sourceLookup: {
                  recovery:
                    'Use a supplied public HTTPS publication URL on a configured source host, without credentials or query parameters. If access is unavailable, leave the finding unresolved.',
                },
              }
            : {}),
          ...(deniedFile
            ? {
                message:
                  'The selected file was not imported into RAi. Keep the import pending; a chat-only review is not saved RAi work.',
              }
            : {}),
          ...(diagnostic ? { fileTransfer: diagnostic } : {}),
        }),
      },
    ],
    ...(error instanceof McpAuthorizationError || diagnostic
      ? {
          _meta: {
            ...(error instanceof McpAuthorizationError
              ? { 'mcp/www_authenticate': [error.challenge] }
              : {}),
            ...(diagnostic ? { 'rai/fileTransfer': diagnostic } : {}),
          },
        }
      : {}),
  };
}
interface ToolValue {
  result: Record<string, unknown>;
  panel?: ReviewPanel;
  download?: ReviewDownload;
}
/** Number of passages issued in a returned work packet, for usage metrics only. */
function issuedUnits(result: Record<string, unknown> | undefined) {
  const batch = result?.batch;
  if (!batch || typeof batch !== 'object') return undefined;
  const units = (batch as { units?: unknown }).units;
  return Array.isArray(units) ? units.length : undefined;
}

export function registerChatReviewTools(
  server: McpServer,
  options: ChatReviewMcpOptions,
): void {
  registerReviewUiResource(server, options);
  const reviews = () => {
    if (!options.reviews) throw new HostReviewError('REVIEW_UNAVAILABLE');
    return options.reviews;
  };
  const checkCapability = (
    actor: Actor,
    handle: string,
    token: string | undefined,
    version?: number,
  ) => {
    if (!token || !options.capabilities)
      throw new HostReviewError('UI_CAPABILITY_REQUIRED');
    return options.capabilities.verify(actor, handle, token, version);
  };
  const privatePanel = (actor: Actor, panel: ReviewPanel) => ({
    // Saved v4 cards validate a closed evidence-status enum. Keep their private
    // display payload compatible; model traversal still distinguishes budgets.
    panel: reviewPanelSchema.parse({
      ...panel,
      findings: panel.findings.map((finding) =>
        finding.evidenceStatus === 'budget-limited'
          ? { ...finding, evidenceStatus: 'unavailable' }
          : finding,
      ),
    }),
    ...(options.capabilities
      ? { uiCapability: options.capabilities.issue(actor, panel.ref) }
      : {}),
  });
  async function beforePublish(actor: Actor, signal: AbortSignal) {
    if (signal.aborted) throw new ChatReviewError('CANCELLED');
    const current = actorSchema.parse(await options.authorize('rai:write'));
    if (current.subject !== actor.subject)
      throw new ChatReviewError('REVIEW_NOT_FOUND');
    if (signal.aborted) throw new ChatReviewError('CANCELLED');
  }
  async function finalPanel(
    actor: Actor,
    panel: ReviewPanel,
    signal: AbortSignal,
  ) {
    const current = await reviews().panel(
      actor,
      { handle: panel.ref.handle },
      signal,
    );
    if (current.ref.version !== panel.ref.version)
      throw new ChatReviewError('REVIEW_VERSION_CONFLICT');
  }
  function observe(
    tool: string,
    startedAt: number,
    started: number,
    details: Omit<UsageObservation, 'tool' | 'startedAt' | 'durationMs'>,
  ) {
    if (!options.usage) return;
    try {
      options.usage.observe({
        tool,
        startedAt,
        durationMs: performance.now() - started,
        ...details,
      });
    } catch {
      /* Telemetry must not change the result of a tool call. */
    }
  }
  function register(
    name: string,
    description: string,
    scope: 'rai:read' | 'rai:write',
    inputSchema: z.ZodObject,
    action: (
      actor: Actor,
      input: Record<string, unknown>,
      signal: AbortSignal,
    ) => Promise<ToolValue>,
    meta: Record<string, unknown> = {},
    appOnly = false,
  ) {
    server.registerTool(
      name,
      {
        description,
        inputSchema,
        outputSchema: toolOutput,
        annotations: {
          readOnlyHint: scope === 'rai:read',
          destructiveHint: false,
          openWorldHint:
            name === 'rai_review_import_repository' ||
            name === 'rai_review_import_github_files' ||
            name === 'rai_review_source',
          idempotentHint:
            scope === 'rai:read' ||
            name === 'rai_review_decide' ||
            name === 'rai_review_import_file' ||
            name === 'rai_review_import_files',
        },
        _meta: {
          securitySchemes: [{ type: 'oauth2', scopes: [scope] }],
          ui: { visibility: appOnly ? ['app'] : ['model'] },
          ...(appOnly
            ? {
                'openai/visibility': 'private',
                'openai/widgetAccessible': true,
              }
            : {}),
          ...meta,
        },
      },
      async (input, extra) => {
        const startedAt = Date.now(),
          started = performance.now();
        let subject: string | undefined,
          observed: ToolValue | undefined,
          failureCode: string | undefined;
        try {
          const signal = AbortSignal.any([
            extra.signal,
            ...(options.signal ? [options.signal] : []),
          ]);
          signal.throwIfAborted();
          const actor = actorSchema.parse(await options.authorize(scope));
          subject = actor.subject;
          const value = await action(actor, input, signal);
          observed = value;
          if ((await options.authorize(scope)).subject !== actor.subject)
            throw new ChatReviewError('REVIEW_NOT_FOUND');
          signal.throwIfAborted();
          if (value.panel) await finalPanel(actor, value.panel, signal);
          const structuredContent = toolOutput.parse({
            status: 'ok',
            result: value.result,
          });
          return {
            structuredContent,
            content: [
              {
                type: 'text' as const,
                text: JSON.stringify(structuredContent),
              },
            ],
            ...(value.panel || value.download
              ? {
                  _meta: {
                    ...(value.panel ? privatePanel(actor, value.panel) : {}),
                    ...(value.download ? { download: value.download } : {}),
                  },
                }
              : {}),
          };
        } catch (error) {
          failureCode = errorCode(error);
          return errorResult(error);
        } finally {
          observe(name, startedAt, started, {
            subject,
            errorCode: failureCode,
            panel: observed?.panel,
            batchUnits: issuedUnits(observed?.result),
            ...(name === 'rai_review_decide'
              ? { decision: (input as { action?: unknown }).action }
              : {}),
            ...(name === 'rai_review_download'
              ? { exportKind: (input as { kind?: unknown }).kind }
              : {}),
          });
        }
      },
    );
  }
  server.registerTool(
    'rai_review_panel',
    {
      title: 'Open RAi citation review',
      description:
        'Display manuscript intake or a saved RAi citation review in the host app. Pass the handle from preparation or rai_review_list to resume the same review. Rendering is read-only and returns coverage and navigation metadata without assessing text or recording researcher decisions.',
      inputSchema: z.strictObject({
        handle: chatRefInput.shape.handle.optional(),
      }),
      outputSchema: renderOutput,
      annotations: {
        readOnlyHint: true,
        destructiveHint: false,
        openWorldHint: false,
        idempotentHint: true,
      },
      _meta: {
        securitySchemes: [{ type: 'oauth2', scopes: ['rai:read'] }],
        ui: { resourceUri: reviewUiResourceUri, visibility: ['model', 'app'] },
        'openai/outputTemplate': reviewUiResourceUri,
        'openai/toolInvocation/invoking': 'Opening citation review',
        'openai/toolInvocation/invoked': 'Citation review panel ready',
      },
    },
    async (input, extra) => {
      const startedAt = Date.now(),
        started = performance.now();
      let subject: string | undefined,
        observed: ReviewPanel | undefined,
        failureCode: string | undefined;
      try {
        const signal = AbortSignal.any([
          extra.signal,
          ...(options.signal ? [options.signal] : []),
        ]);
        const actor = actorSchema.parse(await options.authorize('rai:read'));
        subject = actor.subject;
        const panel = input.handle
          ? await reviews().panel(actor, { handle: input.handle }, signal)
          : undefined;
        observed = panel;
        if ((await options.authorize('rai:read')).subject !== actor.subject)
          throw new ChatReviewError('REVIEW_NOT_FOUND');
        if (panel) await finalPanel(actor, panel, signal);
        const structuredContent = renderOutput.parse({
          status: 'ok',
          view: panel ? 'review' : 'intake',
          message: panel
            ? panel.state === 'reviewing'
              ? 'Partial review checkpoint opened. Prepared text still awaits assessment; review.traversal reports current coverage and available continuation. Researcher decisions are tracked separately.'
              : 'Review exact evidence and proposed changes in the panel. Prepared coverage, unresolved questions and researcher decisions remain separate.'
            : 'Attach a manuscript PDF or LaTeX project ZIP, or provide a public GitHub repository. No manuscript review has been run.',
          ...(panel
            ? { review: summary(panel, false, undefined, 'rendered') }
            : {}),
        });
        return {
          structuredContent,
          content: [{ type: 'text' as const, text: structuredContent.message }],
          _meta: {
            ...(panel ? privatePanel(actor, panel) : {}),
            hostProbe: {
              schemaVersion: 'rai-chatgpt-host@1',
              mode: panel ? 'review' : 'intake',
              ...(options.origin
                ? { downloadUrl: options.origin + '/chatgpt/download-check' }
                : {}),
            },
          },
        };
      } catch (error) {
        failureCode = errorCode(error);
        return errorResult(error);
      } finally {
        observe('rai_review_panel', startedAt, started, {
          subject,
          errorCode: failureCode,
          panel: observed,
        });
      }
    },
  );
  if (!options.reviews) return;
  register(
    'rai_review_list',
    'List saved reviews in an owned project. Use the current title and saved dates for selection; pass the selected current handle to rai_review_panel to resume. If REVIEW_LIST_CHANGED is returned, restart the list. Stale summaries are history only.',
    'rai:read',
    chatListInput,
    async (actor, input, signal) => ({
      result: await reviews().list(actor, input, signal),
    }),
  );
  register(
    'rai_review_open',
    'Prepare citation review of a current owned manuscript PDF or source ZIP identified by its completed import receipt. Creates a durable review checkpoint and returns its handle and remaining prepared scope. Performs no semantic assessment and records no researcher decision.',
    'rai:write',
    chatOpenInput,
    async (actor, input, signal) => {
      const panel = await reviews().open(actor, input, signal);
      return { panel, result: { review: summary(panel, true) } };
    },
  );
  register(
    'rai_review_work',
    'Read the next batch of exact passages for an existing citation review, with unit IDs, citation keys, permitted sources and evidence budgets. This entry point returns at most five units by default. For a full manuscript request, start here, then use record with includeNextBatch:true to receive adaptive batches of at most 20 units within 24,000 passage bytes. Assess every returned batch until remainingPrepared is zero and batch:null, then verify the recorded citation concerns. This read neither assesses passages nor records researcher decisions. ' +
      chatAssessmentSizeRecovery,
    'rai:read',
    chatWorkInput,
    async (actor, input, signal) => {
      const { handle, maxUnits = 5 } = chatWorkInput.parse(input);
      const { panel, ...work } = await reviews().work(
        actor,
        { handle },
        signal,
        maxUnits,
      );
      return {
        panel,
        result: {
          ...work,
          review: summary(
            panel,
            true,
            work.batch
              ? { id: work.batch.id, singleUnit: maxUnits === 1 }
              : undefined,
          ),
        },
      };
    },
  );
  register(
    'rai_review_record',
    'Save an explicit assessment for every unit in an issued manuscript batch, with exact contiguous claim text for any findings. Each unit requires its own assessment even when its findings list is empty. Set includeNextBatch:true to receive the next bounded batch in this response and keep assessing without a separate work call. Continue the requested manuscript scope until remainingPrepared:0 and batch:null. Writes the durable review checkpoint and returns finding IDs and coverage. Does not assess the returned batch, accept proposals or edit the manuscript. ' +
      chatAssessmentSizeRecovery,
    'rai:write',
    chatRecordInput,
    async (actor, input, signal) => {
      const request = chatRecordInput.parse(input);
      const panel = await reviews().record(actor, request, signal);
      if (!request.includeNextBatch)
        return { panel, result: { review: summary(panel, true) } };
      try {
        const { panel: current, ...work } = await reviews().work(
          actor,
          { handle: request.handle },
          signal,
        );
        return {
          panel: current,
          result: {
            ...work,
            review: summary(current, true, work.batch ?? undefined),
          },
        };
      } catch (error) {
        if (
          !(error instanceof ChatReviewError) ||
          error.code !== 'REVIEW_LIMIT'
        )
          throw error;
        return {
          panel,
          result: {
            review: summary(panel, true, undefined, 'next-batch-blocked'),
            remainingPrepared:
              panel.progress.prepared === undefined
                ? null
                : panel.progress.prepared - panel.progress.assessed,
            nextBatchError: {
              code: 'REVIEW_LIMIT',
              retryable: false,
              message:
                'The assessment was saved, but the next prepared passage exceeds the packet byte limit. Remaining text was not assessed.',
            },
          },
        };
      }
    },
  );
  register(
    'rai_review_source',
    'Read exact permitted supporting text by sourceId/start, or search scholarly evidence using searchTerms. Prefer a supplied exact DOI or versioned arXiv ID alone in searchTerms (doi:10.1234/example or arXiv:1706.03762v7); these use existing index ID lookups and return matching abstracts only. For full text when an exact revision uses a numeric arXiv identifier, pass the versioned HTTPS PDF URL alone, for example https://arxiv.org/pdf/1706.03762v7. Read relevant relatedSources pages. A fallback abstract remains abstract-only. When the researcher or bibliography supplies an exact canonical PMLR .html publication URL, pass that URL alone in searchTerms before title search; this retrieves original PDF page receipts for both PDF and LaTeX manuscripts. Use relatedSources page IDs to inspect the relevant physical page. For an explicitly supplied public documentation or publisher page, pass its exact HTTPS URL alone in searchTerms. Supported hosts return bounded visible text and source receipts; the source can be read further using sourceId and nextStart. Preserve typed refusals and unavailable scope; outside web reading cannot substitute for RAi passage receipts. No match is not evidence of absence. RAi runs no model.',
    'rai:write',
    chatSourceInput,
    async (actor, input, signal) => {
      const { panel, ...sources } = await reviews().source(
        actor,
        input,
        signal,
      );
      return {
        panel,
        result: {
          ...sources,
          review: summary(panel, true, undefined, 'evidence-read'),
        },
      };
    },
  );
  register(
    'rai_review_propose',
    'Save an evidence-backed proposal for one recorded citation question using server-issued passages and exact quotes. Records claim-specific support, grounds, a concise question and its stop reason, and validates proposed wording when supplied. The stop reason applies to this question; remaining manuscript coverage is reported separately. Creates no researcher decision.',
    'rai:write',
    chatProposeInput,
    async (actor, input, signal) => {
      const panel = await reviews().propose(actor, input, signal);
      return { panel, result: { review: summary(panel, true) } };
    },
  );
  register(
    'rai_review_panel_read',
    'Read current owned panel state from the app. A previously issued handle-bound UI capability permits refresh and renewal, not a changed-version decision.',
    'rai:read',
    uiReadInput,
    async (actor, input, signal) => {
      const p = uiReadInput.parse(input);
      checkCapability(actor, p.handle, p.uiCapability);
      const panel = await reviews().panel(actor, { handle: p.handle }, signal);
      return {
        panel,
        result: { review: summary(panel, false, undefined, 'rendered') },
      };
    },
    {},
    true,
  );
  register(
    'rai_review_decide',
    'Save the researcher action from the authenticated UI against its exact displayed version. Requires app-only invocation plus private capability. Model proposals cannot approve changes.',
    'rai:write',
    uiDecisionInput,
    async (actor, input, signal) => {
      const { uiCapability, ...decision } = uiDecisionInput.parse(input);
      checkCapability(
        actor,
        decision.handle,
        uiCapability,
        decision.expectedVersion,
      );
      const panel = await reviews().decide(actor, decision, signal);
      return { panel, result: { review: summary(panel) } };
    },
    {},
    true,
  );
  register(
    'rai_review_download',
    'Prepare a current saved review download. PDF mode exports a page-anchored report; source exports contain accepted changes only. App chooses host-mediated or direct attachment delivery without a dashboard.',
    'rai:read',
    uiExportInput,
    async (actor, input, signal) => {
      const { uiCapability, ...request } = uiExportInput.parse(input),
        claims = checkCapability(actor, request.handle, uiCapability);
      const panel = await reviews().panel(
        actor,
        { handle: request.handle },
        signal,
      );
      if (claims.version !== panel.ref.version)
        throw new ChatReviewError('REVIEW_VERSION_CONFLICT');
      if (!options.downloads)
        throw new ReviewDownloadError('REVIEW_DOWNLOAD_UNAVAILABLE');
      const value = await reviews().export(actor, request, signal);
      const download = options.downloads.issue(
        value,
        async (downloadSignal) => {
          if ((await options.authorize('rai:read')).subject !== actor.subject)
            throw new ChatReviewError('REVIEW_NOT_FOUND');
          await finalPanel(actor, panel, downloadSignal);
        },
      );
      return {
        panel,
        download,
        result: {
          review: summary(panel),
          download: {
            filename: download.filename,
            mimeType: download.mimeType,
            byteLength: download.byteLength,
            sha256: download.sha256,
            expiresAt: download.expiresAt,
          },
        },
      };
    },
    {},
    true,
  );
  if (options.projects)
    register(
      'rai_review_import_file',
      'Import the manuscript PDF or LaTeX ZIP selected in ChatGPT through the host file-parameter adapter. Do not manually construct a provided-file object or put an opaque ID into download_url. If the host cannot materialize the attachment, show the review panel upload/file picker for recovery. For plain .tex or selected dependencies use rai_review_import_files. Creates a project automatically and reuses retries. Wait for ready/partial import status, open the returned owned snapshot, then review. A failed transfer is not saved RAi work.',
      'rai:write',
      nativeImportInput,
      async (actor, input, signal) => {
        const p = nativeImportInput.parse(input);
        const fetchFile =
          options.fileFetcher ??
          createSelectedFileFetcher({ allowedHosts: [] });
        const bytes = await fetchFile(p.file.download_url, signal);
        const idempotencyKey =
          'chat-' +
          createHash('sha256')
            .update(
              JSON.stringify([
                actor.subject,
                p.file.file_id,
                createHash('sha256').update(bytes).digest('hex'),
                p.title ?? null,
              ]),
            )
            .digest('hex');
        await beforePublish(actor, signal);
        const result = await options.projects!.importFile(
          actor,
          {
            idempotencyKey,
            newProject: true,
            ...(p.file.file_name ? { filename: p.file.file_name } : {}),
            ...(p.file.mime_type ? { mediaType: p.file.mime_type } : {}),
            ...(p.title ? { title: p.title } : {}),
          },
          bytes,
          signal,
        );
        if (
          result.status !== 'needs_target' &&
          ['received', 'processing'].includes(result.receipt.state)
        ) {
          try {
            void Promise.resolve(
              options.onImport?.(actor, structuredClone(result.receipt)),
            ).catch(() => undefined);
          } catch {
            /* receipt is committed */
          }
        }
        return { result: result as unknown as Record<string, unknown> };
      },
      { 'openai/fileParams': ['file'], ui: { visibility: ['model', 'app'] } },
    );
  if (options.projects)
    register(
      'rai_review_import_files',
      'Import one selected PDF/LaTeX ZIP, a plain .tex manuscript, or selected original .tex/.bib dependencies and assets. Do not mix separate manuscript PDFs or add supporting papers here; supporting evidence uses rai_review_import_source. Original PDF/ZIP bytes stay unchanged. Selected source may link a uniquely matching uploaded basename or ChatGPT numeric duplicate name to one safe literal manuscript path without changing file contents. Explain returned preparation.sourceBindings using the original upload names, linked paths and unchanged byte hashes; do not ask the researcher to manually rename an already linked file. Ambiguity, dynamic paths or missing dependencies remain explicit needs-input/partial issues; request the original project ZIP or missing original files. One bounded handoff: 32 files, 24 KiB metadata, 10 MiB bytes, 30 seconds. Creates an owned project automatically. Preparation ready is not extraction/review completion. Never claim a chat-only fallback was imported or saved in RAi.',
      'rai:write',
      nativeFilesImportInput,
      async (actor, input, signal) => {
        const p = nativeFilesImportInput.parse(input);
        if (Buffer.byteLength(JSON.stringify(p)) > 24 * 1024)
          throw new ManuscriptFilesError('MANUSCRIPT_FILES_TOO_LARGE');
        if (p.files.length > 1 && p.files.some((file) => !file.file_name))
          return {
            result: {
              status: 'needs_input',
              code: 'MANUSCRIPT_FILENAME_REQUIRED',
              message:
                'Supply files with their original relative filenames, or attach the original project ZIP. No files were imported.',
            },
          };
        const bounded = AbortSignal.any([signal, AbortSignal.timeout(30000)]);
        const fetchFile =
          options.fileFetcher ??
          createSelectedFileFetcher({ allowedHosts: [] });
        const files: { filename: string; bytes: Uint8Array }[] = [];
        const sourceSelection = p.files.some((file) =>
          /\.tex$/iu.test(file.file_name ?? ''),
        );
        let total = 0;
        for (const file of p.files) {
          const bytes = await fetchFile(file.download_url, bounded, {
            maxBytes: manuscriptFilesLimits.bytes - total,
            ...(sourceSelection && !/\.(pdf|zip)$/iu.test(file.file_name ?? '')
              ? { allowEmpty: true }
              : {}),
          });
          total += bytes.byteLength;
          if (total > manuscriptFilesLimits.bytes)
            throw new ManuscriptFilesError('MANUSCRIPT_FILES_TOO_LARGE');
          const filename =
            file.file_name ??
            (Buffer.from(bytes.subarray(0, 1024)).indexOf('%PDF-') >= 0
              ? 'manuscript.pdf'
              : bytes[0] === 0x50 && bytes[1] === 0x4b
                ? 'manuscript.zip'
                : undefined);
          if (!filename)
            return {
              result: {
                status: 'needs_input',
                code: 'MANUSCRIPT_FILENAME_REQUIRED',
                message:
                  'Supply the original source filename or original project ZIP. No files were imported.',
              },
            };
          files.push({ filename, bytes });
        }
        const prepared = await prepareManuscriptFiles({ files }, bounded);
        const idempotencyKey =
          'chat-' +
          createHash('sha256')
            .update(
              JSON.stringify([
                actor.subject,
                p.files.map((file) => file.file_id).sort(),
                createHash('sha256').update(prepared.bytes).digest('hex'),
                p.title ?? null,
              ]),
            )
            .digest('hex');
        await beforePublish(actor, bounded);
        const result = await options.projects!.importFile(
          actor,
          {
            idempotencyKey,
            newProject: true,
            filename: prepared.filename,
            mediaType: prepared.mediaType,
            ...(p.title ? { title: p.title } : {}),
          },
          prepared.bytes,
          bounded,
        );
        if (
          result.status !== 'needs_target' &&
          ['received', 'processing'].includes(result.receipt.state)
        ) {
          try {
            void Promise.resolve(
              options.onImport?.(actor, structuredClone(result.receipt)),
            ).catch(() => undefined);
          } catch {
            /* receipt is committed */
          }
        }
        const { bytes: _bytes, ...preparation } = prepared;
        void _bytes;
        return {
          result: { ...result, preparation } as unknown as Record<
            string,
            unknown
          >,
        };
      },
      { 'openai/fileParams': ['files'], ui: { visibility: ['model', 'app'] } },
    );
  if (options.github)
    register(
      'rai_review_import_repository',
      'Import a user-provided GitHub manuscript URL as an owned commit-pinned ZIP. Public repositories need no credentials. Private access requires an explicit per-user connector; never request developer credentials. Open the completed receipt and review inside ChatGPT.',
      'rai:write',
      githubInputSchema,
      async (actor, input, signal) => ({
        result: (await options.github!.importRepository(
          actor,
          input,
          signal,
          () => beforePublish(actor, signal),
        )) as unknown as Record<string, unknown>,
      }),
      { ui: { visibility: ['model', 'app'] } },
    );
  if (options.github && options.githubFiles)
    register(
      'rai_review_import_github_files',
      "Import selected manuscript files through a fresh handoff from the researcher's already connected GitHub app. First try ordinary public repository import. On private-access refusal, resolve a commit and recursively list Contents directories at that exact commit; use returned type=file path, sha (Git blob SHA1), size and download_url for manuscript dependencies/assets. Reject symlinks/submodules/nonfiles. Never ask for PAT/local credentials or echo temporary URLs. Raw URLs must bind exact owner/repo/commit/path. One bounded handoff: max32 files,24KiB manifest,10MiB bytes,30s; verify every size/blob hash. This proves selected files only, never a complete tree inventory. If connected GitHub access is unavailable, ask for a source ZIP.",
      'rai:write',
      githubFilesInputSchema,
      async (actor, input, signal) => {
        const bounded = AbortSignal.any([signal, AbortSignal.timeout(30000)]);
        const project = await options.githubFiles!(actor, input, bounded);
        const result = await options.github!.importPrepared(
          actor,
          project,
          bounded,
          () => beforePublish(actor, bounded),
        );
        return { result: result as unknown as Record<string, unknown> };
      },
    );
  if (options.papers && options.fileFetcher)
    register(
      'rai_review_import_source',
      'Add a user-selected supporting-paper PDF. Bind to bibliography identity or supplied metadata with DOI/versioned arXiv ID. Identity is supplied, not publisher-attested; never invent an identifier. Request a missing identifier or use permitted corpus evidence. Adding sources invalidates prior review; open a fresh current review.',
      'rai:write',
      sourceImportInput,
      async (actor, input, signal) => {
        const p = sourceImportInput.parse(input);
        const needsIdentity = () => ({
          result: {
            status: 'needs_input',
            code: 'SOURCE_IDENTITY_REQUIRED',
            message:
              "Supply this supporting paper's DOI or versioned arXiv identifier, or select a bibliography entry with that identifier. The manuscript itself needs no identifier. No source was added.",
          },
        });
        if (p.metadata && !p.metadata.doi && !p.metadata.arxivId)
          return needsIdentity();
        const context = await options.papers!.context(
          actor,
          p.projectId,
          signal,
        );
        const linked = p.bibliographyKey
          ? context.bibliography.find(
              (entry) => entry.key === p.bibliographyKey,
            )
          : undefined;
        if (linked && !linked.doi && !linked.arxivId) return needsIdentity();
        const bytes = await options.fileFetcher!(p.file.download_url, signal);
        await beforePublish(actor, signal);
        const receipt = await options.papers!.add(
          actor,
          p.projectId,
          {
            snapshotId: context.snapshotId,
            expectedVersion: context.expectedVersion,
            sourceGeneration: context.sourceGeneration,
            filename: p.file.file_name ?? 'supporting-paper.pdf',
            permitted: true,
            ...(p.bibliographyKey
              ? { bibliographyKey: p.bibliographyKey }
              : {}),
            ...(p.metadata ? { metadata: p.metadata } : {}),
          },
          bytes,
          signal,
          () => beforePublish(actor, signal),
        );
        return {
          result: {
            ...receipt,
            projectId: p.projectId,
            identityOrigin: 'supplied',
            instruction:
              'Supporting evidence changed. Open a fresh review of the current manuscript.',
          },
        };
      },
      { 'openai/fileParams': ['file'] },
    );
}
