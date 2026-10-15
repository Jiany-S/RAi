import { z } from 'zod';
import { paperSchema } from '../../workflows/contracts.js';
import { externalText } from '../../security/input.js';
import type { Paper } from '../papers.js';

function object(value: unknown): Record<string, unknown> | undefined {
  return value !== null && typeof value === 'object' && !Array.isArray(value)
    ? (value as Record<string, unknown>)
    : undefined;
}
function text(value: unknown, max: number): string | undefined {
  if (typeof value !== 'string') return undefined;
  const trimmed = value.trim();
  return trimmed.length > 0 && trimmed.length <= max ? trimmed : undefined;
}
function openAlexId(value: unknown): string | undefined {
  if (typeof value !== 'string') return undefined;
  const match = /^(?:https?:\/\/openalex\.org\/)?(W[1-9][0-9]*)\/?$/i.exec(
    value.trim(),
  );
  if (!match) return undefined;
  const canonical = 'https://openalex.org/' + match[1]!.toUpperCase();
  return canonical.length <= 256 ? canonical : undefined;
}
function doiUrl(value: unknown): string | undefined {
  if (typeof value !== 'string' || value.length > 2048) return undefined;
  const doi = value
    .trim()
    .replace(/^(?:https?:\/\/(?:dx\.)?doi\.org\/|doi:\s*)/i, '')
    .toLowerCase();
  if (!/^10\.\d{4,9}\/[^\s?#\\\u0000-\u001f\u007f]+$/.test(doi))
    return undefined;
  // URL dot-segment normalization must not silently change the submitted DOI identity.
  if (
    doi
      .split('/')
      .some((part) => ['.', '..'].includes(part.replace(/%2e/gi, '.')))
  )
    return undefined;
  const url = new URL('https://doi.org/' + doi);
  return url.href;
}

/** Positions must form one bounded, contiguous sequence; never guess missing words. */
export function reconstructAbstract(value: unknown): string | undefined {
  const index = object(value);
  if (
    !index ||
    Object.keys(index).length === 0 ||
    Object.keys(index).length > 10000
  )
    return undefined;
  const words = new Map<number, string>();
  let characters = 0;
  for (const [word, positions] of Object.entries(index)) {
    if (
      !word.trim() ||
      word.length > 1000 ||
      !Array.isArray(positions) ||
      positions.length === 0 ||
      positions.length > 10000
    )
      return undefined;
    for (const position of positions) {
      if (
        !Number.isInteger(position) ||
        position < 0 ||
        position >= 10000 ||
        words.has(position)
      )
        return undefined;
      characters += word.length + 1;
      if (characters > 100000) return undefined;
      words.set(position, word);
    }
  }
  const ordered: string[] = [];
  for (let position = 0; position < words.size; position++) {
    const word = words.get(position);
    if (word === undefined) return undefined;
    ordered.push(word);
  }
  return ordered.join(' ');
}

export function normalizeWork(
  raw: unknown,
  source: { mode: 'live' | 'offline'; recordedAt: string; fixtureId?: string },
): { paper: Paper; publicationDate?: string; incomplete: boolean } | undefined {
  const work = object(raw);
  if (!work) return undefined;
  const id = openAlexId(work.id);
  const title = text(work.title, 100000) ?? text(work.display_name, 100000);
  if (!id || !title) return undefined;
  let incomplete = false;
  const authors: string[] = [];
  if (work.authorships != null) {
    if (!Array.isArray(work.authorships) || work.authorships.length > 1000)
      incomplete = true;
    else
      for (const authorship of work.authorships) {
        const name = text(
          object(object(authorship)?.author)?.display_name,
          256,
        );
        if (name) authors.push(name);
        else incomplete = true;
      }
  }
  const dateResult = z.iso.date().safeParse(work.publication_date);
  const publicationDate = dateResult.success ? dateResult.data : undefined;
  if (work.publication_date != null && !publicationDate) incomplete = true;
  const yearResult = z
    .number()
    .int()
    .min(1)
    .max(9999)
    .safeParse(work.publication_year);
  const dateYear = publicationDate
    ? Number(publicationDate.slice(0, 4))
    : undefined;
  const year = dateYear ?? (yearResult.success ? yearResult.data : undefined);
  if (
    work.publication_year != null &&
    (!yearResult.success ||
      (dateYear !== undefined && yearResult.data !== dateYear))
  )
    incomplete = true;
  const doi = doiUrl(work.doi);
  if (work.doi != null && !doi) incomplete = true;
  const abstract = reconstructAbstract(work.abstract_inverted_index);
  if (work.abstract_inverted_index != null && !abstract) incomplete = true;
  const sourceLabel =
    source.mode === 'live' ? id : (source.fixtureId ?? 'openalex-synthetic-v1');
  const parsed = paperSchema.safeParse({
    id,
    url: id,
    title: externalText(title, sourceLabel),
    ...(abstract ? { abstract: externalText(abstract, sourceLabel) } : {}),
    authors,
    ...(year !== undefined ? { year } : {}),
    ...(doi ? { doi } : {}),
    sources: [
      {
        kind: source.mode === 'live' ? 'openalex' : 'fixture',
        reference: source.mode === 'live' ? id : sourceLabel,
        recordedAt: source.recordedAt,
        ...(source.mode === 'live' ? { url: id } : {}),
      },
    ],
  });
  return parsed.success
    ? {
        paper: parsed.data,
        incomplete,
        ...(publicationDate ? { publicationDate } : {}),
      }
    : undefined;
}
