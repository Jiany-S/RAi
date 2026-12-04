import { createHash } from 'node:crypto';
import { z } from 'zod';
import type { ResolvedRecord } from '../../connectors/resolver.js';
import { parse } from '../bibtex/index.js';
import { literal, normalizeText, referenceFromBibtex } from '../match/index.js';
import { draftRevision, openDraft } from './scan.js';
import type { Draft } from './scan.js';

const hash = z.string().regex(/^[a-f0-9]{64}$/u);
const sha = (text: string) => createHash('sha256').update(text).digest('hex');
/** Original spelling must already be canonical; URL normalization never grants scope. */
export function canonicalPmlrUrl(value: string): string | undefined {
  return /^https:\/\/proceedings\.mlr\.press\/v[1-9]\d{0,5}\/[a-z][a-z0-9-]{0,79}\.html$/u.test(
    value,
  )
    ? value
    : undefined;
}
export function pmlrPdfUrl(value: string): string | undefined {
  const canonical = canonicalPmlrUrl(value);
  if (!canonical) return undefined;
  const stem = canonical.slice(0, -5);
  return stem + '/' + stem.slice(stem.lastIndexOf('/') + 1) + '.pdf';
}
export const publicationReceiptSchema = z
  .strictObject({
    schemaVersion: z.literal('rai-pmlr-source@1'),
    publicationUrl: z.string().refine((value) => !!canonicalPmlrUrl(value)),
    pdfUrl: z.string(),
    rawPdfSha256: hash,
    pdfBytes: z
      .int()
      .min(1)
      .max(5 * 1024 * 1024),
    metadataSha256: hash,
    retrievedAt: z.iso.datetime(),
    extractorVersion: z.string().min(1).max(100),
    extractorConfigHash: hash,
    physicalPage: z.int().min(1).max(20),
    totalPages: z.int().positive(),
    processedPages: z.array(z.int().min(1).max(20)).min(1).max(20),
    pageTextSha256: hash,
  })
  .refine(
    (value) =>
      value.pdfUrl === pmlrPdfUrl(value.publicationUrl) &&
      value.physicalPage <= value.totalPages &&
      value.processedPages.includes(value.physicalPage),
  );
export type PublicationReceipt = z.infer<typeof publicationReceiptSchema>;
export const existingBibliographyBindingSchema = z.strictObject({
  schemaVersion: z.literal('rai-existing-bibliography@1'),
  revision: hash,
  file: z.string().min(1).max(240),
  key: z.string().min(1).max(160),
  entrySha256: hash,
  publicationUrl: z.string().refine((value) => !!canonicalPmlrUrl(value)),
  rawPdfSha256: hash,
});
export type ExistingBibliographyBinding = z.infer<
  typeof existingBibliographyBindingSchema
>;
export interface ExistingBibliographyEvidence {
  binding: ExistingBibliographyBinding;
  publication: PublicationReceipt;
}
const author = (value: string) => {
  const parts = value.split(',').map((part) => part.trim());
  return normalizeText(parts.length === 2 ? parts[1] + ' ' + parts[0] : value);
};
function metadataMatches(
  reference: ReturnType<typeof referenceFromBibtex>,
  record: ResolvedRecord,
) {
  return (
    !reference.doi &&
    !reference.arxivId &&
    !record.doi &&
    !record.arxivId &&
    !!reference.title &&
    normalizeText(reference.title) === normalizeText(record.title) &&
    reference.year !== undefined &&
    reference.year === record.year &&
    !!reference.authors?.length &&
    reference.authors.length === record.authors.length &&
    reference.authors.every(
      (value, index) =>
        !!author(value) && author(value) === author(record.authors[index]!),
    )
  );
}
function bibliographyEntries(draft: Draft) {
  const project = openDraft(draft);
  if (!project || project.warnings.length) return undefined;
  const keys = new Set<string>();
  const entries = [];
  for (const file of project.bibliographies) {
    const text = project.sources[file]!;
    const parsed = parse(text);
    if (!parsed.ok || parsed.document.warnings.length) return undefined;
    for (const entry of parsed.document.entries) {
      if (keys.has(entry.key)) return undefined;
      keys.add(entry.key);
      const urls = entry.fields.filter(
        (field) => field.name.toLowerCase() === 'url',
      );
      const url = urls.length === 1 ? literal(urls[0]!.expression) : undefined;
      entries.push({ file, entry, text, url });
    }
  }
  return entries;
}
/** URL hints from current original BibTeX; not retrieved evidence or author approval. */
export function pmlrBibliographyHints(draft: Draft) {
  return (bibliographyEntries(draft) ?? [])
    .flatMap(({ entry, url }) => {
      const canonical = url && canonicalPmlrUrl(url);
      if (!canonical) return [];
      const ref = referenceFromBibtex(entry);
      return [
        {
          key: entry.key,
          title: (ref.title ?? entry.key).slice(0, 200),
          publicationUrl: canonical,
        },
      ];
    })
    .slice(0, 5);
}
export function publicationRecordMatches(
  record: Pick<
    ResolvedRecord,
    'source' | 'sourceUrl' | 'retrievedAt' | 'doi' | 'arxivId'
  >,
  receipt: PublicationReceipt,
) {
  return (
    publicationReceiptSchema.safeParse(receipt).success &&
    record.source === 'pmlr' &&
    record.sourceUrl === receipt.publicationUrl &&
    record.retrievedAt === receipt.retrievedAt &&
    !record.doi &&
    !record.arxivId
  );
}
/** Exact local mapping only. Scientific support and PDF/version identity remain separately qualified. */
export function bindExistingBibliography(
  draft: Draft,
  record: ResolvedRecord,
  publication: PublicationReceipt,
): ExistingBibliographyBinding | undefined {
  if (!publicationRecordMatches(record, publication)) return undefined;
  const entries = bibliographyEntries(draft);
  if (!entries) return undefined;
  const matches = entries.filter(
    ({ entry, url }) =>
      url === publication.publicationUrl &&
      metadataMatches(referenceFromBibtex(entry), record),
  );
  if (matches.length !== 1) return undefined;
  const found = matches[0]!;
  return existingBibliographyBindingSchema.parse({
    schemaVersion: 'rai-existing-bibliography@1',
    revision: draftRevision(draft),
    file: found.file,
    key: found.entry.key,
    entrySha256: sha(
      found.text.slice(found.entry.span.start, found.entry.span.end),
    ),
    publicationUrl: publication.publicationUrl,
    rawPdfSha256: publication.rawPdfSha256,
  });
}
export function existingBibliographyBindingMatches(
  draft: Draft,
  record: ResolvedRecord,
  evidence: ExistingBibliographyEvidence,
) {
  if (!existingBibliographyBindingSchema.safeParse(evidence.binding).success)
    return false;
  const current = bindExistingBibliography(draft, record, evidence.publication);
  return (
    !!current &&
    Object.entries(current).every(
      ([key, value]) =>
        evidence.binding[key as keyof ExistingBibliographyBinding] === value,
    )
  );
}
