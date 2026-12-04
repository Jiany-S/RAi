import { createHash } from 'node:crypto';
import { actorSchema } from '../domain/context.js';
import type { Actor } from '../domain/context.js';
import {
  InvalidParagraphSelection,
  fingerprint,
  untilStopped,
} from '../references/audit/scan.js';
import type { Draft, ParagraphSelection } from '../references/audit/scan.js';
import type { ReviewBatch } from '../references/review/index.js';
import type { ReviewSessions } from '../review-ui/service.js';
import type { ReviewSourceSessions } from '../review-ui/source-review.js';
import {
  ReviewTransportError,
  selectedSourceWindowInput,
} from '../review-ui/contracts.js';
import type { CurrentReviewSnapshot } from './repository.js';
import type { OwnedSourceDraft } from './review-source.js';
import type {
  ReviewJournal,
  ReviewCheckpoint,
  StoredReviewCheckpoint,
} from './review-journal.js';
import { sourceProposalZip } from './source-proposal-zip.js';
import { savedSourceProposalZip } from './saved-source-proposal.js';
import { anchorSupportAnswer } from '../references/support/quote-anchors.js';
import {
  OwnedReviewError,
  ownedReviewOpenInput,
  ownedReviewBatchInput,
  ownedReviewAssessmentInput,
  ownedReviewPageInput,
  ownedReviewRefInput,
  ownedReviewEvidenceInput,
  ownedSuppliedReviewEvidenceInput,
  ownedReviewEvidenceAssessmentInput,
  ownedReviewPreviewInput,
  ownedReviewDecisionInput,
  ownedReviewOperatorPageInput,
  ownedReviewOperatorEvidenceInput,
  ownedCitedContextInput,
  ownedSourceAccessInput,
  ownedCitedInspectInput,
  ownedCitedAssessmentInput,
  ownedCitedReportInput,
  parseOwnedReview,
} from './review-contracts.js';

type CoreReport = ReturnType<ReviewSessions['report']>;
type Awaitable<T> = T | Promise<T>;
/** Model operations and the separate authenticated operator capability share revision guards. */
export interface OwnedReviewEngine {
  sources?: ReviewSourceSessions;
  suppliedSourceBundle?: boolean;
  sourceLimitations?: string[];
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
  representation?: 'original-source-zip@1' | 'reachable-source-zip@2';
  sourceGeneration?: number;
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
  checkpointSequence: number;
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
  assessmentCheckpointMs: 5000,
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
      suppliedSources?: boolean;
      readSource(
        access: CurrentReviewSnapshot,
        signal: AbortSignal,
      ): Promise<OwnedSourceDraft>;
      createEngine(actor: Actor, source: OwnedSourceDraft): OwnedReviewEngine;
      journal?: ReviewJournal;
      now?: () => number;
    },
  ) {
    this.#now = options.now ?? Date.now;
  }
  get surfaceVersion() {
    return this.options.suppliedSources
      ? ('owned-source-review@4' as const)
      : ('owned-source-review@3' as const);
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
  async #authority(
    entry: Entry,
    actor: Actor,
    signal: AbortSignal,
    keepOnCancellation = false,
  ) {
    try {
      const access = await untilStopped(signal, () =>
        this.options.snapshots.read(actor, entry.binding, false, signal),
      );
      if (
        !this.#valid(access, actor, entry.binding) ||
        access.snapshot.rawHash !== entry.binding.rawHash ||
        access.snapshot.derivedHash !== entry.binding.extractionDerivedHash ||
        access.snapshot.documentId !== entry.binding.documentId ||
        (access.sourceGeneration ?? 0) !== (entry.binding.sourceGeneration ?? 0)
      )
        throw new OwnedReviewError('OWNED_REVIEW_STALE');
    } catch (error) {
      if (
        !keepOnCancellation ||
        !signal.aborted ||
        error instanceof OwnedReviewError
      )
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
    const { maxPreparedParagraphs, ...traversal } = report.paragraphTraversal;
    const nextAction = traversal.pendingAssessment
      ? 'record-assessment'
      : traversal.remainingReachable
        ? 'request-next-batch'
        : report.coverage.status === 'partial'
          ? 'review-warnings'
          : 'none';
    return {
      reviewId: entry.id,
      status: report.decisions.length
        ? ('researcher-reviewed-proposal' as const)
        : ('unreviewed-proposal' as const),
      revision: entry.revision,
      surfaceVersion: this.surfaceVersion,
      workflowRevision: 'researcher-section@1' as const,
      source: this.#source(entry),
      coverage: report.coverage,
      paragraphTraversal: { ...traversal, nextAction },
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
        id: entry.binding.representation ?? 'original-source-zip@1',
        root: entry.binding.root,
        sourceHash: entry.binding.sourceHash,
        parserLimits: {
          maxSourceFiles:
            entry.binding.representation === 'reachable-source-zip@2' ? 64 : 40,
          maxSourceBytes: 1000000,
          maxPathChars: 240,
          maxParagraphs: maxPreparedParagraphs,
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
        suppliedSources: !!entry.engine.sources,
        ...(entry.engine.sources
          ? { suppliedSourceBundle: entry.engine.suppliedSourceBundle === true }
          : {}),
        sourceIdentityMode: entry.engine.suppliedSourceBundle
          ? 'supplied-snapshot-observations'
          : 'configured-adapter',
      },
      limitations: [...limitations, ...(entry.engine.sourceLimitations ?? [])],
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
    const { selection, sourceGeneration, ...ref } = parseOwnedReview(
      ownedReviewOpenInput,
      raw,
    );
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
        sourceGeneration !== undefined &&
        sourceGeneration !== (head.sourceGeneration ?? 0)
      )
        throw new OwnedReviewError('OWNED_REVIEW_STALE');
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
              head.snapshot.derivedHash ||
            (previous.binding.sourceGeneration ?? 0) !==
              (head.sourceGeneration ?? 0))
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
      if ((access.sourceGeneration ?? 0) !== (head.sourceGeneration ?? 0))
        throw new OwnedReviewError('OWNED_REVIEW_STALE');
      if (
        access.snapshot.mediaType !== 'application/zip' ||
        access.snapshot.extraction?.format !== 'source_zip'
      )
        throw new OwnedReviewError('REVIEW_FORMAT_UNSUPPORTED');
      const source = await untilStopped(signal, () =>
        this.options.readSource(access, signal),
      );
      engine = this.options.createEngine(actor, source);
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
        checkpointSequence: 0,
        binding: {
          ...(source.scope.representation
            ? { representation: source.scope.representation }
            : {}),
          sourceGeneration: access.sourceGeneration ?? 0,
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
  #currentEntry(actor: Actor, ref: { reviewId: string; revision: string }) {
    this.#actor(actor);
    this.#prune();
    const entry = this.#entries.get(ref.reviewId);
    if (!entry || entry.ownerId !== actor.subject || this.#closed)
      throw new OwnedReviewError('OWNED_REVIEW_NOT_FOUND');
    if (entry.revision !== ref.revision)
      throw new OwnedReviewError('OWNED_REVIEW_STALE');
    return entry;
  }
  #operationSignal(entry: Entry, caller: AbortSignal) {
    return AbortSignal.any([
      caller,
      this.#stop.signal,
      entry.stop.signal,
      AbortSignal.timeout(limits.operationMs),
    ]);
  }
  async #run<T>(
    actor: Actor,
    ref: { reviewId: string; revision: string },
    caller: AbortSignal,
    action: (entry: Entry, signal: AbortSignal) => Awaitable<T>,
  ): Promise<T> {
    const entry = this.#currentEntry(actor, ref);
    if (entry.busy) throw new OwnedReviewError('OWNED_REVIEW_BUSY');
    entry.busy = true;
    const signal = this.#operationSignal(entry, caller);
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
      if (this.options.journal && input.assessment.paragraphs.length > 0) {
        await this.#authority(entry, actor, boundedSignal);
        const checkpointSignal = AbortSignal.any([
          boundedSignal,
          AbortSignal.timeout(limits.assessmentCheckpointMs),
        ]);
        try {
          await this.#save(entry, actor, report, checkpointSignal);
        } catch (error) {
          boundedSignal.throwIfAborted();
          const code =
            error instanceof OwnedReviewError ? error.code : undefined;
          const checkpointError =
            checkpointSignal.aborted &&
            (code === undefined || code === 'CANCELLED')
              ? 'REVIEW_STORAGE_UNAVAILABLE'
              : code;
          if (
            checkpointError !== 'REVIEW_STORAGE_LIMIT' &&
            checkpointError !== 'REVIEW_STORAGE_UNAVAILABLE' &&
            checkpointError !== 'REVIEW_STORAGE_SUPERSEDED'
          )
            throw error;
          // The accepted batch is already consumed. A later batch or explicit save
          // can checkpoint its coverage without replaying its assessment.
          return {
            ...this.#summary(entry, report),
            checkpointError,
            ...(report.coverage.assessed === input.assessment.paragraphs.length
              ? { earlyCheckpointError: checkpointError }
              : {}),
          };
        }
      }
      return this.#summary(entry, report);
    });
  }
  async sourceGeneration(
    actor: Actor,
    projectId: string,
    snapshotId: string,
    signal: AbortSignal,
  ) {
    this.#actor(actor);
    const access = await this.options.snapshots.read(
      actor,
      { projectId, snapshotId },
      false,
      signal,
    );
    if (
      !access ||
      access.project.ownerId !== actor.subject ||
      access.project.id !== projectId ||
      access.project.activeSnapshotId !== snapshotId
    )
      throw new OwnedReviewError('OWNED_REVIEW_STALE');
    return access.sourceGeneration ?? 0;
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
  async assertCurrent(actor: Actor, raw: unknown, signal: AbortSignal) {
    const input = parseOwnedReview(ownedReviewRefInput, raw);
    const entry = this.#currentEntry(actor, input);
    const bounded = this.#operationSignal(entry, signal);
    // This final authority check reads no engine state. A concurrent portal
    // read must not turn a previously committed mutation into a busy response.
    await this.#authority(entry, actor, bounded, true);
    if (this.#entries.get(entry.id) !== entry)
      throw new OwnedReviewError('OWNED_REVIEW_NOT_FOUND');
    if (bounded.aborted) throw new OwnedReviewError('CANCELLED');
    entry.expires = this.#now() + limits.ttlMs;
  }
  /** Prepared evidence and semantic proposals remain distinct from researcher decisions. */
  async inspectEvidence(actor: Actor, raw: unknown, signal: AbortSignal) {
    const input = parseOwnedReview(
      this.options.suppliedSources
        ? ownedSuppliedReviewEvidenceInput
        : ownedReviewEvidenceInput,
      raw,
    );
    return this.#run(actor, input, signal, async (entry, boundedSignal) => {
      if (
        !entry.engine.inspectEvidence ||
        (this.options.suppliedSources &&
          selectedSourceWindowInput.safeParse(input.input).success &&
          !entry.engine.suppliedSourceBundle)
      )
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
  #sourceRun<T>(
    actor: Actor,
    input: { reviewId: string; revision: string },
    signal: AbortSignal,
    mutation: boolean,
    action: (
      sources: ReviewSourceSessions,
      coreInput: Record<string, unknown>,
      bounded: AbortSignal,
    ) => Awaitable<T>,
  ) {
    return this.#run(actor, input, signal, async (entry, bounded) => {
      if (!entry.engine.sources)
        throw new OwnedReviewError('REVIEW_CAPABILITY_UNAVAILABLE');
      const { reviewId, ...rest } = input;
      const result = await action(
        entry.engine.sources,
        { ...rest, sessionId: reviewId },
        bounded,
      );
      if (bytes(result) > 128000)
        throw new OwnedReviewError('REVIEW_EVIDENCE_TOO_LARGE');
      if (mutation) entry.needsSave = true;
      return result;
    });
  }
  citedContext(actor: Actor, raw: unknown, signal: AbortSignal) {
    const input = parseOwnedReview(ownedCitedContextInput, raw);
    return this.#sourceRun(actor, input, signal, false, (sources, core) =>
      sources.context(core),
    );
  }
  sourceText(actor: Actor, raw: unknown, signal: AbortSignal) {
    const input = parseOwnedReview(ownedSourceAccessInput, raw);
    return this.#sourceRun(actor, input, signal, false, (sources, core) =>
      sources.access(core),
    );
  }
  inspectCited(actor: Actor, raw: unknown, signal: AbortSignal) {
    const input = parseOwnedReview(ownedCitedInspectInput, raw);
    return this.#sourceRun(
      actor,
      input,
      signal,
      true,
      (sources, core, bounded) => sources.inspect(core, bounded),
    );
  }
  recordCitedAssessment(actor: Actor, raw: unknown, signal: AbortSignal) {
    const input = parseOwnedReview(ownedCitedAssessmentInput, raw);
    return this.#sourceRun(actor, input, signal, true, (sources, core) =>
      sources.record(core),
    );
  }
  citedReport(actor: Actor, raw: unknown, signal: AbortSignal) {
    const input = parseOwnedReview(ownedCitedReportInput, raw);
    return this.#sourceRun(actor, input, signal, false, (sources, core) =>
      sources.report(core),
    );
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
    const saveSequence = ++entry.checkpointSequence;
    const checkpoint: ReviewCheckpoint = {
      schemaVersion: 'rai-owned-review-checkpoint@2',
      saveSequence,
      reviewId: entry.id,
      revision: entry.revision,
      projectId: entry.binding.projectId,
      snapshotId: entry.binding.snapshotId,
      rawHash: entry.binding.rawHash,
      derivedHash: entry.binding.extractionDerivedHash,
      source: this.#source(entry),
      warnings: this.#warnings(entry, report),
      limitations: [...limitations, ...(entry.engine.sourceLimitations ?? [])],
      report,
      ...(entry.engine.sources
        ? {
            citedReview: entry.engine.sources.snapshot({
              sessionId: entry.id,
              revision: entry.revision,
            }),
          }
        : {}),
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
    signal.throwIfAborted();
    if (
      entry.checkpointSequence !== saveSequence ||
      this.#entries.get(entry.id) !== entry
    )
      throw new OwnedReviewError('REVIEW_STORAGE_SUPERSEDED');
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
  async #savedSnapshot(
    actor: Actor,
    checkpoint: StoredReviewCheckpoint,
    includeArchive: boolean,
    signal: AbortSignal,
  ) {
    const ref = {
      projectId: checkpoint.projectId,
      snapshotId: checkpoint.snapshotId,
    };
    const access = await untilStopped(signal, () =>
      this.options.snapshots.read(actor, ref, includeArchive, signal),
    );
    if (
      !this.#valid(access, actor, ref) ||
      access.snapshot.rawHash !== checkpoint.rawHash ||
      access.snapshot.derivedHash !== checkpoint.derivedHash ||
      (access.sourceGeneration ?? 0) !==
        ('source' in checkpoint
          ? (checkpoint.source.sourceGeneration ?? 0)
          : 0) ||
      (checkpoint.schemaVersion === 'rai-owned-review-checkpoint@2' &&
        (checkpoint.source.projectId !== ref.projectId ||
          checkpoint.source.snapshotId !== ref.snapshotId ||
          checkpoint.source.documentId !== access.snapshot.documentId ||
          checkpoint.source.rawHash !== checkpoint.rawHash ||
          checkpoint.source.extractionDerivedHash !== checkpoint.derivedHash))
    )
      throw new OwnedReviewError('OWNED_REVIEW_STALE');
    return access;
  }
  async #readSavedCheckpoint(
    actor: Actor,
    projectId: string,
    reviewId: string,
    signal: AbortSignal,
  ) {
    this.#actor(actor);
    if (!/^[a-f0-9]{32}$/.test(reviewId))
      throw new OwnedReviewError('INVALID_INPUT');
    const journal = this.options.journal;
    const checkpoint =
      journal &&
      (await untilStopped(signal, () =>
        journal.read(actor, projectId, reviewId, signal),
      ));
    if (
      !checkpoint ||
      checkpoint.savedBy !== actor.subject ||
      checkpoint.projectId !== projectId ||
      checkpoint.reviewId !== reviewId
    )
      throw new OwnedReviewError('OWNED_REVIEW_NOT_FOUND');
    await this.#savedSnapshot(actor, checkpoint, false, signal);
    return checkpoint;
  }
  async readSaved(
    actor: Actor,
    projectId: string,
    reviewId: string,
    signal: AbortSignal,
  ) {
    return (await this.readSavedForDelivery(actor, projectId, reviewId, signal))
      .report;
  }
  async readSavedForDelivery(
    actor: Actor,
    projectId: string,
    reviewId: string,
    signal: AbortSignal,
  ) {
    const checkpoint = await this.#readSavedCheckpoint(
      actor,
      projectId,
      reviewId,
      signal,
    );
    const report = {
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
    return { report, checkpointHash: fingerprint(checkpoint) };
  }
  /** Read a current saved proposal without recreating the active review or new decisions. */
  async downloadSavedSources(
    actor: Actor,
    projectId: string,
    raw: unknown,
    caller: AbortSignal,
  ) {
    this.#actor(actor);
    const { reviewId, revision } = parseOwnedReview(ownedReviewRefInput, raw);
    if (this.#closed) throw new OwnedReviewError('OWNED_REVIEW_UNAVAILABLE');
    const checking = [...this.#checking.values()].reduce(
      (sum, count) => sum + count,
      0,
    );
    const ownedChecking = this.#checking.get(actor.subject) ?? 0;
    if (checking >= limits.global || ownedChecking >= limits.perOwner)
      throw new OwnedReviewError('OWNED_REVIEW_LIMIT');
    this.#checking.set(actor.subject, ownedChecking + 1);
    const signal = AbortSignal.any([
      caller,
      this.#stop.signal,
      AbortSignal.timeout(limits.operationMs),
    ]);
    try {
      const checkpoint = await this.#readSavedCheckpoint(
        actor,
        projectId,
        reviewId,
        signal,
      );
      if (checkpoint.revision !== revision)
        throw new OwnedReviewError('OWNED_REVIEW_STALE');
      if (checkpoint.schemaVersion !== 'rai-owned-review-checkpoint@2')
        throw new OwnedReviewError('REVIEW_SOURCE_DOWNLOAD_UNAVAILABLE');
      if (checkpoint.report.resolution.accepted === 0)
        throw new OwnedReviewError('REVIEW_NO_ACCEPTED_EDITS');
      const access = await this.#savedSnapshot(actor, checkpoint, true, signal);
      const source = await untilStopped(signal, () =>
        this.options.readSource(access, signal),
      );
      if (
        source.scope.root !== checkpoint.source.root ||
        source.scope.sourceHash !== checkpoint.source.sourceHash
      )
        throw new OwnedReviewError('OWNED_REVIEW_STALE');
      const archive = savedSourceProposalZip(checkpoint, source.draft);
      await this.#savedSnapshot(actor, checkpoint, false, signal);
      return { archive, checkpointHash: fingerprint(checkpoint) };
    } catch (error) {
      throw error instanceof OwnedReviewError
        ? error
        : new OwnedReviewError(
            signal.aborted ? 'CANCELLED' : 'REVIEW_SOURCE_DOWNLOAD_UNAVAILABLE',
          );
    } finally {
      this.#release(this.#checking, actor.subject);
    }
  }
  /** Recheck the same stored checkpoint and current source after final browser reauthorization. */
  async assertSavedCurrent(
    actor: Actor,
    projectId: string,
    reviewId: string,
    checkpointHash: string,
    caller: AbortSignal,
  ) {
    const signal = AbortSignal.any([
      caller,
      this.#stop.signal,
      AbortSignal.timeout(limits.operationMs),
    ]);
    const checkpoint = await this.#readSavedCheckpoint(
      actor,
      projectId,
      reviewId,
      signal,
    );
    if (fingerprint(checkpoint) !== checkpointHash)
      throw new OwnedReviewError('OWNED_REVIEW_STALE');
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
      const evidence = report.evidence.filter(
        (e) => e.claimId === input.claimId,
      );
      return this.#paginate(
        {
          ...this.#summary(entry, report),
          generation: report.generation,
          claimId: input.claimId,
          evidenceHash: descriptor(evidence).sha256,
        },
        evidence.map(evidenceView),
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
        ...(entry.engine.sources
          ? {
              citedReview: entry.engine.sources.snapshot({
                sessionId: entry.id,
                revision: entry.revision,
              }),
            }
          : {}),
        ownedSource: this.#source(entry),
        ownedWarnings: this.#warnings(entry, artifact.report),
        ownedLimitations: [
          ...limitations,
          ...(entry.engine.sourceLimitations ?? []),
        ],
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
