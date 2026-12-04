import { createHash } from 'node:crypto';
import { Client } from '@modelcontextprotocol/sdk/client/index.js';
import { InMemoryTransport } from '@modelcontextprotocol/sdk/inMemory.js';
import { expect, it } from 'vitest';
import { createCitationProjectServer } from '../../src/citation-projects/mcp.js';
import type { CitationProjectService } from '../../src/citation-projects/service.js';
import { createChatReviewService } from '../../src/chatgpt-review/service.js';
import { createMemoryChatReviewStore } from '../../src/chatgpt-review/state.js';
import { createGitHubIntake } from '../../src/chatgpt-review/github-intake.js';
import {
  createGitHubFilesFetcher,
  gitBlobSha1,
} from '../../src/chatgpt-review/github-files.js';
import type { GitHubProject } from '../../src/chatgpt-review/github.js';
import { McpAuthorizationError } from '../../src/mcp/authorization-error.js';
import {
  reviewOwner,
  otherReviewOwner,
  sourceZip,
} from '../helpers/owned-review.js';

const root = Buffer.from(
  '\\documentclass{article}\r\n\\begin{document}\r\nA reviewable paragraph.\r\n\\end{document}\r\n',
);
const archive = sourceZip({ 'main.tex': root });
const sha256 = (value: Uint8Array) =>
  createHash('sha256').update(value).digest('hex');
const commit = 'a'.repeat(40),
  projectId = '20000000-0000-4000-8000-000000000001';
const project: GitHubProject = {
  bytes: archive,
  filename: 'manuscript.zip',
  title: 'Synthetic repository',
  provenance: {
    repository: 'https://github.com/example/manuscript',
    commit,
    requestedRef: commit,
    directory: '',
    archiveHash: sha256(archive),
    normalizedHash: sha256(archive),
    files: [
      { path: 'main.tex', sha256: sha256(root), byteLength: root.byteLength },
    ],
  },
};
const paths = [
  'singular',
  'plural',
  'supporting',
  'legacy',
  'public-github',
  'selected-github',
] as const;
const events = [
  'revoked',
  'changed-actor',
  'cancelled',
  'cancelled-during-reauthorization',
] as const;

/** Actual MCP/service admission paths with synthetic bytes/auth; no native-host or human claim. */
it.each(paths.flatMap((path) => events.map((event) => ({ path, event }))))(
  'prevents publication for $path when $event after fetch',
  async ({ path, event }) => {
    const controller = new AbortController();
    let actor = reviewOwner,
      revoked = false,
      fetched = false,
      imports = 0,
      paperAdds = 0;
    const unavailable = async () => {
      throw Error('UNEXPECTED_SERVICE_OPERATION');
    };
    const service: CitationProjectService = {
      async importFile() {
        imports++;
        throw Error('UNEXPECTED_PUBLICATION');
      },
      list: unavailable,
      get: unavailable,
      rename: unavailable,
      delete: unavailable,
      getImport: unavailable,
      getSnapshot: unavailable,
    };
    function afterFetch() {
      fetched = true;
      if (event === 'revoked') revoked = true;
      if (event === 'changed-actor') actor = otherReviewOwner;
      if (event === 'cancelled') controller.abort();
    }
    const reviews = createChatReviewService({
      store: createMemoryChatReviewStore(),
      snapshots: { getCurrentReviewSnapshot: unavailable },
    });
    const github = createGitHubIntake({
      service,
      fetchProject: async () => {
        afterFetch();
        return project;
      },
    });
    const githubFiles = createGitHubFilesFetcher({
      fileFetcher: async () => {
        afterFetch();
        return Buffer.from(root);
      },
    });
    const server = createCitationProjectServer({
      service,
      chatgptUi: true,
      chatReviews: reviews,
      githubIntake: github,
      githubFiles,
      signal: controller.signal,
      fileFetcher: async () => {
        afterFetch();
        return path === 'plural'
          ? Buffer.from(root)
          : Buffer.from('%PDF-synthetic');
      },
      authorize: async () => {
        if (revoked) throw new McpAuthorizationError(401, 'Bearer realm="RAi"');
        if (fetched && event === 'cancelled-during-reauthorization')
          controller.abort();
        return actor;
      },
      papers: {
        assertCurrent: unavailable,
        remove: unavailable,
        async context() {
          return {
            snapshotId: projectId,
            expectedVersion: 1,
            sourceGeneration: 0,
            papers: [],
            bibliography: [],
            sections: [],
            limits: { papers: 10, textPages: 20, pdfBytes: 10 * 1024 * 1024 },
            extractorConfigHash: 'a'.repeat(64),
          };
        },
        async add() {
          paperAdds++;
          throw Error('UNEXPECTED_PAPER_PUBLICATION');
        },
      },
    });
    const client = new Client({
        name: 'synthetic-publication-fence',
        version: '1',
      }),
      [left, right] = InMemoryTransport.createLinkedPair();
    await server.connect(right);
    await client.connect(left);
    const file = {
      download_url:
        'https://files.example.test/private-file?token=PRIVATE_TOKEN',
      file_id: 'PRIVATE_FILE_ID',
      file_name: path === 'plural' ? 'main.tex' : 'manuscript.pdf',
      mime_type: path === 'plural' ? 'text/plain' : 'application/pdf',
    };
    const requests = {
      singular: { name: 'rai_review_import_file', arguments: { file } },
      plural: { name: 'rai_review_import_files', arguments: { files: [file] } },
      supporting: {
        name: 'rai_review_import_source',
        arguments: {
          projectId,
          file,
          metadata: {
            title: 'Supplied supporting paper',
            authors: [],
            year: null,
            doi: '10.0000/synthetic',
            arxivId: null,
          },
        },
      },
      legacy: {
        name: 'rai_project_import_file',
        arguments: {
          file,
          idempotencyKey: 'publication-fence',
          newProject: true,
        },
      },
      'public-github': {
        name: 'rai_review_import_repository',
        arguments: { url: project.provenance.repository },
      },
      'selected-github': {
        name: 'rai_review_import_github_files',
        arguments: {
          repository: project.provenance.repository,
          commit,
          files: [
            {
              type: 'file',
              path: 'main.tex',
              sha: gitBlobSha1(root),
              size: root.byteLength,
              downloadUrl:
                'https://raw.githubusercontent.com/example/manuscript/' +
                commit +
                '/main.tex?token=PRIVATE_TOKEN',
            },
          ],
        },
      },
    };
    try {
      const result = await client.callTool(requests[path]);
      expect(result.isError).toBe(true);
      expect(fetched).toBe(true);
      expect(imports).toBe(0);
      expect(paperAdds).toBe(0);
      if (path === 'legacy' && event === 'revoked') {
        expect(result._meta).toEqual({
          'mcp/www_authenticate': ['Bearer realm="RAi"'],
        });
      } else {
        const code = JSON.parse((result.content as { text: string }[])[0]!.text)
          .code as string;
        expect(code).toBe(
          event === 'revoked'
            ? 'UNAUTHORIZED'
            : event === 'changed-actor'
              ? path === 'legacy'
                ? 'NOT_FOUND'
                : 'REVIEW_NOT_FOUND'
              : 'CANCELLED',
        );
      }
      expect(JSON.stringify(result)).not.toMatch(
        /PRIVATE_TOKEN|PRIVATE_FILE_ID|private-file/,
      );
    } finally {
      await client.close();
      await server.close();
    }
  },
);
