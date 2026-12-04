import { expect, it } from 'vitest';
import { prepareManuscriptFiles } from '../../src/chatgpt-review/manuscript-files.js';
import { readProjectArchive } from '../../src/chatgpt-review/project-archive.js';
import {
  createGitHubFilesFetcher,
  gitBlobSha1,
} from '../../src/chatgpt-review/github-files.js';
import { reviewOwner, sourceZip } from '../helpers/owned-review.js';
import { pdfFixture } from '../helpers/document-extract.js';
const signal = () => new AbortController().signal;
const file = (filename: string, text: string | Uint8Array) => ({
  filename,
  bytes: typeof text === 'string' ? Buffer.from(text) : Buffer.from(text),
});
const main = (body: string) =>
  '\ufeff\\documentclass{article}\r\n\\begin{document}\r\nOriginal body.\r\n' +
  body +
  '\r\n\\end{document}\r\n';
const bib = '\ufeff@article{known,title={Synthetic source},year={2026}}\r\n';
async function inspect(files: ReturnType<typeof file>[]) {
  const result = await prepareManuscriptFiles({ files }, signal());
  const entries = await readProjectArchive(result.bytes, signal());
  for (const original of files) {
    const path =
      result.sourceBindings.find(
        (v) => v.uploadedFilename === original.filename,
      )?.manuscriptPath ?? original.filename;
    expect(Buffer.from(entries.find((v) => v.path === path)!.bytes)).toEqual(
      original.bytes,
    );
  }
  return result;
}
it.each(['assets/references.bib', 'assets/references(1).bib'])(
  'does not relocate explicitly qualified %s to another directory',
  async (name) => {
    const result = await inspect([
      file('main.tex', main('\\bibliography{refs/references}')),
      file(name, bib),
    ]);
    expect(result.sourceBindings).toEqual([]);
    expect(result.state).toBe('partial');
  },
);
it.each(['refs/references(1).bib', 'references(1).bib'])(
  'allows same-directory duplicate normalization or an unqualified flattened file %s',
  async (name) => {
    const result = await inspect([
      file('main.tex', main('\\bibliography{refs/references}')),
      file(name, bib),
    ]);
    expect(result.sourceBindings.map((v) => v.manuscriptPath)).toEqual([
      'refs/references.bib',
    ]);
    expect(result.state).toBe('ready');
  },
);
it.each([
  '\\iffalse\\bibliography{dormant/references}\\fi',
  '\\iftrue\\bibliography{dormant/references}\\fi',
  '\\ifdraft\\bibliography{dormant/references}\\else\\bibliography{other/references}\\fi',
  '\\ifcase0\\bibliography{dormant/references}\\or\\bibliography{other/references}\\else\\bibliography{third/references}\\fi',
  '\\ifnum1>0\\ifodd1\\bibliography{dormant/references}\\else\\bibliography{other/references}\\fi\\fi',
  '\\newif\\ifdraft\\ifdraft\\bibliography{dormant/references}\\fi',
  '\\iffalse\\newif\\ifdraft\\bibliography{dormant/references}\\fi',
])(
  'excludes every balanced conditional branch while retaining the next unconditional dependency: %s',
  async (body) => {
    const result = await inspect([
      file('main.tex', main(body + '\r\n\\bibliography{active/references}')),
      file('references(1).bib', bib),
    ]);
    expect(result.sourceBindings.map((v) => v.manuscriptPath)).toEqual([
      'active/references.bib',
    ]);
    expect(result.state).toBe('partial');
  },
);
it.each([
  '\\iffalse\\bibliography{references}',
  '\\iftrue\\ifdraft\\fi\\bibliography{references}',
  '\\else\\bibliography{references}',
  '\\fi\\bibliography{references}',
])(
  'keeps malformed/unbalanced conditional scope fail-closed: %s',
  async (body) => {
    const result = await inspect([
      file('main.tex', main(body)),
      file('references(1).bib', bib),
    ]);
    expect(result.sourceBindings).toEqual([]);
    expect(result.state).toBe('partial');
  },
);
it.each(['\\newif\\ifdraft', '\\newif % declaration comment\r\n\\ifdraft'])(
  'does not interpret a newif declaration as a conditional opener: %s',
  async (declaration) => {
    const result = await inspect([
      file('main.tex', main(declaration + '\r\n\\bibliography{references}')),
      file('references(1).bib', bib),
    ]);
    expect(result.sourceBindings.map((v) => v.manuscriptPath)).toEqual([
      'references.bib',
    ]);
  },
);
it.each([
  '% \\iffalse\r\n',
  '\\verb|\\iffalse|\r\n',
  '\\begin{verbatim}\r\n\\iffalse\r\n\\bibliography{dormant/references}\r\n\\end{verbatim}\r\n',
  '$\\iftrue\\fi$\r\n',
  '\\(\\iftrue\\fi\\)\r\n',
])(
  'keeps comments/verbatim or balanced math controls from hiding a following literal dependency: %s',
  async (guard) => {
    const result = await inspect([
      file('main.tex', main(guard + '\\bibliography{references}')),
      file('references(1).bib', bib),
    ]);
    expect(result.sourceBindings.map((v) => v.manuscriptPath)).toEqual([
      'references.bib',
    ]);
  },
);
it.each([
  '$\\bibliography{dormant/references}$',
  '\\(\\iffalse\\bibliography{dormant/references}\\fi\\)',
  '\\begin{equation}\\bibliography{dormant/references}\\end{equation}',
  '$\\iffalse$\\bibliography{dormant/references}\\fi',
])(
  'does not grant recovery authority to math declarations or a conditional spanning math: %s',
  async (guard) => {
    const result = await inspect([
      file('main.tex', main(guard + '\r\n\\bibliography{references}')),
      file('references(1).bib', bib),
    ]);
    expect(result.sourceBindings.map((v) => v.manuscriptPath)).toEqual([
      'references.bib',
    ]);
  },
);
it('does not recover after an unterminated math region', async () => {
  const result = await inspect([
    file('main.tex', main('$\\bibliography{references}')),
    file('references(1).bib', bib),
  ]);
  expect(result.sourceBindings).toEqual([]);
});
it('does not grant authority to a child reachable solely through a conditional include', async () => {
  const result = await inspect([
    file('main.tex', main('\\iffalse\\input{child}\\fi')),
    file('child.tex', '\\bibliography{references}\r\n'),
    file('references(1).bib', bib),
  ]);
  expect(result.sourceBindings).toEqual([]);
  expect(result.state).toBe('partial');
});
it('ignores a conditional-only child as a competing authority and retains the next unconditional dependency', async () => {
  const result = await inspect([
    file(
      'main.tex',
      main('\\iffalse\\input{child}\\fi\r\n\\bibliography{references}'),
    ),
    file('child.tex', '\\bibliography{dormant/references}\r\n'),
    file('references(1).bib', bib),
  ]);
  expect(result.sourceBindings.map((v) => v.manuscriptPath)).toEqual([
    'references.bib',
  ]);
});
it('allows a child that also has an unconditional include', async () => {
  const result = await inspect([
    file('main.tex', main('\\iffalse\\input{child}\\fi\r\n\\input{child}')),
    file('child.tex', '\\bibliography{references}\r\n'),
    file('references(1).bib', bib),
  ]);
  expect(result.sourceBindings.map((v) => v.manuscriptPath)).toEqual([
    'references.bib',
  ]);
});
it('bypasses recovery for original ZIP/PDF and pinned GitHub selected paths', async () => {
  const files = [
    file('main.tex', main('\\bibliography{refs/references}')),
    file('assets/references(1).bib', bib),
  ];
  const zip = sourceZip(
    Object.fromEntries(files.map((v) => [v.filename, v.bytes])),
  );
  const original = await prepareManuscriptFiles(
    { files: [file('ordinary.zip', zip)] },
    signal(),
  );
  expect(Buffer.from(original.bytes)).toEqual(zip);
  expect(original.sourceBindings).toEqual([]);
  const pdf = pdfFixture(['Synthetic plain PDF.']);
  expect(
    Buffer.from(
      (
        await prepareManuscriptFiles(
          { files: [file('ordinary.pdf', pdf)] },
          signal(),
        )
      ).bytes,
    ),
  ).toEqual(Buffer.from(pdf));
  const commit = 'a'.repeat(40),
    byUrl = new Map(
      files.map((v) => [
        'https://raw.githubusercontent.com/example/project/' +
          commit +
          '/' +
          v.filename,
        v.bytes,
      ]),
    );
  const project = await createGitHubFilesFetcher({
    fileFetcher: async (url) => byUrl.get(url)!,
  })(
    reviewOwner,
    {
      repository: 'https://github.com/example/project',
      commit,
      files: files.map((v) => ({
        type: 'file',
        path: v.filename,
        size: v.bytes.length,
        sha: gitBlobSha1(v.bytes),
        downloadUrl:
          'https://raw.githubusercontent.com/example/project/' +
          commit +
          '/' +
          v.filename,
      })),
    },
    signal(),
  );
  const entries = await readProjectArchive(project.bytes, signal());
  expect(entries.map((v) => v.path)).toEqual(
    files.map((v) => v.filename).sort(),
  );
  for (const original of files)
    expect(
      Buffer.from(entries.find((v) => v.path === original.filename)!.bytes),
    ).toEqual(original.bytes);
});

it.each(['\n', '\r\n', '\r'])(
  'withholds dependency authority on later lines after an included literal stop (%j)',
  async (ending) => {
    for (const stop of [
      '\\endinput',
      '{\\endinput}',
      '\\iftrue\\endinput\\fi',
      '\\ifdraft{\\endinput}\\fi',
      '\\ifdraft\\else\\endinput\\fi',
      '\\ifdraft\\ifodd1\\endinput\\fi\\fi',
    ]) {
      const result = await inspect([
        file('main.tex', main('\\input{preamble}')),
        file(
          'preamble.tex',
          stop + ending + '\\bibliography{dormant/references}' + ending,
        ),
        file('references(1).bib', bib),
      ]);
      expect(result.sourceBindings).toEqual([]);
      expect(result.state).toBe('partial');
    }
  },
);

it.each(['\\endinput', '{\\endinput}', '\\iftrue\\endinput\\fi'])(
  'retains current-line dependency continuation after %s',
  async (stop) => {
    const result = await inspect([
      file('main.tex', main('\\input{preamble}')),
      file('preamble.tex', stop + '\\bibliography{references}\n'),
      file('references(1).bib', bib),
    ]);
    expect(result.sourceBindings.map((v) => v.manuscriptPath)).toEqual([
      'references.bib',
    ]);
  },
);

it('retains last-line continuation at EOF and resumes unconditional parent declarations', async () => {
  const lastLine = await inspect([
    file('main.tex', main('\\input{preamble}')),
    file('preamble.tex', '\\endinput\\bibliography{references}'),
    file('references(1).bib', bib),
  ]);
  expect(lastLine.sourceBindings.map((v) => v.manuscriptPath)).toEqual([
    'references.bib',
  ]);
  const parent = await inspect([
    file('main.tex', main('\\input{preamble}\r\n\\bibliography{references}')),
    file(
      'preamble.tex',
      '{\\endinput}\r\n\\bibliography{dormant/references}\r\n',
    ),
    file('references(1).bib', bib),
  ]);
  expect(parent.sourceBindings.map((v) => v.manuscriptPath)).toEqual([
    'references.bib',
  ]);
});

it('does not allow a child reached only after endinput to authorize or compete for a binding', async () => {
  const files = [
    file('main.tex', main('\\input{preamble}')),
    file('preamble.tex', '\\endinput\n\\input{child}\n'),
    file('child.tex', '\\bibliography{dormant/references}\n'),
    file('references(1).bib', bib),
  ];
  const stopped = await inspect(files);
  expect(stopped.sourceBindings).toEqual([]);
  const parent = await inspect([
    file('main.tex', main('\\input{preamble}\n\\bibliography{references}')),
    ...files.slice(1),
  ]);
  expect(parent.sourceBindings.map((v) => v.manuscriptPath)).toEqual([
    'references.bib',
  ]);
});

it('allows a separate unconditional route to a child also mentioned after a stopped include', async () => {
  const result = await inspect([
    file('main.tex', main('\\input{preamble}\n\\input{child}')),
    file('preamble.tex', '\\iftrue\\endinput\\fi\n\\input{child}\n'),
    file('child.tex', '\\bibliography{references}\n'),
    file('references(1).bib', bib),
  ]);
  expect(result.sourceBindings.map((v) => v.manuscriptPath)).toEqual([
    'references.bib',
  ]);
});

it.each([
  '% \\endinput\n',
  '\\newcommand{\\stopExample}{\\endinput}\n',
  '\\verb|\\endinput|\n',
  '\\begin{verbatim}\n\\endinput\n\\end{verbatim}\n',
])(
  'ignores a masked endinput example for dependency authority: %s',
  async (harmless) => {
    const result = await inspect([
      file('main.tex', main('\\input{preamble}')),
      file('preamble.tex', harmless + '\\bibliography{references}\n'),
      file('references(1).bib', bib),
    ]);
    expect(result.sourceBindings.map((v) => v.manuscriptPath)).toEqual([
      'references.bib',
    ]);
  },
);
