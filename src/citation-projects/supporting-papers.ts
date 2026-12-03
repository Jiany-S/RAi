import { createHash, randomUUID } from 'node:crypto';
import { z } from 'zod';
import type { Actor } from '../domain/context.js';
import { actorSchema } from '../domain/context.js';
import {
  extractDocument,
  DocumentExtractionError,
  extractedDocumentSchema,
} from '../documents/extract.js';
import type { ExtractedDocument } from '../documents/extract.js';
import { parse as parseBibtex } from '../references/bibtex/index.js';
import { referenceFromBibtex } from '../references/match/index.js';
import { locate } from '../references/latex/index.js';
import { prepareCitationParagraphs } from '../references/audit/scan.js';
import type { ParagraphSelection } from '../references/audit/scan.js';
import type { SourceSnapshot } from '../review-ui/source-snapshot.js';
import { createSnapshotSourceAccess } from '../review-ui/source-snapshot.js';
import {
  CitationProjectError,
  MAX_UPLOAD_BYTES,
  projectIdSchema,
} from './contracts.js';
import type {
  CitationProjectRepository,
  CitationProjectReviewRepository,
} from './repository.js';
import { readOwnedSourceDraft } from './review-source.js';
import { MAX_PREPARED_REVIEW_PARAGRAPHS } from '../references/review/index.js';
const sha = (v: string | Uint8Array) =>
  createHash('sha256').update(v).digest('hex');
const clean = (max: number) =>
  z
    .string()
    .trim()
    .min(1)
    .max(max)
    .refine((v) => !/[\x00-\x1f\x7f\uD800-\uDFFF]/u.test(v));
const doi = z
  .string()
  .trim()
  .max(280)
  .transform((v) =>
    v
      .replace(/^(?:doi:\s*|https?:\/\/(?:dx\.)?doi\.org\/)/iu, '')
      .toLowerCase(),
  )
  .pipe(z.string().regex(/^10\.\d{4,9}\/[^\s\x00-\x1f\x7f]+$/u));
const arxiv = z
  .string()
  .trim()
  .toLowerCase()
  .regex(
    /^(?:\d{2}(?:0[1-9]|1[0-2])\.\d{4,5}|[a-z.-]+\/\d{2}(?:0[1-9]|1[0-2])\d{3})v[1-9]\d{0,4}$/u,
  );
export const paperIdentitySchema = z
  .strictObject({
    title: clean(1000),
    authors: z.array(clean(200)).max(100),
    year: z.int().min(1).max(9999).nullable(),
    doi: doi.nullable(),
    arxivId: arxiv.nullable(),
    basis: z.enum(['bibliography', 'researcher-supplied']),
    bibliographyKey: clean(160).optional(),
  })
  .refine((v) => !!v.doi || !!v.arxivId);
export type PaperIdentity = z.infer<typeof paperIdentitySchema>;
export interface PaperProjection {
  schemaVersion: 'rai-pdf-projection@1';
  rawHash: string;
  extractorVersion: string;
  extractorConfigHash: string;
  status: 'complete' | 'partial' | 'unavailable';
  errorCode: string | null;
  extraction: ExtractedDocument | null;
  limitations: string[];
  pages: { page: number; start: number; end: number; textHash: string }[];
}
export interface SupportingPaper {
  id: string;
  filename: string;
  rawHash: string;
  byteLength: number;
  identity: PaperIdentity;
  projection: PaperProjection;
  createdAt: string;
}
export interface PreparedSupportingPaper extends SupportingPaper {
  bytes: Uint8Array;
}
export interface PaperFence {
  snapshotId: string;
  expectedVersion: number;
  sourceGeneration: number;
}
export interface SupportingPaperRepository {
  list(
    owner: string,
    projectId: string,
    signal: AbortSignal,
  ): Promise<{ papers: SupportingPaper[]; sourceGeneration: number }>;
  mutate(
    owner: string,
    projectId: string,
    fence: PaperFence,
    change: { add?: PreparedSupportingPaper; removeId?: string },
    signal: AbortSignal,
  ): Promise<void>;
}
export const paperUploadInput = z
  .strictObject({
    snapshotId: projectIdSchema,
    expectedVersion: z.int().positive(),
    sourceGeneration: z.int().nonnegative(),
    filename: clean(255),
    permitted: z.literal(true),
    replaceId: projectIdSchema.optional(),
    bibliographyKey: clean(160).optional(),
    metadata: z
      .strictObject({
        title: clean(1000),
        authors: z.array(clean(200)).max(100),
        year: z.int().min(1).max(9999).nullable(),
        doi: doi.nullable(),
        arxivId: arxiv.nullable(),
      })
      .optional(),
  })
  .refine((v) => !!v.bibliographyKey !== !!v.metadata);
export const paperRemoveInput = z.strictObject({
  snapshotId: projectIdSchema,
  expectedVersion: z.int().positive(),
  sourceGeneration: z.int().nonnegative(),
});
const config = {
  maxPages: 20,
  maxBytes: MAX_UPLOAD_BYTES,
  maxChars: 40000,
  maxExtractionMs: 10000,
  maxTextBytes: 128 * 1024,
  noOcr: true,
  physicalPages: true,
};
const configHash = sha(JSON.stringify(config));
export async function projectPaper(
  bytes: Uint8Array,
  signal: AbortSignal,
  maxPages = 20,
): Promise<PaperProjection> {
  const common = {
    schemaVersion: 'rai-pdf-projection@1' as const,
    rawHash: sha(bytes),
    extractorVersion: 'bounded-documents@2/pdfjs6.4.299',
    extractorConfigHash: sha(JSON.stringify({ ...config, maxPages })),
  };
  try {
    const extraction = await extractDocument(
      { bytes, mediaType: 'application/pdf' },
      { signal, maxPages, maxChars: config.maxChars },
    );
    extractedDocumentSchema.parse(extraction);
    return {
      ...common,
      status: extraction.status,
      errorCode: null,
      extraction,
      pages: extraction.locators.map((l) => ({
        page: Number(l.label.slice(5)),
        start: l.start,
        end: l.end,
        textHash: sha(extraction.text.slice(l.start, l.end)),
      })),
      limitations: [
        'Text only: figures, formulas and reading order need checking.',
        'Identity is supplied by the researcher; not independently verified.',
        ...extraction.warnings,
      ],
    };
  } catch (error) {
    if (signal.aborted) throw new CitationProjectError('CANCELLED');
    const code =
      error instanceof DocumentExtractionError
        ? error.code
        : 'PDF_WORKER_FAILED';
    return {
      ...common,
      status: 'unavailable',
      errorCode: code,
      extraction: null,
      pages: [],
      limitations: [
        'No usable text is available. Replace this file with an unlocked, searchable PDF. No OCR is performed.',
      ],
    };
  }
}
export function paperBundle(
  papers: SupportingPaper[],
  base?: SourceSnapshot,
): SourceSnapshot {
  if (base) createSnapshotSourceAccess(base);
  const documents = [...(base?.documents ?? [])],
    records = [...(base?.records ?? [])];
  for (const paper of papers) {
    const { identity, projection } = paper;
    if (!projection.extraction) continue;
    if (
      projection.rawHash !== paper.rawHash ||
      !extractedDocumentSchema.safeParse(projection.extraction).success ||
      projection.extraction.rawContentHash !== paper.rawHash ||
      projection.pages.length !== projection.extraction.locators.length ||
      projection.pages.some((page, index) => {
        const locator = projection.extraction!.locators[index]!;
        return (
          page.page !== Number(locator.label.slice(5)) ||
          page.start !== locator.start ||
          page.end !== locator.end ||
          page.textHash !==
            sha(projection.extraction!.text.slice(locator.start, locator.end))
        );
      })
    )
      throw new CitationProjectError('STORAGE_UNAVAILABLE');
    const work = identity.doi
      ? 'doi:' + identity.doi
      : 'arxiv:' + identity.arxivId;
    for (const [index, locator] of projection.extraction.locators.entries()) {
      documents.push({
        sourceId: 'pdf-' + paper.id + '-' + index,
        work,
        authorization: 'operator-selected',
        kind: 'source-text',
        text: projection.extraction.text.slice(locator.start, locator.end),
        page: Number(locator.label.slice(5)),
        section: (
          paper.filename.slice(0, 65) +
          ' · uploaded ' +
          paper.createdAt.slice(0, 19)
        ).slice(0, 100),
      });
    }
    records.push({
      title: identity.title,
      authors: identity.authors,
      year: identity.year,
      doi: identity.doi,
      arxivId: identity.arxivId,
      venue: null,
      type: 'article',
      source: 'researcher-supplied',
      sourceUrl: identity.doi
        ? 'https://doi.org/' + identity.doi
        : 'https://arxiv.org/abs/' + identity.arxivId,
      retrievedAt: paper.createdAt,
    });
  }
  const bundle: SourceSnapshot = {
    schemaVersion: 'rai-source-snapshot@1',
    documents,
    records,
  };
  createSnapshotSourceAccess(bundle);
  return bundle;
}
function bibliography(draft: {
  sources: Readonly<Record<string, string>>;
  root?: string;
}) {
  const project = locate(draft.sources, draft.root ? { root: draft.root } : {});
  if (!project.ok) return [];
  return project.project.bibliographies.flatMap((file) => {
    const bib = parseBibtex(draft.sources[file]!);
    return bib.ok
      ? bib.document.entries.map((entry) => ({
          key: entry.key,
          ...referenceFromBibtex(entry),
        }))
      : [];
  });
}
export function sectionChoices(draft: {
  sources: Readonly<Record<string, string>>;
  root?: string;
}) {
  const prepared = prepareCitationParagraphs(
    draft,
    MAX_PREPARED_REVIEW_PARAGRAPHS,
  );
  const choices: {
    label: string;
    preview: string;
    selection: ParagraphSelection;
    headingOffset: number;
  }[] = [];
  for (const paragraph of prepared.paragraphs) {
    const source = draft.sources[paragraph.file]!;
    const line = (offset: number) =>
      source.slice(0, offset).split(/\r\n|\r|\n/u).length;
    const startLine = line(paragraph.start),
      endLine = line(paragraph.end - 1);
    if (endLine - startLine >= 200) continue;
    const heads = [
      ...source
        .slice(0, paragraph.end)
        .matchAll(/\\(?:sub)*section\*?(?:\[[^\]]*\])?\{([^{}]{1,180})\}/gu),
    ];
    const heading = heads.at(-1)?.[1];
    choices.push({
      headingOffset: heads.at(-1)?.index ?? -1,
      label:
        (heading ?? paragraph.file) + ' · paragraph ' + (choices.length + 1),
      preview: paragraph.text.slice(0, 1200),
      selection: { file: paragraph.file, startLine, endLine },
    });
  }
  // Offer whole headings when their exact paragraph extent fits the supported bound.
  const groups = new Map<string, typeof choices>();
  for (const choice of choices) {
    const key = choice.selection.file + '|' + choice.headingOffset;
    groups.set(key, [...(groups.get(key) ?? []), choice]);
  }
  const sections = [...groups.values()].flatMap((group) => {
    const first = group[0]!,
      last = group.at(-1)!;
    if (
      group.length < 2 ||
      last.selection.endLine - first.selection.startLine >= 200
    )
      return [];
    return [
      {
        label:
          first.label.split(' · paragraph ')[0] +
          ' · ' +
          group.length +
          ' paragraphs',
        preview: group
          .map((c) => c.preview)
          .join('\n\n')
          .slice(0, 2500),
        selection: { ...first.selection, endLine: last.selection.endLine },
      },
    ];
  });
  return [...sections, ...choices];
}
export function createSupportingPaperService(options: {
  projects: CitationProjectRepository & CitationProjectReviewRepository;
  papers: SupportingPaperRepository;
}) {
  const extracting = new Map<string, number>();
  async function projection(
    ownerId: string,
    bytes: Uint8Array,
    signal: AbortSignal,
    maxPages: number,
  ) {
    if (extracting.size >= 4 || extracting.has(ownerId))
      throw new CitationProjectError('PROCESSING_CONFLICT');
    extracting.set(ownerId, 1);
    try {
      return await projectPaper(bytes, signal, maxPages);
    } finally {
      extracting.delete(ownerId);
    }
  }
  function owner(actor: Actor) {
    if (!actorSchema.safeParse(actor).success)
      throw new CitationProjectError('UNAUTHORIZED');
    return actor.subject;
  }
  async function access(actor: Actor, projectId: string, signal: AbortSignal) {
    if (!projectIdSchema.safeParse(projectId).success)
      throw new CitationProjectError('INVALID_INPUT');
    const id = projectId,
      detail = await options.projects.get(owner(actor), id, signal);
    if (!detail?.project.activeSnapshotId)
      throw new CitationProjectError('NOT_FOUND');
    const current = await options.projects.getCurrentReviewSnapshot(
      actor.subject,
      id,
      detail.project.activeSnapshotId,
      true,
      signal,
    );
    if (!current) throw new CitationProjectError('VERSION_CONFLICT');
    const source =
      current.snapshot.mediaType === 'application/pdf' &&
      current.snapshot.extraction?.format === 'pdf'
        ? undefined
        : await readOwnedSourceDraft(current, signal, {
            suppliedSources: false,
          });
    return { current, source };
  }
  return {
    async context(actor: Actor, projectId: string, signal: AbortSignal) {
      const { current, source } = await access(actor, projectId, signal);
      const state = await options.papers.list(actor.subject, projectId, signal);
      if (state.sourceGeneration !== (current.sourceGeneration ?? 0))
        throw new CitationProjectError('VERSION_CONFLICT');
      return {
        snapshotId: current.snapshot.id,
        expectedVersion: current.project.version,
        ...state,
        bibliography: source ? bibliography(source.draft) : [],
        sections: source ? sectionChoices(source.draft) : [],
        limits: { papers: 10, textPages: 20, pdfBytes: MAX_UPLOAD_BYTES },
        extractorConfigHash: configHash,
      };
    },
    async assertCurrent(
      actor: Actor,
      projectId: string,
      snapshotId: string,
      sourceGeneration: number,
      signal: AbortSignal,
    ) {
      const current = await options.projects.getCurrentReviewSnapshot(
        owner(actor),
        projectId,
        snapshotId,
        false,
        signal,
      );
      if (!current || (current.sourceGeneration ?? 0) !== sourceGeneration)
        throw new CitationProjectError('VERSION_CONFLICT');
    },
    async add(
      actor: Actor,
      projectId: string,
      raw: unknown,
      inputBytes: Uint8Array,
      signal: AbortSignal,
      reauthorize?: () => Promise<void>,
    ) {
      const parsed = paperUploadInput.safeParse(raw);
      if (!parsed.success) throw new CitationProjectError('INVALID_INPUT');
      const input = parsed.data,
        bytes = Uint8Array.from(inputBytes);
      if (!bytes.length || bytes.length > MAX_UPLOAD_BYTES)
        throw new CitationProjectError('UPLOAD_TOO_LARGE');
      const { current, source } = await access(actor, projectId, signal);
      if (
        current.snapshot.id !== input.snapshotId ||
        current.project.version !== input.expectedVersion ||
        (current.sourceGeneration ?? 0) !== input.sourceGeneration
      )
        throw new CitationProjectError('VERSION_CONFLICT');
      const linked =
        input.bibliographyKey && source
          ? bibliography(source.draft).filter(
              (b) => b.key === input.bibliographyKey,
            )
          : [];
      if (input.bibliographyKey && linked.length !== 1)
        throw new CitationProjectError('INVALID_INPUT');
      const ref = linked[0];
      const identity = paperIdentitySchema.safeParse(
        ref
          ? {
              title: ref.title,
              authors: ref.authors ?? [],
              year: ref.year ?? null,
              doi: ref.doi ?? null,
              arxivId: ref.arxivId ?? null,
              basis: 'bibliography',
              bibliographyKey: ref.key,
            }
          : { ...input.metadata, basis: 'researcher-supplied' },
      );
      if (!identity.success) throw new CitationProjectError('INVALID_INPUT');
      const existing = (current.supportingPapers ?? []).filter(
        (p) => p.id !== input.replaceId,
      );
      const retained = source
        ? await readOwnedSourceDraft(
            { ...current, supportingPapers: existing },
            signal,
            { suppliedSources: true },
          )
        : undefined;
      const used = source
        ? (retained?.sourceAccess?.documents.length ?? 0)
        : paperBundle(existing).documents.length;
      if (used >= 20) throw new CitationProjectError('QUOTA_EXCEEDED');
      const projected = await projection(
        actor.subject,
        bytes,
        signal,
        20 - used,
      );
      const paper: PreparedSupportingPaper = {
        id: randomUUID(),
        filename: input.filename.replace(/.*[\\/]/u, ''),
        rawHash: sha(bytes),
        byteLength: bytes.length,
        bytes,
        identity: identity.data,
        projection: projected,
        createdAt: new Date().toISOString(),
      };
      if (source)
        await readOwnedSourceDraft(
          { ...current, supportingPapers: [...existing, paper] },
          signal,
          { suppliedSources: true },
        );
      else paperBundle([...existing, paper]);
      await reauthorize?.();
      await options.papers.mutate(
        owner(actor),
        projectId,
        input,
        {
          add: paper,
          ...(input.replaceId ? { removeId: input.replaceId } : {}),
        },
        signal,
      );
      return {
        id: paper.id,
        status: projected.status,
        snapshotId: input.snapshotId,
        sourceGeneration: input.sourceGeneration + 1,
      };
    },
    async remove(
      actor: Actor,
      projectId: string,
      id: string,
      raw: unknown,
      signal: AbortSignal,
    ) {
      const parsed = paperRemoveInput.safeParse(raw);
      if (!parsed.success || !projectIdSchema.safeParse(id).success)
        throw new CitationProjectError('INVALID_INPUT');
      await options.papers.mutate(
        owner(actor),
        projectId,
        parsed.data,
        { removeId: id },
        signal,
      );
      return {
        removed: true,
        snapshotId: parsed.data.snapshotId,
        sourceGeneration: parsed.data.sourceGeneration + 1,
      };
    },
  };
}
export type SupportingPaperService = ReturnType<
  typeof createSupportingPaperService
>;
