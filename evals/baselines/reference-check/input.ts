import { readdir, readFile } from 'node:fs/promises';
import { join } from 'node:path';
import { locate, type Project } from '../../../src/references/latex/index.js';
import {
  normalizeText,
  peopleOf,
  simpleField,
} from '../../benchmarks/reference-check/inject/metadata.js';
import {
  arxivId,
  bibliography,
} from '../../benchmarks/reference-check/mask/select.js';
import type {
  ResolverQuery,
  ResolverResponse,
} from '../../benchmarks/reference-check/run/types.js';

export type Query = (query: ResolverQuery) => Promise<ResolverResponse>;
export const tokens = (value: string) =>
  normalizeText(value.normalize('NFKC').replace(/\\[a-zA-Z]+/g, ''))
    .split(' ')
    .filter(Boolean);

export interface Reference {
  key: string;
  title: string;
  authors: string[];
  year: number | undefined;
  venue: string;
  venueField: 'journal' | 'booktitle';
  doi: string;
  arxiv: string | null;
  abstract: string;
}

export async function readProject(view: string) {
  const sources: Record<string, string> = Object.create(null);
  async function visit(directory: string, prefix: string) {
    for (const entry of await readdir(directory, { withFileTypes: true })) {
      const file = prefix + entry.name;
      const path = join(directory, entry.name);
      if (entry.isDirectory()) await visit(path, file + '/');
      else if (/\.(tex|bib)$/i.test(file))
        sources[file] = await readFile(path, 'utf8');
    }
  }
  await visit(view, '');
  const result = locate(sources);
  if (!result.ok) throw new Error('BASELINE_LATEX_' + result.error.code);
  return result.project;
}

export function references(project: Project): Reference[] {
  return [...bibliography(project)].flatMap(([key, entries]) => {
    const entry = entries[0]!.entry;
    const field = (name: string) =>
      simpleField(entry, name)?.value.trim() ?? '';
    const year = field('year');
    const journal = field('journal');
    return [
      {
        key,
        title: field('title'),
        authors: peopleOf(entry),
        year: /^\d{4}$/.test(year) ? Number(year) : undefined,
        venue: journal || field('booktitle'),
        venueField:
          journal || entry.type.toLowerCase() === 'article'
            ? ('journal' as const)
            : ('booktitle' as const),
        doi: field('doi').replace(/^https?:\/\/(?:dx\.)?doi\.org\//i, ''),
        arxiv: arxivId(field('eprint')) ?? arxivId(field('url')),
        abstract: field('abstract'),
      },
    ];
  });
}
