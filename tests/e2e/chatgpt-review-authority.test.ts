import { createHash } from 'node:crypto';
import { Client } from '@modelcontextprotocol/sdk/client/index.js';
import { InMemoryTransport } from '@modelcontextprotocol/sdk/inMemory.js';
import { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js';
import { expect, it } from 'vitest';
import { createChatReviewService } from '../../src/chatgpt-review/service.js';
import { createMemoryChatReviewStore } from '../../src/chatgpt-review/state.js';
import { createUiCapabilities } from '../../src/chatgpt-review/capabilities.js';
import { createReviewDownloads } from '../../src/chatgpt-review/downloads.js';
import { registerChatReviewTools } from '../../src/chatgpt-review/mcp.js';
import type { ReviewPanel } from '../../src/chatgpt-review/contracts.js';
import { McpAuthorizationError } from '../../src/mcp/authorization-error.js';
import {
  chatAccess,
  chatClaim,
  chatEvidence,
} from '../helpers/chatgpt-review.js';
import { reviewOwner, otherReviewOwner } from '../helpers/owned-review.js';
import type { IntakeResult } from '../../src/citation-projects/contracts.js';
import { createSelectedFileFetcher } from '../../src/citation-projects/file-fetch.js';

/** Actual service+SDK, controlled storage/evidence/identity; not native-host or human acceptance. */
it('keeps model proposals separate from app decisions and rechecks downloads after revocation/source changes', async () => {
  const access = await chatAccess('pdf'),
    signal = () => new AbortController().signal;
  const reviews = createChatReviewService({
    snapshots: {
      async getCurrentReviewSnapshot(owner, project, snapshot) {
        return owner === access.project.ownerId &&
          project === access.project.id &&
          snapshot === access.snapshot.id
          ? structuredClone(access)
          : undefined;
      },
    },
    store: createMemoryChatReviewStore(),
    evidence: {
      async search() {
        return [chatEvidence];
      },
    },
  });
  let panel = await reviews.open(
    reviewOwner,
    { projectId: access.project.id, snapshotId: access.snapshot.id },
    signal(),
  );
  const work = await reviews.work(
    reviewOwner,
    { handle: panel.ref.handle },
    signal(),
  );
  panel = await reviews.record(
    reviewOwner,
    {
      handle: panel.ref.handle,
      expectedVersion: panel.ref.version,
      batchId: work.batch!.id,
      assessments: work.batch!.units.map((u) => ({
        unitId: u.id,
        findings: u.passage.text.includes(chatClaim)
          ? [
              {
                claim: chatClaim,
                kind: 'uncited-claim',
                reason: 'Borrowed contribution.',
                ambiguous: false,
              },
            ]
          : [],
      })),
    },
    signal(),
  );
  const sources = await reviews.source(
    reviewOwner,
    { handle: panel.ref.handle, searchTerms: 'benchmark' },
    signal(),
  );
  panel = await reviews.propose(
    reviewOwner,
    {
      handle: panel.ref.handle,
      expectedVersion: sources.panel.ref.version,
      findingId: panel.findings[0]!.id,
      question: 'Does the inspected benchmark support this claim?',
      evidence: [
        {
          receiptId: sources.passages[0]!.id,
          quote: chatEvidence.text,
          support: 'supported',
          grounds: 'Matches the bounded benchmark claim.',
        },
      ],
      stopReason: 'settled',
    },
    signal(),
  );
  expect(panel.findings[0]!.proposal?.canAccept).toBe(true);
  let capabilityClock = Date.UTC(2026, 11, 4);
  const capabilities = createUiCapabilities({
      activeKeyId: 'v1',
      keys: { v1: Buffer.alloc(32, 1).toString('base64') },
      now: () => capabilityClock,
      lifetimeMs: 1000,
    }),
    downloads = createReviewDownloads({ origin: 'https://rai.example' });
  let actor = reviewOwner,
    revoked = false,
    callsUntilLostAcknowledgment = 0;
  const authorize = async () => {
    if (
      revoked ||
      (callsUntilLostAcknowledgment > 0 && --callsUntilLostAcknowledgment === 0)
    )
      throw new McpAuthorizationError(401, 'Bearer realm="RAi"');
    return actor;
  };
  const server = new McpServer({ name: 'synthetic-authority', version: '1' });
  registerChatReviewTools(server, {
    reviews,
    capabilities,
    downloads,
    authorize,
    html: '<main>static</main>',
  });
  const client = new Client({ name: 'synthetic-app-client', version: '1' }),
    [left, right] = InMemoryTransport.createLinkedPair();
  await server.connect(right);
  await client.connect(left);
  const code = (value: Awaited<ReturnType<Client['callTool']>>) =>
    JSON.parse((value.content as { text: string }[])[0]!.text).code as string;
  try {
    const tools = (await client.listTools()).tools;
    for (const name of [
      'rai_review_decide',
      'rai_review_download',
      'rai_review_panel_read',
    ])
      expect(tools.find((t) => t.name === name)?._meta?.ui).toMatchObject({
        visibility: ['app'],
      });
    const rendered = await client.callTool({
      name: 'rai_review_panel',
      arguments: { handle: panel.ref.handle },
    });
    expect(JSON.stringify(rendered.structuredContent)).not.toContain(
      'uiCapability',
    );
    expect(JSON.stringify(rendered.structuredContent)).not.toContain(
      chatEvidence.text,
    );
    const token = rendered._meta?.uiCapability as string;
    const input = {
      handle: panel.ref.handle,
      expectedVersion: panel.ref.version,
      findingId: panel.findings[0]!.id,
      action: 'accept',
      idempotencyKey: 'ui-attempt-1',
    };
    expect(
      code(
        await client.callTool({ name: 'rai_review_decide', arguments: input }),
      ),
    ).toBe('UI_CAPABILITY_REQUIRED');
    actor = otherReviewOwner;
    expect(
      code(
        await client.callTool({
          name: 'rai_review_decide',
          arguments: { ...input, uiCapability: token },
        }),
      ),
    ).toBe('UI_CAPABILITY_INVALID');
    actor = reviewOwner;
    callsUntilLostAcknowledgment = 2;
    const unconfirmed = await client.callTool({
      name: 'rai_review_decide',
      arguments: { ...input, uiCapability: token },
    });
    expect(code(unconfirmed)).toBe('UNAUTHORIZED');
    expect(unconfirmed._meta?.panel).toBeUndefined();
    const reread = await client.callTool({
      name: 'rai_review_panel_read',
      arguments: { handle: panel.ref.handle, uiCapability: token },
    });
    panel = reread._meta?.panel as ReviewPanel;
    expect(panel.counts.accepted).toBe(1);
    expect(panel.saved.state).toBe('saved');
    const replay = await client.callTool({
      name: 'rai_review_decide',
      arguments: { ...input, uiCapability: token },
    });
    expect((replay._meta?.panel as ReviewPanel).ref.version).toBe(
      panel.ref.version,
    );
    capabilityClock += 1000;
    expect(
      code(
        await client.callTool({
          name: 'rai_review_panel_read',
          arguments: { handle: panel.ref.handle, uiCapability: token },
        }),
      ),
    ).toBe('UI_CAPABILITY_EXPIRED');
    const fresh = await client.callTool({
      name: 'rai_review_panel',
      arguments: { handle: panel.ref.handle },
    });
    expect(fresh._meta?.panel).toMatchObject({
      ref: panel.ref,
      counts: { accepted: 1 },
    });
    expect(fresh._meta?.uiCapability).not.toBe(token);
    const received = await client.callTool({
      name: 'rai_review_download',
      arguments: {
        handle: panel.ref.handle,
        kind: 'review-report',
        uiCapability: fresh._meta?.uiCapability,
      },
    });
    const receipt = received._meta?.download as { url: string; sha256: string };
    const delivered = await downloads.take(
      new URL(receipt.url).pathname.split('/').at(-1)!,
      signal(),
    );
    expect(delivered.filename).toBe('rai-review.html');
    expect(createHash('sha256').update(delivered.bytes).digest('hex')).toBe(
      receipt.sha256,
    );
    const html = Buffer.from(delivered.bytes).toString('utf8');
    expect(html).toContain('id="page-1-finding-1"');
    expect(html).toContain('href="#page-1-finding-1">PDF page 1</a>');
    expect(html).toContain('Accepted recommendation');
    expect(createHash('sha256').update(access.archive!).digest('hex')).toBe(
      access.snapshot.rawHash,
    );
    const download = await client.callTool({
      name: 'rai_review_download',
      arguments: {
        handle: panel.ref.handle,
        kind: 'review-report',
        uiCapability: fresh._meta?.uiCapability,
      },
    });
    expect(download.isError).not.toBe(true);
    expect(JSON.stringify(download.structuredContent)).not.toContain(
      '/chatgpt/download/',
    );
    const ticket = new URL(
      (download._meta?.download as { url: string }).url,
    ).pathname
      .split('/')
      .at(-1)!;
    revoked = true;
    await expect(downloads.take(ticket, signal())).rejects.toThrow();
    revoked = false;
    const second = await client.callTool({
      name: 'rai_review_download',
      arguments: {
        handle: panel.ref.handle,
        kind: 'review-report',
        uiCapability: fresh._meta?.uiCapability,
      },
    });
    const secondTicket = new URL(
      (second._meta?.download as { url: string }).url,
    ).pathname
      .split('/')
      .at(-1)!;
    access.sourceGeneration = 1;
    await expect(downloads.take(secondTicket, signal())).rejects.toThrow(
      'REVIEW_STALE',
    );
    expect(
      code(
        await client.callTool({
          name: 'rai_review_panel',
          arguments: { handle: panel.ref.handle },
        }),
      ),
    ).toBe('REVIEW_STALE');
  } finally {
    downloads.close();
    await client.close();
    await server.close();
  }
}, 30000);

it('accepts ordinary native-file references with automatic retry intent and no researcher target selectors', async () => {
  const access = await chatAccess('pdf'),
    calls: unknown[] = [];
  let fileFetches = 0;
  const { extraction, ...snapshot } = access.snapshot;
  expect(extraction?.format).toBe('pdf');
  const receipt = {
    id: access.snapshot.importId,
    projectId: access.project.id,
    documentId: access.project.documentId,
    snapshotId: access.snapshot.id,
    state: access.snapshot.state,
    createdAt: access.project.createdAt,
    updatedAt: access.project.updatedAt,
    errorCode: null,
  };
  const imported: IntakeResult = {
    status: 'reused',
    project: access.project,
    snapshot,
    receipt,
  };
  const reviews = createChatReviewService({
    snapshots: {
      async getCurrentReviewSnapshot() {
        return structuredClone(access);
      },
    },
    store: createMemoryChatReviewStore(),
  });
  const server = new McpServer({
    name: 'synthetic-native-file-handoff',
    version: '1',
  });
  registerChatReviewTools(server, {
    reviews,
    authorize: async () => reviewOwner,
    html: '<main>static</main>',
    projects: {
      async importFile(actor, input, bytes) {
        calls.push({ actor, input, bytes: Buffer.from(bytes) });
        return imported;
      },
    },
    fileFetcher: async () => {
      fileFetches++;
      return Buffer.from(access.archive!);
    },
    papers: {
      async context() {
        throw Error('UNEXPECTED_SOURCE_CONTEXT');
      },
      async add() {
        throw Error('UNEXPECTED_SOURCE_MUTATION');
      },
    },
  });
  const client = new Client({ name: 'synthetic-native-handoff', version: '1' }),
    [left, right] = InMemoryTransport.createLinkedPair();
  await server.connect(right);
  await client.connect(left);
  try {
    const tools = (await client.listTools()).tools;
    const tool = tools.find((t) => t.name === 'rai_review_import_file')!;
    expect(tool._meta).toMatchObject({
      'openai/fileParams': ['file'],
      ui: { visibility: ['model', 'app'] },
    });
    expect(tool.inputSchema.properties).not.toHaveProperty('projectId');
    for (const descriptor of tools.filter(
      (value) => value._meta?.['openai/fileParams'],
    )) {
      const field = (descriptor._meta!['openai/fileParams'] as string[])[0]!;
      const shape = descriptor.inputSchema.properties![field] as Record<
        string,
        unknown
      >;
      expect(shape).not.toHaveProperty('anyOf');
      expect(shape).not.toHaveProperty('oneOf');
      const fileShape = (shape.type === 'array' ? shape.items : shape) as {
        type: string;
        required: string[];
        properties: Record<string, { type: string; pattern?: string }>;
      };
      expect(fileShape.type).toBe('object');
      expect([...fileShape.required].sort()).toEqual([
        'download_url',
        'file_id',
      ]);
      expect(Object.keys(fileShape.properties).sort()).toEqual([
        'download_url',
        'file_id',
        'file_name',
        'mime_type',
      ]);
      for (const property of Object.values(fileShape.properties))
        expect(property.type).toBe('string');
      const pattern = new RegExp(fileShape.properties.download_url!.pattern!);
      expect(pattern.test('file_PRIVATE_REFERENCE')).toBe(false);
      expect(pattern.test('https://files.example.test/temporary')).toBe(true);
    }
    const file = {
      download_url: 'https://files.example/temporary',
      file_id: 'host-authorized-file',
      mime_type: 'application/pdf',
      file_name: 'ordinary.pdf',
    };
    for (let i = 0; i < 2; i++)
      expect(
        (
          await client.callTool({
            name: 'rai_review_import_file',
            arguments: { file },
          })
        ).isError,
      ).not.toBe(true);
    expect(calls[0]).toMatchObject({
      actor: reviewOwner,
      input: {
        newProject: true,
        filename: 'ordinary.pdf',
        mediaType: 'application/pdf',
        idempotencyKey: expect.stringMatching(/^chat-[a-f0-9]{64}$/u),
      },
    });
    expect(calls[0]).toEqual(calls[1]);
    for (const name of [
      'rai_review_import_file',
      'rai_review_import_files',
      'rai_review_import_source',
    ]) {
      for (const invalid of [
        'file_PRIVATE_REFERENCE',
        { ...file, download_url: 'file_PRIVATE_REFERENCE' },
      ]) {
        const rejected = await client.callTool({
          name,
          arguments:
            name === 'rai_review_import_files'
              ? { files: [invalid] }
              : name === 'rai_review_import_source'
                ? {
                    projectId: access.project.id,
                    file: invalid,
                    metadata: {
                      title: 'Supplied source',
                      authors: [],
                      year: null,
                      doi: null,
                      arxivId: null,
                    },
                  }
                : { file: invalid },
        });
        expect(rejected.isError).toBe(true);
        expect(JSON.stringify(rejected)).not.toContain(
          'file_PRIVATE_REFERENCE',
        );
      }
    }
    expect(fileFetches).toBe(2);
    expect(calls).toHaveLength(2);
    const rejected = await client.callTool({
      name: 'rai_review_import_file',
      arguments: { file, projectId: otherReviewOwner.subject },
    });
    expect(rejected.isError).toBe(true);
    expect(calls).toHaveLength(2);
    const source = await client.callTool({
      name: 'rai_review_import_source',
      arguments: {
        projectId: access.project.id,
        file,
        metadata: {
          title: 'Unidentified supporting paper',
          authors: [],
          year: null,
          doi: null,
          arxivId: null,
        },
      },
    });
    expect(source.isError).not.toBe(true);
    expect(source.structuredContent).toMatchObject({
      status: 'ok',
      result: { status: 'needs_input', code: 'SOURCE_IDENTITY_REQUIRED' },
    });
    expect(fileFetches).toBe(2);
  } finally {
    await client.close();
    await server.close();
  }
}, 30000);

it.each([false, true])(
  'returns safe host-only native handoff diagnostics with configured fetcher=%s',
  async (configured) => {
    let imports = 0,
      networkCalls = 0;
    const server = new McpServer({
      name: 'synthetic-denied-native-file',
      version: '1',
    });
    const reviews = createChatReviewService({
      snapshots: {
        async getCurrentReviewSnapshot() {
          throw Error('UNEXPECTED_SNAPSHOT');
        },
      },
      store: createMemoryChatReviewStore(),
    });
    registerChatReviewTools(server, {
      reviews,
      authorize: async () => reviewOwner,
      html: '<main>static</main>',
      projects: {
        async importFile() {
          imports++;
          throw Error('UNEXPECTED_IMPORT');
        },
      },
      ...(configured
        ? {
            fileFetcher: createSelectedFileFetcher({
              allowedHosts: ['files.example.test'],
              resolve: async () => {
                networkCalls++;
                return [{ address: '8.8.8.8', family: 4 }];
              },
            }),
          }
        : {}),
    });
    const client = new Client({
        name: 'synthetic-denied-handoff-client',
        version: '1',
      }),
      [left, right] = InMemoryTransport.createLinkedPair();
    await server.connect(right);
    await client.connect(left);
    try {
      const downloadUrl =
        'https://alternate.example.test/private-file-id/secret-name.pdf?token=PRIVATE_TOKEN';
      const result = await client.callTool({
        name: 'rai_review_import_file',
        arguments: {
          file: {
            download_url: downloadUrl,
            file_id: 'PRIVATE_FILE_ID',
            file_name: 'secret-name.pdf',
            mime_type: 'application/pdf',
          },
        },
      });
      expect(result.isError).toBe(true);
      const content = JSON.parse(
        (result.content as { text: string }[])[0]!.text,
      );
      expect(content).toMatchObject({
        status: 'error',
        code: 'FILE_HOST_DENIED',
        fileTransfer: {
          contract: 'provided-file-https@1',
          hostname: 'alternate.example.test',
        },
      });
      expect(content.message).toContain('not imported into RAi');
      expect(result._meta).toEqual({
        'rai/fileTransfer': {
          contract: 'provided-file-https@1',
          hostname: 'alternate.example.test',
        },
      });
      const exposed = JSON.stringify(result);
      for (const secret of [
        downloadUrl,
        'private-file-id',
        'secret-name.pdf',
        'PRIVATE_TOKEN',
        'PRIVATE_FILE_ID',
      ])
        expect(exposed).not.toContain(secret);
      expect(imports).toBe(0);
      expect(networkCalls).toBe(0);
    } finally {
      await client.close();
      await server.close();
    }
  },
  30000,
);
