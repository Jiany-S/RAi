import { z } from 'zod';

export const CASES_VERSION = 'citation-review-cases@1';

const version = z.literal(CASES_VERSION);
const id = z.string().regex(/^[A-Za-z0-9][A-Za-z0-9._-]*$/u);
const note = z.string().trim().min(1);
const exactText = z.string().min(1);
const sha256 = z.string().regex(/^[a-f0-9]{64}$/u);
const repoPath = z
  .string()
  .min(1)
  .refine(
    (value) =>
      !/[\\:%*?"<>|\p{Cc}]/u.test(value) &&
      value
        .split('/')
        .every(
          (segment) =>
            segment.length > 0 &&
            segment === segment.trim() &&
            !segment.endsWith('.'),
        ),
    'Expected a repository-relative path with forward slashes',
  );
const repoFile = z.strictObject({ path: repoPath, sha256 });
const split = z.enum(['development', 'validation', 'held-out']);

const doi = z.strictObject({
  kind: z.literal('doi'),
  doi: z.string().regex(/^10\.\d{4,9}\/\S+$/u),
  version: note.optional(),
});
const arxiv = z.strictObject({
  kind: z.literal('arxiv'),
  arxivId: z
    .string()
    .regex(/^(?:\d{4}\.\d{4,5}|[a-z-]+(?:\.[A-Z]{2})?\/\d{7})$/u),
  version: z.int().positive(),
});
const sourceIdentity = z.discriminatedUnion('kind', [doi, arxiv]);

export const caseSchema = z.strictObject({
  schemaVersion: version,
  caseId: id,
  paperFamilyId: id,
  split,
  format: z.enum(['tex', 'pdf']),
  draft: repoFile,
  companionFiles: z.array(repoFile),
  sourceAccess: z.array(
    z.strictObject({
      source: z.union([sourceIdentity, repoFile]),
      access: z.enum(['abstract-only', 'full-text']),
    }),
  ),
  authorization: note,
  provenance: z.strictObject({
    kind: z.enum(['synthetic', 'authorized-draft', 'published']),
    description: note,
  }),
});

const citedKeys = z.array(note);

const labelFields = {
  // Half-open UTF-16 code unit offsets into the exact draft text being annotated.
  file: repoPath,
  start: z.int().nonnegative(),
  end: z.int().positive(),
  claimText: exactText,
  expectedSource: sourceIdentity.optional(),
  citedKeys: citedKeys.optional(),
  acceptableAlternatives: z.array(sourceIdentity),
  annotator: note,
  adjudication: z.enum(['single', 'agreed', 'adjudicated', 'disputed']),
  disagreementNotes: z.array(note),
};

export const labelSchema = z
  .discriminatedUnion('kind', [
    z.strictObject({
      ...labelFields,
      kind: z.enum(['natural-gap', 'attribution-error', 'secondary-credit']),
    }),
    z.strictObject({
      ...labelFields,
      kind: z.enum(['wrong-citation', 'unsupported-claim', 'inflated-claim']),
      citedKeys: citedKeys.min(1),
    }),
    z.strictObject({
      ...labelFields,
      kind: z.literal('unmarked-removal'),
      expectedSource: sourceIdentity,
      removedCitation: z.strictObject({
        key: exactText.refine((value) => /\S/u.test(value)),
        text: exactText.refine((value) => /\S/u.test(value)),
      }),
    }),
    z.strictObject({
      ...labelFields,
      kind: z.enum(['own-result', 'common-knowledge', 'nearby-attribution']),
    }),
    z.strictObject({
      ...labelFields,
      kind: z.enum(['valid-synthesis', 'correctly-supported']),
      citedKeys: citedKeys.min(1),
    }),
  ])
  .refine(
    ({ start, end, adjudication, disagreementNotes }) =>
      start < end &&
      ((adjudication !== 'adjudicated' && adjudication !== 'disputed') ||
        disagreementNotes.length > 0),
    'Expected a nonempty span and notes for adjudicated or disputed labels',
  );

export const caseLabelsSchema = z.strictObject({
  schemaVersion: version,
  caseId: id,
  labels: z.array(labelSchema).min(1),
});

export const splitManifestSchema = z.strictObject({
  schemaVersion: version,
  splits: z.record(split, z.array(id)),
  files: z.record(repoPath, sha256),
  frozen: z.boolean(),
});

export type CitationReviewCase = z.infer<typeof caseSchema>;
export type CitationReviewLabels = z.infer<typeof caseLabelsSchema>;
export type CitationReviewSplitManifest = z.infer<typeof splitManifestSchema>;
