import { createHash } from 'node:crypto';
import { actorSchema } from '../domain/context.js';
import type { Actor } from '../domain/context.js';
import { untilStopped } from '../references/audit/scan.js';
import type { Draft } from '../references/audit/scan.js';
import type { ReviewBatch } from '../references/review/index.js';
import type { ReviewSessions } from '../review-ui/service.js';
import { ReviewTransportError } from '../review-ui/contracts.js';
import type { CurrentReviewSnapshot } from './repository.js';
import type { OwnedSourceDraft } from './review-source.js';
import {
  OwnedReviewError,
  ownedReviewOpenInput,
  ownedReviewBatchInput,
  ownedReviewAssessmentInput,
  ownedReviewPageInput,
  parseOwnedReview,
} from './review-contracts.js';

type CoreReport = ReturnType<ReviewSessions['report']>;
type Awaitable<T> = T | Promise<T>;
/** No human-decision/edit/apply capability is available through this port. */
export interface OwnedReviewEngine {
  open(draft: Draft): Awaitable<CoreReport>;
  nextBatch(input: unknown): Awaitable<ReviewBatch | null>;
  recordAssessment(input: unknown): Awaitable<CoreReport>;
  report(input: unknown): Awaitable<CoreReport>;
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
}
const bytes = (value: unknown) =>
  Buffer.byteLength(JSON.stringify(value), 'utf8');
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
} as const;
const limitations = [
  'Only literal TeX/BibTeX reachable from the selected root is reviewed; assets, macros and compiled PDF appearance are not inspected.',
  'Paragraph triage coverage is separate from source support, literature completeness and researcher acceptance.',
  'This run and its report are process-local. Restart, expiry or a changed/deleted snapshot requires a fresh run; no saved report or exact resume is promised.',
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
      createEngine(): OwnedReviewEngine;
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
      revision: entry.revision,
      surfaceVersion: 'owned-source-review@2' as const,
      source: this.#source(entry),
      coverage: report.coverage,
      coverageScope: 'parsed-paragraph-triage' as const,
      findings: report.findings.length,
      unresolved: report.unresolvedFindings.length,
      persistence: 'process-local' as const,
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
        sourceVerification: 'not-wired',
        humanDecisions: false,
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
    const ref = parseOwnedReview(ownedReviewOpenInput, raw);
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
      engine = this.options.createEngine();
      const report = await untilStopped(signal, async () =>
        engine!.open(source.draft),
      );
      entry = {
        id: report.sessionId,
        ownerId: actor.subject,
        revision: report.revision,
        engine,
        expires: this.#now() + limits.ttlMs,
        stop: new AbortController(),
        busy: false,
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
    action: (entry: Entry) => Awaitable<T>,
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
      const result = await untilStopped(signal, async () => action(entry));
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
    return this.#run(actor, input, signal, async (entry) =>
      this.#summary(
        entry,
        await entry.engine.recordAssessment({
          sessionId: entry.id,
          revision: entry.revision,
          assessment: input.assessment,
        }),
      ),
    );
  }
  #page(
    entry: Entry,
    report: CoreReport,
    input: {
      section: 'findings' | 'warnings';
      offset: number;
      maxBytes: number;
    },
    exporting: boolean,
  ) {
    const summary = this.#summary(entry, report);
    const schemaVersion = exporting
      ? ('rai-owned-review-export@2' as const)
      : ('rai-owned-review-report@2' as const);
    if (input.section === 'warnings')
      return this.#paginate(
        summary,
        this.#warnings(entry, report),
        input,
        'warnings',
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
    Section extends 'findings' | 'warnings',
  >(
    summary: Summary,
    items: Item[],
    input: { offset: number; maxBytes: number },
    section: Section,
    schemaVersion: 'rai-owned-review-report@2' | 'rai-owned-review-export@2',
  ) {
    if (input.offset > items.length)
      throw new OwnedReviewError('INVALID_INPUT');
    const result = {
      ...summary,
      schemaVersion,
      status: 'unreviewed-proposal' as const,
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
