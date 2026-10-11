export const recordedAt = '2026-10-11T00:00:00Z';
export function work(id = 'W123') {
  return {
    id: 'https://openalex.org/' + id,
    title: 'Synthetic microscopy paper',
    publication_year: 2025,
    publication_date: '2025-03-15',
    doi: 'https://doi.org/10.1234/EXAMPLE',
    authorships: [{ author: { display_name: 'Synthetic Author' } }],
    abstract_inverted_index: { Cells: [0, 3], are: [1], segmented: [2] },
  };
}
export const context = () => ({ signal: new AbortController().signal });
export function page(
  results: unknown[],
  nextCursor: string | null = null,
  costUsd?: number,
) {
  return Response.json({
    results,
    meta: {
      next_cursor: nextCursor,
      ...(costUsd !== undefined ? { cost_usd: costUsd } : {}),
    },
  });
}
