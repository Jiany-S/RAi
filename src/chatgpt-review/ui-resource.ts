import { readFile } from 'node:fs/promises';
import type { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js';
import {
  ListResourcesRequestSchema,
  ReadResourceRequestSchema,
} from '@modelcontextprotocol/sdk/types.js';

export const reviewUiResourceUri = 'ui://rai/citation-review-v1.html';
export const reviewUiMimeType = 'text/html;profile=mcp-app';

/** Only this static, document-free resource is anonymous discovery. */
export function isPublicReviewResourceRequest(value: unknown): boolean {
  if (ListResourcesRequestSchema.safeParse(value).success) return true;
  const request = ReadResourceRequestSchema.safeParse(value);
  return request.success && request.data.params.uri === reviewUiResourceUri;
}

export async function loadReviewUiHtml(): Promise<string> {
  // Compiled runtime assets live beside this module. tsx development uses the
  // same built asset; pnpm dev/build:chatgpt-ui prepares it without server data.
  const candidates = [
    new URL('./review-app.html', import.meta.url),
    new URL('../../dist/chatgpt-review/review-app.html', import.meta.url),
  ];
  for (const path of candidates) {
    try {
      return await readFile(path, 'utf8');
    } catch {
      // A missing build must never substitute a fake review or remote script.
    }
  }
  throw new Error('REVIEW_UI_ASSET_UNAVAILABLE');
}

export function registerReviewUiResource(
  server: McpServer,
  options: { origin?: string; html?: string } = {},
): void {
  server.registerResource(
    'rai-citation-review',
    reviewUiResourceUri,
    { title: 'RAi citation review', mimeType: reviewUiMimeType },
    async () => ({
      contents: [
        {
          uri: reviewUiResourceUri,
          mimeType: reviewUiMimeType,
          text: options.html ?? (await loadReviewUiHtml()),
          _meta: {
            ui: {
              prefersBorder: true,
              csp: { connectDomains: [], resourceDomains: [] },
            },
            'openai/widgetDescription':
              'Citation-review intake, exact evidence, proposed changes and researcher decisions.',
            'openai/ui': { availableDisplayModes: ['inline', 'fullscreen'] },
            ...(options.origin
              ? { 'openai/widgetCSP': { redirect_domains: [options.origin] } }
              : {}),
          },
        },
      ],
    }),
  );
}
