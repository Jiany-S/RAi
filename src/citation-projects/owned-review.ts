import { createHash } from 'node:crypto';
import { actorSchema } from '../domain/context.js';
import type { Actor } from '../domain/context.js';
import {
  InvalidParagraphSelection,
  untilStopped,
} from '../references/audit/scan.js';
import type { Draft, ParagraphSelection } from '../references/audit/scan.js';
import type { ReviewBatch } from '../references/review/index.js';
import type { ReviewSessions } from '../review-ui/service.js';
import { ReviewTransportError } from '../review-ui/contracts.js';
import type { CurrentReviewSnapshot } from './repository.js';
import type { OwnedSourceDraft } from './review-source.js';
import type { ReviewJournal, ReviewCheckpoint } from './review-journal.js';
import { sourceProposalZip } from './source-proposal-zip.js';
import { anchorSupportAnswer } from '../references/support/quote-anchors.js';
import {
  OwnedReviewError,
  ownedReviewOpenInput,
  ownedReviewBatchInput,
  ownedReviewAssessmentInput,
  ownedReviewPageInput,
  ownedReviewRefInput,
  ownedReviewEvidenceInput,
  ownedReviewEvidenceAssessmentInput,
  ownedReviewPreviewInput,
  ownedReviewDecisionInput,
  ownedReviewOperatorPageInput,
  ownedReviewOperatorEvidenceInput,
  parseOwnedReview,
} from './review-contracts.js';

type CoreReport = ReturnType<ReviewSessions['report']>;
type Awaitable<T> = T | Promise<T>;
/** Model operations and the separate authenticated operator capability share revision guards. */
export interface OwnedReviewEngine {
  open(draft: Draft, selection?: ParagraphSelection): Awaitable<CoreReport>;
  nextBatch(input: unknown): Awaitable<ReviewBatch | null>;
  recordAssessment(input: unknown): Awaitable<CoreReport>;
  report(input: unknown): Awaitable<CoreReport>;
  inspectEvidence?: ReviewSessions['inspectEvidence'];
  recordEvidenceAssessment?: ReviewSessions['recordEvidenceAssessment'];
  previewCitation?: ReviewSessions['previewCitation'];
  /** Host/browser use only; never register as a model tool. */
  decide?: ReviewSessions['decide'];
  export?: ReviewSessions['export'];
  close(): void;
}
export interface OwnedReviewSnapshotPort {
  read(
    actor: Actor,
    ref: { projectId: string; snapshotId: string },
    includeArchive: boolean,
    signal: AbortSignal,
  ): Promise<CurrentReviewSnapshot | undefined>;
}
interface Binding {
  projectId: string;
  documentId: string;
  snapshotId: string;
  rawHash: string;
  extractionDerivedHash: string;
  root: string;
  sourceHash: string;
  sourceBytes: number;
  sourceFiles: number;
  inspectedFiles: number;
  parserLimitations: string[];
  intakeState: 'ready' | 'partial';
  intakeLimitations: string[];
}
interface Entry {
  id: string;
  ownerId: string;
  revision: string;
  binding: Binding;
  engine: OwnedReviewEngine;
  expires: number;
  stop: AbortController;
  busy: boolean;
  needsSave: boolean;
  savedAt: string | null;
  earlyCheckpointAttempted: boolean;
}
const bytes = (value: unknown) =>
  Buffer.byteLength(JSON.stringify(value), 'utf8');
/** Keep exact inspected text once; explicit references preserve the omitted duplicate's meaning. */
function evidenceView(evidence: CoreReport['evidence'][number]) {
  const { record, passage, ...rest } = evidence;
  return {
    ...rest,
    ...(record
      ? {
          record:
            record.abstract !== undefined &&
            record.abstract === evidence.inspectedText
              ? {
                  ...record,
                  abstract: undefined,
                  abstractSource: 'inspectedText' as const,
                }
              : record,
        }
      : {}),
    ...(passage
      ? {
          passage:
            passage.text === evidence.inspectedText
              ? {
                  ...passage,
                  text: undefined,
                  textSource: 'inspectedText' as const,
                }
              : passage,
        }
      : {}),
  };
}
const descriptor = (values: readonly unknown[]) => ({
  count: values.length,
  sha256: createHash('sha256')
    .update(JSON.stringify(values), 'utf8')
    .digest('hex'),
});
type WarningOrigin = 'parser' | 'intake' | 'review';
interface WarningItem {
  origin: WarningOrigin;
  message: string;
}
const limits = {
  global: 8,
  perOwner: 4,
  ttlMs: 3600000,
  operationMs: 30000,
  earlyCheckpointMs: 5000,
} as const;
const limitations = [
  'Only literal TeX/BibTeX reachable from the selected root is reviewed; assets, macros and compiled PDF appearance are not inspected.',
  'Paragraph triage coverage is separate from source support, literature completeness and researcher acceptance.',
  'Active sessions are process-local. Saved reports are available only through a configured journal; restart or expiry requires a fresh run. A changed/deleted snapshot invalidates earlier suggestions.',
];

/** Owner-bound ephemeral review state; all database/source access is injected. */
export class OwnedReviewSessions {
  readonly #entries = new Map<string, Entry>();
  readonly #opening = new Map<string, number>();
  readonly #checking = new Map<string, number>();
  #closed = false;
  readonly #stop = new AbortController();
  readonly #now: () => number;
  constructor(
    readonly options: {
      snapshots: OwnedReviewSnapshotPort;
      readSource(
        access: CurrentReviewSnapshot,
        signal: AbortSignal,
      ): Promise<OwnedSourceDraft>;
      createEngine(actor: Actor): OwnedReviewEngine;
      journal?: ReviewJournal;
      now?: () => number;
    },
  ) {
    this.#now = options.now ?? Date.now;
  }
  #drop(entry: Entry) {
    entry.stop.abort();
    if (this.#entries.get(entry.id) === entry) this.#entries.delete(entry.id);
    try {
      entry.engine.close();
    } catch {
      /* disposal cannot return private engine errors */
    }
  }
  #prune() {
    for (const entry of this.#entries.values())
      if (entry.expires <= this.#now()) this.#drop(entry);
  }
  #actor(actor: Actor) {
    if (!actorSchema.safeParse(actor).success)
      throw new OwnedReviewError('INVALID_INPUT');
  }
  #release(counter: Map<string, number>, ownerId: string) {
    const count = (counter.get(ownerId) ?? 1) - 1;
    if (count) counter.set(ownerId, count);
    else counter.delete(ownerId);
  }
  #valid(
    access: CurrentReviewSnapshot | undefined,
    actor: Actor,
    ref: { projectId: string; snapshotId: string },
  ): access is CurrentReviewSnapshot {
    if (!access) return false;
    const { project, snapshot } = access;
    return (
      project.ownerId === actor.subject &&
      project.id === ref.projectId &&
      project.activeSnapshotId === ref.snapshotId &&
      snapshot.id === ref.snapshotId &&
      snapshot.projectId === project.id &&
      snapshot.documentId === project.documentId &&
      (snapshot.state === 'ready' || snapshot.state === 'partial') &&
      !!snapshot.extraction &&
      snapshot.rawHash === snapshot.extraction.rawHash &&
      snapshot.derivedHash === snapshot.extraction.derivedHash
    );
  }
  async #authority(entry: Entry, actor: Actor, signal: AbortSignal) {
    try {
      const access = await untilStopped(signal, () =>
        this.options.snapshots.read(actor, entry.binding, false, signal),
      );
      if (
        !this.#valid(access, actor, entry.binding) ||
        access.snapshot.rawHash !== entry.binding.rawHash ||
        access.snapshot.derivedHash !== entry.binding.extractionDerivedHash ||
        access.snapshot.documentId !== entry.binding.documentId
      )
        throw new OwnedReviewError('OWNED_REVIEW_STALE');
    } catch (error) {
      this.#drop(entry);
      throw error instanceof OwnedReviewError
        ? error
        : new OwnedReviewError(
            signal.aborted ? 'CANCELLED' : 'OWNED_REVIEW_UNAVAILABLE',
          );
    }
  }
  #source(entry: Entry) {
    const { parserLimitations, intakeLimitations, ...binding } = entry.binding;
    return {
      ...structuredClone(binding),
      parserLimitations: descriptor(parserLimitations),
      intakeLimitations: descriptor(intakeLimitations),
    };
  }
  #warnings(entry: Entry, report: CoreReport): WarningItem[] {
    const records: [WarningOrigin, string[]][] = [
      ['parser', entry.binding.parserLimitations],
      ['intake', entry.binding.intakeLimitations],
      ['review', report.limitations],
    ];
    return records.flatMap(([origin, messages]) =>
      messages.map((message) => ({ origin, message })),
    );
  }
  #summary(entry: Entry, report: CoreReport) {
    if (report.sessionId !== entry.id || report.revision !== entry.revision) {
      this.#drop(entry);
      throw new OwnedReviewError('OWNED_REVIEW_STALE');
    }
    return {
      reviewId: entry.id,
      status: report.decisions.length
        ? ('researcher-reviewed-proposal' as const)
        : ('unreviewed-proposal' as const),
      revision: entry.revision,
      surfaceVersion: 'owned-source-review@3' as const,
      workflowRevision: 'researcher-section@1' as const,
      source: this.#source(entry),
      coverage: report.coverage,
      template: report.template,
      resolution: report.resolution,
      coverageScope: report.selectedCoverage
        ? ('selected-paragraph-triage' as const)
        : ('parsed-paragraph-triage' as const),
      ...(report.selectedCoverage
        ? { selectedCoverage: report.selectedCoverage }
        : {}),
      findings: report.findings.length,
      unresolved: report.unresolvedFindings.length,
      persistence: 'process-local' as const,
      reportPersistence: {
        state: entry.needsSave ? ('unsaved' as const) : ('saved' as const),
        savedAt: entry.savedAt,
        resume: 'fresh-run-required-after-restart' as const,
      },
      reviewRepresentation: {
        id: 'original-source-zip@1',
        root: entry.binding.root,
        sourceHash: entry.binding.sourceHash,
        parserLimits: {
          maxSourceFiles: 40,
          maxSourceBytes: 1000000,
          maxPathChars: 240,
          maxParagraphs: 500,
          maxBatchParagraphs: 10,
          maxBatchBytes: 24000,
        },
        limitations: descriptor(entry.binding.parserLimitations),
      },
      capabilities: {
        input: 'source_zip',
        sourceVerification: report.capabilities.evidence
          ? 'configured-evidence-port'
          : 'not-wired',
        savedReports: !!this.options.journal,
        humanDecisions:
          !!this.options.journal &&
          report.capabilities.humanDecisions ===
            'authenticated-operator-channel',
        sourceEdits: false,
      },
      limitations: [...limitations],
      warnings: {
        ...descriptor(this.#warnings(entry, report)),
        origins: {
          parser: descriptor(entry.binding.parserLimitations),
          intake: descriptor(entry.binding.intakeLimitations),
          review: descriptor(report.limitations),
        },
        access: {
          section: 'warnings' as const,
          offset: 0,
          reportTool: 'rai_project_review_report',
          exportTool: 'rai_project_review_export',
        },
      },
    };
  }
  async open(actor: Actor, raw: unknown, caller: AbortSignal) {
    this.#actor(actor);
    const { selection, ...ref } = parseOwnedReview(ownedReviewOpenInput, raw);
    this.#prune();
    const checking = [...this.#checking.values()].reduce(
      (sum, count) => sum + count,
      0,
    );
    if (this.#closed) throw new OwnedReviewError('OWNED_REVIEW_UNAVAILABLE');
    if (
      checking >= limits.global ||
      (this.#checking.get(actor.subject) ?? 0) >= limits.perOwner
    )
      throw new OwnedReviewError('OWNED_REVIEW_LIMIT');
    this.#checking.set(
      actor.subject,
      (this.#checking.get(actor.subject) ?? 0) + 1,
    );
    const signal = AbortSignal.any([
      caller,
      this.#stop.signal,
      AbortSignal.timeout(limits.operationMs),
    ]);
    let engine: OwnedReviewEngine | undefined,
      entry: Entry | undefined,
      reserved = false;
    const reclaimable = [...this.#entries.values()];
    try {
      // Metadata-only admission can reclaim obsolete runs without allocating
      // archives/engines beyond the existing active plus loading caps.
      // A delayed read must not retire runs admitted after this preflight began.
      const head = await untilStopped(signal, () =>
        this.options.snapshots.read(actor, ref, false, signal),
      );
      if (!this.#valid(head, actor, ref))
        throw new OwnedReviewError('OWNED_REVIEW_NOT_FOUND');
      if (
        head.snapshot.mediaType !== 'application/zip' ||
        head.snapshot.extraction?.format !== 'source_zip'
      )
        throw new OwnedReviewError('REVIEW_FORMAT_UNSUPPORTED');
      for (const previous of reclaimable) {
        if (
          previous.ownerId === actor.subject &&
          previous.binding.projectId === head.project.id &&
          (previous.binding.snapshotId !== head.snapshot.id ||
            previous.binding.rawHash !== head.snapshot.rawHash ||
            previous.binding.extractionDerivedHash !==
              head.snapshot.derivedHash)
        )
          this.#drop(previous);
      }
      const pending = [...this.#opening.values()].reduce(
        (sum, count) => sum + count,
        0,
      );
      const owned = [...this.#entries.values()].filter(
        (previous) => previous.ownerId === actor.subject,
      ).length;
      if (
        this.#entries.size + pending >= limits.global ||
        owned + (this.#opening.get(actor.subject) ?? 0) >= limits.perOwner
      )
        throw new OwnedReviewError('OWNED_REVIEW_LIMIT');
      this.#opening.set(
        actor.subject,
        (this.#opening.get(actor.subject) ?? 0) + 1,
      );
      reserved = true;
      const access = await untilStopped(signal, () =>
        this.options.snapshots.read(actor, ref, true, signal),
      );
      if (!this.#valid(access, actor, ref))
        throw new OwnedReviewError('OWNED_REVIEW_NOT_FOUND');
      if (
        access.snapshot.mediaType !== 'application/zip' ||
        access.snapshot.extraction?.format !== 'source_zip'
      )
        throw new OwnedReviewError('REVIEW_FORMAT_UNSUPPORTED');
      const source = await untilStopped(signal, () =>
        this.options.readSource(access, signal),
      );
      engine = this.options.createEngine(actor);
      const report = await untilStopped(signal, async () =>
        engine!.open(source.draft, selection),
      );
      if (
        selection &&
        (report.selectedCoverage?.file !== selection.file ||
          report.selectedCoverage.startLine !== selection.startLine ||
          report.selectedCoverage.endLine !== selection.endLine)
      )
        throw new OwnedReviewError('REVIEW_SELECTION_INVALID');
      entry = {
        id: report.sessionId,
        ownerId: actor.subject,
        revision: report.revision,
        engine,
        expires: this.#now() + limits.ttlMs,
        stop: new AbortController(),
        busy: false,
        needsSave: true,
        savedAt: null,
        earlyCheckpointAttempted: false,
        binding: {
          ...ref,
          documentId: access.snapshot.documentId,
          rawHash: access.snapshot.rawHash,
          extractionDerivedHash: access.snapshot.derivedHash!,
          root: source.scope.root,
          sourceHash: source.scope.sourceHash,
          sourceBytes: source.scope.sourceBytes,
          sourceFiles: source.scope.fileCount,
          inspectedFiles: source.scope.inspectedFiles.length,
          parserLimitations: [...source.scope.limitations],
          intakeState: access.snapshot.state as 'ready' | 'partial',
          intakeLimitations: [...access.snapshot.limitations],
        },
      };
      // Opening can decompress/parse asynchronously. Never publish a run for an obsolete head.
      await this.#authority(entry, actor, signal);
      if (this.#closed || this.#entries.has(entry.id))
        throw new OwnedReviewError('OWNED_REVIEW_UNAVAILABLE');
      this.#entries.set(entry.id, entry);
      return this.#summary(entry, report);
    } catch (error) {
      if (entry) this.#drop(entry);
      else
        try {
          engine?.close();
        } catch {
          /* safe disposal */
        }
      if (error instanceof InvalidParagraphSelection)
        throw new OwnedReviewError('REVIEW_SELECTION_INVALID');
      throw error instanceof OwnedReviewError
        ? error
        : new OwnedReviewError(
            signal.aborted ? 'CANCELLED' : 'OWNED_REVIEW_UNAVAILABLE',
          );
    } finally {
      if (reserved) this.#release(this.#opening, actor.subject);
      this.#release(this.#checking, actor.subject);
    }
  }
  async #run<T>(
    actor: Actor,
    ref: { reviewId: string; revision: string },
    caller: AbortSignal,
    action: (entry: Entry, signal: AbortSignal) => Awaitable<T>,
  ): Promise<T> {
    this.#actor(actor);
    this.#prune();
    const entry = this.#entries.get(ref.reviewId);
    if (!entry || entry.ownerId !== actor.subject || this.#closed)
      throw new OwnedReviewError('OWNED_REVIEW_NOT_FOUND');
    if (entry.revision !== ref.revision)
      throw new OwnedReviewError('OWNED_REVIEW_STALE');
    if (entry.busy) throw new OwnedReviewError('OWNED_REVIEW_BUSY');
    entry.busy = true;
    const signal = AbortSignal.any([
      caller,
      this.#stop.signal,
      entry.stop.signal,
      AbortSignal.timeout(limits.operationMs),
    ]);
    try {
      await this.#authority(entry, actor, signal);
      const result = await untilStopped(signal, async () =>
        action(entry, signal),
      );
      // A changed/deleted/raw-or-derived-mismatched snapshot blocks output and drops the engine.
      await this.#authority(entry, actor, signal);
      entry.expires = this.#now() + limits.ttlMs;
      return result;
    } catch (error) {
      if (error instanceof OwnedReviewError) throw error;
      if (signal.aborted) {
        this.#drop(entry);
        throw new OwnedReviewError('CANCELLED');
      }
      if (error instanceof ReviewTransportError) {
        if (error.code === 'SESSION_NOT_FOUND') {
          this.#drop(entry);
          throw new OwnedReviewError('OWNED_REVIEW_NOT_FOUND');
        }
        throw error;
      }
      this.#drop(entry);
      throw new OwnedReviewError('OWNED_REVIEW_UNAVAILABLE');
    } finally {
      entry.busy = false;
    }
  }
  async nextBatch(actor: Actor, raw: unknown, signal: AbortSignal) {
    const input = parseOwnedReview(ownedReviewBatchInput, raw);
    return this.#run(actor, input, signal, async (entry) => {
      const ref = { sessionId: entry.id, revision: entry.revision };
      const batch = await entry.engine.nextBatch({
        ...ref,
        maxParagraphs: input.maxParagraphs,
        maxBytes: input.maxBytes,
      });
      return { ...this.#summary(entry, await entry.engine.report(ref)), batch };
    });
  }
  async recordAssessment(actor: Actor, raw: unknown, signal: AbortSignal) {
    const input = parseOwnedReview(ownedReviewAssessmentInput, raw);
    return this.#run(actor, input, signal, async (entry, boundedSignal) => {
      const report = await entry.engine.recordAssessment({
        sessionId: entry.id,
        revision: entry.revision,
        assessment: input.assessment,
      });
      entry.needsSave = true;
      if (
        this.options.journal &&
        !entry.earlyCheckpointAttempted &&
        report.coverage.assessed > 0
      ) {
        entry.earlyCheckpointAttempted = true;
        await this.#authority(entry, actor, boundedSignal);
        try {
          // Preserve the first accepted batch before optional evidence work.
          // One bounded attempt adds no model action or repeated writes on outage.
          await this.#save(
            entry,
            actor,
            report,
            AbortSignal.any([
              boundedSignal,
              AbortSignal.timeout(limits.earlyCheckpointMs),
            ]),
          );
        } catch (error) {
          boundedSignal.throwIfAborted();
          if (
            !(error instanceof OwnedReviewError) ||
            !['REVIEW_STORAGE_LIMIT', 'REVIEW_STORAGE_UNAVAILABLE'].includes(
              error.code,
            )
          )
            throw error;
          // The engine already consumed the batch. Return its accepted coverage;
          // retry an explicit save rather than replaying the assessment.
          return {
            ...this.#summary(entry, report),
            earlyCheckpointError: error.code,
          };
        }
      }
      return this.#summary(entry, report);
    });
  }
  async list(actor: Actor, projectId: string, signal: AbortSignal) {
    this.#actor(actor);
    this.#prune();
    const results = [];
    for (const entry of [...this.#entries.values()]) {
      if (
        entry.ownerId !== actor.subject ||
        entry.binding.projectId !== projectId
      )
        continue;
      try {
        results.push(
          await this.#run(
            actor,
            { reviewId: entry.id, revision: entry.revision },
            signal,
            async () =>
              this.#summary(
                entry,
                await entry.engine.report({
                  sessionId: entry.id,
                  revision: entry.revision,
                }),
              ),
          ),
        );
      } catch (error) {
        if (
          !(error instanceof OwnedReviewError) ||
          !['OWNED_REVIEW_STALE', 'OWNED_REVIEW_NOT_FOUND'].includes(error.code)
        )
          throw error;
      }
    }
    return results;
  }
  async assertProject(
    actor: Actor,
    raw: unknown,
    projectId: string,
    signal: AbortSignal,
  ) {
    const input = parseOwnedReview(ownedReviewRefInput, raw);
    return this.#run(actor, input, signal, (entry) => {
      if (entry.binding.projectId !== projectId)
        throw new OwnedReviewError('OWNED_REVIEW_NOT_FOUND');
    });
  }
  /** Prepared evidence and semantic proposals remain distinct from researcher decisions. */
  async inspectEvidence(actor: Actor, raw: unknown, signal: AbortSignal) {
    const input = parseOwnedReview(ownedReviewEvidenceInput, raw);
    return this.#run(actor, input, signal, async (entry, boundedSignal) => {
      if (!entry.engine.inspectEvidence)
        throw new OwnedReviewError('REVIEW_CAPABILITY_UNAVAILABLE');
      const { reviewId, ...rest } = input;
      const result = await entry.engine.inspectEvidence(
        { ...rest, sessionId: reviewId },
        boundedSignal,
      );
      entry.needsSave = true;
      if (bytes(result) > 128000)
        throw new OwnedReviewError('REVIEW_EVIDENCE_TOO_LARGE');
      return result;
    });
  }
  async recordEvidenceAssessment(
    actor: Actor,
    raw: unknown,
    signal: AbortSignal,
  ) {
    const input = parseOwnedReview(ownedReviewEvidenceAssessmentInput, raw);
    return this.#run(actor, input, signal, async (entry) => {
      if (!entry.engine.recordEvidenceAssessment)
        throw new OwnedReviewError('REVIEW_CAPABILITY_UNAVAILABLE');
      const { reviewId, ...rest } = input;
      const report = await entry.engine.report({
        sessionId: entry.id,
        revision: entry.revision,
      });
      const claim = report.findings.find(
        (f) => f.gap.id === input.claimId,
      )?.gap;
      const evidence = report.evidence.find(
        (e) => e.id === input.evidenceId && e.claimId === input.claimId,
      );
      if (!claim || !evidence)
        throw new ReviewTransportError('EVIDENCE_NOT_FOUND');
      const answer = anchorSupportAnswer(
        claim.claim,
        evidence.inspectedText ?? '',
        input.assessment.answer,
      );
      if (!answer) throw new OwnedReviewError('REVIEW_QUOTE_NOT_UNIQUE');
      const result = entry.engine.recordEvidenceAssessment({
        ...rest,
        sessionId: reviewId,
        assessment: { ...input.assessment, answer },
      });
      entry.needsSave = true;
      return result;
    });
  }
  async previewCitation(actor: Actor, raw: unknown, signal: AbortSignal) {
    const input = parseOwnedReview(ownedReviewPreviewInput, raw);
    return this.#run(actor, input, signal, async (entry) => {
      if (!entry.engine.previewCitation)
        throw new OwnedReviewError('REVIEW_CAPABILITY_UNAVAILABLE');
      const { reviewId, ...rest } = input;
      const result = entry.engine.previewCitation({
        ...rest,
        sessionId: reviewId,
      });
      if (result.status === 'proposed') entry.needsSave = true;
      return result;
    });
  }
  /** Browser-session authentication/CSRF is required at the HTTP boundary. Never expose via MCP. */
  async decide(actor: Actor, raw: unknown, signal: AbortSignal) {
    const input = parseOwnedReview(ownedReviewDecisionInput, raw);
    return this.#run(actor, input, signal, async (entry, boundedSignal) => {
      const before = await entry.engine.report({
        sessionId: entry.id,
        revision: entry.revision,
      });
      if (
        !entry.engine.decide ||
        !this.options.journal ||
        before.capabilities.humanDecisions !== 'authenticated-operator-channel'
      )
        throw new OwnedReviewError('REVIEW_CAPABILITY_UNAVAILABLE');
      const { reviewId, ...rest } = input;
      const report = await entry.engine.decide({
        ...rest,
        sessionId: reviewId,
      });
      entry.needsSave = true;
      // A failed save is explicitly unsaved, preserving costly review work for download/retry.
      await this.#save(entry, actor, report, boundedSignal);
      return this.#summary(entry, report);
    });
  }
  async #save(
    entry: Entry,
    actor: Actor,
    report: CoreReport,
    signal: AbortSignal,
  ) {
    if (!this.options.journal)
      throw new OwnedReviewError('REVIEW_STORAGE_UNAVAILABLE');
    const checkpoint: ReviewCheckpoint = {
      schemaVersion: 'rai-owned-review-checkpoint@2',
      reviewId: entry.id,
      revision: entry.revision,
      projectId: entry.binding.projectId,
      snapshotId: entry.binding.snapshotId,
      rawHash: entry.binding.rawHash,
      derivedHash: entry.binding.extractionDerivedHash,
      source: this.#source(entry),
      warnings: this.#warnings(entry, report),
      limitations: [...limitations],
      report,
      savedBy: actor.subject,
      savedAt: new Date(this.#now()).toISOString(),
    };
    try {
      this.#summary(entry, report);
      await untilStopped(signal, () =>
        this.options.journal!.save(actor, checkpoint, signal),
      );
    } catch (error) {
      throw error instanceof OwnedReviewError
        ? error
        : new OwnedReviewError('REVIEW_STORAGE_UNAVAILABLE');
    }
    entry.needsSave = false;
    entry.savedAt = checkpoint.savedAt;
    return {
      reviewId: entry.id,
      revision: entry.revision,
      savedAt: checkpoint.savedAt,
      resume: 'fresh-run-required-after-restart' as const,
    };
  }
  async checkpoint(actor: Actor, raw: unknown, signal: AbortSignal) {
    const input = parseOwnedReview(ownedReviewRefInput, raw);
    return this.#run(actor, input, signal, async (entry, boundedSignal) =>
      this.#save(
        entry,
        actor,
        await entry.engine.report({
          sessionId: entry.id,
          revision: entry.revision,
        }),
        boundedSignal,
      ),
    );
  }
  async saved(actor: Actor, projectId: string, signal: AbortSignal) {
    this.#actor(actor);
    if (!this.options.journal) return [];
    return this.options.journal.list(actor, projectId, signal);
  }
  async readSaved(
    actor: Actor,
    projectId: string,
    reviewId: string,
    signal: AbortSignal,
  ) {
    this.#actor(actor);
    if (!/^[a-f0-9]{32}$/.test(reviewId))
      throw new OwnedReviewError('INVALID_INPUT');
    const checkpoint = await this.options.journal?.read(
      actor,
      projectId,
      reviewId,
      signal,
    );
    if (!checkpoint) throw new OwnedReviewError('OWNED_REVIEW_NOT_FOUND');
    const access = await this.options.snapshots.read(
      actor,
      { projectId, snapshotId: checkpoint.snapshotId },
      false,
      signal,
    );
    if (
      !this.#valid(access, actor, {
        projectId,
        snapshotId: checkpoint.snapshotId,
      }) ||
      access.snapshot.rawHash !== checkpoint.rawHash ||
      access.snapshot.derivedHash !== checkpoint.derivedHash
    )
      throw new OwnedReviewError('OWNED_REVIEW_STALE');
    return {
      ...checkpoint,
      sourceScopeAvailable:
        checkpoint.schemaVersion === 'rai-owned-review-checkpoint@2',
      limitations:
        checkpoint.schemaVersion === 'rai-owned-review-checkpoint@1'
          ? [
              ...limitations,
              'This legacy saved report did not retain the owned source scope or complete extraction warnings. Start a fresh review before interpreting its coverage.',
            ]
          : checkpoint.limitations,
      resume: 'fresh-run-required-after-restart',
      sourceEditsApplied: false,
    };
  }
  /** Whole claim/evidence groups for the separate authenticated researcher page. */
  async operatorView(actor: Actor, raw: unknown, signal: AbortSignal) {
    const input = parseOwnedReview(ownedReviewOperatorPageInput, raw);
    return this.#run(actor, input, signal, async (entry) => {
      const report = await entry.engine.report({
        sessionId: entry.id,
        revision: entry.revision,
      });
      const items = report.findings.map((finding) => ({
        finding,
        context:
          report.contexts.find((c) => c.claimId === finding.gap.id) ?? null,
        evidenceCount: report.evidence.filter(
          (e) => e.claimId === finding.gap.id,
        ).length,
        evidenceHash: descriptor(
          report.evidence.filter((e) => e.claimId === finding.gap.id),
        ).sha256,
        previews: report.previews.filter((p) => p.claimId === finding.gap.id),
        decisions: report.decisions.filter((d) => d.claimId === finding.gap.id),
      }));
      return this.#paginate(
        { ...this.#summary(entry, report), generation: report.generation },
        items,
        input,
        'findings',
        'rai-owned-review-report@3',
      );
    });
  }
  /** Source candidates page independently so a supported retrieval cannot hide its finding. */
  async operatorEvidence(actor: Actor, raw: unknown, signal: AbortSignal) {
    const input = parseOwnedReview(ownedReviewOperatorEvidenceInput, raw);
    return this.#run(actor, input, signal, async (entry) => {
      const report = await entry.engine.report({
        sessionId: entry.id,
        revision: entry.revision,
      });
      if (!report.findings.some((f) => f.gap.id === input.claimId))
        throw new ReviewTransportError('CLAIM_NOT_FOUND');
      return this.#paginate(
        this.#summary(entry, report),
        report.evidence
          .filter((e) => e.claimId === input.claimId)
          .map(evidenceView),
        input,
        'evidence',
        'rai-owned-review-report@3',
      );
    });
  }
  /** Downloadable proposal only; immutable owned source snapshots are never modified here. */
  async download(actor: Actor, raw: unknown, signal: AbortSignal) {
    const input = parseOwnedReview(ownedReviewRefInput, raw);
    return this.#run(actor, input, signal, async (entry) => {
      if (!entry.engine.export)
        throw new OwnedReviewError('REVIEW_CAPABILITY_UNAVAILABLE');
      const artifact = await entry.engine.export({
        sessionId: entry.id,
        revision: entry.revision,
      });
      const result = {
        ...artifact,
        ownedSource: this.#source(entry),
        ownedWarnings: this.#warnings(entry, artifact.report),
        ownedLimitations: [...limitations],
        reportPersistence: {
          state: entry.needsSave ? 'unsaved' : 'saved',
          savedAt: entry.savedAt,
        },
      };
      if (bytes(result) > 4000000)
        throw new OwnedReviewError('REVIEW_PAGE_TOO_SMALL');
      return result;
    });
  }
  /** Accepted changed source copies only, through the same owner/current-snapshot fences. */
  async downloadSources(actor: Actor, raw: unknown, signal: AbortSignal) {
    const input = parseOwnedReview(ownedReviewRefInput, raw);
    return this.#run(actor, input, signal, async (entry) => {
      if (!entry.engine.export)
        throw new OwnedReviewError('REVIEW_CAPABILITY_UNAVAILABLE');
      const result = await entry.engine.export({
        sessionId: entry.id,
        revision: entry.revision,
      });
      const changed = Object.fromEntries(
        Object.entries(result.proposedSources).filter(
          ([file, text]) => result.draft.sources[file] !== text,
        ),
      );
      return sourceProposalZip(changed);
    });
  }
  #page(
    entry: Entry,
    report: CoreReport,
    input: {
      section: 'findings' | 'warnings' | 'evidence' | 'previews' | 'decisions';
      offset: number;
      maxBytes: number;
    },
    exporting: boolean,
  ) {
    const summary = this.#summary(entry, report);
    const schemaVersion = exporting
      ? ('rai-owned-review-export@3' as const)
      : ('rai-owned-review-report@3' as const);
    if (input.section === 'warnings')
      return this.#paginate(
        summary,
        this.#warnings(entry, report),
        input,
        'warnings',
        schemaVersion,
      );
    if (input.section === 'evidence')
      return this.#paginate(
        summary,
        report.evidence.map(evidenceView),
        input,
        'evidence',
        schemaVersion,
      );
    if (input.section === 'previews')
      return this.#paginate(
        summary,
        report.previews,
        input,
        'previews',
        schemaVersion,
      );
    if (input.section === 'decisions')
      return this.#paginate(
        summary,
        report.decisions,
        input,
        'decisions',
        schemaVersion,
      );
    const items = report.findings.map((finding) => ({
      finding,
      context:
        report.contexts.find((context) => context.claimId === finding.gap.id) ??
        null,
    }));
    return this.#paginate(summary, items, input, 'findings', schemaVersion);
  }
  #paginate<
    Summary extends object,
    Item,
    Section extends
      'findings' | 'warnings' | 'evidence' | 'previews' | 'decisions',
  >(
    summary: Summary,
    items: Item[],
    input: { offset: number; maxBytes: number },
    section: Section,
    schemaVersion: 'rai-owned-review-report@3' | 'rai-owned-review-export@3',
  ) {
    if (input.offset > items.length)
      throw new OwnedReviewError('INVALID_INPUT');
    const result = {
      ...summary,
      schemaVersion,
      page: {
        section,
        offset: input.offset,
        items: [] as Item[],
        total: items.length,
        nextOffset: null as number | null,
      },
    };
    if (bytes(result) > input.maxBytes)
      throw new OwnedReviewError('REVIEW_PAGE_TOO_SMALL');
    for (
      let index = input.offset;
      index < items.length && result.page.items.length < 10;
      index++
    ) {
      const candidate = {
        ...result,
        page: {
          ...result.page,
          items: [...result.page.items, items[index]!],
          nextOffset: index + 1 < items.length ? index + 1 : null,
        },
      };
      if (bytes(candidate) > input.maxBytes) break;
      result.page = candidate.page;
    }
    if (!result.page.items.length && input.offset < items.length)
      throw new OwnedReviewError('REVIEW_PAGE_TOO_SMALL');
    return result;
  }
  async report(actor: Actor, raw: unknown, signal: AbortSignal) {
    const input = parseOwnedReview(ownedReviewPageInput, raw);
    return this.#run(actor, input, signal, async (entry) =>
      this.#page(
        entry,
        await entry.engine.report({
          sessionId: entry.id,
          revision: entry.revision,
        }),
        input,
        false,
      ),
    );
  }
  async export(actor: Actor, raw: unknown, signal: AbortSignal) {
    const input = parseOwnedReview(ownedReviewPageInput, raw);
    return this.#run(actor, input, signal, async (entry) =>
      this.#page(
        entry,
        await entry.engine.report({
          sessionId: entry.id,
          revision: entry.revision,
        }),
        input,
        true,
      ),
    );
  }
  /** Server shutdown only; there is no model tool that can manufacture a human decision. */
  close() {
    this.#closed = true;
    this.#stop.abort();
    for (const entry of this.#entries.values()) this.#drop(entry);
  }
}
