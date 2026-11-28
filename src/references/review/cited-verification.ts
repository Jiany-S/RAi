import { createHash } from 'node:crypto';
import { z } from 'zod';
import {
  assessSourceEvidence,
  prepareCitedSourceEvidence,
} from '../audit/evidence.js';
import type {
  Candidate,
  EvidencePreparationDependencies,
  ExistingCitedClaim,
  SelectedPassage,
  SourceEvidence,
} from '../audit/evidence.js';
import {
  draftRevision,
  fingerprint,
  openDraft,
  prepareCitationParagraphs,
} from '../audit/scan.js';
import type { Draft, PreparedParagraph } from '../audit/scan.js';
import { parse } from '../bibtex/index.js';
import type { Citation } from '../latex/index.js';
import { referenceFromBibtex } from '../match/index.js';

const allowedId = z
  .string()
  .regex(/^[a-zA-Z0-9._:-]+$/u)
  .max(128);
const digest = z.string().regex(/^[a-f0-9]{64}$/u);
const span = z.strictObject({
  start: z.int().min(0).max(2_097_152),
  end: z.int().positive().max(2_097_152),
  text: z
    .string()
    .min(1)
    .max(2000)
    .refine((value) => value.trim().length > 0),
});
const permittedText = z.strictObject({
  /** An opaque, host-issued label. Never a filesystem path or access token. */
  sourceId: allowedId,
  work: z
    .string()
    .max(300)
    .regex(
      /^(?:doi:10\.\d{4,9}\/[^\s]+|arxiv:(?:[0-9]{4}\.[0-9]{4,5}|[a-z.-]+\/[0-9]{7})v[1-9][0-9]*)$/u,
    ),
  authorization: z.enum(['operator-selected', 'open-license']),
  page: z.int().positive().max(100_000).optional(),
  section: z.string().trim().min(1).max(100).optional(),
  text: z.string().min(1).max(120_000),
  start: z.int().min(0).max(120_000),
  end: z.int().positive().max(120_000),
});
const inspectInput = z.strictObject({
  revision: digest,
  occurrenceId: digest,
  claim: span,
});
const assessmentInput = z.strictObject({
  revision: digest,
  pairId: digest,
  evidenceId: digest,
  attribution: z.strictObject({
    host: z.string().trim().min(1).max(120),
    model: z.string().trim().min(1).max(120),
  }),
  answer: z.unknown(),
});
const maxOccurrences = 2000;
const maxPairs = 2000;

type PermittedText = z.infer<typeof permittedText>;
type Failure =
  | 'stale-revision'
  | 'invalid-request'
  | 'unknown-occurrence'
  | 'unbound-claim'
  | 'unsupported-context'
  | 'busy'
  | 'pair-limit'
  | 'stopped'
  | 'unknown-pair'
  | 'evidence-not-inspected'
  | 'evidence-id-mismatch'
  | 'assessment-already-recorded'
  | 'invalid-evidence-assessment';
const fail = (reason: Failure) => ({ ok: false as const, reason });

interface PassageReceipt {
  work: string;
  sourceId: string;
  authorization: PermittedText['authorization'];
  sourceTextSha256: string;
  /** UTF-16 offsets within the supplied page/section text. */
  start: number;
  end: number;
  page?: number;
  section?: string;
}

function selectPassages(textUnits: readonly PermittedText[]) {
  if (textUnits.length > 20) throw new Error('SOURCE_SELECTION_LIMIT');
  const receipts = new Map<string, PassageReceipt>();
  const passages: SelectedPassage[] = [];
  let total = 0;
  for (const raw of textUnits) {
    const parsed = permittedText.safeParse(raw);
    if (!parsed.success) throw new Error('INVALID_SOURCE_SELECTION');
    const { text, page, section, ...selection } = parsed.data;
    const receipt = {
      ...selection,
      ...(page !== undefined ? { page } : {}),
      ...(section !== undefined ? { section } : {}),
    };
    const units = Buffer.byteLength(text, 'utf8');
    total += units;
    const snippet = text.slice(receipt.start, receipt.end);
    if (
      (!receipt.page && !receipt.section) ||
      receipt.end <= receipt.start ||
      receipt.end > text.length ||
      units > 120_000 ||
      total > 1_000_000 ||
      !snippet.trim() ||
      Buffer.byteLength(snippet, 'utf8') > 12000 ||
      receipts.has(receipt.work)
    )
      throw new Error('INVALID_SOURCE_SELECTION');
    const sourceTextSha256 = createHash('sha256')
      .update(text, 'utf8')
      .digest('hex');
    receipts.set(receipt.work, { ...receipt, sourceTextSha256 });
    // Including the receipt digest in the locator binds the existing prepared ID to
    // the authorized text unit, coordinates and provenance, not just equal wording.
    const location = [
      receipt.page ? 'Page ' + receipt.page : '',
      receipt.section ?? '',
      'selection ' + fingerprint({ ...receipt, sourceTextSha256 }),
    ]
      .filter(Boolean)
      .join(' / ');
    passages.push({ work: receipt.work, text: snippet, locator: location });
  }
  return { passages, receipts };
}

interface Occurrence {
  id: string;
  citation: Citation;
  paragraph: PreparedParagraph | undefined;
}

interface VerificationPair {
  occurrenceId: string;
  claim: ExistingCitedClaim | Omit<ExistingCitedClaim, 'source'>;
  evidence: SourceEvidence | null;
  provenance: PassageReceipt | null;
  limitations: string[];
  attribution?: z.infer<typeof assessmentInput>['attribution'];
}

/**
 * A draft-scoped, transport-independent verification queue. A trusted host
 * supplies the session ID, authorized source text and configured resolution
 * cache. Host judgments never authorize edits. Replace the session on edit.
 */
export function createCitedVerification(
  initial: Draft,
  options: {
    reviewId: string;
    resolution: EvidencePreparationDependencies['resolution'];
    selectedText?: readonly PermittedText[];
  },
) {
  if (!allowedId.safeParse(options.reviewId).success)
    throw new Error('INVALID_REVIEW_ID');
  const draft = structuredClone(initial);
  const revision = draftRevision(draft);
  const { passages, receipts } = selectPassages(options.selectedText ?? []);
  const prepared = prepareCitationParagraphs(draft);
  const project = openDraft(draft);
  const citations =
    project?.citations.filter((c) => c.inText && !c.wildcard) ?? [];
  const limitations = [...prepared.limitations];
  if (citations.length > maxOccurrences)
    limitations.push('citation-occurrence-limit');
  const byCommand = new Map<string, PreparedParagraph>();
  for (const paragraph of prepared.paragraphs)
    for (const range of paragraph.citationSpans)
      byCommand.set(paragraph.file + ':' + range.start, paragraph);

  const occurrences = new Map<string, Occurrence>();
  for (const citation of citations.slice(0, maxOccurrences)) {
    const id = fingerprint([
      options.reviewId,
      revision,
      citation.file,
      citation.keySpan,
      citation.key,
    ]);
    const paragraph = byCommand.get(
      citation.file + ':' + citation.commandSpan.start,
    );
    occurrences.set(id, { id, citation, paragraph });
  }

  const contextUnavailableOccurrences = [...occurrences.values()].filter(
    ({ paragraph }) => !paragraph,
  ).length;

  const bibliography = new Map<string, Candidate | null>();
  let bibliographyIncomplete = !!project?.warnings.some((w) =>
    ['MISSING_BIBLIOGRAPHY', 'AMBIGUOUS_PATH', 'UNSUPPORTED_ARGUMENT'].includes(
      w.code,
    ),
  );
  for (const file of project?.bibliographies ?? []) {
    const bib = parse(draft.sources[file]!);
    if (!bib.ok || bib.document.warnings.length) {
      bibliographyIncomplete = true;
      continue;
    }
    for (const entry of bib.document.allEntries) {
      bibliography.set(
        entry.key,
        bibliography.has(entry.key)
          ? null
          : { file, key: entry.key, reference: referenceFromBibtex(entry) },
      );
    }
  }
  const pairs = new Map<string, VerificationPair>();
  let busy = false;
  return {
    revision,
    list(offset = 0) {
      if (
        !Number.isSafeInteger(offset) ||
        offset < 0 ||
        offset > maxOccurrences
      )
        throw new Error('INVALID_OCCURRENCE_OFFSET');
      const batch = [...occurrences.values()].slice(offset, offset + 20);
      return {
        revision,
        occurrences: batch.map(({ id, citation, paragraph }) => ({
          id,
          file: citation.file,
          key: citation.key,
          keyLocation: { ...citation.keyLocation },
          keySpan: { ...citation.keySpan },
          paragraphId: paragraph?.id ?? null,
        })),
        nextOffset: offset + 20 < occurrences.size ? offset + 20 : null,
        limitations: [...limitations],
      };
    },
    context(occurrenceId: string) {
      const paragraph = occurrences.get(occurrenceId)?.paragraph;
      if (!paragraph) return null;
      return structuredClone({
        id: paragraph.id,
        file: paragraph.file,
        start: paragraph.start,
        end: paragraph.end,
        text: paragraph.text,
        citationKeys: paragraph.citationKeys,
        context: paragraph.context,
      });
    },
    async inspect(raw: unknown, caller: AbortSignal) {
      const request = inspectInput.safeParse(raw);
      if (!request.success) return fail('invalid-request');
      if (request.data.revision !== revision) return fail('stale-revision');
      const occurrence = occurrences.get(request.data.occurrenceId);
      if (!occurrence) return fail('unknown-occurrence');
      const { citation, paragraph } = occurrence;
      if (!paragraph) return fail('unsupported-context');
      const { start, end, text } = request.data.claim;
      if (
        start < paragraph.start ||
        end > paragraph.end ||
        end <= start ||
        project?.proseSources[citation.file]?.slice(start, end) !== text ||
        draft.sources[citation.file]?.slice(start, end) !== text ||
        paragraph.citationSpans.some((c) => start < c.end && end > c.start)
      )
        return fail('unbound-claim');
      const id = fingerprint([occurrence.id, start, end, text]);
      const current = pairs.get(id);
      if (current?.evidence && current.evidence.scope !== 'none')
        return { ok: true as const, value: structuredClone(current) };
      if (caller.aborted) return fail('stopped');
      if (busy) return fail('busy');
      if (!current && pairs.size >= maxPairs) return fail('pair-limit');
      const bound = {
        kind: 'existing-citation' as const,
        id,
        revision,
        file: citation.file,
        start,
        end,
        claim: text,
      };
      const source = bibliography.get(citation.key);
      const value: VerificationPair = {
        occurrenceId: occurrence.id,
        claim: bound,
        evidence: null,
        provenance: null,
        limitations: [],
      };
      if (!source || bibliographyIncomplete) {
        value.limitations.push(
          bibliographyIncomplete
            ? 'bibliography-incomplete'
            : source === null
              ? 'ambiguous-reference'
              : 'missing-reference',
        );
      } else {
        busy = true;
        try {
          const signal = AbortSignal.any([caller, AbortSignal.timeout(60000)]);
          const claim = { ...bound, source };
          const result = await prepareCitedSourceEvidence(
            draft,
            claim,
            { resolution: options.resolution, passages },
            signal,
          );
          if (signal.aborted) return fail('stopped');
          value.claim = claim;
          value.evidence = result.candidates[0] ?? null;
          value.limitations = [
            ...new Set([
              ...result.limitations,
              ...(value.evidence?.limitations ?? []),
            ]),
          ];
          if (
            value.evidence?.scope === 'full-text-passage' &&
            value.evidence.inspectedWork
          )
            value.provenance =
              receipts.get(value.evidence.inspectedWork) ?? null;
        } finally {
          busy = false;
        }
      }
      pairs.set(id, value);
      return { ok: true as const, value: structuredClone(value) };
    },
    recordAssessment(raw: unknown) {
      const request = assessmentInput.safeParse(raw);
      if (!request.success) return fail('invalid-request');
      if (request.data.revision !== revision) return fail('stale-revision');
      const pair = pairs.get(request.data.pairId);
      if (!pair) return fail('unknown-pair');
      if (!pair.evidence || pair.evidence.scope === 'none')
        return fail('evidence-not-inspected');
      if (pair.evidence.id !== request.data.evidenceId)
        return fail('evidence-id-mismatch');
      if (pair.attribution) return fail('assessment-already-recorded');
      if (!('source' in pair.claim)) return fail('evidence-not-inspected');
      const checked = assessSourceEvidence(
        draft,
        pair.claim,
        pair.evidence,
        request.data.answer,
      );
      if (checked.status !== 'assessed')
        return fail('invalid-evidence-assessment');
      pair.evidence = checked.evidence;
      pair.attribution = request.data.attribution;
      return { ok: true as const, value: structuredClone(pair) };
    },
    coverage() {
      const rows = [...pairs.values()];
      const inspected = new Set(
        rows
          .filter((row) => row.evidence && row.evidence.scope !== 'none')
          .map((row) => row.occurrenceId),
      );
      const attempted = new Set(rows.map((row) => row.occurrenceId));
      return {
        locatedOccurrences: citations.length,
        queuedOccurrences: occurrences.size,
        attemptedOccurrences: attempted.size,
        inspectedOccurrences: inspected.size,
        unavailableOccurrences: attempted.size - inspected.size,
        contextUnavailableOccurrences,
        unqueuedOccurrences: citations.length - occurrences.size,
        uncheckedOccurrences:
          occurrences.size - contextUnavailableOccurrences - attempted.size,
        boundClaimPairs: rows.length,
        hostAssessedClaimPairs: rows.filter((row) => row.attribution).length,
        limitations: [...limitations],
      };
    },
  };
}
