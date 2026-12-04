import { request as httpRequest } from 'node:http';
import Fastify from 'fastify';
import { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js';
import { expect, it, vi } from 'vitest';
import { registerCitationProjectMcp } from '../../src/citation-projects/remote-mcp.js';
import { registerChatReviewTools } from '../../src/chatgpt-review/mcp.js';
import { createChatReviewService } from '../../src/chatgpt-review/service.js';
import { createMemoryChatReviewStore } from '../../src/chatgpt-review/state.js';
import { createGitHubIntake } from '../../src/chatgpt-review/github-intake.js';
import {
  createGitHubFilesFetcher,
  gitBlobSha1,
} from '../../src/chatgpt-review/github-files.js';
import { mcpOAuthHarness } from '../helpers/mcp-oauth.js';
import { chatAccess } from '../helpers/chatgpt-review.js';
import { alice } from '../helpers/platform.js';

it('enforces the24KiB manifest budget inside the actual32KiB/1000-element production MCP boundary without leaking URLs', async () => {
  const oauth = await mcpOAuthHarness(),
    access = await chatAccess('latex');
  access.project.ownerId = alice.subject;
  const { extraction, ...snapshot } = access.snapshot;
  expect(extraction?.format).toBe('source_zip');
  const github = createGitHubIntake({
    service: {
      async importFile() {
        return {
          status: 'reused',
          project: access.project,
          snapshot,
          receipt: {
            id: snapshot.importId,
            projectId: access.project.id,
            documentId: access.project.documentId,
            snapshotId: snapshot.id,
            state: snapshot.state,
            createdAt: access.project.createdAt,
            updatedAt: access.project.updatedAt,
            errorCode: null,
          },
        };
      },
    },
  });
  const reviews = createChatReviewService({
    snapshots: {
      async getCurrentReviewSnapshot() {
        return structuredClone(access);
      },
    },
    store: createMemoryChatReviewStore(),
  });
  const bytes = Buffer.from(
    '\\documentclass{article}\n\\begin{document}\nA synthetic claim.\n\\end{document}\n',
  );
  const fetchFile = vi.fn(async () => Buffer.from(bytes)),
    githubFiles = createGitHubFilesFetcher({ fileFetcher: fetchFile });
  const app = Fastify({ logger: false });
  registerCitationProjectMcp(app, {
    origin: 'https://rai.example',
    authorization: oauth.authorization,
    createServer: (authorize) => {
      const server = new McpServer(
        { name: 'manifest-wire-fixture', version: '1' },
        { maxToolInputElements: 1000 },
      );
      registerChatReviewTools(server, {
        authorize,
        reviews,
        github,
        githubFiles,
        html: '<main>static</main>',
      });
      return server;
    },
  });
  await app.listen({ host: '127.0.0.1', port: 0 });
  const address = app.server.address();
  if (!address || typeof address === 'string') throw Error('TEST_ADDRESS');
  const port = address.port,
    token = await oauth.token();
  async function rpc(input: unknown) {
    const body = JSON.stringify({
      jsonrpc: '2.0',
      id: 1,
      method: 'tools/call',
      params: { name: 'rai_review_import_github_files', arguments: input },
    });
    expect(Buffer.byteLength(body)).toBeLessThan(32 * 1024);
    return new Promise<{ status: number; body: Record<string, unknown> }>(
      (resolve, reject) => {
        const request = httpRequest(
          {
            hostname: '127.0.0.1',
            port,
            path: '/mcp',
            method: 'POST',
            headers: {
              host: 'rai.example',
              origin: 'https://chatgpt.com',
              'content-type': 'application/json',
              accept: 'application/json, text/event-stream',
              'mcp-protocol-version': '2025-03-26',
              authorization: 'Bearer ' + token,
            },
          },
          (response) => {
            const chunks: Buffer[] = [];
            response.on('data', (part: Buffer) => chunks.push(part));
            response.on('end', () => {
              try {
                resolve({
                  status: response.statusCode ?? 0,
                  body: JSON.parse(
                    Buffer.concat(chunks).toString('utf8'),
                  ) as Record<string, unknown>,
                });
              } catch (error) {
                reject(error);
              }
            });
          },
        );
        request.once('error', reject);
        request.end(body);
      },
    );
  }
  const commit = 'a'.repeat(40),
    file = (path: string, secret = 'SYNTHETIC_TEMPORARY') => ({
      type: 'file',
      path,
      sha: gitBlobSha1(bytes),
      size: bytes.byteLength,
      downloadUrl:
        'https://raw.githubusercontent.com/example/private/' +
        commit +
        '/' +
        path +
        '?token=' +
        secret,
    });
  try {
    const ordinary = await rpc({
      repository: 'https://github.com/example/private',
      commit,
      files: [file('main.tex')],
    });
    expect(ordinary.status).toBe(200);
    expect(ordinary.body.result).toMatchObject({
      structuredContent: { status: 'ok', result: { status: 'reused' } },
    });
    expect(JSON.stringify(ordinary.body)).not.toContain('SYNTHETIC_TEMPORARY');
    expect(fetchFile).toHaveBeenCalledTimes(1);
    const input = {
      repository: 'https://github.com/example/private',
      commit,
      files: Array.from({ length: 32 }, (_, i) =>
        file('file-' + i + '.tex', 'x'.repeat(720)),
      ),
    };
    expect(Buffer.byteLength(JSON.stringify(input))).toBeGreaterThan(24 * 1024);
    const oversized = await rpc(input);
    expect(oversized.status).toBe(200);
    const result = oversized.body.result as {
      isError: boolean;
      content: { text: string }[];
    };
    expect(result.isError).toBe(true);
    expect(JSON.parse(result.content[0]!.text)).toMatchObject({
      code: 'GITHUB_TOO_LARGE',
    });
    expect(JSON.stringify(oversized.body)).not.toContain('token=');
    expect(fetchFile).toHaveBeenCalledTimes(1);
  } finally {
    await app.close();
  }
}, 30000);
