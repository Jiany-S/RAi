import { createHash } from 'node:crypto';
import { expect, it } from 'vitest';
import { projectSourceNavigation } from '../../evals/agents/source-navigation.js';
import { createSourceCorpus } from '../../src/references/retrieval/source-corpus.js';
import type { AuthorizedSourceDocument } from '../../src/references/retrieval/source-corpus.js';

const snapshot = (
  sourceId: string,
  text: string,
): AuthorizedSourceDocument => ({
  sourceId,
  work: 'arxiv:1407.3561v1',
  text,
  authorization: 'operator-selected',
});

const sha256 = (text: string) =>
  createHash('sha256').update(text).digest('hex');

function project(input: Parameters<typeof projectSourceNavigation>[0]) {
  const result = projectSourceNavigation(input);
  if (!result.ok) throw new Error(result.code);
  return result;
}

it('starts exact source-local reads at trimmed headings after mixed newlines and astral text', () => {
  const text = [
    '\uFEFF \tAbstract  \r\nA prose sentinel 😀\r\n',
    '\t3.7.2 Human Friendly Names \f IV. Résultats 🌱\t\u2028',
    '\u00A0Data / code availability \rReferences\n',
    'Introduction extended\n3.2 ordinary lower-case prose\n7. A numbered sentence.\n',
  ].join('');
  const source = {
    ...snapshot('source-a', text),
    work: 'doi:10.1234/Example',
    page: 12,
    section: ' Extracted pages ',
    role: 'synthesis' as const,
  };
  const { value } = project({ documents: [source] });
  expect(value.offsetUnit).toBe('utf16');
  expect(value.headings.map((heading) => heading.text)).toEqual([
    'Abstract',
    '3.7.2 Human Friendly Names',
    'IV. Résultats 🌱',
    'Data / code availability',
    'References',
  ]);
  expect(JSON.stringify(value)).not.toContain('A prose sentinel');

  const corpus = createSourceCorpus([source]);
  for (const heading of value.headings) {
    const metadata = value.sources.find(
      ({ sourceId }) => sourceId === heading.sourceId,
    );
    expect(metadata).toMatchObject({
      sourceId: source.sourceId,
      work: 'doi:10.1234/example',
      sourceTextSha256: sha256(text),
      kind: 'source-text',
      authorization: 'operator-selected',
      availableScope: 'supplied-text-unit',
      page: 12,
      section: 'Extracted pages',
      role: 'synthesis',
    });
    expect(heading.start).toBe(text.indexOf(heading.text));
    expect(text.slice(heading.start, heading.end)).toBe(heading.text);
    const { window } = corpus.read({
      sourceId: source.sourceId,
      start: heading.start,
    });
    expect(window?.text.startsWith(heading.text)).toBe(true);
    expect(window?.sourceTextSha256).toBe(metadata?.sourceTextSha256);
  }
});

it('preserves source order, pinned versions and abstract-only scope for identical headings', () => {
  const first = snapshot('first', 'Study background\nMethods');
  const second = {
    ...snapshot('second', 'Methods\nThe abstract text describes a design.'),
    work: 'arxiv:1407.3561v2',
    authorization: 'open-license' as const,
    kind: 'abstract' as const,
  };
  const { value } = project({ documents: [second, first] });

  expect(value.sourceTextBytesInspected).toBe(
    Buffer.byteLength(second.text + first.text),
  );
  expect(value.headings).toEqual([
    { sourceId: 'second', start: 0, end: 7, text: 'Methods' },
    { sourceId: 'first', start: 17, end: 24, text: 'Methods' },
  ]);
  expect(value.sources).toMatchObject([
    {
      sourceId: 'second',
      work: second.work,
      sourceTextSha256: sha256(second.text),
      kind: 'abstract',
      authorization: 'open-license',
      counts: { headingsIncluded: 1 },
    },
    {
      sourceId: 'first',
      work: first.work,
      sourceTextSha256: sha256(first.text),
      kind: 'source-text',
      authorization: 'operator-selected',
      counts: { headingsIncluded: 1 },
    },
  ]);
});

it('returns whole entries under the UTF-8 JSON cap and accounts for each dropped heading', () => {
  const documents = [
    snapshot('first', 'Abstract\nDiscussion'),
    snapshot(
      'second',
      [
        'Methods',
        `2.1 Accents é ${'😀'.repeat(25)}`,
        `2.2 More ${'😀'.repeat(25)}`,
      ].join('\n'),
    ),
  ];
  const full = project({ documents });
  const maxBytes = JSON.stringify(full).length;
  expect(Buffer.byteLength(JSON.stringify(full))).toBeGreaterThan(maxBytes);

  const capped = project({ documents, maxBytes });
  const { headings, counts, sources } = capped.value;
  expect(Buffer.byteLength(JSON.stringify(capped))).toBeLessThanOrEqual(
    maxBytes,
  );
  expect(headings.length).toBeGreaterThan(2);
  expect(headings).toEqual(full.value.headings.slice(0, headings.length));
  const omitted = full.value.headings.length - headings.length;
  expect(omitted).toBeGreaterThan(0);
  expect(counts).toMatchObject({
    headingsIncluded: headings.length,
    headingsOmittedByByteLimit: omitted,
    headingsOmittedByEntryLimit: 0,
  });
  expect(sources).toMatchObject([
    { counts: { headingsOmittedByByteLimit: 0 } },
    { counts: { headingsOmittedByByteLimit: omitted } },
  ]);
});

it('accounts for source, global entry and byte caps without hiding sources with no headings included', () => {
  const numbered = Array.from(
    { length: 130 },
    (_, index) => `3.${index + 1} Heading`,
  ).join('\r\n');
  const documents = [
    snapshot('a', numbered),
    snapshot('b', numbered),
    snapshot('c', numbered + '\n4. ' + 'W'.repeat(200)),
  ];
  const result = project({ documents });
  const { headings, counts, sources } = result.value;
  expect(Buffer.byteLength(JSON.stringify(result))).toBeLessThanOrEqual(10_000);
  expect(headings.length).toBeGreaterThan(0);
  expect(counts.headingsOmittedByByteLimit).toBeGreaterThan(0);
  expect(counts).toMatchObject({
    headingsMatched: 390,
    overlongLinesSkipped: 1,
    headingsOmittedByEntryLimit: 134,
    headingsOmittedByByteLimit: 256 - headings.length,
  });
  expect(
    sources.map((source) => source.counts.headingsOmittedByEntryLimit),
  ).toEqual([2, 2, 130]);
  expect(sources[2]?.counts.headingsIncluded).toBe(0);
  for (const source of sources) {
    const actual = headings.filter(
      (heading) => heading.sourceId === source.sourceId,
    ).length;
    expect(source.counts).toMatchObject({ headingsIncluded: actual });
    expect(source.counts.headingsMatched).toBe(
      actual +
        source.counts.headingsOmittedByEntryLimit +
        source.counts.headingsOmittedByByteLimit,
    );
  }
});

it('fails safely on invalid documents or impossible output limits', () => {
  const document = snapshot('source', 'Introduction');
  const invalid = [
    [document, { ...document, text: 'Methods' }],
    [{ ...document, text: '4. A broken scalar \uD800' }],
    [{ ...document, work: 'arxiv:1407.3561' }],
    [
      {
        ...document,
        get text(): string {
          throw new Error('private error details');
        },
      },
    ],
  ];
  for (const documents of invalid) {
    expect(projectSourceNavigation({ documents })).toEqual({
      ok: false,
      code: 'invalid-source-documents',
    });
  }
  expect(
    projectSourceNavigation({
      documents: [{ ...document, text: '😀'.repeat(30_001) }],
    }),
  ).toEqual({ ok: false, code: 'source-corpus-limit' });
  expect(projectSourceNavigation({ documents: [], maxBytes: 8 })).toEqual({
    ok: false,
    code: 'output-limit',
  });
  expect(projectSourceNavigation({ documents: [], maxBytes: 32_001 })).toEqual({
    ok: false,
    code: 'invalid-byte-limit',
  });
});

it('keeps offsets and hash anchored to a single captured text value', () => {
  const firstText = 'Evidence header\nDiscussion';
  let textReads = 0;
  const document = {
    ...snapshot('source', firstText),
    get text() {
      return textReads++ === 0 ? firstText : 'Discussion';
    },
  };
  const { value } = project({ documents: [document] });
  expect(value.headings).toMatchObject([
    { sourceId: 'source', text: 'Discussion', start: 16 },
  ]);
  expect(value.sources).toMatchObject([
    { sourceId: 'source', sourceTextSha256: sha256(firstText) },
  ]);
  expect(textReads).toBe(1);
});
