/** Spans are half-open UTF-16 string offsets; source is never normalized. */
export interface Span {
  readonly start: number;
  readonly end: number;
}
export interface Field {
  readonly name: string;
  readonly span: Span;
  readonly valueSpan: Span;
  readonly separatorSpan: Span | null;
  readonly expression: string;
}
export interface Entry {
  readonly type: string;
  readonly key: string;
  readonly span: Span;
  readonly keySpan: Span;
  readonly fields: readonly Field[];
  /** Includes shadowed fields, in original source order. */
  readonly allFields: readonly Field[];
}
export interface BibtexWarning {
  readonly code: 'DUPLICATE_ENTRY' | 'DUPLICATE_FIELD';
  readonly offset: number;
  readonly line: number;
  readonly column: number;
  readonly message: string;
}
export interface Document {
  readonly source: string;
  readonly entries: readonly Entry[];
  /** Includes shadowed entries, for diagnostics/blinding; entries is first-wins. */
  readonly allEntries: readonly Entry[];
  readonly warnings: readonly BibtexWarning[];
  readonly directives: readonly { kind: string; span: Span }[];
}
export interface BibtexError {
  code: 'MALFORMED' | 'LIMIT' | 'NOT_FOUND' | 'DUPLICATE' | 'INVALID_INPUT';
  line: number;
  column: number;
  offset: number;
  message: string;
}
export type ParseResult =
  { ok: true; document: Document } | { ok: false; error: BibtexError };
class Failure extends Error {
  constructor(
    readonly code: BibtexError['code'],
    readonly offset: number,
    message: string,
  ) {
    super(message);
  }
}
const maxBytes = 2 * 1024 * 1024;
function error(source: string, failure: Failure): ParseResult {
  const before = source.slice(0, failure.offset);
  const lines = before.split(/\r\n|\r|\n/);
  return {
    ok: false,
    error: {
      code: failure.code,
      offset: failure.offset,
      line: lines.length,
      column: lines.at(-1)!.length + 1,
      message: failure.message,
    },
  };
}
export function parse(source: string): ParseResult {
  if (typeof source !== 'string')
    return error('', new Failure('INVALID_INPUT', 0, 'Expected text'));
  if (Buffer.byteLength(source, 'utf8') > maxBytes)
    return error('', new Failure('LIMIT', 0, 'Input exceeds byte limit'));
  let i = 0;
  const entries: Entry[] = [],
    directives: { kind: string; span: Span }[] = [];
  const keys = new Set<string>();
  const warnings: BibtexWarning[] = [];
  const warn = (
    code: BibtexWarning['code'],
    offset: number,
    message: string,
  ) => {
    if (warnings.length >= 1000)
      throw new Failure('LIMIT', offset, 'Too many duplicate warnings');
    const lines = source.slice(0, offset).split(/\r\n|\r|\n/);
    warnings.push({
      code,
      offset,
      line: lines.length,
      column: lines.at(-1)!.length + 1,
      message,
    });
  };
  const fail = (message: string): never => {
    throw new Failure('MALFORMED', i, message);
  };
  const skip = () => {
    while (i < source.length) {
      if (/\s/.test(source[i]!)) {
        i++;
        continue;
      }
      if (source[i] === '%') {
        while (i < source.length && source[i] !== '\n' && source[i] !== '\r')
          i++;
        continue;
      }
      break;
    }
  };
  const name = () => {
    const start = i;
    while (i < source.length && /[A-Za-z0-9_:+\-]/.test(source[i]!)) i++;
    if (i === start) fail('Expected identifier');
    return source.slice(start, i);
  };
  const group = (quoted: boolean) => {
    i++;
    let depth = quoted ? 0 : 1;
    while (i < source.length) {
      const c = source[i++]!;
      if (c === '\\') {
        if (i < source.length) i++;
        continue;
      }
      if (c === '{') {
        if (++depth > 256)
          throw new Failure('LIMIT', i - 1, 'Nesting exceeds limit');
      } else if (c === '}') {
        depth--;
        if (depth < 0) fail('Unbalanced value');
        if (!quoted && depth === 0) return;
      } else if (quoted && c === '"' && depth === 0) return;
    }
    fail('Unterminated value');
  };
  const value = (close: string) => {
    const start = i;
    for (;;) {
      if (source[i] === '{') group(false);
      else if (source[i] === '"') group(true);
      else {
        const atom = i;
        while (
          i < source.length &&
          !/[\s,#{}()"%@=]/.test(source[i]!) &&
          source[i] !== close
        )
          i++;
        if (atom === i) fail('Expected value');
      }
      const end = i;
      skip();
      if (source[i] !== '#') return { start, end };
      i++;
      skip();
    }
  };
  try {
    while (i < source.length) {
      if (source[i] === '%') {
        while (i < source.length && source[i] !== '\n' && source[i] !== '\r')
          i++;
        continue;
      }
      if (source[i] !== '@') {
        i++;
        continue;
      }
      if (entries.length + directives.length >= 20_000)
        throw new Failure('LIMIT', i, 'Too many entries');
      const start = i++;
      const type = name().toLowerCase();
      skip();
      const open = source[i];
      if (open !== '{' && open !== '(') fail('Expected entry delimiter');
      const close = open === '{' ? '}' : ')';
      i++;
      skip();
      if (type === 'comment') {
        let depth = 1;
        while (i < source.length && depth) {
          const c = source[i++]!;
          if (c === '\\') {
            if (i < source.length) i++;
          } else if (c === open) {
            if (++depth > 256)
              throw new Failure('LIMIT', i - 1, 'Nesting exceeds limit');
          } else if (c === close) depth--;
        }
        if (depth) fail('Unterminated comment');
        directives.push({ kind: type, span: { start, end: i } });
        continue;
      }
      if (type === 'preamble') {
        value(close);
        if (source[i] === ',') {
          i++;
          skip();
        }
        if (source[i] !== close) fail('Expected preamble end');
        i++;
        directives.push({ kind: type, span: { start, end: i } });
        continue;
      }
      let key = '',
        keySpan = { start: i, end: i };
      if (type !== 'string') {
        const keyStart = i;
        while (i < source.length && !/[\s,{}()=#"@%]/.test(source[i]!)) i++;
        if (i === keyStart) fail('Expected citation key');
        key = source.slice(keyStart, i);
        keySpan = { start: keyStart, end: i };
        skip();
        if (keys.has(key))
          warn(
            'DUPLICATE_ENTRY',
            keyStart,
            'Later entry is shadowed by the first citation key',
          );
        keys.add(key);
        if (source[i] === close) {
          i++;
          entries.push({
            type,
            key,
            keySpan,
            span: { start, end: i },
            fields: [],
            allFields: [],
          });
          continue;
        }
        if (source[i] !== ',') fail('Expected comma after key');
        i++;
        skip();
      }
      const fields: Field[] = [];
      const allFields: Field[] = [];
      const names = new Set<string>();
      while (source[i] !== close) {
        if (i >= source.length) fail('Unterminated entry');
        const fieldStart = i,
          fieldName = name();
        skip();
        const duplicate = names.has(fieldName.toLowerCase());
        if (duplicate)
          warn(
            'DUPLICATE_FIELD',
            fieldStart,
            'Later field is shadowed by the first field',
          );
        names.add(fieldName.toLowerCase());
        if (source[i] !== '=') fail('Expected field assignment');
        i++;
        skip();
        const valueSpan = value(close);
        const fieldEnd = valueSpan.end;
        let separatorSpan: Span | null = null;
        if (source[i] === ',') {
          separatorSpan = { start: i, end: i + 1 };
          i++;
          skip();
        } else if (source[i] !== close) fail('Expected comma between fields');
        const field = {
          name: fieldName,
          span: { start: fieldStart, end: fieldEnd },
          valueSpan,
          separatorSpan,
          expression: source.slice(valueSpan.start, valueSpan.end),
        };
        allFields.push(field);
        if (!duplicate) fields.push(field);
        if (allFields.length > 4096)
          throw new Failure('LIMIT', i, 'Too many fields');
      }
      i++;
      if (type === 'string')
        directives.push({ kind: type, span: { start, end: i } });
      else {
        entries.push({
          type,
          key,
          keySpan,
          span: { start, end: i },
          fields,
          allFields,
        });
      }
      if (entries.length + directives.length > 20_000)
        throw new Failure('LIMIT', i, 'Too many entries');
    }
    const seen = new Set<string>();
    const effective = entries.filter((entry) => {
      if (seen.has(entry.key)) return false;
      seen.add(entry.key);
      return true;
    });
    return {
      ok: true,
      document: {
        source,
        entries: effective,
        allEntries: entries,
        directives,
        warnings,
      },
    };
  } catch (cause) {
    if (cause instanceof Failure) return error(source, cause);
    throw cause;
  }
}
export const write = (document: Document): string => document.source;
const newline = (source: string) =>
  source.includes('\r\n') ? '\r\n' : source.includes('\r') ? '\r' : '\n';
function edit(
  document: Document,
  changes: { span: Span; text: string }[],
): ParseResult {
  let source = document.source;
  for (const change of changes.sort((a, b) => b.span.start - a.span.start))
    source =
      source.slice(0, change.span.start) +
      change.text +
      source.slice(change.span.end);
  return parse(source);
}
function missing(document: Document): ParseResult {
  return error(
    document.source,
    new Failure('NOT_FOUND', 0, 'Entry or field not found'),
  );
}
export function setField(
  document: Document,
  key: string,
  name: string,
  expression: string,
): ParseResult {
  const entry = document.entries.find((entry) => entry.key === key);
  if (!entry) return missing(document);
  if (!/^[A-Za-z][A-Za-z0-9_:+\-]*$/.test(name))
    return error('', new Failure('INVALID_INPUT', 0, 'Invalid field name'));
  const checked = parse(`@misc{check, ${name} = ${expression}}`);
  if (
    !checked.ok ||
    checked.document.allEntries.length !== 1 ||
    checked.document.entries[0]!.allFields.length !== 1 ||
    checked.document.entries[0]!.fields[0]!.expression !== expression
  )
    return error(
      '',
      new Failure(
        'INVALID_INPUT',
        0,
        'Expected one complete BibTeX value expression',
      ),
    );
  const field = entry.fields.find(
    (field) => field.name.toLowerCase() === name.toLowerCase(),
  );
  if (field)
    return edit(document, [{ span: field.valueSpan, text: expression }]);
  const changes = [
    {
      span: { start: entry.span.end - 1, end: entry.span.end - 1 },
      text: `${newline(document.source)}  ${name} = ${expression},${newline(document.source)}`,
    },
  ];
  const last = entry.allFields.at(-1);
  if (last && !last.separatorSpan)
    changes.push({
      span: { start: last.valueSpan.end, end: last.valueSpan.end },
      text: ',',
    });
  // Entries written as @misc{key} need their key/field separator too.
  if (
    !entry.fields.length &&
    !document.source
      .slice(entry.keySpan.end, entry.span.end - 1)
      .replace(/%[^\r\n]*/g, '')
      .includes(',')
  )
    changes.push({
      span: { start: entry.keySpan.end, end: entry.keySpan.end },
      text: ',',
    });
  return edit(document, changes);
}
export function removeField(
  document: Document,
  key: string,
  name: string,
): ParseResult {
  const field = document.entries
    .find((entry) => entry.key === key)
    ?.fields.find((field) => field.name.toLowerCase() === name.toLowerCase());
  return field
    ? edit(document, [
        { span: field.span, text: '' },
        ...(field.separatorSpan
          ? [{ span: field.separatorSpan, text: '' }]
          : []),
      ])
    : missing(document);
}
export function renameKey(
  document: Document,
  key: string,
  replacement: string,
): ParseResult {
  const entry = document.entries.find((entry) => entry.key === key);
  if (!entry) return missing(document);
  if (!replacement || /[\s,{}()=#"@%\x00-\x1f]/.test(replacement))
    return error('', new Failure('INVALID_INPUT', 0, 'Invalid citation key'));
  if (document.entries.some((e) => e.key === replacement && e !== entry))
    return error('', new Failure('DUPLICATE', 0, 'Duplicate citation key'));
  return edit(document, [{ span: entry.keySpan, text: replacement }]);
}
export function removeEntry(document: Document, key: string): ParseResult {
  const entry = document.entries.find((entry) => entry.key === key);
  return entry
    ? edit(document, [{ span: entry.span, text: '' }])
    : missing(document);
}
export function addEntry(document: Document, source: string): ParseResult {
  const checked = parse(source);
  if (
    !checked.ok ||
    checked.document.allEntries.length !== 1 ||
    checked.document.directives.length ||
    checked.document.warnings.length
  )
    return error('', new Failure('INVALID_INPUT', 0, 'Expected one entry'));
  if (
    document.entries.some(
      (entry) => entry.key === checked.document.entries[0]!.key,
    )
  )
    return error('', new Failure('DUPLICATE', 0, 'Duplicate citation key'));
  return parse(
    document.source +
      (document.source && !/[\r\n]$/.test(document.source)
        ? newline(document.source)
        : '') +
      source,
  );
}
