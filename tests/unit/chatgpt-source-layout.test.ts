import { createHash } from 'node:crypto';
import { expect, it } from 'vitest';
import { prepareManuscriptFiles } from '../../src/chatgpt-review/manuscript-files.js';
import {
  readProjectArchive,
  writeProjectArchive,
} from '../../src/chatgpt-review/project-archive.js';
import {
  chatAccessBytes,
  chatClaim,
  chatEvidence,
} from '../helpers/chatgpt-review.js';
import { createChatReviewService } from '../../src/chatgpt-review/service.js';
import { createMemoryChatReviewStore } from '../../src/chatgpt-review/state.js';
import { reviewOwner, sourceZip } from '../helpers/owned-review.js';
import { pdfFixture } from '../helpers/document-extract.js';

const signal = () => new AbortController().signal;
const hash = (bytes: Uint8Array) =>
  createHash('sha256').update(bytes).digest('hex');
const file = (filename: string, text: string | Uint8Array) => ({
  filename,
  bytes: typeof text === 'string' ? Buffer.from(text) : Buffer.from(text),
});
const main = (commands: string) =>
  '\ufeff\\documentclass{article}\r\n\\begin{document}\r\n' +
  chatClaim +
  '\r\n' +
  commands +
  '\r\n\\end{document}\r\n';
const bib =
  '\ufeff@article{known,title={Synthetic benchmark study},author={Researcher, Alex},year={2026},doi={10.0000/chat-fixture}}\r\n';
async function prepared(files: ReturnType<typeof file>[]) {
  const value = await prepareManuscriptFiles({ files }, signal());
  const entries = await readProjectArchive(value.bytes, signal());
  return {
    value,
    entries,
    byPath: new Map(entries.map((e) => [e.path, Buffer.from(e.bytes)])),
  };
}

it.each(['references(1).bib', 'references (12).bib'])(
  'recovers the actual host duplicate-name case %s without modifying BOM/CRLF or any input byte',
  async (name) => {
    const files = [
      file('main.tex', main('\\bibliography{references}')),
      file(name, bib),
      file('asset.svg', Uint8Array.of(0, 255, 5)),
    ];
    const { value, byPath } = await prepared(files);
    expect(value.state).toBe('ready');
    expect(value.issues).toEqual([]);
    expect([...byPath.keys()]).toEqual([
      'asset.svg',
      'main.tex',
      'references.bib',
    ]);
    expect(byPath.get('main.tex')).toEqual(files[0]!.bytes);
    expect(byPath.get('references.bib')).toEqual(files[1]!.bytes);
    expect(byPath.get('asset.svg')).toEqual(files[2]!.bytes);
    expect(value.sourceHashes.find((v) => v.filename === name)).toEqual({
      filename: name,
      sha256: hash(files[1]!.bytes),
      byteLength: files[1]!.bytes.length,
    });
    expect(value.sourceBindings).toEqual([
      {
        uploadedFilename: name,
        manuscriptPath: 'references.bib',
        reason: 'numeric-duplicate-basename',
        sha256: hash(files[1]!.bytes),
        byteLength: files[1]!.bytes.length,
      },
    ]);
    const again = await prepareManuscriptFiles(
      { files: [...files].reverse() },
      signal(),
    );
    expect(Buffer.from(again.bytes)).toEqual(Buffer.from(value.bytes));
    expect(again.sourceBindings).toEqual(value.sourceBindings);
  },
);

it('recovers uniquely flattened nested include and bibliography paths from literal root declarations', async () => {
  const text = main('\\input{sections/method}\r\n\\bibliography{refs/library}');
  const { value, byPath } = await prepared([
    file('main.tex', text),
    file('method.tex', 'Method text.\r\n'),
    file('library(1).bib', bib),
  ]);
  expect(value.state).toBe('ready');
  expect([...byPath.keys()]).toEqual([
    'main.tex',
    'refs/library.bib',
    'sections/method.tex',
  ]);
  expect(byPath.get('main.tex')?.toString()).toBe(text);
  expect(byPath.get('refs/library.bib')?.toString()).toBe(bib);
  expect(
    value.sourceBindings.map((v) => [
      v.uploadedFilename,
      v.manuscriptPath,
      v.reason,
    ]),
  ).toEqual([
    ['library(1).bib', 'refs/library.bib', 'numeric-duplicate-basename'],
    ['method.tex', 'sections/method.tex', 'literal-basename'],
  ]);
});

it.each([
  [
    main('\\bibliography{references}'),
    [file('references(1).bib', bib), file('references(2).bib', bib)],
  ],
  [
    main('\\bibliography{a/references,b/references}'),
    [file('references(1).bib', bib)],
  ],
  [
    main('\\bibliography{a/references}'),
    [
      file('references(1).bib', bib),
      file('unused.tex', '\\bibliography{b/references}'),
    ],
  ],
  [
    main('\\bibliography{refs}'),
    [file('refs(1).bib', bib), file('Refs.bib', bib)],
  ],
  [
    main('\\input{folder.tex/chapter}'),
    [
      file('chapter.tex', 'Section.'),
      file('folder.tex', 'Unlinked file, not a directory.'),
    ],
  ],
  [
    main('\\bibliography{a/refs}'),
    [file('refs(1).bib', bib), file('a/refs.bib/asset.bin', 'retained')],
  ],
])(
  'does not choose duplicate candidates, competing targets or alias/file-directory collisions',
  async (text, others) => {
    const files = [file('main.tex', text), ...others];
    const { value, byPath } = await prepared(files);
    expect(value.state).toBe('partial');
    expect(value.sourceBindings).toEqual([]);
    expect(value.issues.some((i) => i.code === 'AMBIGUOUS_PATH')).toBe(true);
    for (const input of files)
      expect(byPath.get(input.filename)).toEqual(input.bytes);
  },
);

it('preserves an already canonical bibliography and never moves it to a second missing target', async () => {
  const { value, byPath } = await prepared([
    file('main.tex', main('\\bibliography{references,other/references}')),
    file('references.bib', bib),
  ]);
  expect(value.state).toBe('partial');
  expect(value.sourceBindings).toEqual([]);
  expect(byPath.get('references.bib')?.toString()).toBe(bib);
  expect(byPath.has('other/references.bib')).toBe(false);
});

it.each([
  '../references',
  './references',
  '%2e%2e/references',
  '/references',
  '\\macro',
  'refs/../references',
])(
  'does not recover unsupported/traversing/dynamic target %s',
  async (target) => {
    const { value, byPath } = await prepared([
      file('main.tex', main('\\bibliography{' + target + '}')),
      file('references(1).bib', bib),
    ]);
    expect(value.sourceBindings).toEqual([]);
    expect(value.state).toBe(target.includes('%') ? 'needs-input' : 'partial');
    expect(byPath.get('references(1).bib')?.toString()).toBe(bib);
  },
);

it('does not inspect commands in comments, definitions or verbatim as binding authority', async () => {
  const text = main(
    '% \\bibliography{ghost}\r\n\\newcommand{\\fake}{\\bibliography{other/ghost}}\r\n\\begin{verbatim}\r\n\\bibliography{third/ghost}\r\n\\end{verbatim}',
  );
  const { value, byPath } = await prepared([
    file('main.tex', text),
    file('ghost(1).bib', bib),
  ]);
  expect(value.sourceBindings).toEqual([]);
  expect(byPath.has('ghost(1).bib')).toBe(true);
});

it('recovers bibliography-list members separately and retains exact unresolved missing counts', async () => {
  const { value } = await prepared([
    file('main.tex', main('\\bibliography{refs/known,missingA,missingB}')),
    file('known(1).bib', bib),
  ]);
  expect(value.sourceBindings.map((v) => v.manuscriptPath)).toEqual([
    'refs/known.bib',
  ]);
  expect(value.state).toBe('partial');
  expect(
    value.issues.filter((i) => i.code === 'MISSING_BIBLIOGRAPHY'),
  ).toHaveLength(2);
});

it('retains cycles and fails closed on root/file-relative ambiguity after restoring a parent', async () => {
  const cyclic = await prepared([
    file('main.tex', main('\\input{a}')),
    file('a(1).tex', '\\input{main}\r\n'),
  ]);
  expect(cyclic.value.sourceBindings.map((v) => v.manuscriptPath)).toEqual([
    'a.tex',
  ]);
  expect(cyclic.value.issues.some((v) => v.code === 'INCLUDE_CYCLE')).toBe(
    true,
  );
  const nested = await prepared([
    file('main.tex', main('\\input{sections/a}')),
    file('a(1).tex', '\\input{b}\r\n'),
    file('b(1).tex', 'Inner source.\r\n'),
  ]);
  expect(nested.value.state).toBe('partial');
  expect(nested.value.sourceBindings.map((v) => v.manuscriptPath)).toEqual([
    'sections/a.tex',
  ]);
  expect(nested.byPath.has('b(1).tex')).toBe(true);
  expect(nested.value.issues.some((v) => v.code === 'AMBIGUOUS_PATH')).toBe(
    true,
  );
});

it('keeps original ZIP/PDF bytes and layout untouched even when equivalent selected source would be recoverable', async () => {
  const zip = sourceZip({
    'main.tex': main('\\bibliography{references}'),
    'references(1).bib': bib,
  });
  const original = await prepareManuscriptFiles(
    { files: [file('original.zip', zip)] },
    signal(),
  );
  expect(Buffer.from(original.bytes)).toEqual(zip);
  expect(original.sourceBindings).toEqual([]);
  expect(original.state).toBe('partial');
  const pdf = pdfFixture(['Synthetic PDF.']);
  const value = await prepareManuscriptFiles(
    { files: [file('original.pdf', pdf)] },
    signal(),
  );
  expect(Buffer.from(value.bytes)).toEqual(Buffer.from(pdf));
  expect(value.sourceBindings).toEqual([]);
});

it('preserves root scope and supports bare input and literal addbibresource without guessing directories', async () => {
  const { value, byPath } = await prepared([
    file(
      'paper/main.tex',
      main(
        '\\input sections/method\r\n\\addbibresource[location=local]{refs/library.bib}',
      ),
    ),
    file('method(1).tex', 'Method.\r\n'),
    file('library.bib', bib),
  ]);
  expect(value.state).toBe('ready');
  expect([...byPath.keys()]).toEqual([
    'paper/main.tex',
    'paper/refs/library.bib',
    'paper/sections/method.tex',
  ]);
  expect(value.sourceBindings.map((v) => v.manuscriptPath)).toEqual([
    'paper/refs/library.bib',
    'paper/sections/method.tex',
  ]);
});

it('refuses a Unicode-normalized target collision without normalizing either source name or content', async () => {
  const files = [
    file('main.tex', main('\\bibliography{refs/caf\u00e9}')),
    file('caf\u00e9(1).bib', bib),
    file('refs/cafe\u0301.bib', bib),
  ];
  const { value, byPath } = await prepared(files);
  expect(value.state).toBe('partial');
  expect(value.sourceBindings).toEqual([]);
  expect(value.issues.some((i) => i.code === 'AMBIGUOUS_PATH')).toBe(true);
  for (const original of files)
    expect(byPath.get(original.filename)).toEqual(original.bytes);
});

it('does not infer a case-changing or repeated nonnumeric duplicate suffix', async () => {
  for (const filename of [
    'References(1).bib',
    'references(copy).bib',
    'references(0).bib',
  ]) {
    const { value, byPath } = await prepared([
      file('main.tex', main('\\bibliography{references}')),
      file(filename, bib),
    ]);
    expect(value.state).toBe('partial');
    expect(value.sourceBindings).toEqual([]);
    expect(byPath.has(filename)).toBe(true);
  }
});

it('does not bind when a selected malformed fragment cannot be inspected for competing declarations', async () => {
  const { value, byPath } = await prepared([
    file('main.tex', main('\\bibliography{references}')),
    file('references(1).bib', bib),
    file('fragment.tex', '\\input{broken'),
  ]);
  expect(value.sourceBindings).toEqual([]);
  expect(value.state).toBe('partial');
  expect(value.issues.some((i) => i.code === 'AMBIGUOUS_PATH')).toBe(true);
  expect(byPath.has('references(1).bib')).toBe(true);
});

it('preserves linked original bibliography/assets through actual owned review acceptance and full-project export', async () => {
  const files = [
    file('main.tex', main('\\bibliography{refs/library}')),
    file('library(1).bib', bib),
    file('asset.svg', Uint8Array.of(0, 255, 8)),
  ];
  const { value } = await prepared(files);
  const access = await chatAccessBytes('latex', value.bytes);
  const service = createChatReviewService({
    snapshots: {
      async getCurrentReviewSnapshot() {
        return structuredClone(access);
      },
    },
    store: createMemoryChatReviewStore(),
    evidence: {
      async search() {
        return [chatEvidence];
      },
    },
  });
  const opened = await service.open(
    reviewOwner,
    { projectId: access.project.id, snapshotId: access.snapshot.id },
    signal(),
  );
  const work = await service.work(
    reviewOwner,
    { handle: opened.ref.handle },
    signal(),
  );
  expect(work.batch).not.toBeNull();
  const assessed = await service.record(
    reviewOwner,
    {
      handle: opened.ref.handle,
      expectedVersion: opened.ref.version,
      batchId: work.batch!.id,
      assessments: work.batch!.units.map((u) => ({
        unitId: u.id,
        findings: u.passage.text.includes(chatClaim)
          ? [
              {
                claim: chatClaim,
                kind: 'uncited-claim',
                reason: 'Synthetic evidence test.',
                ambiguous: false,
              },
            ]
          : [],
      })),
    },
    signal(),
  );
  const read = await service.source(
    reviewOwner,
    { handle: opened.ref.handle, searchTerms: 'synthetic benchmark' },
    signal(),
  );
  const proposed = await service.propose(
    reviewOwner,
    {
      handle: opened.ref.handle,
      expectedVersion: read.panel.ref.version,
      findingId: assessed.findings[0]!.id,
      question: 'Synthetic support?',
      evidence: [
        {
          receiptId: read.passages[0]!.id,
          quote: chatEvidence.text,
          support: 'supported',
          grounds: 'Controlled synthetic match.',
        },
      ],
      stopReason: 'settled',
    },
    signal(),
  );
  expect(proposed.findings[0]!.proposal).toMatchObject({ canAccept: true });
  const accepted = await service.decide(
    reviewOwner,
    {
      handle: opened.ref.handle,
      expectedVersion: proposed.ref.version,
      findingId: assessed.findings[0]!.id,
      action: 'accept',
      idempotencyKey: 'layout-export-controlled',
    },
    signal(),
  );
  const exported = await service.export(
    reviewOwner,
    { handle: opened.ref.handle, kind: 'corrected-project-zip' },
    signal(),
  );
  const entries = await readProjectArchive(exported.bytes, signal());
  const byPath = new Map(entries.map((e) => [e.path, Buffer.from(e.bytes)]));
  expect([...byPath.keys()]).toEqual([
    'asset.svg',
    'main.tex',
    'refs/library.bib',
  ]);
  expect(byPath.get('refs/library.bib')).toEqual(files[1]!.bytes);
  expect(byPath.get('asset.svg')).toEqual(files[2]!.bytes);
  expect(byPath.get('main.tex')?.toString()).toContain('\\cite{known}');
  expect(byPath.get('main.tex')?.toString().replace(' \\cite{known}', '')).toBe(
    files[0]!.bytes.toString(),
  );
  expect(Buffer.from(writeProjectArchive(entries))).toEqual(
    Buffer.from(exported.bytes),
  );
  expect(accepted.counts.accepted).toBe(1);
});
