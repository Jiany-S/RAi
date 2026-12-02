import { randomUUID } from 'node:crypto';
import type { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js';
import type { z } from 'zod';
import { ReviewTransportError } from '../../review-ui/contracts.js';
import {
  citedAssessmentInput,
  citedContextInput,
  citedInspectInput,
  citedReportInput,
  sourceAccessInput,
  SOURCE_REVIEW_VERSION,
} from '../../review-ui/source-review.js';
import type { ReviewSourceSessions } from '../../review-ui/source-review.js';

const safeCodes = new Set([
  'INVALID_INPUT',
  'SESSION_NOT_FOUND',
  'STALE_REVISION',
  'SOURCE_SCOPE_CHANGED',
  'CITED_CONTEXT_TOO_LARGE',
  'CITED_REPORT_TOO_LARGE',
  'SOURCE_SELECTION_LIMIT',
  'SOURCE_SELECTION_CONFLICT',
  'INVALID_SOURCE_SELECTION',
  'INVALID_SOURCE_DOCUMENTS',
  'SOURCE_CORPUS_LIMIT',
  'INVALID_SOURCE_QUERY',
  'SOURCE_WORK_NOT_FOUND',
  'SOURCE_NOT_FOUND',
  'INVALID_SOURCE_READ',
  'SOURCE_READ_TOO_SMALL',
  'SOURCE_REVIEW_OUTPUT_LIMIT',
  'TEXT_ANCHOR_NOT_UNIQUE',
]);
export type CitedReviewTool =
  | 'rai_review_cited_context'
  | 'rai_review_source_text'
  | 'rai_review_inspect_cited'
  | 'rai_review_record_cited_assessment'
  | 'rai_review_cited_report';

/**
 * Explicit extension, registered only by a trusted local composition.
 * The default frozen eight-tool server is unchanged. No source-registration,
 * URL-fetch, backend-model or researcher-approval capability is exposed here.
 */
export function registerCitedReviewTools(
  server: McpServer,
  sources: ReviewSourceSessions,
) {
  function register(
    name: CitedReviewTool,
    description: string,
    schema: z.ZodObject,
    action: (
      input: Record<string, unknown>,
      signal: AbortSignal,
    ) => unknown | Promise<unknown>,
  ) {
    server.registerTool(
      name,
      {
        description,
        inputSchema: schema,
        annotations: {
          readOnlyHint: name !== 'rai_review_record_cited_assessment',
          destructiveHint: false,
          idempotentHint: name !== 'rai_review_record_cited_assessment',
          openWorldHint: name === 'rai_review_inspect_cited',
        },
      },
      async (input, extra) => {
        const operationId = randomUUID();
        const started = performance.now();
        let code: string | undefined;
        try {
          const result = await action(input, extra.signal);
          const structuredContent = {
            schemaVersion: SOURCE_REVIEW_VERSION,
            status: 'ok',
            result,
          };
          const text = JSON.stringify(structuredContent);
          if (Buffer.byteLength(text, 'utf8') > 48_000)
            throw new ReviewTransportError('SOURCE_REVIEW_OUTPUT_LIMIT');
          return {
            structuredContent,
            content: [{ type: 'text' as const, text }],
            _meta: {
              'rai/sourceReviewTrace': {
                operationId,
                tool: name,
                status: 'ok',
                durationMs: Math.max(
                  0,
                  Math.round(performance.now() - started),
                ),
              },
            },
          };
        } catch (error) {
          code =
            error instanceof Error &&
            safeCodes.has(
              error instanceof ReviewTransportError
                ? error.code
                : error.message,
            )
              ? error instanceof ReviewTransportError
                ? error.code
                : error.message
              : 'SOURCE_REVIEW_FAILED';
          const structuredContent = {
            schemaVersion: SOURCE_REVIEW_VERSION,
            status: 'error',
            code,
          };
          return {
            isError: true,
            structuredContent,
            content: [
              {
                type: 'text' as const,
                text: JSON.stringify(structuredContent),
              },
            ],
            _meta: {
              'rai/sourceReviewTrace': {
                operationId,
                tool: name,
                status: 'error',
                code,
                durationMs: Math.max(
                  0,
                  Math.round(performance.now() - started),
                ),
              },
            },
          };
        }
      },
    );
  }
  register(
    'rai_review_cited_context',
    'Page existing citation occurrences and exact paragraph contexts separately from gap triage. Check cited claims even when no missing-citation finding exists. Return explicit paragraph/source limitations.',
    citedContextInput,
    (input) => sources.context(input),
  );
  register(
    'rai_review_source_text',
    'Search or page the trusted host-selected source corpus. Results carry exact text, source version, hash, offsets and kind. Source-text hits have a selectionId for cited inspection; abstract hits have null selectionId and must use metadata-only inspection without a selection. Search rank/no-hit is not support, contradiction, fabrication or paper-wide absence. Catalog access exposes no full text.',
    sourceAccessInput,
    (input) => sources.access(input),
  );
  register(
    'rai_review_inspect_cited',
    'Resolve a cited claim using its exact occurrence and an issued source selectionId. claim may be {text} if uniquely present in that paragraph; the server computes offsets without normalization. Explicit spans remain valid. Or follow a quoted local secondary-reference marker. Identity/access stay separate from support. No backend model.',
    citedInspectInput,
    (input, signal) => sources.inspect(input, signal),
  );
  register(
    'rai_review_record_cited_assessment',
    'Record a host semantic proposal with exact claim/evidence quotes plus grounds, claimScope and materiality. Quotes may use {text} when unique in the actual stored claim/inspected text; ambiguity is refused, never guessed. Excerpt absence/insufficient context must use not-enough-evidence. A problem verdict requires substantive materiality. These checks validate provenance, not semantics or researcher approval.',
    citedAssessmentInput,
    (input) => sources.record(input),
  );
  register(
    'rai_review_cited_report',
    'Page cited-pair proposals (section:pairs) or complete parser warnings (section:warnings), preserving hashes and advancing offsets. Export both sections. Returns separate occurrence/inspection/assessment coverage, source-window provenance and unresolved scope decisions; no human acceptance or complete-literature claim.',
    citedReportInput,
    (input) => sources.report(input),
  );
}
