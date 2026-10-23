import { z } from 'zod';
import { ApplicationError } from '../../domain/errors.js';
import { retrievalStatusSchema } from '../contracts.js';
import {
  authorWorksSchema,
  evidenceSchema,
  researcherSchema,
  type AuthorWorks,
  type Researcher,
} from './contracts.js';
import type { EvidenceStore } from './evidence.js';
import { mergeResearcher } from './provider.js';

const common = {
  retrieval: retrievalStatusSchema,
  evidence: z.array(evidenceSchema).max(100).optional(),
};
const searchSchema = z.strictObject({
  ...common,
  authors: z.array(researcherSchema).max(10),
});
const detailSchema = z.strictObject({ ...common, author: researcherSchema });
function checked<T>(schema: z.ZodType<T>, raw: unknown): T {
  const result = schema.safeParse(raw);
  if (!result.success) throw new ApplicationError('OUTPUT_INVALID');
  return result.data;
}
function ingest(
  researchers: readonly Researcher[],
  evidence: z.infer<typeof common.evidence>,
  store: EvidenceStore,
): void {
  for (const item of evidence ?? []) store.ingest(item);
  for (const researcher of researchers)
    store.assertResolvable([
      ...researcher.identity.evidenceIds,
      ...researcher.affiliations.map((item) => item.evidenceId),
      ...researcher.expertise.flatMap((item) => item.evidenceIds),
    ]);
}
export function searchResult(raw: unknown, store: EvidenceStore) {
  const result = checked(searchSchema, raw);
  ingest(result.authors, result.evidence, store);
  if (new Set(result.authors.map((r) => r.id)).size !== result.authors.length)
    throw new ApplicationError('OUTPUT_INVALID');
  return result;
}
export function detailResult(
  raw: unknown,
  authorId: string,
  store: EvidenceStore,
) {
  const result = checked(detailSchema, raw);
  if (result.author.id !== authorId)
    throw new ApplicationError('OUTPUT_INVALID');
  ingest([result.author], result.evidence, store);
  return result;
}
export function worksResult(
  raw: unknown,
  researcher: Researcher,
  store: EvidenceStore,
) {
  const result = checked(authorWorksSchema, raw);
  if (result.authorId !== researcher.id)
    throw new ApplicationError('OUTPUT_INVALID');
  const updated = mergeResearcher(researcher, {
    ...researcher,
    identity: result.identity ?? researcher.identity,
    expertise: result.expertise ?? researcher.expertise,
  });
  ingest([updated], result.evidence, store);
  return { works: result, researcher: updated };
}
export function mergeWorks(
  previous: AuthorWorks | undefined,
  next: AuthorWorks,
): { works: AuthorWorks; newCount: number } {
  const all = [...(previous?.works ?? [])];
  const ids = new Set(all.map((work) => work.paper.id));
  const dois = new Set(
    all.flatMap((work) => (work.paper.doi ? [work.paper.doi] : [])),
  );
  let newCount = 0;
  for (const work of next.works) {
    if (ids.has(work.paper.id) || (work.paper.doi && dois.has(work.paper.doi)))
      continue;
    ids.add(work.paper.id);
    if (work.paper.doi) dois.add(work.paper.doi);
    all.push(work);
    newCount++;
  }
  return { works: { ...next, works: all }, newCount };
}
