import type { Paper } from '../../src/connectors/papers.js';

export const paperRecordedAt = '2026-10-11T00:00:00Z';
export function paper(id: string, title: string, abstract?: string): Paper {
  return {
    id,
    title: { trust: 'untrusted', text: title, source: 'test' },
    ...(abstract
      ? { abstract: { trust: 'untrusted', text: abstract, source: 'test' } }
      : {}),
    authors: [],
    url: `https://openalex.org/${id}`,
    sources: [
      {
        kind: 'fixture',
        reference: `paper:${id}`,
        recordedAt: paperRecordedAt,
      },
    ],
  };
}
