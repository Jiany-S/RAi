import { randomBytes } from 'node:crypto';
import { z } from 'zod';
import type { Draft, Gap } from '../references/audit/scan.js';
import {
  fingerprint,
  openDraft,
  untilStopped,
} from '../references/audit/scan.js';
import { addEntry, parse as parseBibtex } from '../references/bibtex/index.js';
import type {
  SourceEvidence,
  EvidencePreparationDependencies,
} from '../references/audit/evidence.js';
import {
  prepareSourceEvidence,
  assessSourceEvidence,
  sourceEvidenceArtifact,
} from '../references/audit/evidence.js';
import { formatCitation } from '../references/audit/format.js';
import { locate } from '../references/latex/index.js';
import type {
  CitationEdit,
  CitationPreview,
  ConfirmedTemplate,
} from '../references/audit/format.js';
import { createCitationReview } from '../references/review/index.js';
import type {
  CitationReview,
  HumanDecisionAccess,
} from '../references/review/index.js';
import {
  applyInput,
  assessmentInput,
  decisionInput,
  draftInput,
  editInput,
  evidenceAssessmentInput,
  evidenceInput,
  fileActionInput,
  nextBatchInput,
  parseInput,
  previewInput,
  revisionId,
  ReviewTransportError,
  reportInput,
  sessionInput,
} from './contracts.js';

export interface EvidencePort {
  prepare(
    draft: Draft,
    gap: Gap,
    input: unknown,
    signal: AbortSignal,
    /** Scope provisional observation handles to the active review generation. */
    observationScope?: string,
  ): Promise<{
    status: 'complete' | 'partial';
    candidates: SourceEvidence[];
    limitations: string[];
  }>;
  /** Verify one discovery observation from this claim's own session. */
  prepareSelected?(
    draft: Draft,
    gap: Gap,
    candidate: SourceEvidence,
    signal: AbortSignal,
  ): ReturnType<EvidencePort['prepare']>;
  assess(
    draft: Draft,
    gap: Gap,
    evidence: SourceEvidence,
    answer: unknown,
  ):
    | { status: 'assessed'; evidence: SourceEvidence }
    | { status: 'review-needed'; reason: string };
}

/** A deployment may inject approved indexes; document text is never sent as search terms implicitly. */
export function deterministicEvidencePort(
  dependencies: EvidencePreparationDependencies,
): EvidencePort {
  return {
    prepare(draft, gap, raw, signal) {
      const input = parseInput(
        z.strictObject({
          searchTerms: z.string().trim().min(1).max(240).optional(),
        }),
        raw,
      );
      return prepareSourceEvidence(
        draft,
        gap,
        dependencies,
        signal,
        input.searchTerms,
      );
    },
    assess: assessSourceEvidence,
  };
}

type ProposedPreview = Extract<CitationPreview, { status: 'proposed' }> & {
  id: string;
};
interface Decision {
  generation: string;
  revision: string;
  claimId: string;
  evidenceId: string;
  action: 'accept' | 'reject';
  actor: string;
  previewId?: string;
}
interface Session {
  id: string;
  generationId: string;
  draft: Draft;
  review: CitationReview;
  human: HumanDecisionAccess;
  evidence: Map<string, SourceEvidence>;
  evidenceAttributions: Map<string, { host: string; model: string }>;
  previews: Map<string, ProposedPreview>;
  decisions: Decision[];
  staleDecisions: Decision[];
  createdAt: number;
  touchedAt: number;
  generation: AbortController;
  busy: boolean;
}
/** Stored source evidence per session and per claim. */
export const MAX_SESSION_EVIDENCE = 400;
export const MAX_CLAIM_EVIDENCE = 16;
/** Unverified discovery leads kept per claim; the rest of its room stays for verified sources. */
export const MAX_CLAIM_DISCOVERY_LEADS = 10;
export const MAX_SESSION_PREVIEWS = 200;
function isDiscoveryLead(evidence: SourceEvidence) {
  return (
    evidence.identity === 'unverified' &&
    evidence.limitations.includes('discovery-observation')
  );
}
function claimEvidence(session: Session, claimId: string) {
  return [...session.evidence.values()].filter(
    (evidence) => evidence.claimId === claimId,
  );
}
const selectedEvidenceInput = z.strictObject({ candidateId: revisionId });
const attributionAnswer = z.strictObject({
  attribution: z.strictObject({
    host: z.string().min(1).max(160),
    model: z.string().min(1).max(160),
  }),
  answer: z.unknown(),
});
const copy = <T>(value: T): T => structuredClone(value);
const artifact = (evidence: SourceEvidence) =>
  fingerprint(sourceEvidenceArtifact(evidence));
const sessionRef = (value: { sessionId: string; revision: string }) => ({
  sessionId: value.sessionId,
  revision: value.revision,
});
function draftValue(value: {
  sources: Record<string, string>;
  root?: string | undefined;
}): Draft {
  return copy({
    sources: value.sources,
    ...(value.root === undefined ? {} : { root: value.root }),
  });
}
function requireValue<T>(
  result: { ok: true; value: T } | { ok: false; error: { code: string } },
): T {
  if (!result.ok) throw new ReviewTransportError(result.error.code);
  return result.value;
}

/** Compose entry appends only; never rewrite an approved entry or citation key. */
function composeBibliographyAppends(
  original: string,
  edits: CitationEdit[],
): CitationEdit {
  const parsed = parseBibtex(original);
  if (!parsed.ok || parsed.document.warnings.length)
    throw new ReviewTransportError('EDIT_CONFLICT');
  const occupied = new Set(parsed.document.entries.map((entry) => entry.key));
  const entries = new Map<string, string>();
  for (const edit of edits) {
    const appended = parseBibtex(edit.after);
    if (
      !appended.ok ||
      appended.document.warnings.length ||
      appended.document.directives.length ||
      appended.document.allEntries.length !== 1 ||
      edit.before !== ''
    )
      throw new ReviewTransportError('EDIT_CONFLICT');
    const entry = appended.document.entries[0]!;
    if (
      edit.after.slice(0, entry.span.start).trim() ||
      edit.after.slice(entry.span.end).trim()
    )
      throw new ReviewTransportError('EDIT_CONFLICT');
    const text = edit.after.slice(entry.span.start, entry.span.end);
    if (
      occupied.has(entry.key) ||
      (entries.has(entry.key) && entries.get(entry.key) !== text)
    )
      throw new ReviewTransportError('EDIT_CONFLICT');
    entries.set(entry.key, text);
  }
  let document = parsed.document;
  // Canonical key order makes the group independent of acceptance order.
  for (const key of [...entries.keys()].sort()) {
    const added = addEntry(document, entries.get(key)!);
    if (!added.ok || added.document.warnings.length)
      throw new ReviewTransportError('EDIT_CONFLICT');
    document = added.document;
  }
  return {
    file: edits[0]!.file,
    start: original.length,
    end: original.length,
    before: '',
    after: document.source.slice(original.length),
  };
}

/** Per-process, bounded, in-memory sessions. Not an authenticated multi-user store. */
export class ReviewSessions {
  readonly #sessions = new Map<string, Session>();
  readonly #now: () => number;
  constructor(
    readonly options: {
      evidence?: EvidencePort;
      template?: ConfirmedTemplate;
      /** Trusted composition only; model tools cannot invoke decide or choose this actor. */
      decisionActor?: string;
      now?: () => number;
      /** Trusted-host preparation and batch caps, validated by the domain. */
      maxParagraphs?: number;
      maxBatchParagraphs?: number;
      maxBatchBytes?: number;
    } = {},
  ) {
    this.#now = options.now ?? Date.now;
  }

  #prune() {
    for (const [id, session] of this.#sessions) {
      if (this.#now() - session.touchedAt > 3_600_000) {
        session.generation.abort();
        this.#sessions.delete(id);
      }
    }
  }
  #current(sessionId: string): Session {
    this.#prune();
    const session = this.#sessions.get(sessionId);
    if (!session) throw new ReviewTransportError('SESSION_NOT_FOUND');
    session.touchedAt = this.#now();
    return session;
  }
  #session(input: { sessionId: string; revision: string }): Session {
    const session = this.#current(input.sessionId);
    if (session.review.summary().revision !== input.revision)
      throw new ReviewTransportError('STALE_REVISION');
    return session;
  }
  #claim(session: Session, claimId: string): Gap {
    const gap = session.review
      .scan()
      .findings.find((finding) => finding.id === claimId);
    if (!gap) throw new ReviewTransportError('CLAIM_NOT_FOUND');
    return gap;
  }
  #evidence(
    session: Session,
    claimId: string,
    evidenceId: string,
  ): SourceEvidence {
    const evidence = session.evidence.get(evidenceId);
    if (
      !evidence ||
      evidence.claimId !== claimId ||
      evidence.revision !== session.review.summary().revision
    )
      throw new ReviewTransportError('EVIDENCE_NOT_FOUND');
    return evidence;
  }
  open(raw: unknown) {
    const draft = draftValue(parseInput(draftInput, raw));
    this.#prune();
    if (this.#sessions.size >= 8)
      throw new ReviewTransportError('SESSION_LIMIT');
    const id = randomBytes(16).toString('hex');
    let human: HumanDecisionAccess | undefined;
    const review = createCitationReview(draft, {
      reviewId: id,
      limits: {
        ...(this.options.maxParagraphs === undefined
          ? {}
          : { maxParagraphs: this.options.maxParagraphs }),
        ...(this.options.maxBatchParagraphs === undefined
          ? {}
          : { maxBatchParagraphs: this.options.maxBatchParagraphs }),
        ...(this.options.maxBatchBytes === undefined
          ? {}
          : { maxBatchBytes: this.options.maxBatchBytes }),
      },
      attachHumanDecisions: (access) => {
        human = access;
      },
    });
    if (!human) throw new ReviewTransportError('HUMAN_BOUNDARY_UNAVAILABLE');
    const createdAt = this.#now();
    this.#sessions.set(id, {
      id,
      generationId: randomBytes(16).toString('hex'),
      draft,
      review,
      human,
      evidence: new Map(),
      evidenceAttributions: new Map(),
      previews: new Map(),
      decisions: [],
      staleDecisions: [],
      createdAt,
      touchedAt: createdAt,
      generation: new AbortController(),
      busy: false,
    });
    return this.report({ sessionId: id, revision: review.summary().revision });
  }
  list() {
    this.#prune();
    return [...this.#sessions.values()].map((session) => ({
      sessionId: session.id,
      generation: session.generationId,
      revision: session.review.summary().revision,
      coverage: session.review.summary().coverage,
    }));
  }
  listForPanel() {
    return this.list().map((summary) => {
      const session = this.#sessions.get(summary.sessionId)!;
      return {
        ...summary,
        root: session.draft.root,
        files: Object.keys(session.draft.sources),
        createdAt: session.createdAt,
      };
    });
  }
  changeFileForPanel(raw: unknown) {
    const input = parseInput(fileActionInput, raw);
    const session = this.#session(input);
    if (session.generationId !== input.generation)
      throw new ReviewTransportError('STALE_PROPOSAL');
    const { file, name } = input;
    const { sources, root } = session.draft;
    if (!Object.hasOwn(sources, file))
      throw new ReviewTransportError('FILE_NOT_FOUND');
    if (name === file) return this.report(sessionRef(input));
    if (
      name &&
      (Object.keys(sources).some(
        (path) => path.toLowerCase() === name.toLowerCase() && path !== file,
      ) ||
        name.slice(0, name.lastIndexOf('/') + 1) !==
          file.slice(0, file.lastIndexOf('/') + 1) ||
        name.slice(-4).toLowerCase() !== file.slice(-4).toLowerCase())
    )
      throw new ReviewTransportError('INVALID_FILE_NAME');
    const parsed = locate(sources, root ? { root } : {});
    if (!parsed.ok) throw new ReviewTransportError('FILE_DEPENDENCIES_UNKNOWN');
    const actualRoot = parsed.project.root;
    if (file === actualRoot && !name)
      throw new ReviewTransportError('ROOT_FILE_REQUIRED');
    if (
      file !== actualRoot &&
      (parsed.project.files.includes(file) ||
        parsed.project.bibliographies.includes(file) ||
        parsed.project.warnings.some(
          (warning) => warning.code === 'UNSUPPORTED_ARGUMENT',
        ))
    )
      throw new ReviewTransportError('FILE_REFERENCED');
    const revised = { ...sources };
    delete revised[file];
    if (name)
      Object.defineProperty(revised, name, {
        value: sources[file],
        enumerable: true,
      });
    return this.edit({
      ...sessionRef(input),
      generation: input.generation,
      draft: {
        sources: revised,
        root: actualRoot === file ? name : actualRoot,
      },
    });
  }
  deleteForPanel(raw: unknown) {
    const input = parseInput(applyInput, raw);
    const session = this.#session(input);
    if (session.generationId !== input.generation)
      throw new ReviewTransportError('STALE_PROPOSAL');
    session.generation.abort();
    this.#sessions.delete(session.id);
    return { deleted: true };
  }
  /** Trusted composition port. Never registered as a model tool or ownership proof. */
  trustedSnapshot(raw: unknown) {
    const input = parseInput(sessionInput, raw);
    const session = this.#session(input);
    return {
      sessionId: session.id,
      revision: input.revision,
      generation: session.generationId,
      draft: copy(session.draft),
      signal: session.generation.signal,
    };
  }
  nextBatch(raw: unknown) {
    const input = parseInput(nextBatchInput, raw),
      session = this.#session(input);
    return copy(
      requireValue(
        session.review.nextBatch({
          ...(input.maxParagraphs === undefined
            ? {}
            : { maxParagraphs: input.maxParagraphs }),
          ...(input.maxBytes === undefined ? {} : { maxBytes: input.maxBytes }),
        }),
      ),
    );
  }
  recordAssessment(raw: unknown) {
    const input = parseInput(assessmentInput, raw),
      session = this.#session(input);
    requireValue(session.review.recordAssessment(input.assessment));
    return this.report(sessionRef(input));
  }
  report(raw: unknown) {
    const input = parseInput(reportInput, raw),
      session =
        input.revision === undefined
          ? this.#current(input.sessionId)
          : this.#session({
              sessionId: input.sessionId,
              revision: input.revision,
            });
    const summary = session.review.summary();
    return copy({
      sessionId: session.id,
      ...summary,
      generation: session.generationId,
      resolution: {
        accepted: session.decisions.filter((d) => d.action === 'accept').length,
        rejected: session.decisions.filter((d) => d.action === 'reject').length,
        unresolved: summary.findings.filter(
          (finding) =>
            !session.decisions.some(
              (d) => d.claimId === finding.gap.id && d.action === 'accept',
            ),
        ).length,
      },
      contexts: summary.findings.map(({ gap }) => ({
        claimId: gap.id,
        file: gap.file,
        line: gap.line,
        before:
          session.draft.sources[gap.file]?.slice(
            Math.max(0, gap.start - 320),
            gap.start,
          ) ?? '',
        claim: gap.claim,
        after:
          session.draft.sources[gap.file]?.slice(gap.end, gap.end + 320) ?? '',
      })),
      evidence: [...session.evidence.values()].map((evidence) => ({
        ...evidence,
        attribution: session.evidenceAttributions.get(evidence.id) ?? null,
      })),
      previews: [...session.previews.values()],
      decisions: session.decisions,
      staleDecisions: session.staleDecisions,
      template: this.options.template ?? null,
      capabilities: {
        evidence: !!this.options.evidence,
        humanDecisions: this.options.decisionActor
          ? 'authenticated-operator-channel'
          : 'local-panel-only',
        export: 'in-memory-proposal',
        remoteAuthenticated: false,
      },
    });
  }
  async inspectEvidence(raw: unknown, caller: AbortSignal) {
    const input = parseInput(evidenceInput, raw),
      session = this.#session(input),
      gap = this.#claim(session, input.claimId);
    if (!this.options.evidence)
      throw new ReviewTransportError('EVIDENCE_NOT_CONFIGURED');
    if (session.busy) throw new ReviewTransportError('SESSION_BUSY');
    if (
      session.evidence.size >= MAX_SESSION_EVIDENCE ||
      claimEvidence(session, gap.id).length >= MAX_CLAIM_EVIDENCE
    )
      throw new ReviewTransportError('EVIDENCE_LIMIT');
    session.busy = true;
    const generation = session.generation;
    try {
      const signal = AbortSignal.any([
        caller,
        generation.signal,
        AbortSignal.timeout(60_000),
      ]);
      const port = this.options.evidence;
      const selection = selectedEvidenceInput.safeParse(input.input);
      const result = await untilStopped(signal, () => {
        if (selection.success && port.prepareSelected) {
          const candidate = this.#evidence(
            session,
            gap.id,
            selection.data.candidateId,
          );
          return port.prepareSelected(
            copy(session.draft),
            copy(gap),
            copy(candidate),
            signal,
          );
        }
        return port.prepare(
          copy(session.draft),
          copy(gap),
          input.input,
          signal,
          session.generationId,
        );
      });
      signal.throwIfAborted();
      this.#session(input);
      if (generation !== session.generation)
        throw new ReviewTransportError('STALE_REVISION');
      for (const evidence of result.candidates) {
        if (
          evidence.claimId !== gap.id ||
          evidence.revision !== input.revision ||
          !/^[a-f0-9]{64}$/.test(evidence.id)
        )
          throw new ReviewTransportError('INVALID_EVIDENCE');
        const stored = session.evidence.get(evidence.id);
        if (stored && artifact(stored) !== artifact(evidence))
          throw new ReviewTransportError('EVIDENCE_ID_CONFLICT');
      }
      // Unverified discovery leads are bounded per claim and trimmed, so one broad
      // search cannot use up the session; other evidence is stored whole or not at all.
      const fresh = result.candidates.filter(
        (evidence, index, all) =>
          !session.evidence.has(evidence.id) &&
          all.findIndex((other) => other.id === evidence.id) === index,
      );
      const leads = fresh.filter(isDiscoveryLead),
        others = fresh.filter((evidence) => !isDiscoveryLead(evidence)),
        stored = claimEvidence(session, gap.id),
        claimRoom = MAX_CLAIM_EVIDENCE - stored.length - others.length,
        sessionRoom =
          MAX_SESSION_EVIDENCE - session.evidence.size - others.length;
      if (claimRoom < 0 || sessionRoom < 0)
        throw new ReviewTransportError('EVIDENCE_LIMIT');
      const keptLeads = leads.slice(
        0,
        Math.max(
          0,
          Math.min(
            MAX_CLAIM_DISCOVERY_LEADS - stored.filter(isDiscoveryLead).length,
            claimRoom,
            sessionRoom,
          ),
        ),
      );
      // Preparing again must not downgrade or replace evidence already assessed
      // or inspected by the operator under this stable ID.
      for (const evidence of [...others, ...keptLeads])
        session.evidence.set(evidence.id, copy(evidence));
      const trimmed = leads.length - keptLeads.length;
      return copy({
        ...result,
        candidates: result.candidates
          .filter(
            (evidence, index, all) =>
              session.evidence.has(evidence.id) &&
              all.findIndex((other) => other.id === evidence.id) === index,
          )
          .map((evidence) => session.evidence.get(evidence.id)!),
        limitations: trimmed
          ? [...result.limitations, 'discovery-lead-limit']
          : result.limitations,
      });
    } finally {
      session.busy = false;
    }
  }
  recordEvidenceAssessment(raw: unknown) {
    const input = parseInput(evidenceAssessmentInput, raw),
      session = this.#session(input),
      gap = this.#claim(session, input.claimId);
    if (!this.options.evidence)
      throw new ReviewTransportError('EVIDENCE_NOT_CONFIGURED');
    const current = this.#evidence(session, gap.id, input.evidenceId);
    if (
      [...session.previews.values()].some(
        (preview) => preview.evidenceId === current.id,
      ) ||
      session.decisions.some((d) => d.evidenceId === current.id)
    )
      throw new ReviewTransportError('EVIDENCE_ALREADY_REVIEWED');
    const answer = parseInput(attributionAnswer, input.assessment);
    const result = this.options.evidence.assess(
      copy(session.draft),
      copy(gap),
      copy(current),
      answer.answer,
    );
    if (result.status === 'assessed') {
      if (
        result.evidence.id !== current.id ||
        result.evidence.claimId !== gap.id ||
        result.evidence.revision !== input.revision
      )
        throw new ReviewTransportError('INVALID_EVIDENCE');
      session.evidence.set(current.id, copy(result.evidence));
      session.evidenceAttributions.set(current.id, copy(answer.attribution));
    }
    return copy(result);
  }
  previewCitation(raw: unknown) {
    const input = parseInput(previewInput, raw),
      session = this.#session(input),
      gap = this.#claim(session, input.claimId);
    const evidence = this.#evidence(session, gap.id, input.evidenceId);
    if (input.templateId !== this.options.template?.id)
      throw new ReviewTransportError('TEMPLATE_NOT_CONFIGURED');
    if (
      session.decisions.some(
        (d) =>
          d.claimId === gap.id &&
          d.evidenceId === evidence.id &&
          d.action === 'reject',
      )
    )
      throw new ReviewTransportError('PREVIOUSLY_REJECTED');
    const preview = formatCitation(
      session.draft,
      gap,
      evidence,
      this.options.template,
    );
    if (preview.status !== 'proposed') return preview;
    const result = {
      ...preview,
      id: fingerprint([session.id, session.generationId, preview]),
    };
    if (
      session.previews.size >= MAX_SESSION_PREVIEWS &&
      !session.previews.has(result.id)
    )
      throw new ReviewTransportError('PREVIEW_LIMIT');
    session.previews.set(result.id, copy(result));
    return copy(result);
  }
  /** Operator-only capability. Never register this method as an MCP tool. */
  decide(raw: unknown) {
    const input = parseInput(decisionInput, raw),
      session = this.#session(input);
    if (input.generation !== session.generationId)
      throw new ReviewTransportError('STALE_PROPOSAL');
    this.#claim(session, input.claimId);
    this.#evidence(session, input.claimId, input.evidenceId);
    if (session.decisions.length >= 100)
      throw new ReviewTransportError('DECISION_LIMIT');
    const existing = session.decisions.find(
      (d) => d.claimId === input.claimId && d.evidenceId === input.evidenceId,
    );
    if (existing) throw new ReviewTransportError('DECISION_ALREADY_RECORDED');
    if (input.action === 'accept') {
      const preview = input.previewId
        ? session.previews.get(input.previewId)
        : undefined;
      if (
        !preview ||
        preview.revision !== input.revision ||
        preview.claimId !== input.claimId ||
        preview.evidenceId !== input.evidenceId
      )
        throw new ReviewTransportError('PREVIEW_NOT_FOUND');
      if (
        session.decisions.some(
          (d) => d.claimId === input.claimId && d.action === 'accept',
        )
      )
        throw new ReviewTransportError('CLAIM_ALREADY_ACCEPTED');
      this.#proposedSources(session, [
        ...this.#acceptedEdits(session),
        ...preview.edits,
      ]);
    }
    // Rejecting a source suggestion leaves the underlying citation gap unresolved.
    if (input.action === 'accept')
      requireValue(
        session.human.record({
          revision: input.revision,
          findingId: input.claimId,
          batchId: session.review
            .summary()
            .findings.find((finding) => finding.gap.id === input.claimId)!
            .batchId,
          decision: 'confirm',
          actor: this.options.decisionActor ?? 'local-operator',
        }),
      );
    session.decisions.push({
      generation: session.generationId,
      revision: input.revision,
      claimId: input.claimId,
      evidenceId: input.evidenceId,
      action: input.action,
      ...(input.previewId === undefined ? {} : { previewId: input.previewId }),
      actor: this.options.decisionActor ?? 'local-operator',
    });
    return this.report(sessionRef(input));
  }
  /** Intentional user edit invalidates all evidence/previews and their decisions. */
  edit(raw: unknown) {
    const input = parseInput(editInput, raw),
      session = this.#session(input);
    if (input.generation !== session.generationId)
      throw new ReviewTransportError('STALE_PROPOSAL');
    const draft = draftValue(input.draft);
    const summary = session.review.updateDraft(draft);
    if (summary.revision === input.revision)
      return this.report(sessionRef(input));
    session.generation.abort();
    session.generation = new AbortController();
    session.generationId = randomBytes(16).toString('hex');
    session.staleDecisions = [
      ...session.staleDecisions,
      ...session.decisions,
    ].slice(-100);
    session.draft = draft;
    session.evidence.clear();
    session.evidenceAttributions.clear();
    session.previews.clear();
    session.decisions = [];
    return this.report({ sessionId: session.id, revision: summary.revision });
  }
  /** Operator applies the accepted group to a new in-memory revision for re-review. */
  applyAccepted(raw: unknown) {
    const input = parseInput(applyInput, raw),
      session = this.#session(input);
    if (input.generation !== session.generationId)
      throw new ReviewTransportError('STALE_PROPOSAL');
    const edits = this.#acceptedEdits(session);
    if (!edits.length) throw new ReviewTransportError('NO_ACCEPTED_EDITS');
    const sources = this.#proposedSources(session, edits);
    return this.edit({ ...input, draft: { ...session.draft, sources } });
  }
  #acceptedEdits(session: Session): CitationEdit[] {
    return session.decisions
      .filter((d) => d.action === 'accept')
      .flatMap((d) => session.previews.get(d.previewId ?? '')?.edits ?? []);
  }
  #proposedSources(session: Session, edits: CitationEdit[]) {
    const sources = { ...session.draft.sources };
    const bibliographies = new Set(openDraft(session.draft)?.bibliographies);
    for (const file of new Set(edits.map((edit) => edit.file))) {
      const original = sources[file];
      if (original === undefined)
        throw new ReviewTransportError('EDIT_CONFLICT');
      let changes = edits.filter((edit) => edit.file === file);
      const appends = changes.filter(
        (edit) =>
          edit.start === original.length && edit.end === original.length,
      );
      if (bibliographies.has(file) && appends.length > 1) {
        changes = [
          ...changes.filter((edit) => !appends.includes(edit)),
          composeBibliographyAppends(original, appends),
        ];
      }
      const sorted = changes.sort((a, b) => b.start - a.start || b.end - a.end);
      let next = original,
        boundary = original.length + 1;
      for (const edit of sorted) {
        if (
          edit.start < 0 ||
          edit.end < edit.start ||
          edit.end > original.length ||
          edit.end > boundary ||
          (edit.start === edit.end && edit.end === boundary) ||
          original.slice(edit.start, edit.end) !== edit.before
        )
          throw new ReviewTransportError('EDIT_CONFLICT');
        next = next.slice(0, edit.start) + edit.after + next.slice(edit.end);
        boundary = edit.start;
      }
      sources[file] = next;
    }
    return sources;
  }
  export(raw: unknown) {
    const input = parseInput(sessionInput, raw),
      session = this.#session(input);
    return copy({
      schemaVersion: 'rai-citation-review-export@1',
      status: session.decisions.length
        ? 'human-reviewed-proposal'
        : 'unreviewed-proposal',
      report: this.report(input),
      draft: session.draft,
      proposedSources: this.#proposedSources(
        session,
        this.#acceptedEdits(session),
      ),
      limitations: [
        'No source files were written. Inspect and apply the proposed sources yourself.',
        'Coverage completeness does not establish correctness or resolve all findings.',
      ],
    });
  }
  draft(raw: unknown) {
    const input = parseInput(sessionInput, raw);
    return copy(this.#session(input).draft);
  }
  close() {
    for (const session of this.#sessions.values()) session.generation.abort();
    this.#sessions.clear();
  }
}
