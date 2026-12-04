import { createHash } from 'node:crypto';
import { locate, sourcePathCandidates } from '../references/latex/index.js';
import type { ManuscriptFileIssue } from './manuscript-files.js';

export interface NativeSourceBinding {
  uploadedFilename: string;
  manuscriptPath: string;
  reason: 'literal-basename' | 'numeric-duplicate-basename';
  sha256: string;
  byteLength: number;
}
type SourceFile = { filename: string; bytes: Uint8Array };
type Dependency = {
  owner: number;
  target: string;
  extension: '.tex' | '.bib';
  line: number;
  column: number;
  reference?: string;
};
const basename = (path: string) => path.slice(path.lastIndexOf('/') + 1);
const directory = (path: string) => path.slice(0, path.lastIndexOf('/') + 1);
const compare = (a: string, b: string) => (a < b ? -1 : a > b ? 1 : 0);
const duplicateName = (name: string) =>
  name.replace(/ ?\([1-9][0-9]{0,5}\)(\.[^.]+)$/u, '$1');
const alias = (path: string) => path.normalize('NFC').toLowerCase();
const conflicts = (a: string, b: string) => {
  a = alias(a);
  b = alias(b);
  return a === b || a.startsWith(b + '/') || b.startsWith(a + '/');
};

/** Recovery authority only, after the base parser masks comments/definitions/verbatim.
 * All conditional branches and math declarations are withheld, not evaluated.
 * Native conditional controls still nest inside math because their scope can cross it.
 */
function unconditionalSource(text: string): string {
  const chars = text.split(''),
    math: string[] = [];
  const mathEnvironments = new Set([
    'math',
    'displaymath',
    'equation',
    'equation*',
    'align',
    'align*',
    'alignat',
    'alignat*',
    'flalign',
    'flalign*',
    'gather',
    'gather*',
    'multline',
    'multline*',
    'eqnarray',
    'eqnarray*',
    'split',
    'aligned',
    'alignedat',
    'gathered',
    'array',
  ]);
  const blank = (start: number, end: number) => {
    for (let j = start; j < end; j++)
      if (chars[j] !== '\r' && chars[j] !== '\n') chars[j] = ' ';
  };
  let depth = 0,
    uncertain = false,
    end = text.length;
  for (let i = 0; i < end;) {
    const start = i,
      guarded = depth > 0 || uncertain || math.length > 0;
    if (text[i] === '\\') {
      const command = /^\\([A-Za-z@]+|[^\r\n])/u.exec(text.slice(i));
      if (!command) {
        if (guarded) blank(i, i + 1);
        i++;
        continue;
      }
      const name = command[1]!;
      i += command[0].length;
      if (name === 'endinput') {
        // A literal stop may execute, even inside a condition. Withhold later
        // lines, retaining offsets and the rest of this line without evaluating TeX.
        const lineEnd = text.slice(i, end).search(/[\r\n]/u);
        if (lineEnd >= 0) {
          end = i + lineEnd;
          blank(end, text.length);
        }
      }
      if (name === 'newif') {
        const declared = /^\s*\\if[A-Za-z@]*/u.exec(text.slice(i, end));
        if (declared) i += declared[0].length;
      } else if (name.startsWith('if')) depth++;
      else if (name === 'fi') {
        if (depth) depth--;
        else uncertain = true;
      } else if ((name === 'else' || name === 'or') && !depth) uncertain = true;
      else if (name === '(' || name === '[') math.push('\\' + name);
      else if (
        (name === ')' && math.at(-1) === '\\(') ||
        (name === ']' && math.at(-1) === '\\[')
      )
        math.pop();
      else if (name === 'begin' || name === 'end') {
        const environment = /^\s*\{([^{}\r\n]+)\}/u.exec(text.slice(i, end));
        if (environment && mathEnvironments.has(environment[1]!)) {
          i += environment[0].length;
          if (name === 'begin') math.push(environment[1]!);
          else if (math.at(-1) === environment[1]) math.pop();
        }
      }
      if (guarded || depth > 0 || uncertain || math.length) blank(start, i);
    } else if (text[i] === '$') {
      const delimiter = text[i + 1] === '$' ? '$$' : '$';
      if (math.at(-1) === delimiter) math.pop();
      else if (!math.length) math.push(delimiter);
      i += delimiter.length;
      blank(start, i);
    } else {
      if (guarded) blank(i, i + 1);
      i++;
    }
  }
  return chars.join('');
}

/** Pure selected-file layout recovery. It changes archive paths, never manuscript bytes. */
export function recoverNativeSourceLayout(
  files: readonly SourceFile[],
  signal: AbortSignal,
  permitted: (path: string) => boolean,
): {
  files: SourceFile[];
  sourceBindings: NativeSourceBinding[];
  issues: ManuscriptFileIssue[];
} {
  const check = () => signal.throwIfAborted();
  const texts = new Map<number, string>();
  const originalSources: Record<string, string> = {};
  for (const [index, file] of files.entries()) {
    check();
    if (/\.(tex|bib)$/iu.test(file.filename)) {
      const text = new TextDecoder('utf-8', {
        fatal: true,
        ignoreBOM: true,
      }).decode(file.bytes);
      texts.set(index, text);
      originalSources[file.filename] = text;
    }
  }
  const initial = locate(originalSources);
  if (!initial.ok) return { files: [...files], sourceBindings: [], issues: [] };
  const root = initial.project.root;
  const authorityTexts = new Map(texts);
  const dependencies: Dependency[] = [];
  // Inspect every selected TeX file, including currently unlinked fragments, so
  // a second declared target cannot lose a candidate to an earlier traversal.
  for (const [index, text] of texts) {
    check();
    const file = files[index]!;
    if (!/\.tex$/iu.test(file.filename)) continue;
    const single = locate({ [file.filename]: text }, { root: file.filename });
    if (!single.ok)
      return {
        files: [...files],
        sourceBindings: [],
        issues: [
          {
            code: 'AMBIGUOUS_PATH',
            file: file.filename,
            message:
              'A selected TeX file could not be inspected safely for competing dependency declarations. Keep the original source filenames or supply the original project ZIP; no source paths were relinked.',
          },
        ],
      };
    const masked = unconditionalSource(
      single.project.proseSources[file.filename]!,
    );
    authorityTexts.set(index, masked);
    const starts = [0];
    for (const match of text.matchAll(/\r\n|\r|\n/gu))
      starts.push(match.index + match[0].length);
    const seen = new Set<string>();
    for (const warning of single.project.warnings) {
      if (!['MISSING_INCLUDE', 'MISSING_BIBLIOGRAPHY'].includes(warning.code))
        continue;
      const at = (starts[warning.line - 1] ?? text.length) + warning.column - 1;
      const command =
        /^\\(input|include|subfile|bibliography|addbibresource)[\t \r\n]*(?:\[[^\]\r\n]*\][\t \r\n]*)?(?:\{([^{}\r\n]*)\}|([^\s\\{}%]+))/u.exec(
          masked.slice(at),
        );
      if (!command || (command[3] && command[1] !== 'input')) continue;
      const extension = warning.code === 'MISSING_INCLUDE' ? '.tex' : '.bib';
      const value = command[2] ?? command[3]!;
      for (const part of command[1] === 'bibliography'
        ? value.split(',')
        : [value]) {
        const target = part.trim();
        const key = at + ':' + target;
        if (seen.has(key) || !permitted(target)) continue;
        seen.add(key);
        const reference = text.slice(at, at + command[0].length);
        dependencies.push({
          owner: index,
          target,
          extension,
          line: warning.line,
          column: warning.column,
          ...(reference.length <= 240 && !/[\r\n]/u.test(reference)
            ? { reference }
            : {}),
        });
      }
    }
  }
  const authorityRoot = locate(
    Object.fromEntries(
      [...authorityTexts].map(([index, text]) => [
        files[index]!.filename,
        text,
      ]),
    ),
  );
  if (!authorityRoot.ok || authorityRoot.project.root !== root)
    return { files: [...files], sourceBindings: [], issues: [] };
  dependencies.sort(
    (a, b) =>
      compare(files[a.owner]!.filename, files[b.owner]!.filename) ||
      a.line - b.line ||
      a.column - b.column ||
      compare(a.target, b.target),
  );
  const paths = files.map((file) => file.filename),
    blocked = new Set<number>();
  const issues = new Map<string, Dependency>();
  const targets = (dep: Dependency) =>
    sourcePathCandidates(
      root,
      paths[dep.owner]!,
      dep.target,
      dep.extension,
    ).filter(permitted);
  const candidates = (path: string) =>
    files.flatMap((file, index) => {
      // A supplied directory expresses user intent. Only a flattened basename
      // may gain a directory; a qualified name can normalize its suffix in place.
      if (
        file.filename.includes('/') &&
        directory(file.filename) !== directory(path)
      )
        return [];
      const name = basename(file.filename),
        target = basename(path);
      return name === target || duplicateName(name) === target ? [index] : [];
    });
  const issue = (dep: Dependency) => {
    issues.set(dep.owner + ':' + dep.line + ':' + dep.column, dep);
  };
  // Every pass either adds a binding or permanently blocks a conflicting one.
  // A later discovered competing target rolls that file back to its upload name.
  for (let pass = 0; pass <= files.length * 2; pass++) {
    check();
    const currentSources = Object.fromEntries(
      [...authorityTexts].map(([i, text]) => [paths[i]!, text]),
    );
    const current = locate(currentSources, { root });
    if (!current.ok) break;
    const reached = new Set(current.project.files);
    const baseCurrent = locate(
      Object.fromEntries([...texts].map(([i, text]) => [paths[i]!, text])),
      { root },
    );
    const guardedOnly = new Set(
      baseCurrent.ok
        ? baseCurrent.project.files.filter((path) => !reached.has(path))
        : [],
    );
    const allTargets = new Map<number, Set<string>>();
    for (const dep of dependencies)
      if (!guardedOnly.has(paths[dep.owner]!))
        for (const target of targets(dep))
          for (const index of candidates(target)) {
            const set = allTargets.get(index) ?? new Set<string>();
            set.add(target);
            allTargets.set(index, set);
          }
    let changed = false;
    for (const [index, path] of paths.entries()) {
      if (
        path !== files[index]!.filename &&
        allTargets.get(index)?.size !== 1
      ) {
        paths[index] = files[index]!.filename;
        blocked.add(index);
        changed = true;
      }
    }
    if (changed) continue;
    const proposals = new Map<number, { path: string; dep: Dependency }>();
    for (const dep of dependencies) {
      if (!reached.has(paths[dep.owner]!)) continue;
      const expected = targets(dep);
      if (expected.some((path) => paths.includes(path))) continue;
      const found = [...new Set(expected.flatMap(candidates))];
      if (!found.length) continue;
      const index = found[0]!;
      if (
        expected.length !== 1 ||
        found.length !== 1 ||
        allTargets.get(index)?.size !== 1 ||
        blocked.has(index) ||
        files[index]!.filename === root ||
        paths[index] !== files[index]!.filename
      ) {
        issue(dep);
        continue;
      }
      proposals.set(index, { path: expected[0]!, dep });
    }
    for (const [index, proposal] of proposals) {
      const collision =
        files.some(
          (file, other) =>
            index !== other && conflicts(file.filename, proposal.path),
        ) ||
        paths.some(
          (path, other) => index !== other && conflicts(path, proposal.path),
        ) ||
        [...proposals].some(
          ([other, value]) =>
            other !== index && conflicts(value.path, proposal.path),
        );
      if (collision) {
        blocked.add(index);
        issue(proposal.dep);
      }
    }
    for (const [index, proposal] of proposals)
      if (!blocked.has(index)) {
        paths[index] = proposal.path;
        changed = true;
      }
    if (!changed) break;
  }
  const sourceBindings = files
    .flatMap((file, index): NativeSourceBinding[] =>
      paths[index] === file.filename
        ? []
        : [
            {
              uploadedFilename: file.filename,
              manuscriptPath: paths[index]!,
              reason:
                basename(file.filename) === basename(paths[index]!)
                  ? 'literal-basename'
                  : 'numeric-duplicate-basename',
              sha256: createHash('sha256').update(file.bytes).digest('hex'),
              byteLength: file.bytes.byteLength,
            },
          ],
    )
    .sort(
      (a, b) =>
        compare(a.manuscriptPath, b.manuscriptPath) ||
        compare(a.uploadedFilename, b.uploadedFilename),
    );
  check();
  return {
    files: files.map((file, index) => ({ ...file, filename: paths[index]! })),
    sourceBindings,
    issues: [...issues.values()].slice(0, 32).map((dep) => ({
      code: 'AMBIGUOUS_PATH',
      file: paths[dep.owner]!,
      line: dep.line,
      column: dep.column,
      ...(dep.reference ? { reference: dep.reference } : {}),
      message:
        'Selected uploads cannot be linked to exactly one safe manuscript path. Supply the original project ZIP or the missing files with their original relative paths; no candidate was chosen for this dependency and no source text was rewritten.',
    })),
  };
}
