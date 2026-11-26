import type {
  BibField,
  Verdict,
} from '../../benchmarks/reference-check/schema.js';
import { crossref } from './http/crossref.js';
import { tokens, type Query, type Reference } from './input.js';

const TITLE_AGREEMENT = 0.9;

function overlap(left: string[], right: string[]) {
  const other = new Set(right);
  return [...new Set(left)].filter((token) => other.has(token)).length;
}

function surname(name: string) {
  return tokens(name.includes(',') ? name.split(',')[0]! : name).at(-1);
}

export async function lookup(
  references: readonly Reference[],
  request: Query,
  notFound: 'unresolved' | 'fabricated',
): Promise<Verdict[]> {
  const output: Verdict[] = [];
  for (const reference of references) {
    const verdict: Verdict = {
      citeKey: reference.key,
      verdict: 'unresolved',
      probability: null,
      proposedFix: null,
      evidence: [],
      indexRecords: [],
    };
    const hit = await crossref(reference, request);
    if (hit.status === 'not-found' && notFound === 'fabricated') {
      verdict.verdict = notFound;
      verdict.probability = 0.9;
    }
    if (hit.status === 'found') {
      const { work } = hit;
      const id = work.DOI ?? reference.doi;
      if (id)
        verdict.indexRecords.push({ index: 'crossref', id: id.slice(0, 500) });
      const title = work.title?.[0] ?? '';
      const left = tokens(reference.title);
      const right = tokens(title);
      const union = new Set([...left, ...right]).size;
      if (!union || overlap(left, right) / union < TITLE_AGREEMENT) {
        if (reference.doi && left.length && right.length)
          verdict.evidence.push({
            source: 'identity-conflict',
            quote: title.slice(0, 2000),
          });
        if (!reference.doi && notFound === 'fabricated') {
          verdict.verdict = notFound;
          verdict.probability = 0.9;
        }
      } else {
        const fields: Partial<Record<BibField, string>> = {};
        const author = work.author?.[0]?.family;
        const citedSurname = surname(reference.authors[0] ?? '');
        if (author && citedSurname && citedSurname !== surname(author))
          fields.author = work
            .author!.map(({ given, family }) =>
              [family, given].filter(Boolean).join(', '),
            )
            .filter(Boolean)
            .join(' and ')
            .slice(0, 5000);
        const year = work.issued?.['date-parts'][0]?.[0];
        if (year && reference.year !== undefined && year !== reference.year)
          fields.year = String(year);
        const venue = work['container-title']?.[0];
        const citedVenue = tokens(reference.venue);
        if (venue && citedVenue.length && !overlap(citedVenue, tokens(venue)))
          fields[reference.venueField] = venue.slice(0, 5000);
        verdict.verdict = Object.keys(fields).length ? 'wrong-metadata' : 'ok';
        if (verdict.verdict === 'wrong-metadata')
          verdict.proposedFix = { action: 'restore-fields', fields };
      }
    }
    output.push(verdict);
  }
  return output;
}

export const lookupAbstain = (
  references: readonly Reference[],
  request: Query,
) => lookup(references, request, 'unresolved');
