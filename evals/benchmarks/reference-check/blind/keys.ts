// B1: opaque cite keys and a shuffled entry order (RC-05).
import {
  parse,
  type Document,
  type Entry,
} from '../../../../src/references/bibtex/index.js';
import type { Project } from '../../../../src/references/latex/index.js';
import { decodeValue, encodeValue } from '../inject/bibvalue.js';
import type { Rng } from '../inject/rng.js';
import { applyEdits, type Applied, type Edit } from './tex.js';

export const OPAQUE_KEY = /^r\d{3,}$/;
// Fields whose value is a list of cite keys.
export const KEY_LIST_FIELDS = new Set([
  'crossref',
  'xref',
  'xdata',
  'related',
  'ids',
]);

/** `r001`, `r002`, ... in a seeded order that says nothing about the entry. */
export function assignKeys(keys: Iterable<string>, rng: Rng) {
  const sorted = [...new Set(keys)].sort();
  const width = Math.max(3, String(sorted.length).length);
  const order = rng.shuffle(sorted);
  return new Map(
    order.map((key, index) => [
      key,
      `r${String(index + 1).padStart(width, '0')}`,
    ]),
  );
}

/** Every literal cite key in the TeX sources replaced at its exact span. */
export function renameCitations(
  project: Project,
  keymap: ReadonlyMap<string, string>,
) {
  const applied = new Map<string, Applied>();
  for (const file of project.files) {
    const edits: Edit[] = project.citations
      .filter((c) => c.file === file && !c.wildcard && keymap.has(c.key))
      .map((c) => ({
        start: c.keySpan.start,
        end: c.keySpan.end,
        text: keymap.get(c.key)!,
      }));
    applied.set(file, applyEdits(project.sources[file]!, edits));
  }
  return applied;
}

// Common fields first, in this order; the rest follow by name.
const FIELD_ORDER = [
  'author',
  'editor',
  'title',
  'booktitle',
  'journal',
  'year',
  'volume',
  'number',
  'pages',
  'publisher',
  'organization',
  'institution',
  'school',
  'doi',
  'eprint',
  'url',
];
const fieldRank = (name: string) => {
  const rank = FIELD_ORDER.indexOf(name);
  return rank < 0 ? FIELD_ORDER.length : rank;
};

/**
 * One entry in the single layout every blinded entry gets. Entries added by
 * injection would otherwise stand out by indentation, delimiters and field
 * order. A literal value is written in braces on one line; a macro or a
 * concatenation keeps its expression.
 */
export function renderEntry(entry: Entry, newline: string) {
  const fields = entry.allFields
    .map((field, index) => ({ name: field.name.toLowerCase(), field, index }))
    .sort(
      (a, b) =>
        fieldRank(a.name) - fieldRank(b.name) ||
        (a.name < b.name ? -1 : a.name > b.name ? 1 : 0) ||
        a.index - b.index,
    )
    .map(({ name, field }) => {
      const decoded = decodeValue(field.expression);
      const oneLine = (text: string) =>
        text.replace(/\s*[\r\n]\s*/g, ' ').trim();
      const value =
        decoded && decoded.style !== 'concat'
          ? encodeValue(oneLine(decoded.value))
          : oneLine(field.expression);
      return `  ${name} = ${value}`;
    });
  return fields.length
    ? `@${entry.type}{${entry.key},${newline}${fields.join(`,${newline}`)}${newline}}`
    : `@${entry.type}{${entry.key}}`;
}

const newlineOf = (text: string) =>
  text.includes('\r\n') ? '\r\n' : text.includes('\r') ? '\r' : '\n';

/**
 * One bibliography file with every key renamed, including shadowed duplicate
 * entries and key lists such as `crossref`, and its entries sorted by the new
 * key and written in one uniform layout. Text between entries and `@comment`
 * blocks are dropped; `@string` and `@preamble` stay at the top.
 */
export function renameBibliography(
  document: Document,
  keymap: ReadonlyMap<string, string>,
): string | null {
  const edits: Edit[] = [];
  for (const entry of document.allEntries) {
    const renamed = keymap.get(entry.key);
    if (!renamed) return null;
    edits.push({ ...entry.keySpan, text: renamed });
    for (const field of entry.allFields) {
      if (!KEY_LIST_FIELDS.has(field.name.toLowerCase())) continue;
      const decoded = decodeValue(field.expression);
      if (!decoded) continue;
      const value = decoded.value
        .split(',')
        .map((token) => {
          const key = token.trim();
          return keymap.has(key) ? token.replace(key, keymap.get(key)!) : token;
        })
        .join(',');
      if (value !== decoded.value)
        edits.push({
          ...field.valueSpan,
          text: encodeValue(
            value,
            decoded.style === 'concat' ? 'brace' : decoded.style,
          ),
        });
    }
  }
  const renamed = parse(applyEdits(document.source, edits).text);
  if (!renamed.ok) return null;
  const { source, directives, allEntries } = renamed.document;
  const newline = newlineOf(source);
  const blocks = [
    ...directives
      .filter((d) => d.kind === 'string' || d.kind === 'preamble')
      .map((d) => source.slice(d.span.start, d.span.end)),
    ...allEntries
      .map((entry, index) => ({ entry, index }))
      .sort(
        (a, b) =>
          (a.entry.key < b.entry.key
            ? -1
            : a.entry.key > b.entry.key
              ? 1
              : 0) || a.index - b.index,
      )
      .map(({ entry }) => renderEntry(entry, newline)),
  ];
  return blocks.join(newline + newline) + newline;
}
