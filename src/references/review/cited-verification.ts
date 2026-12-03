import { createHash } from 'node:crypto';
import { z } from 'zod';
import {
  assessSourceEvidence,
  prepareCitedSourceEvidence,
  referenceTargetSchema,
  sourceCandidateKey,
  workIdentifiers,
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
  role: z.enum(['original-result', 'secondary-report', 'synthesis']).optional(),
  references: z
    .array(
      z.strictObject({
        marker: z.string().min(1).max(160),
        offset: z.int().min(0).max(120_000),
        target: referenceTargetSchema,
      }),
    )
    .max(20)
    .optional(),
});
const inspectInput = z.strictObject({
  revision: digest,
  occurrenceId: digest,
  claim: span,
  selectionId: digest.optional(),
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
const followInput = z.strictObject({
  revision: digest,
  pairId: digest,
  evidenceId: digest,
  /** UTF-16 position in the parent's exact inspected excerpt. */
  offset: z.int().min(0).max(12_000),
  intent: z.literal('original-contribution'),
  selectionId: digest.optional(),
});
const maxOccurrences = 2000;
const maxPairs = 2000;

type PermittedText = z.infer<typeof permittedText>;
/** Supplied only by a trusted host/extractor, never by a model tool argument. */
export type AuthorizedSourceSelection = PermittedText;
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
  | 'invalid-evidence-assessment'
  | 'not-secondary-attribution'
  | 'reference-not-local'
  | 'reference-cycle'
  | 'attribution-hop-limit'
  | 'unknown-source-selection'
  | 'source-selection-required'
  | 'selected-passage-unavailable';
const fail = (reason: Failure) => ({ ok: false as const, reason });

interface PassageReceipt {
  selectionId: string;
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

function selectPassages(
  textUnits: readonly PermittedText[],
  reviewId: string,
  revision: string,
) {
  if (textUnits.length > 20) throw new Error('SOURCE_SELECTION_LIMIT');
  const receipts = new Map<string, PassageReceipt>();
  const passages = new Map<string, SelectedPassage>();
  const workCounts = new Map<string, number>();
  let total = 0;
  for (const raw of textUnits) {
    const parsed = permittedText.safeParse(raw);
    if (!parsed.success) throw new Error('INVALID_SOURCE_SELECTION');
    const { text, page, section, role, references, ...selection } = parsed.data;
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
      Buffer.byteLength(snippet, 'utf8') > 12000
    )
      throw new Error('INVALID_SOURCE_SELECTION');
    const sourceTextSha256 = createHash('sha256')
      .update(text, 'utf8')
      .digest('hex');
    const selectionId = fingerprint([
      reviewId,
      revision,
      receipt,
      sourceTextSha256,
    ]);
    if (passages.has(selectionId)) throw new Error('INVALID_SOURCE_SELECTION');
    // The locator binds the prepared evidence ID to the exact text unit and selection.
    const location = [
      receipt.page ? 'Page ' + receipt.page : '',
      receipt.section ?? '',
      'selection ' + selectionId,
    ]
      .filter(Boolean)
      .join(' / ');
    const mappings = references
      ?.filter(
        ({ offset, marker }) =>
          offset >= receipt.start && offset + marker.length <= receipt.end,
      )
      .map((edge) => ({ ...edge, offset: edge.offset - receipt.start }));
    receipts.set(location, { ...receipt, sourceTextSha256, selectionId });
    workCounts.set(receipt.work, (workCounts.get(receipt.work) ?? 0) + 1);
    passages.set(selectionId, {
      work: receipt.work,
      text: snippet,
      locator: location,
      ...(role ? { role } : {}),
      ...(mappings ? { references: mappings } : {}),
    });
  }
  return { passages, receipts, workCounts };
}

interface Occurrence {
  id: string;
  citation: Citation;
  paragraph: PreparedParagraph | undefined;
}

interface VerificationPair {
  /** One binding across all explicit selections for this claim–citation pair. */
  bindingId: string;
  occurrenceId: string;
  claim: ExistingCitedClaim | Omit<ExistingCitedClaim, 'source'>;
  evidence: SourceEvidence | null;
  provenance: PassageReceipt | null;
  limitations: string[];
  attribution?: z.infer<typeof assessmentInput>['attribution'];
}

interface AttributionFollowUp extends VerificationPair {
  parentEvidenceId: string;
  parentMarker: { marker: string; offset: number };
  parentQuote: NonNullable<SourceEvidence['evidenceQuotes']>[number];
  hop: number;
  ancestorIdentities: string[];
}

function identities(
  candidate: Candidate,
  evidence?: SourceEvidence | null,
): string[] {
  return [
    sourceCandidateKey(candidate),
    ...workIdentifiers(candidate.reference),
    ...(evidence?.record ? workIdentifiers(evidence.record) : []),
  ];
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
    selection?: import('../audit/scan.js').ParagraphSelection;
  },
) {
  if (!allowedId.safeParse(options.reviewId).success)
    throw new Error('INVALID_REVIEW_ID');
  const draft = structuredClone(initial);
  const revision = draftRevision(draft);
  const {
    passages,
    receipts,
    workCounts: initialWorkCounts,
  } = selectPassages(options.selectedText ?? [], options.reviewId, revision);
  // Constructor-authorized selections preserve the pure queue's default behavior.
  // Retrieval admissions require their explicit selection ID on each inspection.
  const initialPassages = [...passages.values()];
  let selectedBytes = (options.selectedText ?? []).reduce(
    (total, unit) => total + Buffer.byteLength(unit.text, 'utf8'),
    0,
  );
  const prepared = prepareCitationParagraphs(draft, 500, options.selection);
  const project = openDraft(draft);
  const citations =
    project?.citations.filter(
      (c) =>
        c.inText &&
        !c.wildcard &&
        (!options.selection ||
          (c.file === options.selection.file &&
            c.keyLocation.line >= options.selection.startLine &&
            c.keyLocation.line <= options.selection.endLine)),
    ) ?? [];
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
    if (
      !bib.ok ||
      bib.document.warnings.some(
        (warning) =>
          warning.code !== 'DUPLICATE_ENTRY' &&
          warning.code !== 'DUPLICATE_FIELD',
      )
    ) {
      bibliographyIncomplete = true;
      continue;
    }
    for (const entry of bib.document.allEntries) {
      const fields = entry.allFields.map((field) => field.name.toLowerCase());
      const ambiguousFields = new Set(fields).size !== fields.length;
      bibliography.set(
        entry.key,
        bibliography.has(entry.key) || ambiguousFields
          ? null
          : { file, key: entry.key, reference: referenceFromBibtex(entry) },
      );
    }
  }
  const pairs = new Map<string, VerificationPair>();
  const followUps = new Map<string, AttributionFollowUp>();
  let busy = false;
  const anyPair = (id: string) => pairs.get(id) ?? followUps.get(id);
  async function prepare(
    claim: ExistingCitedClaim,
    selectionId: string | undefined,
    signal: AbortSignal,
  ) {
    const selected = selectionId ? passages.get(selectionId) : undefined;
    if (selectionId && !selected) return fail('unknown-source-selection');
    const result = await prepareCitedSourceEvidence(
      draft,
      claim,
      {
        resolution: options.resolution,
        passages: selected ? [selected] : initialPassages,
      },
      signal,
    );
    if (signal.aborted) return fail('stopped');
    const evidence = result.candidates[0] ?? null;
    const provenance =
      evidence?.scope === 'full-text-passage' && evidence.passage
        ? (receipts.get(evidence.passage.locator) ?? null)
        : null;
    if (selectionId && provenance?.selectionId !== selectionId)
      return fail('selected-passage-unavailable');
    if (
      !selectionId &&
      provenance &&
      (initialWorkCounts.get(provenance.work) ?? 0) > 1
    )
      return fail('source-selection-required');
    return {
      ok: true as const,
      evidence,
      provenance,
      limitations: [
        ...new Set([...result.limitations, ...(evidence?.limitations ?? [])]),
      ],
    };
  }
  return {
    revision,
    /** Admit a bounded retrieval window from the trusted source corpus. No fetching. */
    addSelections(units: readonly AuthorizedSourceSelection[]) {
      const added = selectPassages(units, options.reviewId, revision);
      let bytes = 0;
      let count = 0;
      for (const [id, value] of added.passages) {
        const existing = passages.get(id);
        if (existing) {
          if (JSON.stringify(existing) !== JSON.stringify(value))
            throw new Error('SOURCE_SELECTION_CONFLICT');
          continue;
        }
        count++;
        bytes += Buffer.byteLength(value.text, 'utf8');
      }
      if (passages.size + count > 200 || selectedBytes + bytes > 1_000_000)
        throw new Error('SOURCE_SELECTION_LIMIT');
      for (const [location, receipt] of added.receipts) {
        if (passages.has(receipt.selectionId)) continue;
        receipts.set(location, receipt);
        passages.set(
          receipt.selectionId,
          added.passages.get(receipt.selectionId)!,
        );
      }
      selectedBytes += bytes;
      return [...added.receipts.values()].map((receipt) => ({ ...receipt }));
    },
    listSelections() {
      return [...receipts.values()].map((receipt) => ({ ...receipt }));
    },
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
      const { selectionId } = request.data;
      if (selectionId && !passages.has(selectionId))
        return fail('unknown-source-selection');
      const bindingId = fingerprint([occurrence.id, start, end, text]);
      const id = selectionId
        ? fingerprint([bindingId, selectionId])
        : bindingId;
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
        bindingId,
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
          const result = await prepare(claim, selectionId, signal);
          if (!result.ok) return result;
          value.claim = claim;
          value.evidence = result.evidence;
          value.limitations = result.limitations;
          value.provenance = result.provenance;
        } finally {
          busy = false;
        }
      }
      pairs.set(id, value);
      return { ok: true as const, value: structuredClone(value) };
    },
    async followReference(raw: unknown, caller: AbortSignal) {
      const request = followInput.safeParse(raw);
      if (!request.success) return fail('invalid-request');
      if (request.data.revision !== revision) return fail('stale-revision');
      const parent = anyPair(request.data.pairId);
      if (!parent) return fail('unknown-pair');
      const evidence = parent.evidence;
      if (!evidence || evidence.id !== request.data.evidenceId)
        return fail('evidence-id-mismatch');
      if (
        !('source' in parent.claim) ||
        !parent.attribution ||
        evidence.scope !== 'full-text-passage' ||
        evidence.role !== 'secondary-report' ||
        (evidence.support !== 'supported' &&
          evidence.support !== 'partially-supported')
      )
        return fail('not-secondary-attribution');
      const previous = followUps.get(parent.claim.id);
      const hop = (previous?.hop ?? 0) + 1;
      if (hop > 2) return fail('attribution-hop-limit');
      const edges =
        evidence.mappedReferences?.filter(
          (edge) => edge.offset === request.data.offset,
        ) ?? [];
      if (edges.length !== 1) return fail('reference-not-local');
      const edge = edges[0]!;
      const excerpt = evidence.inspectedText!;
      const quote = evidence.evidenceQuotes?.find(
        ({ start, end }) =>
          (edge.offset >= start && edge.offset + edge.marker.length <= end) ||
          (edge.offset >= end &&
            edge.offset - end <= 24 &&
            /^[\s.,;:()[\]]*$/u.test(excerpt.slice(end, edge.offset))),
      );
      if (!quote) return fail('reference-not-local');
      const candidate = { reference: edge.target };
      const ancestorIdentities = [
        ...new Set([
          ...(previous?.ancestorIdentities ?? []),
          ...identities(parent.claim.source, evidence),
        ]),
      ];
      const isAncestor = (key: string) => ancestorIdentities.includes(key);
      if (identities(candidate).some(isAncestor))
        return fail('reference-cycle');
      const { selectionId } = request.data;
      const bindingId = fingerprint([parent.bindingId, evidence.id, edge]);
      const id = selectionId
        ? fingerprint([bindingId, selectionId])
        : bindingId;
      const current = followUps.get(id);
      if (current?.evidence && current.evidence.scope !== 'none')
        return { ok: true as const, value: structuredClone(current) };
      if (caller.aborted) return fail('stopped');
      if (busy) return fail('busy');
      if (!current && followUps.size >= maxPairs) return fail('pair-limit');
      const claim = { ...parent.claim, id, source: candidate };
      busy = true;
      try {
        const signal = AbortSignal.any([caller, AbortSignal.timeout(60000)]);
        const result = await prepare(claim, selectionId, signal);
        if (!result.ok) return result;
        if (identities(candidate, result.evidence).some(isAncestor))
          return fail('reference-cycle');
        const value: AttributionFollowUp = {
          bindingId,
          occurrenceId: parent.occurrenceId,
          claim,
          evidence: result.evidence,
          provenance: result.provenance,
          limitations: result.limitations,
          parentEvidenceId: evidence.id,
          parentMarker: { marker: edge.marker, offset: edge.offset },
          parentQuote: quote,
          hop,
          ancestorIdentities,
        };
        followUps.set(id, value);
        return { ok: true as const, value: structuredClone(value) };
      } finally {
        busy = false;
      }
    },
    recordAssessment(raw: unknown) {
      const request = assessmentInput.safeParse(raw);
      if (!request.success) return fail('invalid-request');
      if (request.data.revision !== revision) return fail('stale-revision');
      const pair = anyPair(request.data.pairId);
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
      const countBindings = (pairs: VerificationPair[]) =>
        new Set(pairs.map((row) => row.bindingId)).size;
      const children = [...followUps.values()];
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
        boundClaimPairs: countBindings(rows),
        hostAssessedClaimPairs: countBindings(
          rows.filter((row) => row.attribution),
        ),
        attributionFollowUps: countBindings(children),
        hostAssessedAttributionFollowUps: countBindings(
          children.filter((row) => row.attribution),
        ),
        limitations: [...limitations],
      };
    },
  };
}
