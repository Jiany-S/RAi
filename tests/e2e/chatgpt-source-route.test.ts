import { Client } from '@modelcontextprotocol/sdk/client/index.js';
import { InMemoryTransport } from '@modelcontextprotocol/sdk/inMemory.js';
import { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js';
import { CallToolResultSchema } from '@modelcontextprotocol/sdk/types.js';
import { expect, it, vi } from 'vitest';
import { createChatReviewService } from '../../src/chatgpt-review/service.js';
import { createMemoryChatReviewStore } from '../../src/chatgpt-review/state.js';
import { createPublicChatEvidence } from '../../src/chatgpt-review/evidence.js';
import { registerChatReviewTools } from '../../src/chatgpt-review/mcp.js';
import { chatAccess } from '../helpers/chatgpt-review.js';
import { reviewOwner } from '../helpers/owned-review.js';
import { pdfFixture } from '../helpers/document-extract.js';

/** Real service/SDK/metadata/PDF parsing with controlled network/storage/identity, not native acceptance. */
it('keeps a refused PDF-source route actionable and retrieves exact original pages on canonical retry', async () => {
  const access = await chatAccess('pdf');
  const publicationUrl = 'https://proceedings.mlr.press/v70/synthetic17a.html';
  const pdfUrl =
    'https://proceedings.mlr.press/v70/synthetic17a/synthetic17a.pdf';
  const paper = pdfFixture([
    'Synthetic original source, physical page one.',
    'Synthetic original source, physical page two.',
  ]);
  const html = Buffer.from(
    '<head>' +
      Object.entries({
        citation_title: 'Synthetic source route study',
        citation_author: 'Researcher, Alex',
        citation_publisher: 'PMLR',
        citation_conference_title: 'Synthetic Conference',
        citation_publication_date: '2017/07/17',
        citation_abstract_html_url: publicationUrl,
        citation_pdf_url: pdfUrl,
      })
        .map(
          ([name, value]) =>
            '<meta name="' + name + '" content="' + value + '">',
        )
        .join('') +
      '</head>',
  );
  const publicationFetcher = vi.fn(async (url: string) => {
    if (url === publicationUrl) return html;
    if (url === pdfUrl) return Buffer.from(paper);
    throw Error('UNEXPECTED_SOURCE_URL');
  });
  const indexes = vi.fn<typeof fetch>(async () => {
    throw Error('INDEX_MUST_NOT_REPLACE_REQUESTED_ORIGINAL');
  });
  const reviews = createChatReviewService({
    snapshots: {
      async getCurrentReviewSnapshot() {
        return structuredClone(access);
      },
    },
    store: createMemoryChatReviewStore(),
    evidence: createPublicChatEvidence({
      fetch: indexes,
      publicationFetcher,
      maxRequests: 2,
    }),
  });
  const server = new McpServer({
    name: 'synthetic-source-route',
    version: '1',
  });
  registerChatReviewTools(server, {
    reviews,
    authorize: async () => reviewOwner,
    html: '<main>static</main>',
  });
  const client = new Client({ name: 'synthetic-source-client', version: '1' });
  const [left, right] = InMemoryTransport.createLinkedPair();
  await server.connect(right);
  await client.connect(left);
  try {
    const panel = await reviews.open(
      reviewOwner,
      { projectId: access.project.id, snapshotId: access.snapshot.id },
      new AbortController().signal,
    );
    const refused = await client.callTool({
      name: 'rai_review_source',
      arguments: {
        handle: panel.ref.handle,
        searchTerms: pdfUrl + '?private=must-not-echo',
      },
    });
    expect(refused.isError).toBe(true);
    const text = CallToolResultSchema.parse(refused).content.find(
      (block) => block.type === 'text',
    );
    if (!text || text.type !== 'text') throw Error('EXPECTED_SOURCE_ERROR');
    const error = JSON.parse(text.text);
    expect(error).toMatchObject({
      code: 'PMLR_URL_REFUSED',
      sourceLookup: { expectedInput: 'exact-canonical-pmlr-publication-url' },
    });
    expect(JSON.stringify(refused)).not.toContain('must-not-echo');
    expect(publicationFetcher).not.toHaveBeenCalled();
    expect(indexes).not.toHaveBeenCalled();
    const original = await client.callTool({
      name: 'rai_review_source',
      arguments: { handle: panel.ref.handle, searchTerms: publicationUrl },
    });
    expect(original.isError).not.toBe(true);
    expect(original.structuredContent).toMatchObject({
      result: {
        passages: [
          {
            passage: {
              locator: { kind: 'pdf', physicalPage: 1 },
              text: 'Synthetic original source, physical page one. ',
            },
            access: 'fulltext-window',
          },
          {
            passage: {
              locator: { kind: 'pdf', physicalPage: 2 },
              text: 'Synthetic original source, physical page two. ',
            },
            access: 'fulltext-window',
          },
        ],
        relatedSources: [
          { locator: { physicalPage: 1 } },
          { locator: { physicalPage: 2 } },
        ],
      },
    });
    expect(publicationFetcher.mock.calls.map(([url]) => url)).toEqual([
      publicationUrl,
      pdfUrl,
    ]);
    expect(indexes).not.toHaveBeenCalled();
  } finally {
    await client.close();
    await server.close();
  }
});
