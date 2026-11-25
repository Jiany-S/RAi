// Small TeX source helpers for blinding (RC-05): span edits with offset
// mapping, comment removal and reading a command with its arguments.
// Literal source handling only; nothing is expanded or executed.

export interface Edit {
  start: number;
  end: number;
  text: string;
}
export interface Applied {
  text: string;
  /** New offset of an old offset, or null when the edit removed it. */
  map(offset: number): number | null;
}

/** Apply edits that do not overlap. Contained edits are dropped. */
export function applyEdits(source: string, edits: readonly Edit[]): Applied {
  const sorted = [...edits].sort((a, b) => a.start - b.start || b.end - a.end);
  const kept: Edit[] = [];
  for (const edit of sorted)
    if (!kept.length || edit.start >= kept.at(-1)!.end) kept.push(edit);
  let text = '';
  let at = 0;
  for (const edit of kept) {
    text += source.slice(at, edit.start) + edit.text;
    at = edit.end;
  }
  text += source.slice(at);
  return {
    text,
    map(offset) {
      let shift = 0;
      for (const edit of kept) {
        if (edit.end <= offset)
          shift += edit.text.length - (edit.end - edit.start);
        // The start of replaced text maps to the start of its replacement.
        else if (edit.start === offset && edit.text) break;
        else if (edit.start <= offset && edit.start !== edit.end) return null;
        else break;
      }
      return offset + shift;
    },
  };
}

export const offsetAt = (text: string, line: number, column: number) => {
  let offset = 0;
  for (let current = 1; current < line; current++) {
    const match = /\r\n|\r|\n/.exec(text.slice(offset));
    if (!match) return -1;
    offset += match.index + match[0].length;
  }
  return offset + column - 1;
};

const VERBATIM = new Set([
  'verbatim',
  'verbatim*',
  'Verbatim',
  'lstlisting',
  'minted',
]);
const isLetter = (c: string | undefined) =>
  c !== undefined && /[A-Za-z]/.test(c);

/** Name of the command whose backslash is at `at`; empty for `\%`, `\\` etc. */
export function commandName(text: string, at: number) {
  let end = at + 1;
  while (isLetter(text[end])) end++;
  return text.slice(at + 1, end);
}

function lineEnd(text: string, from: number) {
  let end = from;
  while (end < text.length && text[end] !== '\n' && text[end] !== '\r') end++;
  return end;
}
function afterNewline(text: string, at: number) {
  if (text[at] === '\r' && text[at + 1] === '\n') return at + 2;
  return at < text.length ? at + 1 : at;
}

/** `\begin{name}` at `at`: the environment name and the offset after it. */
function environmentAt(text: string, at: number) {
  const match = /^\\(?:begin|end)\s*\{([^{}]*)\}/.exec(
    text.slice(at, at + 200),
  );
  return match ? { name: match[1]!, end: at + match[0].length } : null;
}

/**
 * Edits that remove what TeX never typesets: `%` comments, `comment`
 * environments and simple `\iffalse ... \fi` blocks. A `%` that ends a line
 * of code stays, because it also suppresses the line break's space.
 */
export function commentEdits(text: string): Edit[] {
  const edits: Edit[] = [];
  let i = 0;
  while (i < text.length) {
    const c = text[i]!;
    if (c === '%') {
      const end = lineEnd(text, i);
      let lineStart = i;
      while (lineStart > 0 && !'\r\n'.includes(text[lineStart - 1]!))
        lineStart--;
      if (text.slice(lineStart, i).trim() === '')
        edits.push({
          start: lineStart,
          end: afterNewline(text, end),
          text: '',
        });
      else if (end > i + 1) edits.push({ start: i + 1, end, text: '' });
      i = afterNewline(text, end);
      continue;
    }
    if (c !== '\\') {
      i++;
      continue;
    }
    const name = commandName(text, i);
    if (!name) {
      i += 2;
      continue;
    }
    if (name === 'verb') {
      let at = i + 5;
      if (text[at] === '*') at++;
      const close = text.indexOf(text[at]!, at + 1);
      i = close < 0 ? text.length : close + 1;
      continue;
    }
    if (name === 'begin') {
      const environment = environmentAt(text, i);
      if (
        environment &&
        (VERBATIM.has(environment.name) || environment.name === 'comment')
      ) {
        const closing = `\\end{${environment.name}}`;
        const close = text.indexOf(closing, environment.end);
        const end = close < 0 ? text.length : close + closing.length;
        if (environment.name === 'comment')
          edits.push({ start: i, end, text: '' });
        i = end;
        continue;
      }
    }
    if (name === 'iffalse') {
      // Only a block with no conditional inside: nesting is not evaluated.
      let at = i + 8;
      let end = -1;
      while (at < text.length) {
        const next = text.indexOf('\\', at);
        if (next < 0) break;
        const inner = commandName(text, next);
        if (inner === 'fi') {
          end = next + 3;
          break;
        }
        if (inner.startsWith('if')) break;
        at = next + Math.max(2, inner.length + 1);
      }
      if (end > 0) {
        edits.push({ start: i, end, text: '' });
        i = end;
        continue;
      }
    }
    i += name.length + 1;
  }
  return edits;
}

export interface Argument {
  kind: 'optional' | 'required';
  /** Span including the delimiters. */
  start: number;
  end: number;
}
export interface Command {
  name: string;
  start: number;
  /** End of the last argument, or of the name when there is none. */
  end: number;
  args: Argument[];
}

function closeGroup(text: string, open: number, left: string, right: string) {
  let depth = 0;
  for (let i = open; i < text.length; i++) {
    const c = text[i]!;
    if (c === '\\') i++;
    else if (c === '{') depth++;
    else if (c === '}') {
      depth--;
      if (left === '{' && depth === 0) return i + 1;
      if (depth < 0) return -1;
    } else if (left === '[' && c === right && depth === 0) return i + 1;
  }
  return -1;
}

/** The command at `at` with every `[optional]` and `{required}` argument. */
export function readCommand(text: string, at: number): Command {
  const name = commandName(text, at);
  let end = at + 1 + name.length;
  if (text[end] === '*') end++;
  const args: Argument[] = [];
  for (;;) {
    let next = end;
    // Arguments may follow after spaces and one line break, not a blank line.
    const gap = /^[ \t]*(?:\r\n|\r|\n)?[ \t]*/.exec(text.slice(next))![0];
    next += gap.length;
    const open = text[next];
    if (open !== '{' && open !== '[') break;
    const close = closeGroup(text, next, open, open === '{' ? '}' : ']');
    if (close < 0) break;
    args.push({
      kind: open === '{' ? 'required' : 'optional',
      start: next,
      end: close,
    });
    end = close;
  }
  return { name, start: at, end, args };
}

/** Every command in source order, skipping escaped characters. */
export function* commands(
  text: string,
): Generator<{ name: string; at: number }> {
  let i = 0;
  while (i < text.length) {
    const next = text.indexOf('\\', i);
    if (next < 0) return;
    const name = commandName(text, next);
    if (name) yield { name, at: next };
    i = next + Math.max(2, name.length + 1);
  }
}
