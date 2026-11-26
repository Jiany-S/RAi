// Blinding for the Reference Checker benchmark (RC-05).
// Takes an injected paper and its V0 manifest and returns the blinded sources
// with a V2 manifest. Pure: no filesystem, network, clock or unseeded
// randomness. Order: B4 strip, B2 identity, B3 scramble, B1 keys.
import {
  parse,
  type Document,
} from '../../../../src/references/bibtex/index.js';
import {
  locate,
  type Project,
} from '../../../../src/references/latex/index.js';
import { normalizeText, peopleOf } from '../inject/metadata.js';
import { withRealNames, type NameParts } from '../inject/names.js';
import { createRng } from '../inject/rng.js';
import {
  GOLD_SCHEMA_VERSION,
  goldManifestSchema,
  type GoldItem,
  type GoldManifest,
} from '../schema.js';
import {
  TITLE_PLACEHOLDER,
  hasLiteralMacroDefinition,
  identityEdits,
  linkEdits,
  macroBodyEdits,
} from './identity.js';
import {
  KEY_LIST_FIELDS,
  OPAQUE_KEY,
  assignKeys,
  renameBibliography,
  renameCitations,
} from './keys.js';
import { scrambleEntries, type Scrambled } from './scramble.js';
import {
  applyEdits,
  commandName,
  commands,
  commentEdits,
  offsetAt,
  readCommand,
} from './tex.js';

export const DEFAULT_BLIND_LIMITS = {
  /** Share of error-free cited entries that are scrambled (B3). */
  scrambleShare: 0.3,
  maxYear: 2026,
};
// Commands named like citations that take no cite key.
const NOT_CITATIONS = new Set([
  'citestyle',
  'setcitestyle',
  'bibliographystyle',
  'citeindextrue',
  'citeindexfalse',
]);
const KEPT_SUPPORT_FILE = /\.(sty|cls|bst)$/i;

/** Files retained by B4 before identity removal and key renaming. */
export function retainedSourceFiles(project: Project): string[] {
  return Object.keys(project.sources)
    .sort()
    .filter(
      (file) =>
        project.files.includes(file) ||
        project.bibliographies.includes(file) ||
        KEPT_SUPPORT_FILE.test(file),
    );
}

export interface BlindOptions {
  seed: number;
  root?: string;
  limits?: Partial<typeof DEFAULT_BLIND_LIMITS>;
  /**
   * Author name parts from other papers (`poolNames` of the injection pool),
   * for the surnames B3 puts in. Without enough parts, the template list.
   */
  names?: NameParts;
}
export interface BlindReport {
  deletedFiles: string[];
  commentCharsRemoved: number;
  /** Identity commands and blocks removed or replaced, by name. */
  identity: Record<string, number>;
  /** Commands named like identity that no rule covers. Review by hand. */
  unhandledIdentity: string[];
  /** False when no `\title` was found, so the title check could not run. */
  titleChecked: boolean;
  /** The title's words occur in running text, in another case or spacing. */
  titleWordsInText: boolean;
  linksReplaced: number;
  arxivIdsReplaced: number;
  /** Citations that disappeared with removed blocks such as acknowledgements. */
  removedCitations: number;
  keys: number;
  scrambled: number;
  controls: number;
  /** Original keys that still occur as ordinary words in the text. */
  keyLikeWords: string[];
}
export type BlindResult =
  | {
      ok: true;
      files: Record<string, string>;
      manifest: GoldManifest;
      /** Original key to blinded key. Gold material: never give it to a system. */
      keymap: Record<string, string>;
      report: BlindReport;
    }
  | { ok: false; error: { code: string; message: string } };

class BlindFailure extends Error {
  constructor(
    readonly code: string,
    message: string,
  ) {
    super(message);
  }
}
const position = (text: string, offset: number) => {
  const lines = text.slice(0, offset).split(/\r\n|\r|\n/);
  return { line: lines.length, column: lines.at(-1)!.length + 1 };
};
const words = (text: string) => normalizeText(text);

function literalAuthorNames(value: string) {
  const edits: { start: number; end: number; text: string }[] = [];
  for (const { name, at } of commands(value)) {
    if (/^and$/i.test(name)) continue;
    const command = readCommand(value, at);
    const nameBlock =
      name === 'IEEEauthorblockN'
        ? command.args.find((arg) => arg.kind === 'required')
        : undefined;
    if (nameBlock) {
      edits.push({ start: at, end: nameBlock.start + 1, text: ' ' });
      edits.push({ start: nameBlock.end - 1, end: command.end, text: ' ' });
    } else {
      edits.push({ start: at, end: command.end, text: ' ' });
    }
  }
  return applyEdits(value, edits)
    .text.split(/\\and\b|\\\\|,/i)
    .map((part) => words(part).replace(/^\d+ /, ''))
    .filter((name) => name.includes(' '));
}

function located(
  files: Record<string, string>,
  root: string | undefined,
  step: string,
): Project {
  const result = locate({ ...files }, root ? { root } : {});
  if (!result.ok)
    throw new BlindFailure(
      `LOCATE_${result.error.code}`,
      `${step}: ${result.error.message}`,
    );
  return result.project;
}
function parsed(project: Project) {
  const documents = new Map<string, Document>();
  for (const file of project.bibliographies) {
    const result = parse(project.sources[file]!);
    if (!result.ok)
      throw new BlindFailure(
        `BIB_${result.error.code}`,
        `${file}:${result.error.line}: ${result.error.message}`,
      );
    documents.set(file, result.document);
  }
  return documents;
}

/** Whole-token occurrences of `key` in `text`. */
function occurrences(text: string, key: string) {
  const out: number[] = [];
  const edge = /[A-Za-z0-9_:+.\-/]/;
  let at = -1;
  while ((at = text.indexOf(key, at + 1)) >= 0)
    if (
      !edge.test(text[at - 1] ?? ' ') &&
      !edge.test(text[at + key.length] ?? ' ')
    )
      out.push(at);
  return out;
}

function run(
  input: Readonly<Record<string, string>>,
  gold: GoldManifest,
  options: BlindOptions,
): Extract<BlindResult, { ok: true }> {
  if (gold.view !== 'V0')
    throw new BlindFailure('NOT_V0', 'Blinding starts from a V0 manifest');
  const limits = { ...DEFAULT_BLIND_LIMITS, ...options.limits };
  const rng = createRng(options.seed, `blind:${gold.paper.id}`);
  const original = located({ ...input }, options.root, 'input');
  const root = original.root;

  // A citation the locator cannot read would keep its old key.
  for (const warning of original.warnings) {
    if (warning.code !== 'UNLOCATED_CITATION') continue;
    const text = original.sources[warning.file]!;
    const at = offsetAt(text, warning.line, warning.column);
    const name = text[at] === '\\' ? commandName(text, at) : '';
    if (!NOT_CITATIONS.has(name))
      throw new BlindFailure(
        'UNLOCATED_CITATION',
        `${warning.file}:${warning.line}: \\${name} may hold cite keys`,
      );
  }

  // E3 items are followed by the offset of their key through every edit.
  const tracked = new Map<string, { file: string; offset: number }>();
  for (const item of gold.items)
    if (item.kind === 'E3') {
      const text = original.sources[item.location.file];
      const offset = text
        ? offsetAt(text, item.location.line, item.location.column)
        : -1;
      if (offset < 0 || !text!.startsWith(item.citeKey, offset))
        throw new BlindFailure(
          'MANIFEST_MISMATCH',
          `${item.id} is not at its location`,
        );
      tracked.set(item.id, { file: item.location.file, offset });
    }
  const follow = (file: string, map: (offset: number) => number | null) => {
    for (const [id, spot] of tracked) {
      if (spot.file !== file) continue;
      const moved = map(spot.offset);
      if (moved === null)
        throw new BlindFailure('ITEM_REMOVED', `${id} was inside removed text`);
      spot.offset = moved;
    }
  };

  // B4: keep the files TeX reads; drop comments and build leftovers.
  const files: Record<string, string> = {};
  for (const file of retainedSourceFiles(original)) files[file] = input[file]!;
  const deletedFiles = Object.keys(input)
    .sort()
    .filter((file) => !Object.hasOwn(files, file));
  let commentCharsRemoved = 0;
  for (const file of original.files) {
    const stripped = applyEdits(files[file]!, commentEdits(files[file]!));
    commentCharsRemoved += files[file]!.length - stripped.text.length;
    follow(file, stripped.map);
    files[file] = stripped.text;
  }

  // B2: title, authors, acknowledgements, own links and arXiv ID.
  const identity: Record<string, number> = {};
  const unhandled = new Set<string>();
  const perFile = new Map(
    original.files.map((file) => [file, identityEdits(files[file]!)]),
  );
  const identityCommands = new Set<string>();
  const authorNames = new Set<string>();
  for (const { contents, authors } of perFile.values()) {
    for (const content of contents)
      for (const { name } of commands(content)) identityCommands.add(name);
    for (const author of authors)
      for (const name of literalAuthorNames(author)) authorNames.add(name);
  }
  const rawTitle =
    [...perFile.values()].find((result) => result.title !== null)?.title ??
    null;
  // A title given through a paper-defined macro: blank the macro body.
  const titleCommands = new Set(
    rawTitle === null ? [] : [...commands(rawTitle)].map(({ name }) => name),
  );
  const titleMacros = new Set(
    [...titleCommands].filter((name) => /title/i.test(name)),
  );
  const titles: string[] = [];
  if (rawTitle !== null) {
    // Footnotes and thanks inside the title are not part of its text.
    const notes = [...commands(rawTitle)]
      .filter(({ name }) => ['thanks', 'footnote', 'titlenote'].includes(name))
      .map(({ at }) => readCommand(rawTitle, at))
      .map((command) => ({
        start: command.start,
        end: command.end,
        text: ' ',
      }));
    titles.push(applyEdits(rawTitle, notes).text);
  }
  let linksReplaced = 0;
  let arxivIdsReplaced = 0;
  for (const file of original.files) {
    const result = perFile.get(file)!;
    for (const [name, n] of Object.entries(result.handled))
      identity[name] = (identity[name] ?? 0) + n;
    for (const name of result.unhandled)
      if (!titleMacros.has(name)) unhandled.add(name);
    const macros = macroBodyEdits(files[file]!, titleMacros, TITLE_PLACEHOLDER);
    titles.push(...macros.bodies);
    if (macros.bodies.length)
      identity['title macro'] =
        (identity['title macro'] ?? 0) + macros.bodies.length;
    const anonymous = applyEdits(files[file]!, [
      ...result.edits,
      ...macros.edits,
    ]);
    follow(file, anonymous.map);
    const links = linkEdits(anonymous.text, gold.paper.id);
    linksReplaced += links.links;
    arxivIdsReplaced += links.ids;
    const scrubbed = applyEdits(anonymous.text, links.edits);
    follow(file, scrubbed.map);
    files[file] = scrubbed.text;
  }
  const identityWords = [...titles.map(words).filter(Boolean), ...authorNames];
  for (const [file, text] of Object.entries(files)) {
    if (!KEPT_SUPPORT_FILE.test(file)) continue;
    const uncommented = applyEdits(text, commentEdits(text)).text;
    const definedIdentity = hasLiteralMacroDefinition(
      uncommented,
      identityCommands,
    );
    // The original support text is retained, including its comments.
    const supportWords = ` ${words(text)} `;
    const containsIdentity = identityWords.some((value) =>
      supportWords.includes(` ${value} `),
    );
    if (definedIdentity || containsIdentity)
      throw new BlindFailure('IDENTITY_IN_SUPPORT_FILE', file);
  }
  const anonymous = located(files, root, 'after identity removal');

  // B3: scramble a share of the entries no error involves.
  let documents = parsed(anonymous);
  const controls = gold.items
    .filter((item) => item.kind === 'control')
    .map((item) => item.citeKey)
    .sort();
  const seen = new Map<string, number>();
  const ownPeople: string[] = [];
  for (const document of documents.values())
    for (const entry of document.allEntries) {
      seen.set(entry.key, (seen.get(entry.key) ?? 0) + 1);
      ownPeople.push(...peopleOf(entry));
    }
  // A new surname must not make the full name of an author in this paper.
  const names = options.names && withRealNames(options.names, ownPeople);
  const candidates = rng
    .fork('scramble')
    .shuffle(controls.filter((key) => seen.get(key) === 1));
  const quota = Math.round(limits.scrambleShare * controls.length);
  const scrambled = new Map<string, Scrambled>();
  for (const [file, document] of documents) {
    const result = scrambleEntries(
      document,
      candidates,
      quota - scrambled.size,
      limits.maxYear,
      rng.fork('scramble'),
      names,
    );
    documents.set(file, result.document);
    for (const entry of result.scrambled) scrambled.set(entry.key, entry);
  }

  // B1: opaque keys everywhere, entries in the order of the new keys.
  const oldKeys = new Set<string>(seen.keys());
  for (const citation of anonymous.citations)
    if (!citation.wildcard) oldKeys.add(citation.key);
  const clash = [...oldKeys].find((key) => OPAQUE_KEY.test(key));
  if (clash)
    throw new BlindFailure(
      'KEY_NAMESPACE_TAKEN',
      `The paper already uses ${clash}`,
    );
  const keymap = assignKeys(oldKeys, rng.fork('keys'));
  for (const [file, applied] of renameCitations(anonymous, keymap)) {
    follow(file, applied.map);
    files[file] = applied.text;
  }
  for (const [file, document] of documents) {
    const renamed = renameBibliography(document, keymap);
    if (renamed === null)
      throw new BlindFailure('RENAME_FAILED', `${file} could not be rewritten`);
    files[file] = renamed;
  }

  // Read everything back from the blinded sources.
  const blinded = located(files, root, 'after key renaming');
  documents = parsed(blinded);
  const newKeys = new Set(keymap.values());
  const entryAt = (key: string) => {
    for (const [file, document] of documents) {
      const entry = document.entries.find((e) => e.key === key);
      if (entry)
        return {
          location: { file, ...position(document.source, entry.span.start) },
          text: document.source.slice(entry.span.start, entry.span.end),
        };
    }
    throw new BlindFailure('MANIFEST_MISMATCH', `No entry for ${key}`);
  };
  const mapped = (key: string, item: GoldItem) => {
    const renamed = keymap.get(key);
    if (!renamed)
      throw new BlindFailure('MANIFEST_MISMATCH', `${item.id}: unknown key`);
    return renamed;
  };
  const errors: GoldItem[] = [];
  const targets: Omit<GoldItem, 'id'>[] = [];
  const clean: GoldItem[] = [];
  for (const item of gold.items) {
    const citeKey = mapped(item.citeKey, item);
    if (item.kind === 'E3') {
      const spot = tracked.get(item.id)!;
      const found = blinded.citations.find(
        (c) =>
          c.file === spot.file &&
          c.keySpan.start === spot.offset &&
          c.key === citeKey,
      );
      if (!found || item.goldRepair.action !== 'replace-key')
        throw new BlindFailure(
          'ITEM_REMOVED',
          `${item.id} is not in the output`,
        );
      errors.push({
        ...item,
        citeKey,
        location: found.keyLocation,
        original: mapped(item.goldRepair.key, item),
        injected: citeKey,
        goldRepair: {
          action: 'replace-key',
          key: mapped(item.goldRepair.key, item),
        },
      });
    } else if (item.kind === 'E1' || item.kind === 'E4') {
      const found = blinded.citations.filter((c) => c.key === citeKey);
      if (found.length !== 1)
        throw new BlindFailure('ITEM_REMOVED', `${item.id} is not cited once`);
      errors.push({
        ...item,
        citeKey,
        location: found[0]!.keyLocation,
        injected: entryAt(citeKey).text,
      });
    } else if (item.kind === 'control' && scrambled.has(item.citeKey)) {
      const { fields } = scrambled.get(item.citeKey)!;
      const pick = (side: 'original' | 'injected') =>
        JSON.stringify(
          Object.fromEntries(
            Object.entries(fields).map(([name, value]) => [name, value[side]]),
          ),
        );
      targets.push({
        kind: 'repair-target',
        location: entryAt(citeKey).location,
        citeKey,
        original: pick('original'),
        injected: pick('injected'),
        goldRepair: {
          action: 'restore-fields',
          fields: Object.fromEntries(
            Object.entries(fields).map(([name, value]) => [
              name,
              value.original,
            ]),
          ),
        },
      });
    } else
      (item.kind === 'control' || item.kind === 'hard-control'
        ? clean
        : errors
      ).push({
        ...item,
        citeKey,
        location: entryAt(citeKey).location,
      });
  }
  const byLocation = <T extends { location: GoldItem['location'] }>(
    a: T,
    b: T,
  ) =>
    (a.location.file < b.location.file
      ? -1
      : a.location.file > b.location.file
        ? 1
        : 0) ||
    a.location.line - b.location.line ||
    a.location.column - b.location.column;
  const manifest = goldManifestSchema.parse({
    schemaVersion: GOLD_SCHEMA_VERSION,
    paper: gold.paper,
    seed: gold.seed,
    view: 'V2',
    items: [
      ...errors,
      ...targets.sort(byLocation).map((item, i) => ({
        id: `t${String(i + 1).padStart(3, '0')}`,
        ...item,
      })),
      ...clean.sort(byLocation),
    ],
  });

  // Leak checks. Structure first: no old key may be a key anywhere.
  const leaks: string[] = [];
  for (const [file, document] of documents)
    for (const entry of document.allEntries) {
      if (!newKeys.has(entry.key)) leaks.push(`${file}: entry ${entry.key}`);
      for (const field of entry.allFields)
        if (KEY_LIST_FIELDS.has(field.name.toLowerCase()))
          for (const key of oldKeys)
            if (occurrences(field.expression, key).length)
              leaks.push(`${file}: ${field.name} of ${entry.key}`);
    }
  for (const citation of blinded.citations)
    if (!citation.wildcard && !newKeys.has(citation.key))
      leaks.push(`${citation.file}:${citation.line}: ${citation.key}`);
  for (const file of blinded.files) {
    const text = files[file]!;
    for (const { name, at } of commands(text)) {
      if (!/cite/i.test(name)) continue;
      for (const arg of readCommand(text, at).args)
        if (arg.kind === 'required')
          for (const token of text.slice(arg.start + 1, arg.end - 1).split(','))
            if (oldKeys.has(token.trim()))
              leaks.push(`${file}: \\${name}{${token.trim()}}`);
    }
  }
  // Then text: an author-year key has no business in running text. A key
  // that is an ordinary word (a model name, say) is reported, not refused.
  const keyLikeWords = new Set<string>();
  for (const key of oldKeys)
    for (const file of [...blinded.files, ...blinded.bibliographies])
      if (occurrences(files[file]!, key).length) {
        if (/[A-Za-z](?:19|20)\d{2}/.test(key))
          leaks.push(`${file}: text ${key}`);
        else keyLikeWords.add(key);
      }
  if (leaks.length)
    throw new BlindFailure('KEY_LEAK', leaks.slice(0, 5).join('; '));
  // The title string itself must be gone. The same words inside a sentence,
  // in another case, are prose: they are reported for review, not refused.
  const squash = (text: string) => text.replace(/\s+/g, ' ').trim();
  const output = blinded.files.map((file) => squash(files[file]!)).join(' ');
  const checkable = titles
    .map(squash)
    .filter((title) => words(title).split(' ').length >= 3);
  for (const title of checkable)
    if (output.includes(title))
      throw new BlindFailure('TITLE_LEAK', 'The title is still in the sources');
  const outputWords = words(output);
  const titleWordsInText = checkable.some((title) =>
    outputWords.includes(words(title)),
  );

  return {
    ok: true,
    files,
    manifest,
    keymap: Object.fromEntries([...keymap].sort()),
    report: {
      deletedFiles,
      commentCharsRemoved,
      identity,
      unhandledIdentity: [...unhandled].sort(),
      titleChecked: checkable.length > 0,
      titleWordsInText,
      linksReplaced,
      arxivIdsReplaced,
      removedCitations: original.citations.length - anonymous.citations.length,
      keys: keymap.size,
      scrambled: scrambled.size,
      controls: clean.length,
      keyLikeWords: [...keyLikeWords].sort(),
    },
  };
}

/**
 * Blind one injected paper. The same files, manifest and seed give the same
 * bytes. A paper that cannot be blinded safely is refused with a typed error
 * instead of being written with a leak.
 */
export function blindPaper(
  files: Readonly<Record<string, string>>,
  manifest: GoldManifest,
  options: BlindOptions,
): BlindResult {
  try {
    return run(files, manifest, options);
  } catch (error) {
    if (error instanceof BlindFailure)
      return { ok: false, error: { code: error.code, message: error.message } };
    throw error;
  }
}
