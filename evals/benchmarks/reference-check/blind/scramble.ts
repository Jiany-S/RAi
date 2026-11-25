// B3: scramble entries that carry no injected error (RC-05). A scrambled
// entry cannot be matched by copying its fields into a search box; the gold
// repair restores the original fields.
import {
  removeField,
  setField,
  type Document,
} from '../../../../src/references/bibtex/index.js';
import { bracesBalanced, encodeValue } from '../inject/bibvalue.js';
import { replaceSurname, simpleField } from '../inject/metadata.js';
import type { NameParts } from '../inject/names.js';
import type { Rng } from '../inject/rng.js';

export type ScrambleField = 'title' | 'author' | 'year';
export interface Scrambled {
  key: string;
  /** Field contents before and after; `injected` null means the field is gone. */
  fields: Partial<
    Record<ScrambleField, { original: string; injected: string | null }>
  >;
}

/**
 * Scramble `share` of the candidate entries of one bibliography file.
 * Candidates the file does not hold, or that allow no change, are skipped.
 * A replaced surname comes from `names` when it has enough parts, else from
 * the template list.
 */
export function scrambleEntries(
  document: Document,
  candidates: readonly string[],
  quota: number,
  maxYear: number,
  rng: Rng,
  names?: NameParts,
): { document: Document; scrambled: Scrambled[] } {
  const scrambled: Scrambled[] = [];
  let current = document;
  for (const key of candidates) {
    if (scrambled.length >= quota) break;
    const entry = current.entries.find((e) => e.key === key);
    if (!entry || entry.allFields.length !== entry.fields.length) continue;
    const stream = rng.fork(key);
    const fields: Scrambled['fields'] = {};
    const styles: Partial<Record<ScrambleField, 'brace' | 'quote' | 'number'>> =
      {};
    const note = (
      field: ScrambleField,
      change: (value: string) => string | null | undefined,
    ) => {
      const decoded = simpleField(entry, field);
      if (!decoded || decoded.value.length > 1500) return;
      const injected = change(decoded.value);
      if (injected === undefined || injected === decoded.value) return;
      fields[field] = { original: decoded.value, injected };
      styles[field] = decoded.style as 'brace' | 'quote' | 'number';
    };
    note('title', (value) => {
      const words = value.trim().split(/\s+/);
      const cut = words.slice(0, 3).join(' ');
      // Mostly keep the first three words; sometimes drop the title.
      return words.length > 3 && bracesBalanced(cut) && stream.next() < 0.8
        ? cut
        : null;
    });
    note(
      'author',
      (value) => replaceSurname(value, stream, names) ?? undefined,
    );
    note('year', (value) => {
      const text = value.trim();
      if (!/^\d{4}$/.test(text)) return undefined;
      const year = Number(text);
      const shifted =
        year + 1 <= maxYear && stream.next() < 0.5 ? year + 1 : year - 1;
      return value.replace(text, String(shifted));
    });
    if (!Object.keys(fields).length) continue;
    let next = current;
    let failed = false;
    for (const [field, change] of Object.entries(fields)) {
      const result =
        change.injected === null
          ? removeField(next, key, field)
          : setField(
              next,
              key,
              field,
              encodeValue(change.injected, styles[field as ScrambleField]),
            );
      if (!result.ok) {
        failed = true;
        break;
      }
      next = result.document;
    }
    if (failed) continue;
    current = next;
    scrambled.push({ key, fields });
  }
  return { document: current, scrambled };
}
