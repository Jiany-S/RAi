import { expect, it } from 'vitest';
import {
  parse,
  write,
  setField,
  removeField,
  renameKey,
  addEntry,
  removeEntry,
  type ParseResult,
} from '../../../src/references/bibtex/index.js';
it('reparses spans after sequential edits and preserves CRLF on insertion', () => {
  let document = doc(parse('@misc{a,title={old},year=2025}\r\n@misc{b}'));
  document = doc(setField(document, 'a', 'title', '{A much longer title}'));
  document = doc(renameKey(document, 'a', 'renamed'));
  document = doc(removeField(document, 'renamed', 'year'));
  document = doc(setField(document, 'b', 'note', '{added}'));
  expect(write(document)).toBe(
    '@misc{renamed,title={A much longer title},}\r\n@misc{b,\r\n  note = {added},\r\n}',
  );
});
it.each(['\r', '\r\n', '\n'])(
  'reports line numbers for newline %j',
  (newline) => {
    const result = parse('% comment' + newline + '@misc{a,year=}');
    expect(result).toMatchObject({ ok: false, error: { line: 2 } });
  },
);
it('preserves comments between a removed field value and its comma', () => {
  const document = doc(
    parse('@misc{a,title={old} % keep this comment\n,year=2026}'),
  );
  expect(write(doc(removeField(document, 'a', 'title')))).toBe(
    '@misc{a, % keep this comment\nyear=2026}',
  );
});
function doc(result: ParseResult) {
  if (!result.ok) throw new Error(JSON.stringify(result.error));
  return result.document;
}
it.each(['\n', '\r\n', '\r'])(
  'inserts an actual key separator when only comment commas exist with %j',
  (eol) => {
    const source = '@misc{key % preserved comma, in comment' + eol + '}';
    const document = doc(
      setField(doc(parse(source)), 'key', 'title', '{Synthetic title}'),
    );
    expect(document.source).toBe(
      '@misc{key, % preserved comma, in comment' +
        eol +
        eol +
        '  title = {Synthetic title},' +
        eol +
        '}',
    );
    expect(document.entries[0]!.fields[0]!.expression).toBe(
      '{Synthetic title}',
    );
    expect(source).toContain('key % preserved');
  },
);
it.each(['\n', '\r\n', '\r'])(
  'preserves an existing separator after key comments with %j',
  (eol) => {
    const source = '@misc{key % preserved comma, in comment' + eol + ',}';
    const document = doc(
      setField(doc(parse(source)), 'key', 'title', '{Synthetic title}'),
    );
    expect(document.source).toBe(
      source.slice(0, -1) + eol + '  title = {Synthetic title},' + eol + '}',
    );
    expect(document.entries[0]!.fields).toHaveLength(1);
  },
);
const syntax =
  '% synthetic engineering fixture\r\n@string{conf = "IC" # {LR}}\r\n@comment{ignored {nested} text}\r\n@preamble{"prefix" # conf}\r\n@Article{one,\r\n TITLE = {Café {Nested} \\{literal\\}},\r\n author = "A {B \\" C} D",\r\n year = 2026,\r\n venue = conf # { 2026},\r\n}\r\n@misc(two, title = "Second", year=2025)\r\n';
it('round trips directives, nesting, Unicode, concatenation and CRLF byte for byte', () => {
  const document = doc(parse(syntax));
  expect(write(document)).toBe(syntax);
  expect(Buffer.from(write(document))).toEqual(Buffer.from(syntax));
  expect(document.entries.map((e) => e.key)).toEqual(['one', 'two']);
  expect(document.directives.map((d) => d.kind)).toEqual([
    'string',
    'comment',
    'preamble',
  ]);
  const field = document.entries[0]!.fields[0]!;
  expect(syntax.slice(field.valueSpan.start, field.valueSpan.end)).toBe(
    '{Café {Nested} \\{literal\\}}',
  );
});
it('changes only the original field value span and does not mutate the document', () => {
  const original = 'before\n@book{a, TITLE = {Old}, year = 2025}after';
  const document = doc(parse(original));
  expect(write(doc(setField(document, 'a', 'title', '{New}')))).toBe(
    original.replace('{Old}', '{New}'),
  );
  expect(write(document)).toBe(original);
});
it('preserves other fields and entries when removing a field', () => {
  const original = '@book{a, title={Old}, year=2025}\n@misc{b}';
  expect(write(doc(removeField(doc(parse(original)), 'a', 'title')))).toBe(
    '@book{a,  year=2025}\n@misc{b}',
  );
});
it('renames only the key, leaving matching text in values and comments intact', () => {
  expect(
    write(doc(renameKey(doc(parse('@misc{a,title={a}} % a')), 'a', 'renamed'))),
  ).toBe('@misc{renamed,title={a}} % a');
});
it.each(['@misc{a}', '@misc{a,}', '@misc{a,title={x}}', '@misc{a,title={x},}'])(
  'adds a field with valid separators to %s',
  (source) => {
    const result = doc(setField(doc(parse(source)), 'a', 'year', '2026'));
    expect(
      result.entries[0]?.fields.find((f) => f.name === 'year')?.expression,
    ).toBe('2026');
    expect(write(result)).toContain(source.includes('{x}') ? '{x}' : 'a');
  },
);
it('removes just an entry and appends a new entry without rewriting preceding bytes', () => {
  const document = doc(parse('% keep\n@misc{a}\n% between\n@misc{b}\n'));
  expect(write(doc(removeEntry(document, 'a')))).toBe(
    '% keep\n\n% between\n@misc{b}\n',
  );
  expect(write(doc(addEntry(document, '@misc{c,title={New}}')))).toBe(
    write(document) + '@misc{c,title={New}}',
  );
});
it.each([
  '@misc{a,year=}',
  '@misc{a,title={unclosed}',
  '@misc{a,title="unclosed}',
  '@misc{a,title={x} year=2026}',
  '@misc{a,title={x} # }',
  '@preamble{',
  '@comment{nested{broken}',
])('returns typed locations for malformed syntax %s', (source) => {
  const result = parse('% first line\n' + source);
  expect(result.ok).toBe(false);
  if (!result.ok) {
    expect(result.error.line).toBeGreaterThanOrEqual(2);
    expect(result.error.column).toBeGreaterThan(0);
    expect(result.error.message).not.toContain(source);
  }
});
it('treats percent within a braced/quoted value as data and comments between fields as trivia', () => {
  const document = doc(
    parse(
      '@misc{a,title={50% of tests}, % hidden @misc{no}\n note="100%",year=2026}',
    ),
  );
  expect(document.entries).toHaveLength(1);
  expect(document.entries[0]?.fields).toHaveLength(3);
});
it('rejects field/entry injection through a replacement expression', () => {
  const document = doc(parse('@misc{a,title={old}}'));
  expect(setField(document, 'a', 'title', '{x},year=9999').ok).toBe(false);
  expect(setField(document, 'a', 'title', '{x}} @misc{evil').ok).toBe(false);
});
it('rejects renaming collisions', () => {
  expect(renameKey(doc(parse('@misc{a}@misc{b}')), 'a', 'b').ok).toBe(false);
});
it('preserves duplicate entries/fields while exposing the first as effective and located warnings', () => {
  const source =
    '@misc{a,title={first},TITLE={shadowed}}\r\n@book{a,title={second}}\r\n@misc{b}';
  const document = doc(parse(source));
  expect(write(document)).toBe(source);
  expect(document.entries.map((e) => e.key)).toEqual(['a', 'b']);
  expect(document.allEntries.map((e) => e.key)).toEqual(['a', 'a', 'b']);
  expect(document.entries[0]!.fields.map((f) => f.expression)).toEqual([
    '{first}',
  ]);
  expect(document.entries[0]!.allFields.map((f) => f.expression)).toEqual([
    '{first}',
    '{shadowed}',
  ]);
  expect(document.warnings.map((w) => [w.code, w.line])).toEqual([
    ['DUPLICATE_FIELD', 1],
    ['DUPLICATE_ENTRY', 2],
  ]);
  expect(
    document.warnings.map((w) => source.slice(w.offset, w.offset + 1)),
  ).toEqual(['T', 'a']);
  expect(write(doc(setField(document, 'a', 'title', '{new}')))).toBe(
    source.replace('{first}', '{new}'),
  );
  expect(write(doc(removeEntry(document, 'a')))).toBe(
    '\r\n@book{a,title={second}}\r\n@misc{b}',
  );
  expect(
    doc(removeField(document, 'a', 'title')).entries[0]!.fields[0]!.expression,
  ).toBe('{shadowed}');
});
it('does not allow duplicate-tolerant parsing to weaken editor input validation', () => {
  const document = doc(parse('@misc{a,title={old}}'));
  expect(addEntry(document, '@misc{b}@misc{b}').ok).toBe(false);
  expect(setField(document, 'a', 'title', '{x},title={extra}').ok).toBe(false);
  expect(
    doc(parse('@misc{a,author+an={1=highlight}}')).entries[0]!.fields[0]!.name,
  ).toBe('author+an');
  expect(setField(document, 'a', 'author+an', '{1=highlight}').ok).toBe(true);
});
it('keeps malformed entry keys as hard located errors', () => {
  expect(parse('@article{{Attia,title={x}}')).toMatchObject({
    ok: false,
    error: { code: 'MALFORMED', line: 1 },
  });
});
it('inserts after the last raw duplicate field and rejects creating a shadowed new entry', () => {
  const document = doc(parse('@misc{a,title={first},TITLE={second}}'));
  expect(write(doc(setField(document, 'a', 'year', '2026')))).toBe(
    '@misc{a,title={first},TITLE={second},\n  year = 2026,\n}',
  );
  expect(addEntry(document, '@misc{a}')).toMatchObject({
    ok: false,
    error: { code: 'DUPLICATE' },
  });
  expect(addEntry(document, '@misc{b,title={first},title={second}}').ok).toBe(
    false,
  );
});
it('bounds nesting, source size and reports missing editor targets', () => {
  expect(
    parse('@misc{a,title=' + '{'.repeat(260) + 'x' + '}'.repeat(260) + '}').ok,
  ).toBe(false);
  expect(parse('x'.repeat(2 * 1024 * 1024 + 1)).ok).toBe(false);
  expect(removeEntry(doc(parse('')), 'missing')).toMatchObject({
    ok: false,
    error: { code: 'NOT_FOUND' },
  });
});
it('handles unknown entry types and string macros without evaluating TeX or macros', () => {
  const source = '@Unknown{key,title=unknownMacro # { \\input{private} },}';
  expect(write(doc(parse(source)))).toBe(source);
});
