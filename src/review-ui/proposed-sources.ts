import type { Draft } from '../references/audit/scan.js';
import { openDraft } from '../references/audit/scan.js';
import type { CitationEdit } from '../references/audit/format.js';
import { addEntry, parse as parseBibtex } from '../references/bibtex/index.js';
import { ReviewTransportError } from './contracts.js';

/** Compose entry appends only; never rewrite an approved entry or citation key. */
function composeBibliographyAppends(
  original: string,
  edits: CitationEdit[],
): CitationEdit {
  const parsed = parseBibtex(original);
  if (!parsed.ok || parsed.document.warnings.length)
    throw new ReviewTransportError('EDIT_CONFLICT');
  const occupied = new Set(parsed.document.entries.map((entry) => entry.key));
  const entries = new Map<string, string>();
  for (const edit of edits) {
    const appended = parseBibtex(edit.after);
    if (
      !appended.ok ||
      appended.document.warnings.length ||
      appended.document.directives.length ||
      appended.document.allEntries.length !== 1 ||
      edit.before !== ''
    )
      throw new ReviewTransportError('EDIT_CONFLICT');
    const entry = appended.document.entries[0]!;
    if (
      edit.after.slice(0, entry.span.start).trim() ||
      edit.after.slice(entry.span.end).trim()
    )
      throw new ReviewTransportError('EDIT_CONFLICT');
    const text = edit.after.slice(entry.span.start, entry.span.end);
    if (
      occupied.has(entry.key) ||
      (entries.has(entry.key) && entries.get(entry.key) !== text)
    )
      throw new ReviewTransportError('EDIT_CONFLICT');
    entries.set(entry.key, text);
  }
  let document = parsed.document;
  // Canonical key order makes the group independent of acceptance order.
  for (const key of [...entries.keys()].sort()) {
    const added = addEntry(document, entries.get(key)!);
    if (!added.ok || added.document.warnings.length)
      throw new ReviewTransportError('EDIT_CONFLICT');
    document = added.document;
  }
  return {
    file: edits[0]!.file,
    start: original.length,
    end: original.length,
    before: '',
    after: document.source.slice(original.length),
  };
}

export function composeProposedSources(draft: Draft, edits: CitationEdit[]) {
  const sources = { ...draft.sources };
  const bibliographies = new Set(openDraft(draft)?.bibliographies);
  for (const file of new Set(edits.map((edit) => edit.file))) {
    const original = sources[file];
    if (original === undefined) throw new ReviewTransportError('EDIT_CONFLICT');
    let changes = edits.filter((edit) => edit.file === file);
    const appends = changes.filter(
      (edit) => edit.start === original.length && edit.end === original.length,
    );
    if (bibliographies.has(file) && appends.length > 1) {
      changes = [
        ...changes.filter((edit) => !appends.includes(edit)),
        composeBibliographyAppends(original, appends),
      ];
    }
    const sorted = changes.sort((a, b) => b.start - a.start || b.end - a.end);
    let next = original,
      boundary = original.length + 1;
    for (const edit of sorted) {
      if (
        edit.start < 0 ||
        edit.end < edit.start ||
        edit.end > original.length ||
        edit.end > boundary ||
        (edit.start === edit.end && edit.end === boundary) ||
        original.slice(edit.start, edit.end) !== edit.before
      )
        throw new ReviewTransportError('EDIT_CONFLICT');
      next = next.slice(0, edit.start) + edit.after + next.slice(edit.end);
      boundary = edit.start;
    }
    sources[file] = next;
  }
  return sources;
}
