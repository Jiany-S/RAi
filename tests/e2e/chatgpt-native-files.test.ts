import { Client } from '@modelcontextprotocol/sdk/client/index.js';
import { InMemoryTransport } from '@modelcontextprotocol/sdk/inMemory.js';
import { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js';
import { expect, it, vi } from 'vitest';
import { registerChatReviewTools } from '../../src/chatgpt-review/mcp.js';
import { createChatReviewService } from '../../src/chatgpt-review/service.js';
import { createMemoryChatReviewStore } from '../../src/chatgpt-review/state.js';
import { readProjectArchive } from '../../src/chatgpt-review/project-archive.js';
import type { CurrentReviewSnapshot } from '../../src/citation-projects/repository.js';
import type { ReviewPanel } from '../../src/chatgpt-review/contracts.js';
import type { SelectedFileFetcher } from '../../src/citation-projects/file-fetch.js';
import { createSelectedFileFetcher } from '../../src/citation-projects/file-fetch.js';
import { importInputSchema } from '../../src/citation-projects/contracts.js';
import { McpAuthorizationError } from '../../src/mcp/authorization-error.js';
import { chatAccessBytes } from '../helpers/chatgpt-review.js';
import { pdfFixture } from '../helpers/document-extract.js';
import {
  otherReviewOwner,
  reviewOwner,
  sourceZip,
} from '../helpers/owned-review.js';

const signal = () => new AbortController().signal;
const root =
  '\ufeff\\documentclass{article}\r\n\\begin{document}\r\nEarlier work needs attribution. Café.\r\n\\end{document}\r\n';
const fileRef = (name: string, index = 0) => ({
  file_name: name,
  file_id: 'PRIVATE_FILE_' + index,
  download_url:
    'https://files.example.test/private/' + index + '?token=PRIVATE_TOKEN',
  mime_type: 'application/octet-stream',
});
function resultValue(value: Awaited<ReturnType<Client['callTool']>>) {
  return (value.structuredContent as { result: Record<string, unknown> })
    .result;
}

it('links a ChatGPT-renamed bibliography through the actual native MCP intake and publishes the honest binding receipt', async () => {
  const manuscript = Buffer.from(
    '\\documentclass{article}\r\n\\title{Synthetic native manuscript}\r\n\\begin{document}\r\nTemperature scaling divides logits by a single positive temperature.\r\n\\bibliography{references}\r\n\\end{document}\r\n',
  );
  const bibliography = Buffer.from(
    '@inproceedings{guo2017calibration,title={On Calibration of Modern Neural Networks},author={Guo, Chuan and Pleiss, Geoff and Sun, Yu and Weinberger, Kilian Q.},year={2017},url={https://proceedings.mlr.press/v70/guo17a.html}}\r\n',
  );
  const h = await harness(async (url) =>
    new URL(url).pathname.endsWith('/0') ? manuscript : bibliography,
  );
  try {
    const response = await h.client.callTool({
      name: 'rai_review_import_files',
      arguments: {
        files: [fileRef('main.tex', 0), fileRef('references(1).bib', 1)],
      },
    });
    expect(response.isError).not.toBe(true);
    expect(resultValue(response)).toMatchObject({
      preparation: {
        state: 'ready',
        issues: [],
        sourceBindings: [
          {
            uploadedFilename: 'references(1).bib',
            manuscriptPath: 'references.bib',
            reason: 'numeric-duplicate-basename',
          },
        ],
        sourceHashes: [
          { filename: 'main.tex' },
          { filename: 'references(1).bib' },
        ],
      },
    });
    const entries = await readProjectArchive(h.imports[0]!.bytes, signal());
    expect(entries.map((e) => e.path)).toEqual(['main.tex', 'references.bib']);
    expect(
      Buffer.from(entries.find((e) => e.path === 'main.tex')!.bytes),
    ).toEqual(manuscript);
    expect(
      Buffer.from(entries.find((e) => e.path === 'references.bib')!.bytes),
    ).toEqual(bibliography);
    expect(h.access()!.snapshot.limitations).not.toContain(
      'LATEX_MISSING_BIBLIOGRAPHY',
    );
    const resultText = JSON.stringify(response.structuredContent);
    expect(resultText).toContain('references(1).bib');
    expect(resultText).not.toContain('PRIVATE_TOKEN');
    expect(resultText).not.toContain('PRIVATE_FILE_');
  } finally {
    await h.close();
  }
});
function errorCode(value: Awaited<ReturnType<Client['callTool']>>) {
  return JSON.parse((value.content as { text: string }[])[0]!.text)
    .code as string;
}
async function harness(
  download: SelectedFileFetcher,
  authorize = async () => reviewOwner,
) {
  let access: CurrentReviewSnapshot | undefined;
  const imports: { input: unknown; bytes: Uint8Array }[] = [];
  const reviews = createChatReviewService({
    store: createMemoryChatReviewStore(),
    snapshots: {
      async getCurrentReviewSnapshot(owner, project, snapshot) {
        return access &&
          owner === access.project.ownerId &&
          project === access.project.id &&
          snapshot === access.snapshot.id
          ? structuredClone(access)
          : undefined;
      },
    },
  });
  const server = new McpServer({
    name: 'synthetic-selected-file-handoff',
    version: '1',
  });
  registerChatReviewTools(server, {
    reviews,
    authorize,
    html: '<main>static</main>',
    fileFetcher: download,
    projects: {
      async importFile(_actor, input, bytes) {
        imports.push({ input, bytes: Uint8Array.from(bytes) });
        access = await chatAccessBytes(
          importInputSchema.parse(input).mediaType === 'application/pdf'
            ? 'pdf'
            : 'latex',
          bytes,
        );
        const { extraction, ...snapshot } = access.snapshot;
        expect(extraction).toBeDefined();
        return {
          status: 'created',
          project: access.project,
          snapshot,
          receipt: {
            id: snapshot.importId,
            projectId: snapshot.projectId,
            documentId: snapshot.documentId,
            snapshotId: snapshot.id,
            state: snapshot.state,
            createdAt: snapshot.createdAt,
            updatedAt: snapshot.createdAt,
            errorCode: null,
          },
        };
      },
    },
  });
  const client = new Client({
      name: 'synthetic-selected-file-client',
      version: '1',
    }),
    [left, right] = InMemoryTransport.createLinkedPair();
  await server.connect(right);
  await client.connect(left);
  return {
    client,
    imports,
    access: () => access,
    close: async () => {
      await client.close();
      await server.close();
    },
  };
}

const observedCodexHost = 'sdmntprdenmarkeast.oaiusercontent.com';
const observedCodexPdfHost = 'sdmntprpolandcentral.oaiusercontent.com';
const regionalFiles = {
  'main.tex':
    '\\documentclass{article}\r\n\\begin{document}\r\nOur synthetic result records runtime.\r\n\\bibliography{references}\r\n\\end{document}\r\n',
  'references.bib':
    '@article{known,title={Synthetic reference},author={Example, A},year={2026}}\r\n',
  '.gitignore': '*.aux\n',
  'README.md': 'Synthetic ordinary manuscript fixture.\n',
  'retained-asset.svg': '<svg xmlns="http://www.w3.org/2000/svg"></svg>\n',
};
function observedCodexDownload(
  bytes: Uint8Array,
  afterRead: () => void = () => undefined,
) {
  const close = vi.fn();
  const resolve = vi.fn(async () => [
    { address: '8.8.8.8', family: 4 as const },
  ]);
  const transport = vi.fn<
    NonNullable<Parameters<typeof createSelectedFileFetcher>[0]['transport']>
  >(async () => ({
    status: 200,
    contentLength: String(bytes.byteLength),
    body: (async function* () {
      yield Uint8Array.from(bytes);
      afterRead();
    })(),
    close,
  }));
  return {
    resolve,
    transport,
    close,
    fetcher: createSelectedFileFetcher({
      allowedHosts: ['files.oaiusercontent.com'],
      allowNativeRegionalHosts: true,
      resolve,
      transport,
    }),
  };
}
const observedCodexFile = () => ({
  ...fileRef('ordinary.zip'),
  download_url:
    'https://' + observedCodexHost + '/private-selection?token=PRIVATE_TOKEN',
  mime_type: 'application/zip',
});

/** Actual SDK/fetch policy/preparation with synthetic ports; no real host delivery claim. */
it.each(['rai_review_import_file', 'rai_review_import_files'])(
  'imports unchanged ordinary ZIP bytes from the opted-in observed Codex host through %s',
  async (name) => {
    const bytes = sourceZip(regionalFiles);
    const download = observedCodexDownload(bytes);
    const h = await harness(download.fetcher);
    try {
      const file = observedCodexFile();
      const result = await h.client.callTool({
        name,
        arguments:
          name === 'rai_review_import_file' ? { file } : { files: [file] },
      });
      expect(result.isError).not.toBe(true);
      expect(h.imports).toHaveLength(1);
      expect(Buffer.from(h.imports[0]!.bytes)).toEqual(bytes);
      const entries = await readProjectArchive(h.imports[0]!.bytes, signal());
      expect(entries).toHaveLength(5);
      for (const [path, original] of Object.entries(regionalFiles))
        expect(
          Buffer.from(entries.find((entry) => entry.path === path)!.bytes),
        ).toEqual(Buffer.from(original));
      expect(h.access()!.project.ownerId).toBe(reviewOwner.subject);
      const access = h.access()!;
      const opened = await h.client.callTool({
        name: 'rai_review_open',
        arguments: {
          projectId: access.project.id,
          snapshotId: access.snapshot.id,
        },
      });
      expect(opened.isError).not.toBe(true);
      expect((opened._meta?.panel as ReviewPanel).progress.assessed).toBe(0);
      expect(download.resolve).toHaveBeenCalledWith(observedCodexHost);
      expect(download.transport).toHaveBeenCalledOnce();
      expect(download.transport.mock.calls[0]![0].address).toEqual({
        address: '8.8.8.8',
        family: 4,
      });
      expect(download.close).toHaveBeenCalledOnce();
      expect(JSON.stringify(result)).not.toMatch(
        /PRIVATE_TOKEN|PRIVATE_FILE_/u,
      );
    } finally {
      await h.close();
    }
  },
);

it.each(['rai_review_import_file', 'rai_review_import_files'])(
  'hands off unchanged PDF bytes from the opted-in observed Codex PDF host through %s',
  async (name) => {
    const bytes = pdfFixture([
      'A synthetic manuscript requests evidence for this claim.',
      'Our own result records runtime.',
    ]);
    const download = observedCodexDownload(bytes);
    const h = await harness(download.fetcher);
    try {
      const file = {
        ...fileRef('ordinary.pdf'),
        download_url:
          'https://' +
          observedCodexPdfHost +
          '/private-selection?token=PRIVATE_TOKEN',
        mime_type: 'application/pdf',
      };
      const imported = await h.client.callTool({
        name,
        arguments:
          name === 'rai_review_import_file' ? { file } : { files: [file] },
      });
      expect(imported.isError).not.toBe(true);
      expect(h.imports).toHaveLength(1);
      expect(Buffer.from(h.imports[0]!.bytes)).toEqual(Buffer.from(bytes));
      const access = h.access()!;
      expect(access.project.ownerId).toBe(reviewOwner.subject);
      const opened = await h.client.callTool({
        name: 'rai_review_open',
        arguments: {
          projectId: access.project.id,
          snapshotId: access.snapshot.id,
        },
      });
      expect(opened.isError).not.toBe(true);
      expect(opened._meta?.panel).toMatchObject({
        manuscript: { format: 'pdf' },
        progress: { assessed: 0, total: 2, prepared: 2, unit: 'text units' },
      });
      expect(download.resolve).toHaveBeenCalledWith(observedCodexPdfHost);
      expect(download.transport).toHaveBeenCalledOnce();
      expect(download.transport.mock.calls[0]![0].address).toEqual({
        address: '8.8.8.8',
        family: 4,
      });
      expect(download.close).toHaveBeenCalledOnce();
      expect(JSON.stringify(imported)).not.toMatch(
        /PRIVATE_TOKEN|PRIVATE_FILE_/u,
      );
    } finally {
      await h.close();
    }
  },
);

it.each(['.git/config', '../outside.tex'])(
  'retains archive refusal after observed-host admission for %s',
  async (path) => {
    const download = observedCodexDownload(
      sourceZip({ 'main.tex': root, [path]: 'untrusted archive entry' }),
    );
    const h = await harness(download.fetcher);
    try {
      const result = await h.client.callTool({
        name: 'rai_review_import_files',
        arguments: { files: [observedCodexFile()] },
      });
      expect(errorCode(result)).toBe('MANUSCRIPT_ARCHIVE_INVALID');
      expect(h.imports).toHaveLength(0);
      expect(download.transport).toHaveBeenCalledOnce();
      expect(download.close).toHaveBeenCalledOnce();
      expect(JSON.stringify(result)).not.toMatch(
        /PRIVATE_TOKEN|PRIVATE_FILE_/u,
      );
    } finally {
      await h.close();
    }
  },
);

it.each(['changed-actor', 'revoked'])(
  'refuses publication when %s after an admitted Codex download',
  async (event) => {
    let fetched = false;
    const download = observedCodexDownload(sourceZip(regionalFiles), () => {
      fetched = true;
    });
    const h = await harness(download.fetcher, async () => {
      if (fetched && event === 'revoked')
        throw new McpAuthorizationError(401, 'Bearer realm="RAi"');
      return fetched ? otherReviewOwner : reviewOwner;
    });
    try {
      const result = await h.client.callTool({
        name: 'rai_review_import_file',
        arguments: { file: observedCodexFile() },
      });
      expect(errorCode(result)).toBe(
        event === 'revoked' ? 'UNAUTHORIZED' : 'REVIEW_NOT_FOUND',
      );
      expect(h.imports).toHaveLength(0);
      expect(download.transport).toHaveBeenCalledOnce();
      expect(download.close).toHaveBeenCalledOnce();
      expect(JSON.stringify(result)).not.toMatch(
        /PRIVATE_TOKEN|PRIVATE_FILE_/u,
      );
    } finally {
      await h.close();
    }
  },
);

it('imports a plain TeX attachment through actual preparation/extraction and opens an owned review without changing source bytes', async () => {
  const bytes = Buffer.from(root),
    download = vi.fn<SelectedFileFetcher>(async () => Buffer.from(bytes)),
    h = await harness(download);
  try {
    const tool = (await h.client.listTools()).tools.find(
      (t) => t.name === 'rai_review_import_files',
    )!;
    expect(tool._meta).toMatchObject({
      'openai/fileParams': ['files'],
      ui: { visibility: ['model', 'app'] },
    });
    expect(tool.inputSchema.required).toEqual(['files']);
    expect(tool.inputSchema.properties).not.toHaveProperty('projectId');
    const value = await h.client.callTool({
      name: 'rai_review_import_files',
      arguments: { files: [fileRef('paper draft.tex')] },
    });
    expect(value.isError).not.toBe(true);
    expect(resultValue(value)).toMatchObject({
      status: 'created',
      preparation: {
        inputKind: 'selected-files',
        state: 'ready',
        fileCount: 1,
        issues: [],
      },
    });
    expect(h.imports[0]!.input).toMatchObject({
      newProject: true,
      filename: 'selected-manuscript.zip',
      mediaType: 'application/zip',
      idempotencyKey: expect.stringMatching(/^chat-[a-f0-9]{64}$/u),
    });
    const archived = await readProjectArchive(h.imports[0]!.bytes, signal());
    expect(archived.map((entry) => entry.path)).toEqual(['paper draft.tex']);
    expect(Buffer.from(archived[0]!.bytes)).toEqual(bytes);
    const access = h.access()!;
    const opened = await h.client.callTool({
      name: 'rai_review_open',
      arguments: {
        projectId: access.project.id,
        snapshotId: access.snapshot.id,
      },
    });
    expect(opened.isError).not.toBe(true);
    const panel = opened._meta?.panel as ReviewPanel;
    expect(panel.manuscript.format).toBe('latex');
    expect(
      panel.limitations.some((limitation) =>
        limitation.includes('only imported files'),
      ),
    ).toBe(true);
    expect(JSON.stringify(value)).not.toMatch(
      /PRIVATE_TOKEN|PRIVATE_FILE_|download_url|files\.example\.test/,
    );
    expect(download.mock.calls[0]![2]).toEqual({
      maxBytes: 10 * 1024 * 1024,
      allowEmpty: true,
    });
  } finally {
    await h.close();
  }
});

it('preserves chosen dependencies and binary assets while exposing original missing-dependency locations', async () => {
  const originals = [
      Buffer.from(
        root.replace(
          'Earlier work needs attribution. Café.',
          'The available paragraph remains reviewable.\r\n\\input{missing/section}\r\n\\bibliography{refs}',
        ),
      ),
      Buffer.from(
        '@article{known,title={Known},author={Researcher, A},year={2026}}\r\n',
      ),
      Buffer.from([0, 255, 1, 128]),
    ],
    refs = [
      fileRef('main.tex', 0),
      fileRef('refs.bib', 1),
      fileRef('figures/raw.png', 2),
    ];
  let index = 0;
  const h = await harness(async () => Buffer.from(originals[index++]!));
  try {
    const value = await h.client.callTool({
      name: 'rai_review_import_files',
      arguments: { files: refs },
    });
    expect(value.isError).not.toBe(true);
    expect(resultValue(value)).toMatchObject({
      preparation: {
        state: 'partial',
        issues: [
          {
            code: 'MISSING_INCLUDE',
            file: 'main.tex',
            line: 4,
            reference: '\\input{missing/section}',
          },
        ],
      },
    });
    const archived = await readProjectArchive(h.imports[0]!.bytes, signal());
    for (let i = 0; i < refs.length; i++)
      expect(
        Buffer.from(
          archived.find((entry) => entry.path === refs[i]!.file_name)!.bytes,
        ),
      ).toEqual(originals[i]);
    const access = h.access()!;
    const opened = await h.client.callTool({
      name: 'rai_review_open',
      arguments: {
        projectId: access.project.id,
        snapshotId: access.snapshot.id,
      },
    });
    expect((opened._meta?.panel as ReviewPanel).limitations).toContain(
      'LATEX_MISSING_INCLUDE',
    );
  } finally {
    await h.close();
  }
});

it('rejects metadata/count/aggregate byte excess and missing filenames without publishing an import', async () => {
  const download = vi.fn<SelectedFileFetcher>(async () => Buffer.from(root)),
    h = await harness(download);
  try {
    const oversized = Array.from({ length: 4 }, (_, i) => ({
      ...fileRef('main' + i + '.tex', i),
      download_url: 'https://files.example.test/' + 'x'.repeat(6500),
    }));
    const denied = await h.client.callTool({
      name: 'rai_review_import_files',
      arguments: { files: oversized },
    });
    expect(errorCode(denied)).toBe('MANUSCRIPT_FILES_TOO_LARGE');
    expect(download).not.toHaveBeenCalled();
    const tooMany = await h.client.callTool({
      name: 'rai_review_import_files',
      arguments: {
        files: Array.from({ length: 33 }, (_, i) =>
          fileRef('part' + i + '.tex', i),
        ),
      },
    });
    expect(tooMany.isError).toBe(true);
    const unnamed = {
      download_url: 'https://files.example.test/private?token=PRIVATE_TOKEN',
      file_id: 'PRIVATE_FILE',
    };
    const missing = await h.client.callTool({
      name: 'rai_review_import_files',
      arguments: { files: [fileRef('main.tex'), unnamed] },
    });
    expect(resultValue(missing)).toMatchObject({
      status: 'needs_input',
      code: 'MANUSCRIPT_FILENAME_REQUIRED',
    });
    for (const args of [
      { files: [fileRef('main.tex')], allowEmpty: true },
      { files: [{ ...fileRef('main.tex'), allowEmpty: true }] },
      { files: [fileRef('main.tex')], budget: { maxBytes: 20 * 1024 * 1024 } },
    ])
      expect(
        (
          await h.client.callTool({
            name: 'rai_review_import_files',
            arguments: args,
          })
        ).isError,
      ).toBe(true);
    expect(download).not.toHaveBeenCalled();
    expect(h.imports).toHaveLength(0);
  } finally {
    await h.close();
  }
  const chunks = [Buffer.alloc(6 * 1024 * 1024), Buffer.alloc(5 * 1024 * 1024)],
    budgets: unknown[] = [];
  const over = await harness(async (_url, _signal, budget) => {
    budgets.push(budget);
    return chunks.shift()!;
  });
  try {
    const rejected = await over.client.callTool({
      name: 'rai_review_import_files',
      arguments: { files: [fileRef('asset.bin'), fileRef('main.tex', 1)] },
    });
    expect(errorCode(rejected)).toBe('MANUSCRIPT_FILES_TOO_LARGE');
    expect(budgets).toEqual([
      { maxBytes: 10 * 1024 * 1024, allowEmpty: true },
      { maxBytes: 4 * 1024 * 1024, allowEmpty: true },
    ]);
    expect(over.imports).toHaveLength(0);
  } finally {
    await over.close();
  }
});

it('admits a valid empty bibliography through the trusted plural source policy while retaining default empty-PDF/ZIP refusal', async () => {
  const tex = Buffer.from(
    root.replace(
      'Earlier work needs attribution. Café.',
      'An available paragraph.\r\n\\bibliography{refs}',
    ),
  );
  const download = () =>
    createSelectedFileFetcher({
      allowedHosts: ['files.example.test'],
      resolve: async () => [{ address: '8.8.8.8', family: 4 }],
      transport: async ({ url }) => {
        const bytes = url.pathname === '/private/0' ? tex : Buffer.alloc(0);
        return {
          status: 200,
          contentLength: String(bytes.byteLength),
          body: (async function* () {
            if (bytes.length) yield bytes;
          })(),
          close() {},
        };
      },
    });
  const h = await harness(download());
  try {
    const imported = await h.client.callTool({
      name: 'rai_review_import_files',
      arguments: { files: [fileRef('main.tex'), fileRef('refs.bib', 1)] },
    });
    expect(imported.isError).not.toBe(true);
    expect(resultValue(imported)).toMatchObject({
      preparation: { state: 'ready' },
    });
    expect(h.imports).toHaveLength(1);
    const archived = await readProjectArchive(h.imports[0]!.bytes, signal());
    expect(
      archived.find((entry) => entry.path === 'refs.bib')!.bytes.byteLength,
    ).toBe(0);
  } finally {
    await h.close();
  }
  const empty = await harness(download());
  try {
    for (const filename of ['empty.pdf', 'empty.zip'])
      for (const name of [
        'rai_review_import_file',
        'rai_review_import_files',
      ]) {
        const file = fileRef(filename, 1);
        const result = await empty.client.callTool({
          name,
          arguments:
            name === 'rai_review_import_file' ? { file } : { files: [file] },
        });
        expect(errorCode(result)).toBe('FILE_DOWNLOAD_FAILED');
      }
    expect(empty.imports).toHaveLength(0);
  } finally {
    await empty.close();
  }
});
