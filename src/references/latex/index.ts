/** Literal LaTeX source inspection. No TeX execution or filesystem access. */
export interface Span {
  readonly start: number;
  readonly end: number;
}
export interface Location {
  readonly file: string;
  readonly line: number;
  readonly column: number;
}
export interface Warning extends Location {
  readonly code:
    | 'MISSING_INCLUDE'
    | 'MISSING_BIBLIOGRAPHY'
    | 'INCLUDE_CYCLE'
    | 'AMBIGUOUS_PATH'
    | 'UNSUPPORTED_ARGUMENT'
    | 'UNLOCATED_CITATION';
  readonly message: string;
}
export interface Citation extends Location {
  readonly key: string;
  readonly command: string;
  readonly commandSpan: Span;
  readonly keySpan: Span;
  /** This key-list group and its local notes, within a possibly plural command. */
  readonly argumentSpan: Span;
  readonly inText: boolean;
  readonly wildcard: boolean;
  readonly keyLocation: Location;
  readonly sentence: string;
  readonly sentenceTruncated: boolean;
}
export interface Project {
  readonly root: string;
  readonly sources: Readonly<Record<string, string>>;
  /** Same offsets as sources, with comments, definitions and verbatim masked. */
  readonly proseSources: Readonly<Record<string, string>>;
  readonly files: readonly string[];
  readonly bibliographies: readonly string[];
  readonly citations: readonly Citation[];
  readonly warnings: readonly Warning[];
}
export interface LatexError extends Location {
  readonly code:
    | 'INVALID_INPUT'
    | 'MALFORMED'
    | 'LIMIT'
    | 'ROOT_NOT_FOUND'
    | 'ROOT_AMBIGUOUS'
    | 'NOT_FOUND'
    | 'DUPLICATE';
  readonly message: string;
}
export type Result =
  { ok: true; project: Project } | { ok: false; error: LatexError };
export const CITATION_MARKER = '[CITATION]';
const CITATIONS = new Set([
  'cite',
  'citep',
  'citet',
  'citeauthor',
  'citeyear',
  'citealp',
  'citealt',
  'parencite',
  'textcite',
  'autocite',
  'citeyearpar',
  'shortcite',
  'citenum',
  'nocite',
  'footcite',
  'supercite',
  'fullcite',
  'cites',
  'parencites',
  'textcites',
  'autocites',
  'footcites',
  'supercites',
  'fullcites',
]);
const MULTICITES = new Set([
  'cites',
  'parencites',
  'textcites',
  'autocites',
  'footcites',
  'supercites',
  'fullcites',
]);
const HEADINGS = new Set([
  'title',
  'author',
  'chapter',
  'section',
  'subsection',
  'subsubsection',
  'paragraph',
  'subparagraph',
]);
const INCLUDES = new Set(['input', 'include', 'subfile']);
// Natbib configuration commands take style options, not bibliography keys.
// Keep this exact and case-sensitive; unfamiliar cite-like macros still warn.
const CITATION_CONFIGURATION = new Set([
  'citestyle',
  'setcitestyle',
  'citeindextrue',
  'citeindexfalse',
]);
const STRUCTURAL = new Set([
  'documentclass',
  'usepackage',
  'title',
  'author',
  'maketitle',
  'chapter',
  'section',
  'subsection',
  'subsubsection',
  'paragraph',
  'subparagraph',
  'begin',
  'end',
  'item',
  'bibliographystyle',
]);
const DEFINITIONS = new Set([
  'newcommand',
  'renewcommand',
  'providecommand',
  'DeclareRobustCommand',
]);
const VERBATIM = new Set([
  'verbatim',
  'verbatim*',
  'Verbatim',
  'lstlisting',
  'minted',
  'comment',
]);
const KEY = /^[^\s,{}()\[\]"#%'=\\~\x00-\x1f]{1,200}$/;
const own = (files: Readonly<Record<string, string>>, file: string) =>
  Object.hasOwn(files, file);
class Failure extends Error {
  constructor(
    readonly code: LatexError['code'],
    readonly file: string,
    readonly offset: number,
    message: string,
  ) {
    super(message);
  }
}
function location(file: string, source: string, offset: number): Location {
  const lines = source.slice(0, offset).split(/\r\n|\r|\n/);
  return { file, line: lines.length, column: lines.at(-1)!.length + 1 };
}
// First index whose value is >= target (or > target when after is true).
function bound(values: readonly number[], target: number, after = false) {
  let low = 0,
    high = values.length;
  while (low < high) {
    const middle = (low + high) >>> 1;
    if (values[middle]! < target || (after && values[middle] === target))
      low = middle + 1;
    else high = middle;
  }
  return low;
}
function positions(file: string, source: string) {
  const starts = [0];
  for (const match of source.matchAll(/\r\n|\r|\n/g))
    starts.push(match.index + match[0].length);
  return (offset: number): Location => {
    const index = bound(starts, offset, true) - 1;
    return { file, line: index + 1, column: offset - starts[index]! + 1 };
  };
}
function skip(text: string, i: number): number {
  while (i < text.length) {
    if (/\s/.test(text[i]!)) i++;
    else if (text[i] === '%') {
      while (i < text.length && !/[\r\n]/.test(text[i]!)) i++;
    } else break;
  }
  return i;
}
interface Group {
  start: number;
  end: number;
  contentStart: number;
  contentEnd: number;
}
function group(
  text: string,
  i: number,
  file: string,
  open = '{',
  close = '}',
): Group | null {
  if (text[i] !== open) return null;
  const start = i++;
  let depth = 1,
    braces = 0;
  while (i < text.length) {
    const c = text[i++]!;
    if (c === '\\') {
      if (i < text.length) i++;
      continue;
    }
    if (c === '%') {
      while (i < text.length && !/[\r\n]/.test(text[i]!)) i++;
      continue;
    }
    if (open !== '{') {
      if (c === '{') braces++;
      if (c === '}') braces--;
      if (braces < 0)
        throw new Failure(
          'MALFORMED',
          file,
          i - 1,
          'Unbalanced optional argument',
        );
    }
    if (braces === 0 && c === open) depth++;
    if (braces === 0 && c === close && --depth === 0)
      return { start, end: i, contentStart: start + 1, contentEnd: i - 1 };
    if (depth > 256 || braces > 256)
      throw new Failure('LIMIT', file, start, 'Argument nesting exceeds limit');
  }
  throw new Failure('MALFORMED', file, start, 'Unterminated argument');
}
function control(text: string, i: number) {
  const match = /^\\([A-Za-z@]+|[^\r\n])/.exec(text.slice(i));
  return match ? { name: match[1]!, end: i + match[0].length } : null;
}
function optional(text: string, start: number, file: string) {
  let i = skip(text, start);
  for (let n = 0; text[i] === '['; n++) {
    if (n >= 2)
      throw new Failure('MALFORMED', file, i, 'Too many optional arguments');
    i = skip(text, group(text, i, file, '[', ']')!.end);
  }
  return i;
}
/** Mask only inactive source, preserving every UTF-16 offset and line ending. */
function mask(source: string, file: string): string {
  const chars = source.split('');
  const blank = (a: number, b: number) => {
    for (let j = a; j < b; j++) if (!/[\r\n]/.test(chars[j]!)) chars[j] = ' ';
  };
  let i = 0;
  while (i < source.length) {
    if (source[i] === '%') {
      const end = skip(source, i);
      blank(i, end);
      i = end;
      continue;
    }
    if (source[i] !== '\\') {
      i++;
      continue;
    }
    const cmd = control(source, i);
    if (!cmd) {
      i++;
      continue;
    }
    const start = i;
    i = cmd.end;
    if (cmd.name === 'verb' || cmd.name === 'lstinline') {
      if (source[i] === '*') i++;
      if (cmd.name === 'lstinline') i = optional(source, i, file);
      const delimiter = source[i];
      if (!delimiter || /\s/.test(delimiter))
        throw new Failure(
          'MALFORMED',
          file,
          start,
          'Missing verbatim delimiter',
        );
      const end = source.indexOf(delimiter, i + 1);
      if (end < 0 || /[\r\n]/.test(source.slice(i + 1, end)))
        throw new Failure(
          'MALFORMED',
          file,
          start,
          'Unterminated inline verbatim',
        );
      i = end + 1;
      blank(start, i);
      continue;
    }
    if (cmd.name === 'end') {
      const arg = group(source, skip(source, i), file);
      if (
        arg &&
        source.slice(arg.contentStart, arg.contentEnd).trim() === 'document'
      ) {
        blank(arg.end, source.length);
        break;
      }
    }
    if (cmd.name === 'begin') {
      const arg = group(source, skip(source, i), file);
      if (arg) {
        const env = source.slice(arg.contentStart, arg.contentEnd);
        if (VERBATIM.has(env)) {
          const ending = new RegExp(
            '\\\\end\\s*\\{' + env.replace('*', '\\*') + '\\}',
            'g',
          );
          ending.lastIndex = arg.end;
          const end = ending.exec(source);
          if (!end)
            throw new Failure(
              'MALFORMED',
              file,
              start,
              'Unterminated verbatim environment',
            );
          i = end.index + end[0].length;
          blank(start, i);
          continue;
        }
      }
    }
    if (DEFINITIONS.has(cmd.name)) {
      if (source[i] === '*') i++;
      i = skip(source, i);
      const macro = group(source, i, file);
      if (macro) i = macro.end;
      else {
        const name = control(source, i);
        if (!name) continue;
        i = name.end;
      }
      i = optional(source, i, file);
      const body = group(source, i, file);
      if (body) {
        i = body.end;
        blank(start, i);
      }
    } else if (['def', 'gdef', 'edef', 'xdef'].includes(cmd.name)) {
      // Parameter text is not expanded; consume through the literal body.
      while (i < source.length && source[i] !== '{') i++;
      const body = group(source, i, file);
      if (body) {
        i = body.end;
        blank(start, i);
      }
    }
  }
  return chars.join('');
}
function normalize(base: string, target: string): string | null {
  if (!target || target.startsWith('/') || /[\\:{}#$\x00-\x1f]/.test(target))
    return null;
  const parts: string[] = [];
  for (const part of (base ? base + '/' + target : target).split('/')) {
    if (!part || part === '.') continue;
    if (part === '..') {
      if (!parts.length) return null;
      parts.pop();
    } else parts.push(part);
  }
  return parts.length ? parts.join('/') : null;
}
const directory = (file: string) =>
  file.includes('/') ? file.slice(0, file.lastIndexOf('/')) : '';
/** Literal root/file-relative candidates only; callers must still enforce their path policy. */
export function sourcePathCandidates(
  root: string,
  current: string,
  target: string,
  extension: string,
): string[] {
  target = target.trim();
  if (!target.toLowerCase().endsWith(extension)) target += extension;
  return [
    ...new Set(
      [
        normalize(directory(root), target),
        normalize(directory(current), target),
      ].filter((path): path is string => path !== null),
    ),
  ];
}

/** Resolve an in-memory literal include using locate's ambiguity and path rules. */
export function resolveTexInclude(
  project: Project,
  current: string,
  target: string,
): string | undefined {
  const found = sourcePathCandidates(
    project.root,
    current,
    target,
    '.tex',
  ).filter((path) => own(project.sources, path));
  return found.length === 1 ? found[0] : undefined;
}
interface Token {
  key: string;
  span: Span;
  argumentSpan: Span;
}
interface Command {
  name: string;
  span: Span;
  tokens: Token[];
}
interface Analysis {
  text: string;
  commands: Command[];
  barriers: number[];
}

/** Read literal commands; dynamic TeX paths/macros are never evaluated. */
export function locate(
  sources: Readonly<Record<string, string>>,
  options: { root?: string } = {},
): Result {
  try {
    if (!sources || typeof sources !== 'object' || Array.isArray(sources))
      throw new Failure(
        'INVALID_INPUT',
        '',
        0,
        'Expected a project source map',
      );
    const names = Object.keys(sources);
    if (names.length > 1000)
      throw new Failure('LIMIT', '', 0, 'Too many project files');
    let bytes = 0;
    for (const name of names) {
      if (normalize('', name) !== name || typeof sources[name] !== 'string')
        throw new Failure(
          'INVALID_INPUT',
          name,
          0,
          'Expected relative POSIX paths and text',
        );
      const size = Buffer.byteLength(sources[name]!, 'utf8');
      bytes += size;
      if (size > 2 * 1024 * 1024 || bytes > 20 * 1024 * 1024)
        throw new Failure(
          'LIMIT',
          name,
          0,
          'Project source exceeds byte limit',
        );
    }
    const texts = new Map<string, string>();
    const masked = (name: string) => {
      let text = texts.get(name);
      if (text === undefined) {
        text = mask(sources[name]!, name);
        texts.set(name, text);
      }
      return text;
    };
    let root = options.root;
    if (root !== undefined && (!own(sources, root) || !root.endsWith('.tex')))
      throw new Failure(
        'ROOT_NOT_FOUND',
        '',
        0,
        'Selected root is not a project TeX file',
      );
    if (root === undefined) {
      const roots: string[] = [],
        subfiles: string[] = [];
      for (const name of names.filter((n) => n.endsWith('.tex'))) {
        let text: string;
        try {
          text = masked(name);
        } catch (e) {
          if (e instanceof Failure) continue;
          throw e;
        }
        for (let i = 0; i < text.length; i++) {
          if (text[i] !== '\\') continue;
          const cmd = control(text, i);
          if (!cmd) continue;
          i = cmd.end - 1;
          if (cmd.name !== 'documentclass') continue;
          const at = optional(text, cmd.end, name),
            arg = group(text, at, name);
          if (arg)
            (text.slice(arg.contentStart, arg.contentEnd).trim() === 'subfiles'
              ? subfiles
              : roots
            ).push(name);
          break;
        }
      }
      const candidates = roots.length ? roots : subfiles;
      if (candidates.length !== 1)
        throw new Failure(
          candidates.length ? 'ROOT_AMBIGUOUS' : 'ROOT_NOT_FOUND',
          '',
          0,
          'Select exactly one project root',
        );
      root = candidates[0]!;
    }
    const selectedRoot = root;
    const warnings: Warning[] = [],
      visited = new Set<string>(),
      stack = new Set<string>();
    const bibliography = new Set<string>(),
      analyses = new Map<string, Analysis>();
    const positionCache = new Map<string, ReturnType<typeof positions>>();
    const positionIn = (name: string, at: number) => {
      let position = positionCache.get(name);
      if (!position) {
        position = positions(name, sources[name]!);
        positionCache.set(name, position);
      }
      return position(at);
    };
    let totalCitations = 0;
    const warn = (
      code: Warning['code'],
      message: string,
      name: string,
      at: number,
    ) => {
      if (warnings.length >= 1000)
        throw new Failure('LIMIT', name, at, 'Too many project warnings');
      warnings.push({ code, message, ...positionIn(name, at) });
    };
    const resolve = (
      target: string,
      ext: string,
      current: string,
      at: number,
    ) => {
      const candidates = sourcePathCandidates(
        selectedRoot,
        current,
        target,
        ext,
      );
      if (!candidates.length) {
        warn(
          'UNSUPPORTED_ARGUMENT',
          'Path is dynamic, absolute or outside the project',
          current,
          at,
        );
        return null;
      }
      const found = candidates.filter((c) => own(sources, c));
      if (found.length > 1) {
        warn(
          'AMBIGUOUS_PATH',
          'Both root-relative and file-relative paths exist',
          current,
          at,
        );
        return null;
      }
      if (!found.length) {
        warn(
          ext === '.bib' ? 'MISSING_BIBLIOGRAPHY' : 'MISSING_INCLUDE',
          'Referenced file is absent from the project map',
          current,
          at,
        );
        return null;
      }
      return found[0]!;
    };
    const visit = (name: string, depth: number) => {
      if (depth > 64)
        throw new Failure('LIMIT', name, 0, 'Include depth exceeds limit');
      if (visited.has(name)) return;
      visited.add(name);
      stack.add(name);
      const text = masked(name),
        commands: Command[] = [],
        barriers = [0, text.length];
      analyses.set(name, { text, commands, barriers });
      for (let i = 0; i < text.length;) {
        if (text[i] !== '\\') {
          i++;
          continue;
        }
        const start = i,
          cmd = control(text, i);
        if (!cmd) {
          i++;
          continue;
        }
        i = cmd.end;
        const cited = CITATIONS.has(cmd.name.toLowerCase());
        if (
          !cited &&
          !INCLUDES.has(cmd.name) &&
          !STRUCTURAL.has(cmd.name) &&
          cmd.name !== 'bibliography' &&
          cmd.name !== 'addbibresource'
        ) {
          if (/cite/i.test(cmd.name) && !CITATION_CONFIGURATION.has(cmd.name)) {
            try {
              const at = optional(text, text[i] === '*' ? i + 1 : i, name);
              if (group(text, at, name))
                warn(
                  'UNLOCATED_CITATION',
                  'Unsupported citation-like macro has a brace argument; blinding must refuse this source',
                  name,
                  start,
                );
            } catch (cause) {
              if (!(cause instanceof Failure)) throw cause;
              warn(
                'UNLOCATED_CITATION',
                'Unsupported citation-like macro could not be inspected',
                name,
                start,
              );
            }
          }
          continue;
        }
        const starred = text[i] === '*';
        if (starred) i++;
        const plural = MULTICITES.has(cmd.name.toLowerCase());
        if (plural) {
          i = skip(text, i);
          for (let n = 0; text[i] === '('; n++) {
            if (n >= 2)
              throw new Failure(
                'MALFORMED',
                name,
                i,
                'Too many global citation notes',
              );
            i = skip(text, group(text, i, name, '(', ')')!.end);
          }
        }
        const argumentStart = skip(text, i);
        i = optional(text, i, name);
        let arg = group(text, i, name);
        // TeX also permits a bare filename after \input.
        if (!arg && cmd.name === 'input') {
          const begin = i;
          while (i < text.length && !/[\s\\{}%]/.test(text[i]!)) i++;
          if (i > begin)
            arg = { start: begin, end: i, contentStart: begin, contentEnd: i };
        }
        if (!arg) {
          if (
            cited ||
            INCLUDES.has(cmd.name) ||
            cmd.name === 'bibliography' ||
            cmd.name === 'addbibresource'
          )
            warn(
              'UNSUPPORTED_ARGUMENT',
              'Expected a literal command argument',
              name,
              start,
            );
          else barriers.push(start, i);
          continue;
        }
        i = arg.end;
        if (HEADINGS.has(cmd.name)) {
          // Scan both short and long heading arguments rather than skipping their contents.
          let at = argumentStart;
          while (text[at] === '[') {
            const note = group(text, at, name, '[', ']')!;
            barriers.push(note.contentStart, note.contentEnd, note.end);
            at = skip(text, note.end);
          }
          barriers.push(arg.contentStart, arg.contentEnd, arg.end);
          i = argumentStart;
          continue;
        }
        if (cited) {
          const tokens: Token[] = [];
          let current: Group | null = arg,
            prefix = argumentStart;
          while (current) {
            const argumentSpan = { start: prefix, end: current.end };
            let begin = current.contentStart,
              valid = true;
            const groupTokens: Token[] = [];
            for (let j = begin; j <= current.contentEnd; j++) {
              if (j !== current.contentEnd && text[j] !== ',') continue;
              const part = text.slice(begin, j),
                key = part.trim();
              const keyStart = begin + part.indexOf(key);
              if (!KEY.test(key)) valid = false;
              groupTokens.push({
                key,
                span: { start: keyStart, end: keyStart + key.length },
                argumentSpan,
              });
              if (totalCitations + tokens.length + groupTokens.length > 10_000)
                throw new Failure(
                  'LIMIT',
                  name,
                  start,
                  'Too many citation keys',
                );
              begin = j + 1;
            }
            if (!valid) {
              warn(
                'UNSUPPORTED_ARGUMENT',
                'Citation keys must be literal nonempty tokens',
                name,
                start,
              );
            } else tokens.push(...groupTokens);
            i = current.end;
            if (!plural) break;
            prefix = skip(text, i);
            if (text[prefix] !== '[' && text[prefix] !== '{') break;
            const at = optional(text, prefix, name);
            current = group(text, at, name);
            if (!current) {
              warn(
                'UNLOCATED_CITATION',
                'Plural citation notes lack a literal key group',
                name,
                prefix,
              );
              i = at;
            }
          }
          totalCitations += tokens.length;
          if (totalCitations > 10_000)
            throw new Failure('LIMIT', name, start, 'Too many citation keys');
          commands.push({
            name: cmd.name + (starred ? '*' : ''),
            span: { start, end: i },
            tokens,
          });
        } else {
          barriers.push(start, i);
          const value = text.slice(arg.contentStart, arg.contentEnd);
          if (INCLUDES.has(cmd.name)) {
            const next = resolve(value, '.tex', name, start);
            if (next && stack.has(next))
              warn('INCLUDE_CYCLE', 'Include cycle skipped', name, start);
            else if (next) visit(next, depth + 1);
          } else if (
            cmd.name === 'bibliography' ||
            cmd.name === 'addbibresource'
          ) {
            for (const target of cmd.name === 'bibliography'
              ? value.split(',')
              : [value]) {
              const bib = resolve(target, '.bib', name, start);
              if (bib) bibliography.add(bib);
            }
          }
        }
      }
      stack.delete(name);
    };
    visit(selectedRoot, 0);
    const citations: Citation[] = [];
    for (const [name, analysis] of analyses) {
      const position = positions(name, sources[name]!);
      const chars = analysis.text.split('');
      for (const cmd of analysis.commands)
        for (let j = cmd.span.start; j < cmd.span.end; j++) chars[j] = ' ';
      const context = chars.join('');
      for (const match of context.matchAll(
        /(?:\r\n|\r|\n)[\t ]*(?:\r\n|\r|\n)/g,
      ))
        analysis.barriers.push(match.index + match[0].length);
      for (let i = 0; i < context.length; i++) {
        if (context[i] === '\\') {
          const c = control(context, i);
          if (c) {
            i = c.end - 1;
            continue;
          }
        }
        if (!/[.!?]/.test(context[i]!)) continue;
        if (
          context[i] === '.' &&
          /\b(?:e\.g|i\.e|etc|et al|figs?|eqs?|sec|dr|mr|ms|vs|[A-Z])\.$/i.test(
            context.slice(Math.max(0, i - 16), i + 1),
          )
        )
          continue;
        const after = /^[}"')\]]*(?:\s|$)/.exec(context.slice(i + 1));
        if (after) analysis.barriers.push(i + 1 + after[0].trimEnd().length);
      }
      const boundaries = [...new Set(analysis.barriers)].sort((a, b) => a - b);
      for (const cmd of analysis.commands) {
        const left =
          boundaries[bound(boundaries, cmd.span.start, true) - 1] ?? 0;
        const right =
          boundaries[bound(boundaries, cmd.span.end)] ?? context.length;
        const start = Math.max(left, cmd.span.start - 4000),
          end = Math.min(right, cmd.span.end + 4000);
        const sentence = (
          analysis.text.slice(start, cmd.span.start) +
          CITATION_MARKER +
          analysis.text.slice(cmd.span.end, end)
        )
          .replace(/\s+/g, ' ')
          .trim();
        for (const token of cmd.tokens)
          citations.push({
            key: token.key,
            command: cmd.name,
            commandSpan: cmd.span,
            keySpan: token.span,
            argumentSpan: token.argumentSpan,
            inText: cmd.name.toLowerCase().replace(/\*$/, '') !== 'nocite',
            wildcard:
              cmd.name.toLowerCase().replace(/\*$/, '') === 'nocite' &&
              token.key === '*',
            ...position(cmd.span.start),
            keyLocation: position(token.span.start),
            sentence,
            sentenceTruncated: start !== left || end !== right,
          });
      }
    }
    return {
      ok: true,
      project: {
        root: selectedRoot,
        sources: { ...sources },
        proseSources: Object.fromEntries(
          [...analyses].map(([name, analysis]) => [name, analysis.text]),
        ),
        files: [...visited],
        bibliographies: [...bibliography],
        citations,
        warnings,
      },
    };
  } catch (cause) {
    if (!(cause instanceof Failure)) throw cause;
    const file = cause.file;
    return {
      ok: false,
      error: {
        code: cause.code,
        message: cause.message,
        ...location(
          file,
          typeof sources?.[file] === 'string' ? sources[file]! : '',
          cause.offset,
        ),
      },
    };
  }
}

function find(project: Project, citation: Citation) {
  return project.citations.find(
    (c) =>
      c.file === citation.file &&
      c.key === citation.key &&
      c.keySpan.start === citation.keySpan.start &&
      c.keySpan.end === citation.keySpan.end &&
      c.commandSpan.start === citation.commandSpan.start &&
      c.commandSpan.end === citation.commandSpan.end,
  );
}
function editError(
  code: LatexError['code'],
  citation: Citation,
  message: string,
): Result {
  return {
    ok: false,
    error: {
      code,
      message,
      file: citation.file,
      line: citation.line,
      column: citation.column,
    },
  };
}
function apply(
  project: Project,
  citation: Citation,
  changes: { span: Span; text: string }[],
): Result {
  let text = project.sources[citation.file]!;
  for (const change of changes.sort((a, b) => b.span.start - a.span.start))
    text =
      text.slice(0, change.span.start) +
      change.text +
      text.slice(change.span.end);
  return locate(
    { ...project.sources, [citation.file]: text },
    { root: project.root },
  );
}
/** Replace exactly one occurrence, never every use of a bibliography key. */
export function replaceKey(
  project: Project,
  citation: Citation,
  replacement: string,
): Result {
  const target = find(project, citation);
  if (!target)
    return editError('NOT_FOUND', citation, 'Citation is absent or stale');
  if (target.wildcard || !KEY.test(replacement))
    return editError(
      'INVALID_INPUT',
      target,
      'Expected a literal citation key',
    );
  if (
    project.citations.some(
      (c) =>
        c !== target &&
        c.file === target.file &&
        c.commandSpan.start === target.commandSpan.start &&
        c.key === replacement,
    )
  )
    return editError(
      'DUPLICATE',
      target,
      'Replacement duplicates another key in this command',
    );
  return apply(project, target, [{ span: target.keySpan, text: replacement }]);
}
/** Remove one key and one adjacent comma; remove the command if it becomes empty. */
export function removeKey(project: Project, citation: Citation): Result {
  const target = find(project, citation);
  if (!target)
    return editError('NOT_FOUND', citation, 'Citation is absent or stale');
  const commandKeys = project.citations.filter(
    (c) =>
      c.file === target.file &&
      c.commandSpan.start === target.commandSpan.start,
  );
  if (commandKeys.length === 1)
    return apply(project, target, [{ span: target.commandSpan, text: '' }]);
  const siblings = commandKeys.filter(
    (c) => c.argumentSpan.start === target.argumentSpan.start,
  );
  if (siblings.length === 1)
    return apply(project, target, [{ span: target.argumentSpan, text: '' }]);
  const index = siblings.indexOf(target),
    next = siblings[index + 1],
    previous = siblings[index - 1];
  const text = mask(project.sources[target.file]!, target.file);
  const start = next ? target.keySpan.end : previous!.keySpan.end;
  const end = next ? next.keySpan.start : target.keySpan.start;
  const comma = text.indexOf(',', start);
  if (comma < start || comma >= end)
    return editError('MALFORMED', target, 'Citation separator is absent');
  return apply(project, target, [
    { span: target.keySpan, text: '' },
    { span: { start: comma, end: comma + 1 }, text: '' },
  ]);
}
