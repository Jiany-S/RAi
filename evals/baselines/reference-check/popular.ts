import { rank, type Candidate } from './cocitation.js';

export function popular(candidates: readonly Candidate[]) {
  return rank(
    [...candidates].sort((a, b) => b.citedBy - a.citedBy).slice(0, 10),
    'citedBy',
  );
}
