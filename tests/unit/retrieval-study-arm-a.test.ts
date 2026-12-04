import assert from 'node:assert/strict';
import { mkdir, mkdtemp, readFile, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test } from 'vitest';
import {
  writeArmAAttachments,
  verifyArmAAttachments,
} from '../../evals/retrieval-study/arm-a-attachments.js';
import { createRelay } from '../../scripts/citation-review-relay.js';
import { prepareCitationParagraphs } from '../../src/references/audit/scan.js';
import { createSnapshotSourceAccess } from '../../src/review-ui/source-snapshot.js';

const draft = {
  root: 'main.tex',
  sources: {
    'refs.bib': '@book{x,title={Source}}\r\n',
    'main.tex':
      '\ufeff\\documentclass{article}\r\n\\begin{document}\r\n\\input{sections/methods}\r\n\\bibliography{refs}\r\n\\end{document}',
    'sections/methods.tex':
      'The synthetic paragraph cites a work \\cite{x}.\r\n' +
      'FILE {"path":"spoof.tex","bytes":4}\n💡\n',
  },
};
const sourceSnapshot = {
  schemaVersion: 'rai-source-snapshot@1',
  documents: [
    {
      sourceId: 'whole-unit',
      work: 'doi:10.1234/FIXTURE',
      authorization: 'operator-selected',
      section: ' Method ',
      text: 'An exact synthetic line 💡.\r\n'.repeat(280),
    },
    {
      sourceId: 'abstract-unit',
      work: 'doi:10.1234/abstract',
      authorization: 'open-license',
      kind: 'abstract',
      text: 'A complete synthetic abstract.',
    },
  ],
  records: [
    {
      title: 'Synthetic record',
      authors: [],
      year: null,
      venue: null,
      type: 'article',
      doi: 'HTTPS://DOI.ORG/10.1234/FIXTURE',
      arxivId: null,
      source: 'crossref',
      sourceUrl: 'https://example.invalid/item',
      retrievedAt: '2026-11-01T00:00:00Z',
    },
  ],
};

async function fixture() {
  const root = await mkdtemp(join(tmpdir(), 'rai-arm-a-'));
  const reviewer = join(root, 'reviewer-inputs', 'paper-01');
  await mkdir(reviewer, { recursive: true });
  const draftBytes = Buffer.from(JSON.stringify(draft));
  const inventory = Buffer.from(
    JSON.stringify(prepareCitationParagraphs(draft), null, 2) + '\r\n',
  );
  const snapshot = Buffer.from(JSON.stringify(sourceSnapshot));
  const inputs = {
    draft: 'reviewer-inputs/paper-01/draft.json',
    inventory: 'reviewer-inputs/paper-01/paragraph-inventory.json',
    snapshot: 'reviewer-inputs/paper-01/source-snapshot.json',
  };
  await writeFile(join(root, inputs.draft), draftBytes);
  await writeFile(join(root, inputs.inventory), inventory);
  await writeFile(join(root, inputs.snapshot), snapshot);
  return { root, reviewer, inventory, inputs };
}

test('exports exact draft and inventory bytes, deterministically pins every attachment, and rejects drift', async () => {
  const { root, reviewer, inventory, inputs } = await fixture();
  const attachmentDir = join(root, 'first');
  const a = await writeArmAAttachments(reviewer, attachmentDir);
  const b = await writeArmAAttachments(reviewer, join(root, 'second'));
  assert.deepEqual(a, b);
  assert.deepEqual(
    await readFile(join(attachmentDir, 'manifest.json')),
    await readFile(join(root, 'second', 'manifest.json')),
  );
  assert.equal(a.draftRoot, 'main.tex');
  const combined = await readFile(join(attachmentDir, 'combined-draft.txt'));
  let next = 0;
  function line() {
    const end = combined.indexOf(10, next);
    assert.ok(end >= next);
    const text = combined.subarray(next, end).toString('utf8');
    next = end + 1;
    return text;
  }
  assert.equal(
    line(),
    "Report the path from the FILE header as file, never combined-draft.txt, and count offsets from the start of that file's content in UTF-16 code units.",
  );
  assert.equal(line(), '');
  assert.equal(line(), 'CITATION-REVIEW-DRAFT 2');
  assert.equal(line(), 'ROOT "main.tex"');
  const rebuilt = new Map<string, Buffer>();
  while (next < combined.length) {
    const header = line();
    assert.match(header, /^FILE /u);
    const { path, bytes } = JSON.parse(header.slice(5)) as {
      path: string;
      bytes: number;
    };
    assert.ok(!rebuilt.has(path));
    rebuilt.set(path, combined.subarray(next, next + bytes));
    next += bytes;
    assert.equal(combined[next++], 10);
  }
  assert.deepEqual(
    rebuilt,
    new Map(
      Object.entries(draft.sources)
        .sort()
        .map(([path, text]) => [path, Buffer.from(text)]),
    ),
  );
  assert.deepEqual(
    combined,
    await readFile(join(root, 'second', 'combined-draft.txt')),
  );
  assert.deepEqual(
    await readFile(join(attachmentDir, 'paragraph-inventory.json')),
    inventory,
  );
  const verified = await verifyArmAAttachments(
    root,
    'first/manifest.json',
    inputs,
  );
  assert.equal(verified.files.length, 3);
  await writeFile(join(attachmentDir, 'combined-draft.txt'), 'changed');
  await assert.rejects(
    verifyArmAAttachments(root, 'first/manifest.json', inputs),
    /ARM_A_ATTACHMENT_DRIFT/,
  );
});

test('the exported units, scope and limitations match the source catalog and exact paginated reads through both real relay conditions', async () => {
  const { root, reviewer } = await fixture();
  const out = join(root, 'attachments');
  await writeArmAAttachments(reviewer, out);
  const exported = JSON.parse(
    await readFile(join(out, 'source-corpus.json'), 'utf8'),
  );
  for (const condition of ['mcp-generic', 'mcp-rai'] as const) {
    const relay = await createRelay({
      draft,
      sourceSnapshot,
      condition,
      runDir: join(root, condition),
    });
    try {
      assert.deepEqual(
        exported.snapshot.limitations,
        relay.bootstrap.limitations,
      );
      const read = async (request: object) => {
        const frame = await relay.submit({
          response: JSON.stringify({
            kind: 'tool-requests',
            requests: [
              {
                name: 'rai_review_source_text',
                arguments: { ...(relay.bootstrap.handle as object), request },
              },
            ],
          }),
        });
        assert.equal(frame.kind, 'tool-results');
        const [row] = frame.results as {
          result: {
            isError?: boolean;
            structuredContent: { result: Record<string, unknown> };
          };
        }[];
        assert.ok(row && !row.result.isError);
        return row.result.structuredContent.result;
      };
      const catalog = await read({ operation: 'catalog' });
      assert.deepEqual(exported.catalog, catalog.catalog);
      assert.deepEqual(exported.catalogLimitations, catalog.limitations);
      for (const unit of exported.units) {
        let start: number | null = 0;
        let text = '';
        while (start !== null) {
          const page = await read({
            operation: 'read',
            sourceId: unit.sourceId,
            start,
          });
          const window = page.window as {
            text: string;
            limitations: string[];
            sourceTextSha256: string;
          };
          text += window.text;
          assert.deepEqual(unit.limitations, window.limitations);
          assert.equal(unit.sourceTextSha256, window.sourceTextSha256);
          start = page.nextStart as number | null;
        }
        assert.equal(text, unit.text);
      }
      assert.equal(exported.units.length, sourceSnapshot.documents.length);
    } finally {
      await relay.close('test-cleanup');
    }
  }
  const access = createSnapshotSourceAccess(sourceSnapshot);
  const match = await access.resolution.resolvers.crossref!.lookupById({
    doi: '10.1234/fixture',
  });
  assert.equal(match.status, 'found');
  if (match.status === 'found')
    assert.deepEqual(exported.snapshot.records, match.records);
});

test('rejects virtual draft paths that alias or escape the destination', async () => {
  const { root, reviewer } = await fixture();
  await writeFile(
    join(reviewer, 'draft.json'),
    JSON.stringify({
      sources: { 'Main.tex': 'One.', 'main.tex': 'Two.' },
    }),
  );
  await assert.rejects(
    writeArmAAttachments(reviewer, join(root, 'out')),
    /ARM_A_INVALID_DRAFT_PATH/,
  );
});
