// B2: remove what identifies the manuscript (RC-05). Runs after comments are
// stripped. Every change is a span edit found by reading commands and their
// balanced arguments.
import { commands, readCommand, type Edit } from './tex.js';

export const TITLE_PLACEHOLDER = 'Anonymous Manuscript';
export const AUTHOR_PLACEHOLDER = 'Anonymous';
export const URL_PLACEHOLDER = 'https://anonymous.invalid/';
export const ARXIV_PLACEHOLDER = '0000.00000';

// Arguments are replaced, so the document still has a title and an author.
const REPLACE: Record<string, string> = {
  title: TITLE_PLACEHOLDER,
  icmltitle: TITLE_PLACEHOLDER,
  titlerunning: TITLE_PLACEHOLDER,
  icmltitlerunning: TITLE_PLACEHOLDER,
  shorttitle: TITLE_PLACEHOLDER,
  subtitle: '',
  author: AUTHOR_PLACEHOLDER,
  authorrunning: AUTHOR_PLACEHOLDER,
  shortauthors: AUTHOR_PLACEHOLDER,
};
const AUTHOR_COMMANDS = new Set([
  'author',
  'authorrunning',
  'shortauthors',
  'icmlauthor',
]);
const TITLE_HEADER_MACROS = new Set(['iclrpreprintheader']);
// The command goes together with its arguments.
const REMOVE = new Set([
  'icmlauthor',
  'affiliation',
  'icmlaffiliation',
  'institute',
  'institution',
  'address',
  'email',
  'orcid',
  'affil',
  'thanks',
  'correspondingauthor',
  'icmlcorrespondingauthor',
  'authornote',
  'authornotemark',
  'acknowledgments',
  'acknowledgements',
  'acks',
]);
const ACK_ENVIRONMENTS = new Set([
  'ack',
  'acks',
  'acknowledgments',
  'acknowledgements',
  'acknowledgment',
  'acknowledgement',
]);
const SECTIONS = [
  'chapter',
  'section',
  'subsection',
  'subsubsection',
  'paragraph',
];
const DEFINERS =
  /\\(?:re)?(?:newcommand|providecommand|def|let|DeclareRobustCommand)\*?\s*\{?\s*$/;
// Names that look like identity but only format or place it.
const BENIGN = new Set([
  'maketitle',
  'titlepage',
  'titleformat',
  'titlespacing',
  'titlecontents',
  'titlelabel',
  'thetitle',
  'theauthor',
]);
const CODE_HOST =
  /(?:https?:\/\/)?(?:www\.)?(?:(?:github\.com|gitlab\.com|bitbucket\.org|huggingface\.co)\/[^\s{}\\,;)\]]*|[A-Za-z0-9-]+\.github\.io[^\s{}\\,;)\]]*)/g;

export interface IdentityResult {
  edits: Edit[];
  /** First `\title` argument, without the braces. */
  title: string | null;
  /** Argument and block contents removed by the identity edits. */
  contents: string[];
  /** Removed author values, before separating individual names. */
  authors: string[];
  handled: Record<string, number>;
  /** Commands named like identity that no rule covers. */
  unhandled: string[];
}

/** Edits for one comment-free TeX file. */
export function identityEdits(text: string): IdentityResult {
  const edits: Edit[] = [];
  const contents: string[] = [];
  const authors: string[] = [];
  const handled: Record<string, number> = {};
  const unhandled: { name: string; at: number }[] = [];
  let title: string | null = null;
  const count = (name: string) => (handled[name] = (handled[name] ?? 0) + 1);

  for (const { name, at } of commands(text)) {
    const defined = DEFINERS.test(text.slice(Math.max(0, at - 60), at));
    if (name in REPLACE || REMOVE.has(name)) {
      if (defined) continue;
      const command = readCommand(text, at);
      const required = command.args.filter((a) => a.kind === 'required');
      if (!required.length) continue;
      count(name);
      contents.push(
        ...command.args.map((arg) => text.slice(arg.start + 1, arg.end - 1)),
      );
      if (AUTHOR_COMMANDS.has(name))
        authors.push(text.slice(required[0]!.start + 1, required[0]!.end - 1));
      if (REMOVE.has(name)) {
        edits.push({ start: command.start, end: command.end, text: '' });
        continue;
      }
      if (name === 'title' && title === null)
        title = text.slice(required[0]!.start + 1, required[0]!.end - 1);
      for (const arg of command.args)
        edits.push({
          start: arg.start,
          end: arg.end,
          text: arg.kind === 'required' ? `{${REPLACE[name]}}` : '',
        });
      continue;
    }
    if (name === 'hypersetup') {
      const arg = readCommand(text, at).args.find((a) => a.kind === 'required');
      if (!arg) continue;
      const body = text.slice(arg.start, arg.end);
      for (const match of body.matchAll(/\b(pdftitle|pdfauthor)\s*=\s*/g)) {
        const from = arg.start + match.index + match[0].length;
        let to = from;
        if (text[from] === '{') {
          const group = readCommand(`\\x${text.slice(from, arg.end)}`, 0)
            .args[0];
          to = group ? from + group.end - 2 : from;
        } else while (to < arg.end - 1 && text[to] !== ',') to++;
        const value = text.slice(from, to);
        contents.push(value);
        if (match[1] === 'pdfauthor') authors.push(value);
        edits.push({ start: from, end: to, text: '{}' });
        count(match[1]!);
      }
      continue;
    }
    if (name === 'begin') {
      const environment = /^\\begin\s*\{([^{}]*)\}/.exec(
        text.slice(at, at + 80),
      );
      if (!environment || !ACK_ENVIRONMENTS.has(environment[1]!)) continue;
      const closing = `\\end{${environment[1]}}`;
      const close = text.indexOf(closing, at);
      if (close < 0) continue;
      contents.push(text.slice(at + environment[0].length, close));
      edits.push({ start: at, end: close + closing.length, text: '' });
      count(`${environment[1]} environment`);
      continue;
    }
    const level = SECTIONS.indexOf(name);
    if (level >= 0) {
      const command = readCommand(text, at);
      const heading = command.args.findLast((a) => a.kind === 'required');
      if (
        !heading ||
        !/^\W*acknowledge?ments?\W*$/i.test(
          text.slice(heading.start + 1, heading.end - 1),
        )
      )
        continue;
      // Up to the next heading of the same or a higher level, or the back matter.
      const stops = [
        ...SECTIONS.slice(0, level + 1),
        'appendix',
        'bibliography',
        'bibliographystyle',
        'printbibliography',
        'input',
        'include',
        'end',
        'begin',
      ];
      let end = text.length;
      for (const next of commands(text.slice(command.end))) {
        if (!stops.includes(next.name)) continue;
        const absolute = command.end + next.at;
        if (
          (next.name === 'end' &&
            !text.startsWith('\\end{document}', absolute)) ||
          (next.name === 'begin' &&
            !text.startsWith('\\begin{thebibliography}', absolute))
        )
          continue;
        end = absolute;
        break;
      }
      edits.push({ start: at, end, text: '' });
      contents.push(text.slice(command.end, end));
      count('acknowledgement section');
      continue;
    }
    if (
      /author|title|affil|institut|email|orcid|acknowledg/i.test(name) &&
      !BENIGN.has(name) &&
      !defined
    )
      unhandled.push({ name, at });
  }
  for (const { body } of macroDefinitions(text, TITLE_HEADER_MACROS)) {
    contents.push(text.slice(body.start + 1, body.end - 1));
    edits.push({
      start: body.start,
      end: body.end,
      text: `{${TITLE_PLACEHOLDER}}`,
    });
    count('iclrpreprintheader');
  }
  // A command inside a replaced or removed span is gone with it.
  const open = unhandled.filter(
    ({ at }) => !edits.some((edit) => edit.start <= at && at < edit.end),
  );
  return {
    edits,
    title,
    contents,
    authors,
    handled,
    unhandled: [...new Set(open.map(({ name }) => name))].sort(),
  };
}

const DEFINER_NAMES = new Set([
  'newcommand',
  'renewcommand',
  'providecommand',
  'DeclareRobustCommand',
  'def',
  'gdef',
  'edef',
]);

function* macroDefinitions(text: string, names: ReadonlySet<string>) {
  for (const { name, at } of commands(text)) {
    if (!DEFINER_NAMES.has(name)) continue;
    const definer = readCommand(text, at);
    let target = '';
    let args = definer.args;
    if (args[0]?.kind === 'required') {
      target = text
        .slice(args[0].start + 1, args[0].end - 1)
        .trim()
        .slice(1);
      args = args.slice(1);
    } else {
      const next =
        definer.end + /^\s*/.exec(text.slice(definer.end))![0].length;
      if (text[next] !== '\\') continue;
      const defined = readCommand(text, next);
      target = defined.name;
      args = defined.args;
    }
    const body = args.findLast((a) => a.kind === 'required');
    if (!names.has(target) || !body) continue;
    yield { body, hasOptions: args.some((arg) => arg.kind === 'optional') };
  }
}

const CONTROL_SEQUENCE = /\\([A-Za-z@]+|.)/gs;
const NON_LITERAL_CONTROL =
  /^(?:if|@)|^(?:else|fi|typeout|PackageWarning|ClassWarning|begin|end|[gex]?def|let|csname|expandafter|relax)$/;
const NAMING_SEPARATORS = new Set(['and', 'und', 'et', '&']);

/** A referenced support macro whose body contains literal text. */
export function hasLiteralMacroDefinition(
  text: string,
  names: ReadonlySet<string>,
): boolean {
  for (const { body, hasOptions } of macroDefinitions(text, names)) {
    const value = text.slice(body.start + 1, body.end - 1);
    if (hasOptions || value.includes('#')) continue;
    const hasNonLiteralControl = [...value.matchAll(CONTROL_SEQUENCE)].some(
      ([, name]) => NON_LITERAL_CONTROL.test(name!),
    );
    if (hasNonLiteralControl) continue;
    const literal = value.replace(CONTROL_SEQUENCE, ' ').replace(/[{}]/g, ' ');
    const words = literal
      .split(/\s+/u)
      .filter((token) => !/[@\p{N}]/u.test(token))
      .flatMap(
        (token) => token.toLowerCase().match(/(?:\p{L}\p{M}*){2,}|&/gu) ?? [],
      )
      .filter((word) => !NAMING_SEPARATORS.has(word));
    if (words.length >= 2) return true;
  }
  return false;
}

/**
 * Edits that replace the body of paper-defined macros, for a title written
 * through a macro such as paperTitle. Returns the bodies that were replaced.
 */
export function macroBodyEdits(
  text: string,
  names: ReadonlySet<string>,
  placeholder: string,
) {
  const edits: Edit[] = [];
  const bodies: string[] = [];
  for (const { body } of macroDefinitions(text, names)) {
    bodies.push(text.slice(body.start + 1, body.end - 1));
    edits.push({ start: body.start, end: body.end, text: `{${placeholder}}` });
  }
  return { edits, bodies };
}

/** Edits that hide links to code hosts and the paper's own arXiv ID. */
export function linkEdits(text: string, paperId: string) {
  const edits: Edit[] = [];
  let links = 0;
  let ids = 0;
  for (const match of text.matchAll(CODE_HOST)) {
    edits.push({
      start: match.index,
      end: match.index + match[0].length,
      text: URL_PLACEHOLDER,
    });
    links++;
  }
  if (/^\d{4}\.\d{4,5}$/.test(paperId)) {
    let at = -1;
    while ((at = text.indexOf(paperId, at + 1)) >= 0) {
      if (
        /\d/.test(text[at - 1] ?? '') ||
        /\d/.test(text[at + paperId.length] ?? '')
      )
        continue;
      edits.push({
        start: at,
        end: at + paperId.length,
        text: ARXIV_PLACEHOLDER,
      });
      ids++;
    }
  }
  return { edits, links, ids };
}
