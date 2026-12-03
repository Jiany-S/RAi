import type { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js';
import { z } from 'zod';
import type { Actor } from '../domain/context.js';
import { actorSchema } from '../domain/context.js';
import { McpAuthorizationError } from '../mcp/authorization-error.js';
import {
  registerReviewUiResource,
  reviewUiResourceUri,
} from './ui-resource.js';

export function registerChatReviewTools(
  server: McpServer,
  options: {
    authorize(scope: 'rai:read' | 'rai:write'): Promise<Actor>;
    origin?: string;
    html?: string;
  },
): void {
  registerReviewUiResource(server, options);
  const outputSchema = z.strictObject({
    status: z.literal('ok'),
    view: z.literal('intake'),
    message: z.string(),
  });
  server.registerTool(
    'rai_review_panel',
    {
      title: 'Open RAi citation review',
      description:
        'Open the RAi citation-review panel inside ChatGPT. This read-only intake view runs no review and creates no researcher approval.',
      inputSchema: z.strictObject({}),
      outputSchema,
      annotations: {
        readOnlyHint: true,
        destructiveHint: false,
        openWorldHint: false,
        idempotentHint: true,
      },
      _meta: {
        securitySchemes: [{ type: 'oauth2', scopes: ['rai:read'] }],
        ui: { resourceUri: reviewUiResourceUri, visibility: ['model', 'app'] },
        'openai/toolInvocation/invoking': 'Opening citation review',
        'openai/toolInvocation/invoked': 'Citation review panel ready',
      },
    },
    async () => {
      try {
        const actor = actorSchema.parse(await options.authorize('rai:read'));
        if ((await options.authorize('rai:read')).subject !== actor.subject)
          throw new Error('REVIEW_NOT_FOUND');
        const structuredContent = outputSchema.parse({
          status: 'ok',
          view: 'intake',
          message:
            'Attach a manuscript PDF or LaTeX project ZIP, or provide a public GitHub repository. No manuscript review has been run.',
        });
        return {
          structuredContent,
          content: [{ type: 'text' as const, text: structuredContent.message }],
          _meta: {
            hostProbe: {
              schemaVersion: 'rai-chatgpt-host@1',
              mode: 'intake',
              ...(options.origin
                ? { downloadUrl: options.origin + '/chatgpt/download-check' }
                : {}),
            },
          },
        };
      } catch (error) {
        return {
          isError: true,
          content: [
            { type: 'text' as const, text: 'RAi sign-in is required.' },
          ],
          ...(error instanceof McpAuthorizationError
            ? { _meta: { 'mcp/www_authenticate': [error.challenge] } }
            : {}),
        };
      }
    },
  );
}
