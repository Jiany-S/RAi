import { createHash } from 'node:crypto';
import type { CurrentReviewSnapshot } from '../citation-projects/repository.js';
import { readOwnedSourceDraft } from '../citation-projects/review-source.js';
import { paperBundle } from '../citation-projects/supporting-papers.js';
import { prepareCitationParagraphs } from '../references/audit/scan.js';
import type { Draft } from '../references/audit/scan.js';
import type { ResolvedRecord } from '../connectors/resolver.js';
import { createSnapshotSourceAccess } from '../review-ui/source-snapshot.js';
import {
  workIdentifiers,
  candidateFromRecord,
} from '../references/audit/evidence.js';
import type { ExactPassage } from './contracts.js';
import { ChatReviewError } from './workflow-contracts.js';
import type {
  PublicationReceipt,
  ExistingBibliographyBinding,
} from '../references/audit/bibliography-binding.js';

export const digest = (v: unknown) =>
  createHash('sha256')
    .update(typeof v === 'string' ? v : JSON.stringify(v))
    .digest('hex');
export const CHAT_PREPARATION_VERSION = 'rai-chat-preparation@2' as const;
export interface PreparedUnit {
  id: string;
  text: string;
  passage: ExactPassage;
  start: number;
  end: number;
  file?: string;
  citationKeys: string[];
  citationSpans: { start: number; end: number }[];
  /** Parser-masked prose for claim eligibility only. Never issued as an exact source passage. */
  eligibilityText?: string;
}
export interface PreparedSource {
  id: string;
  title: string;
  work: string;
  text: string;
  locator: ExactPassage['locator'];
  access: 'fulltext-window' | 'abstract';
  record?: ResolvedRecord;
  identityOrigin: 'supplied' | 'retrieved' | 'host-supplied';
  limitations: string[];
  publication?: PublicationReceipt;
  bibliographyBinding?: ExistingBibliographyBinding;
  upload?: {
    paperId: string;
    rawHash: string;
    uploadedAt: string;
    extractorVersion: string;
    extractorConfigHash: string;
    physicalPage: number;
  };
}
export interface PreparedDocument {
  preparationVersion: typeof CHAT_PREPARATION_VERSION;
  name: string;
  format: 'pdf' | 'latex';
  revision: string;
  units: PreparedUnit[];
  totalUnits: number;
  limitations: string[];
  draft?: Draft;
  sources: PreparedSource[];
}
const lines = (text: string, at: number) =>
  text.slice(0, at).split(/\r\n|\r|\n/u).length;
const scalarBoundary = (text: string, end: number) =>
  end > 0 && /[\uD800-\uDBFF]/u.test(text[end - 1]!) ? end - 1 : end;
const scalarStart = (text: string, start: number) =>
  start > 0 &&
  /[\uDC00-\uDFFF]/u.test(text[start] ?? '') &&
  /[\uD800-\uDBFF]/u.test(text[start - 1]!)
    ? start - 1
    : start;

/** Both formats issue exact immutable native text. PDF text never enters the TeX parser. */
export async function prepareChatDocument(
  access: CurrentReviewSnapshot,
  signal: AbortSignal,
): Promise<PreparedDocument> {
  const s = access.snapshot,
    extraction = s.extraction;
  if (!extraction || !['ready', 'partial'].includes(s.state))
    throw new ChatReviewError('REVIEW_SOURCE_UNAVAILABLE');
  const limitations = [...extraction.limitations];
  const units: PreparedUnit[] = [];
  let draft: Draft | undefined,
    revision: string,
    totalUnits = 0;
  let sourceAccess: ReturnType<typeof createSnapshotSourceAccess> | undefined;
  if (extraction.format === 'source_zip') {
    const source = await readOwnedSourceDraft(access, signal, {
      suppliedSources: true,
    });
    draft = source.draft;
    sourceAccess = source.sourceAccess;
    const prepared = prepareCitationParagraphs(draft, 1000);
    revision = prepared.revision;
    totalUnits = prepared.totalParagraphs;
    limitations.push(
      ...prepared.limitations,
      ...source.scope.limitations,
      'This review/export covers only imported files. Unlisted dependencies and complete repository inventory were not verified.',
    );
    for (const p of prepared.paragraphs) {
      const original = draft.sources[p.file]!;
      const text = original.slice(p.start, p.end);
      const before = original.slice(
        scalarStart(original, Math.max(0, p.start - 600)),
        p.start,
      );
      const after = original.slice(
        p.end,
        scalarBoundary(original, Math.min(original.length, p.end + 600)),
      );
      units.push({
        id: p.id,
        text,
        eligibilityText: p.text,
        start: p.start,
        end: p.end,
        file: p.file,
        citationKeys: [...p.citationKeys],
        citationSpans: p.citationSpans.map((c) => ({ ...c })),
        passage: {
          text,
          ...(before ? { before } : {}),
          ...(after ? { after } : {}),
          locator: {
            kind: 'tex',
            file: p.file,
            startLine: lines(original, p.start),
            endLine: lines(original, p.end),
          },
          receipt: digest([
            CHAT_PREPARATION_VERSION,
            revision,
            p.id,
            p.start,
            p.end,
            text,
            before,
            after,
          ]),
        },
      });
    }
  } else {
    revision = digest([
      'rai-pdf-native-units@1',
      s.id,
      s.rawHash,
      extraction.derivedHash,
    ]);
    for (const block of extraction.blocks) {
      if (block.kind !== 'page')
        throw new ChatReviewError('REVIEW_SOURCE_UNAVAILABLE');
      const page = extraction.text.slice(block.start, block.end);
      // PDF.js does not establish true paragraphs. Bounded contiguous page-text units preserve offsets.
      for (let local = 0; local < page.length;) {
        const end = scalarBoundary(page, Math.min(page.length, local + 4000));
        const text = page.slice(local, end);
        if (text.trim()) {
          totalUnits++;
          const start = block.start + local,
            finish = block.start + end;
          const id = digest([revision, block.page, start, finish]);
          if (units.length < 1000)
            units.push({
              id,
              text,
              start,
              end: finish,
              citationKeys: [],
              citationSpans: [],
              passage: {
                text,
                ...(local
                  ? { before: page.slice(Math.max(0, local - 600), local) }
                  : {}),
                ...(end < page.length
                  ? { after: page.slice(end, end + 600) }
                  : {}),
                locator: {
                  kind: 'pdf',
                  filename: s.filename,
                  physicalPage: block.page,
                },
                receipt: digest([revision, id, text]),
              },
            });
        }
        local = end;
      }
    }
    limitations.push(
      'PDF review covers extracted text only; images, formulas, reading order and citation-to-bibliography linkage are not certified.',
    );
    if (access.supportingPapers?.length)
      sourceAccess = createSnapshotSourceAccess(
        paperBundle(access.supportingPapers),
      );
  }
  if (!units.length) throw new ChatReviewError('REVIEW_SOURCE_UNAVAILABLE');
  const sources: PreparedSource[] = [];
  if (sourceAccess) {
    for (const doc of sourceAccess.documents) {
      let record: ResolvedRecord | undefined;
      const paper = access.supportingPapers?.find((p) =>
        p.projection.pages.some(
          (_, index) => doc.sourceId === 'pdf-' + p.id + '-' + index,
        ),
      );
      if (paper) {
        const page = paper.projection.pages.find(
          (_, index) => doc.sourceId === 'pdf-' + paper.id + '-' + index,
        )!;
        if (
          doc.page !== page.page ||
          paper.projection.extraction?.text.slice(page.start, page.end) !==
            doc.text
        )
          throw new ChatReviewError('REVIEW_SOURCE_UNAVAILABLE');
        const identity = paper.identity;
        record = {
          title: identity.title,
          authors: [...identity.authors],
          year: identity.year,
          doi: identity.doi,
          arxivId: identity.arxivId,
          venue: null,
          type: 'article',
          source: 'researcher-supplied',
          sourceUrl: identity.arxivId
            ? 'https://arxiv.org/abs/' + identity.arxivId
            : 'https://doi.org/' + identity.doi,
          retrievedAt: paper.createdAt,
        };
      } else {
        const identifier = doc.work.startsWith('doi:')
          ? { doi: doc.work.slice(4) }
          : { arxivId: doc.work.slice(6) };
        const matches: ResolvedRecord[] = [];
        for (const resolver of Object.values(
          sourceAccess.resolution.resolvers,
        )) {
          if (!resolver) continue;
          const found = await resolver.lookupById(identifier, { signal });
          if (found.status === 'found')
            matches.push(
              ...found.records.filter((r) =>
                workIdentifiers(candidateFromRecord(r).reference).includes(
                  doc.work,
                ),
              ),
            );
        }
        // A technical bundle has no upload-to-record relation. Refuse conflicting identity/version mappings.
        const identities = new Set(
          matches.map((r) =>
            digest([candidateFromRecord(r).reference, r.venue]),
          ),
        );
        if (identities.size > 1)
          throw new ChatReviewError('REVIEW_SOURCE_UNAVAILABLE');
        record = matches[0];
      }
      const locator: ExactPassage['locator'] = doc.page
        ? {
            kind: 'pdf',
            filename: paper?.filename ?? doc.section ?? 'Supplied source',
            physicalPage: doc.page,
          }
        : {
            kind: 'web',
            url: record?.sourceUrl ?? 'https://rai.invalid/supplied-source',
            label: doc.section ?? doc.work,
          };
      sources.push({
        id: doc.sourceId,
        title: record?.title ?? doc.work,
        work: paper?.identity.arxivId
          ? 'arxiv:' + paper.identity.arxivId
          : doc.work,
        text: doc.text,
        locator,
        access: doc.kind === 'abstract' ? 'abstract' : 'fulltext-window',
        ...(record ? { record } : {}),
        ...(paper
          ? {
              upload: {
                paperId: paper.id,
                rawHash: paper.rawHash,
                uploadedAt: paper.createdAt,
                extractorVersion: paper.projection.extractorVersion,
                extractorConfigHash: paper.projection.extractorConfigHash,
                physicalPage: doc.page!,
              },
            }
          : {}),
        identityOrigin: 'supplied',
        limitations: [
          ...sourceAccess.limitations,
          'Supplied source identity; not independently verified.',
          ...(paper
            ? [
                'Uploaded file ' +
                  paper.filename +
                  '; uploaded ' +
                  paper.createdAt +
                  '; SHA-256 ' +
                  paper.rawHash +
                  '; arXiv version ' +
                  (paper.identity.arxivId ?? 'not supplied') +
                  '.',
                ...paper.projection.limitations,
              ]
            : []),
        ],
      });
    }
  }
  return {
    preparationVersion: CHAT_PREPARATION_VERSION,
    name: s.filename,
    format: extraction.format === 'pdf' ? 'pdf' : 'latex',
    revision,
    units,
    totalUnits,
    limitations: [...new Set(limitations)],
    ...(draft ? { draft } : {}),
    sources,
  };
}
