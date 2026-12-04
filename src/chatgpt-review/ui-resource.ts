import { readFile } from 'node:fs/promises';
import type { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js';
import {
  ListResourcesRequestSchema,
  ReadResourceRequestSchema,
} from '@modelcontextprotocol/sdk/types.js';

export const reviewUiResourceUri = 'ui://rai/citation-review-v4.html';
/** Saved cards keep static compatible resources; new renders use the new cache key. */
export const priorReviewUiResourceUri = 'ui://rai/citation-review-v3.html';
export const previousReviewUiResourceUri = 'ui://rai/citation-review-v2.html';
export const legacyReviewUiResourceUri = 'ui://rai/citation-review-v1.html';
const publicUiResources = [
  reviewUiResourceUri,
  priorReviewUiResourceUri,
  previousReviewUiResourceUri,
  legacyReviewUiResourceUri,
];
export const reviewUiMimeType = 'text/html;profile=mcp-app';

/** Only this static, document-free resource is anonymous discovery. */
export function isPublicReviewResourceRequest(value: unknown): boolean {
  if (ListResourcesRequestSchema.safeParse(value).success) return true;
  const request = ReadResourceRequestSchema.safeParse(value);
  return request.success && publicUiResources.includes(request.data.params.uri);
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
  for (const uri of publicUiResources)
    server.registerResource(
      uri === reviewUiResourceUri
        ? 'rai-citation-review'
        : uri === priorReviewUiResourceUri
          ? 'rai-citation-review-v3'
          : uri === previousReviewUiResourceUri
            ? 'rai-citation-review-v2'
            : 'rai-citation-review-v1',
      uri,
      { title: 'RAi citation review', mimeType: reviewUiMimeType },
      async () => ({
        contents: [
          {
            uri,
            mimeType: reviewUiMimeType,
            text: options.html ?? (await loadReviewUiHtml()),
            _meta: {
              ui: {
                prefersBorder: true,
                ...(options.origin ? { domain: options.origin } : {}),
                csp: { connectDomains: [], resourceDomains: [] },
              },
              'openai/widgetDescription':
                'Citation-review intake, exact evidence, proposed changes and researcher decisions.',
              'openai/ui': { availableDisplayModes: ['inline', 'fullscreen'] },
              ...(options.origin
                ? {
                    'openai/widgetDomain': options.origin,
                    'openai/widgetCSP': {
                      connect_domains: [],
                      resource_domains: [],
                      redirect_domains: [options.origin],
                    },
                  }
                : {}),
            },
          },
        ],
      }),
    );
}
