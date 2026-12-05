import { archivedArxivPdfUrl, selectedArxivPdf } from './arxiv-pdf.js';
import { publicEvidenceUrl } from '../references/audit/public-web-url.js';
import { createHash, randomBytes } from 'node:crypto';
import type { Actor } from '../domain/context.js';
import { actorSchema } from '../domain/context.js';
import type {
  CitationProjectReviewRepository,
  CurrentReviewSnapshot,
} from '../citation-projects/repository.js';
import { formatCitation } from '../references/audit/format.js';
import type { CitationEdit } from '../references/audit/format.js';
import type { Gap } from '../references/audit/scan.js';
import { candidateFromRecord } from '../references/audit/evidence.js';
import type { SourceEvidence } from '../references/audit/evidence.js';
import { composeProposedSources } from '../review-ui/proposed-sources.js';
import { manuscriptCitationTemplate } from '../citation-projects/citation-template.js';
import { sourceProposalZip } from '../citation-projects/source-proposal-zip.js';
import { reviewPanelSchema } from './contracts.js';
import {
  hasCorrection,
  hasSourceChange,
  missingSourceChangeReason,
  unchangedCorrectionReason,
} from './correction.js';
import type { ReviewPanel, ReviewExport } from './contracts.js';
import { renderReviewReport } from './report.js';
import {
  exactSourceQuery,
  exactSourceMatches,
  cachedSourceMatches,
} from './source-query.js';
import {
  prepareChatDocument,
  digest,
  CHAT_PREPARATION_VERSION,
} from './preparation.js';
import type { PreparedSource } from './preparation.js';
import type { ChatReviewState, ChatReviewStore } from './state.js';
import { chatStateSchema, parseChatState } from './state.js';
import {
  bindExistingBibliography,
  canonicalPmlrUrl,
  pmlrBibliographyHints,
  publicationRecordMatches,
} from '../references/audit/bibliography-binding.js';
import { readProjectArchive, writeProjectArchive } from './project-archive.js';
import { chatListInput, reviewListSnapshot } from './review-list-contracts.js';
import type { ReviewListPayload } from './review-list-contracts.js';
import {
  ChatReviewError,
  checked,
  chatOpenInput,
  chatRefInput,
  chatRecordInput,
  chatProposeInput,
  chatSourceInput,
  chatDecisionInput,
  chatExportInput,
  chatReviewInstructions,
  CHAT_REVIEW_BATCH_LIMITS,
} from './workflow-contracts.js';

export interface ChatEvidencePort {
  search(terms: string, signal: AbortSignal): Promise<PreparedSource[]>;
}
export interface ChatReviewDependencies {
  snapshots: CitationProjectReviewRepository;
  store: ChatReviewStore;
  evidence?: ChatEvidencePort;
  provenance?: (
    actor: Actor,
    ref: { projectId: string; snapshotId: string },
    signal: AbortSignal,
  ) => Promise<ReviewPanel['manuscript']['origin']>;
  now?: () => Date;
}
const uniqueQuote = (text: string, quote: string) => {
  const at = text.indexOf(quote);
  return at >= 0 && text.indexOf(quote, at + 1) === -1;
};
const bound = (signal: AbortSignal) => {
  if (signal.aborted) throw new ChatReviewError('CANCELLED');
};
const acceptedEdits = (s: ChatReviewState) =>
  s.findings
    .filter((f) => f.view.decision === 'accepted')
    .flatMap((f) => f.edits);
type ManuscriptUnit = ChatReviewState['document']['units'][number];
const batchUnit = (u: ManuscriptUnit) => ({
  id: u.id,
  passage: u.passage,
  citationKeys: u.citationKeys,
});
function availableUnits(s: ChatReviewState) {
  // Derive this from retained exact bytes on every read, including old saved reviews.
  // Reopening cannot reintroduce an unreadable unit or erase an assessed one.
  const assessed = new Set(s.assessed);
  return s.document.units.filter(
    (u) =>
      assessed.has(u.id) ||
      Buffer.byteLength(JSON.stringify([batchUnit(u)])) <=
        CHAT_REVIEW_BATCH_LIMITS.passageBytes,
  );
}
function nextBatch(
  s: ChatReviewState,
  unitLimitOverride?: 1 | 5,
  legacyPrefix = false,
) {
  const available = legacyPrefix ? s.document.units : availableUnits(s);
  const selected = available.filter((u) => !s.assessed.includes(u.id));
  const units: typeof selected = [];
  const unitLimit =
    unitLimitOverride ??
    Math.min(
      CHAT_REVIEW_BATCH_LIMITS.units,
      Math.max(
        5,
        Math.ceil(available.length / CHAT_REVIEW_BATCH_LIMITS.targetBatches),
      ),
    );
  for (const u of selected) {
    if (
      units.length >= unitLimit ||
      Buffer.byteLength(JSON.stringify([...units, u].map(batchUnit))) >
        CHAT_REVIEW_BATCH_LIMITS.passageBytes
    )
      break;
    units.push(u);
  }
  if (!units.length && selected.length && !legacyPrefix)
    throw new ChatReviewError('REVIEW_LIMIT');
  return units.length
    ? {
        id: digest([s.handle, s.document.revision, units.map((u) => u.id)]),
        units: units.map(batchUnit),
      }
    : null;
}
function evidenceLimit(stopReason: string | undefined) {
  if (stopReason === 'access-unavailable')
    return {
      status: 'unavailable' as const,
      reason: 'Permitted evidence was unavailable for this concern.',
    };
  if (stopReason === 'budget')
    return {
      status: 'budget-limited' as const,
      reason:
        'The evidence budget was reached before this concern was resolved.',
    };
  return undefined;
}
function evidenceOutcomeView(finding: ChatReviewState['findings'][number]) {
  const { proposal, decision } = finding.view;
  const limit = evidenceLimit(finding.stopReason);
  return {
    evidenceStatus: proposal ? (limit?.status ?? 'reviewed') : 'unchecked',
    ...(limit && proposal && decision !== 'accepted'
      ? {
          proposal: {
            ...proposal,
            canAccept: false,
            blockedReason: limit.reason,
          },
        }
      : {}),
  };
}
function panelValue(s: ChatReviewState): ReviewPanel {
  const counts = { accepted: 0, rejected: 0, unresolved: 0, pending: 0 };
  for (const f of s.findings) counts[f.view.decision]++;
  const available = availableUnits(s);
  const remaining = available.length - s.assessed.length;
  const excluded = s.document.units.length - available.length;
  const limitations = [...s.document.limitations];
  if (excluded) {
    const note = `${excluded} manuscript ${excluded === 1 ? 'passage exceeds' : 'passages exceed'} the ${CHAT_REVIEW_BATCH_LIMITS.passageBytes}-byte review packet limit and ${excluded === 1 ? 'is' : 'are'} unavailable for assessment. Original text is retained; this is not assessed coverage.`;
    if (limitations.length < 98 - (s.origin?.limitations?.length ?? 0))
      limitations.push(note);
    else {
      const at = limitations.findIndex(
        (value) => value.length + note.length + 1 <= 4000,
      );
      if (at >= 0) limitations[at] += ' ' + note;
    }
  }
  return reviewPanelSchema.parse({
    schemaVersion: 'rai-review-panel@1',
    ref: { handle: s.handle, version: s.version },
    state:
      available.length === 0 && s.document.totalUnits > 0
        ? 'needs-input'
        : remaining
          ? 'reviewing'
          : s.origin?.scope === 'selected-files' ||
              s.document.limitations.length ||
              s.document.totalUnits > available.length
            ? 'partial'
            : 'ready',
    manuscript: {
      name: s.document.name,
      format: s.document.format,
      ...(s.origin ? { origin: s.origin } : {}),
    },
    progress: {
      assessed: s.assessed.length,
      total: s.document.totalUnits,
      prepared: available.length,
      unit: s.document.format === 'pdf' ? 'text units' : 'paragraphs',
    },
    saved: { state: 'saved', at: s.savedAt },
    counts,
    findings: s.findings.map((f) => ({
      ...f.view,
      ...evidenceOutcomeView(f),
      evidence: f.view.evidence.map((view) => {
        // Derive a presentation link from the same saved receipt/source on every read,
        // including reviews created before this optional display field existed.
        const original = { ...view };
        delete original.sourceLink;
        const receipt = s.receipts.find(
          (r) =>
            r.id === view.id &&
            r.passage.receipt === view.passage?.receipt &&
            r.passage.text === view.passage?.text,
        );
        const source = receipt
          ? s.document.sources.find((src) => src.id === receipt.sourceId)
          : undefined;
        const publication = source?.publication;
        const pdfUrl =
          publication?.pdfUrl ?? (source && archivedArxivPdfUrl(source));
        const pdfPage =
          source?.locator.kind === 'pdf'
            ? source.locator.physicalPage
            : undefined;
        return {
          ...original,
          ...(pdfUrl &&
          pdfPage &&
          receipt?.passage.locator.kind === 'pdf' &&
          view.passage?.locator.kind === 'pdf' &&
          receipt.passage.locator.physicalPage === pdfPage &&
          view.passage.locator.physicalPage === pdfPage
            ? {
                sourceLink: {
                  url: pdfUrl + '#page=' + pdfPage,
                  label: 'Open source PDF · page ' + pdfPage,
                },
              }
            : {}),
        };
      }),
    })),
    nextCursor: null,
    limitations: [
      ...limitations,
      ...(s.origin?.limitations ?? []),
      'Semantic support is proposed by ChatGPT; exact quote validation does not prove the judgment.',
      'Researcher decisions are recorded by the authenticated app; no source is changed until export.',
    ],
    exports: [
      {
        kind: 'review-report',
        label:
          s.document.format === 'pdf'
            ? 'Download page-anchored review report'
            : 'Download review report',
        available: true,
      },
      {
        kind: 'corrected-project-zip',
        label: 'Download project with accepted edits',
        available: s.document.format === 'latex' && counts.accepted > 0,
        ...(s.document.format === 'pdf'
          ? {
              reason:
                'PDF mode exports accepted text recommendations, not a rewritten original PDF.',
            }
          : counts.accepted
            ? {}
            : { reason: 'Accept a supported source edit first.' }),
      },
      ...(s.document.format === 'latex'
        ? [
            {
              kind: 'accepted-source-zip' as const,
              label: 'Download changed TeX/Bib files',
              available: counts.accepted > 0,
            },
          ]
        : []),
    ],
  });
}

/** Shared, deterministic owned review. No model, filesystem access or implicit inference. */
export function createChatReviewService(deps: ChatReviewDependencies) {
  const now = deps.now ?? (() => new Date());
  async function current(
    actor: Actor,
    state: ChatReviewState,
    signal: AbortSignal,
    archive = false,
  ): Promise<CurrentReviewSnapshot> {
    bound(signal);
    const v = await deps.snapshots.getCurrentReviewSnapshot(
      actor.subject,
      state.projectId,
      state.snapshotId,
      archive,
      signal,
    );
    if (
      !v ||
      v.project.ownerId !== actor.subject ||
      v.project.activeSnapshotId !== state.snapshotId ||
      v.snapshot.rawHash !== state.rawHash ||
      v.snapshot.derivedHash !== state.derivedHash ||
      (v.sourceGeneration ?? 0) !== state.sourceGeneration
    )
      throw new ChatReviewError('REVIEW_STALE');
    bound(signal);
    return v;
  }
  async function load(actor: Actor, raw: unknown, signal: AbortSignal) {
    checked(actorSchema, actor);
    const { handle } = checked(chatRefInput, raw);
    bound(signal);
    const value = await deps.store.load(actor.subject, handle, signal);
    if (!value) throw new ChatReviewError('REVIEW_NOT_FOUND');
    const state = parseChatState(value);
    if (state.ownerId !== actor.subject)
      throw new ChatReviewError('REVIEW_NOT_FOUND');
    if (state.document.preparationVersion !== CHAT_PREPARATION_VERSION)
      throw new ChatReviewError('REVIEW_STALE');
    await current(actor, state, signal);
    return state;
  }
  async function save(
    actor: Actor,
    s: ChatReviewState,
    version: number,
    signal: AbortSignal,
  ) {
    await current(actor, s, signal);
    s.version = version + 1;
    s.savedAt = now().toISOString();
    checked(chatStateSchema, s);
    if (Buffer.byteLength(JSON.stringify(s)) > 3_800_000)
      throw new ChatReviewError('REVIEW_LIMIT');
    try {
      await deps.store.save(s, version, signal);
    } catch (e) {
      if (e instanceof ChatReviewError) throw e;
      throw new ChatReviewError('REVIEW_STORAGE_UNAVAILABLE');
    }
    await current(actor, s, signal);
    return panelValue(s);
  }
  function version(s: ChatReviewState, expected: number) {
    if (s.version !== expected)
      throw new ChatReviewError('REVIEW_VERSION_CONFLICT');
  }
  return {
    async list(
      actor: Actor,
      raw: unknown,
      signal: AbortSignal,
    ): Promise<ReviewListPayload> {
      checked(actorSchema, actor);
      const { projectId, limit = 10, after } = checked(chatListInput, raw);
      bound(signal);
      const owned = await deps.store.list(actor.subject, projectId, signal);
      bound(signal);
      if (!owned) throw new ChatReviewError('REVIEW_NOT_FOUND');
      const data = reviewListSnapshot.safeParse(owned);
      if (!data.success || data.data.project.id !== projectId)
        throw new ChatReviewError('REVIEW_STORAGE_UNAVAILABLE');
      const { project, reviews } = data.data;
      reviews.sort(
        (a, b) =>
          b.savedAt.localeCompare(a.savedAt) ||
          b.handle.localeCompare(a.handle),
      );
      const fingerprint = digest(
        JSON.stringify([actor.subject, project, reviews]),
      );
      const cursorFor = (index: number) =>
        digest(JSON.stringify([fingerprint, reviews[index]!.handle]));
      let start = 0;
      if (after !== undefined) {
        const index = reviews.findIndex((_, i) => cursorFor(i) === after);
        if (index < 0 || index === reviews.length - 1)
          throw new ChatReviewError('REVIEW_LIST_CHANGED');
        start = index + 1;
      }
      const end = start + limit;
      return {
        schemaVersion: 'rai-review-list@1',
        project,
        reviews: reviews.slice(start, end),
        nextCursor: end < reviews.length ? cursorFor(end - 1) : null,
      };
    },
    async open(actor: Actor, raw: unknown, signal: AbortSignal) {
      checked(actorSchema, actor);
      const input = checked(chatOpenInput, raw);
      bound(signal);
      const access = await deps.snapshots.getCurrentReviewSnapshot(
        actor.subject,
        input.projectId,
        input.snapshotId,
        true,
        signal,
      );
      if (
        !access ||
        access.project.ownerId !== actor.subject ||
        access.project.activeSnapshotId !== input.snapshotId
      )
        throw new ChatReviewError('REVIEW_NOT_FOUND');
      const document = await prepareChatDocument(access, signal);
      const suppliedOrigin = await deps.provenance?.(actor, input, signal);
      const origin = suppliedOrigin
        ? {
            repository: suppliedOrigin.repository,
            commit: suppliedOrigin.commit,
            ...(suppliedOrigin.scope ? { scope: suppliedOrigin.scope } : {}),
            ...(suppliedOrigin.limitations
              ? { limitations: suppliedOrigin.limitations }
              : {}),
          }
        : undefined;
      const s: ChatReviewState = {
        schemaVersion: 'rai-chat-review-state@1',
        handle: randomBytes(24).toString('hex'),
        ownerId: actor.subject,
        ...input,
        rawHash: access.snapshot.rawHash,
        derivedHash: access.snapshot.derivedHash!,
        sourceGeneration: access.sourceGeneration ?? 0,
        version: 0,
        savedAt: now().toISOString(),
        document,
        ...(origin ? { origin } : {}),
        assessed: [],
        findings: [],
        receipts: [],
        sourceReads: 0,
        recordedBatches: [],
        decisions: [],
      };
      await current(actor, s, signal);
      checked(chatStateSchema, s);
      try {
        await deps.store.create(s, signal);
      } catch (e) {
        if (e instanceof ChatReviewError) throw e;
        throw new ChatReviewError('REVIEW_STORAGE_UNAVAILABLE');
      }
      await current(actor, s, signal);
      return panelValue(s);
    },
    async panel(actor: Actor, raw: unknown, signal: AbortSignal) {
      return panelValue(await load(actor, raw, signal));
    },
    async work(
      actor: Actor,
      raw: unknown,
      signal: AbortSignal,
      unitLimit?: 1 | 5,
    ) {
      const s = await load(actor, raw, signal);
      const available = availableUnits(s);
      return {
        stage:
          s.assessed.length < available.length
            ? 'manuscript-assessment'
            : 'evidence-verification',
        remainingPrepared: available.length - s.assessed.length,
        panel: panelValue(s),
        batch: nextBatch(s, unitLimit),
        sourceCatalog: s.document.sources.map(
          ({ id, title, access, locator, limitations, text }) => ({
            id,
            title,
            access,
            locator,
            limitations,
            characters: text.length,
          }),
        ),
        budgets: {
          sourceReadsRemaining: 80 - s.sourceReads,
          distinctPassagesRemaining: 60 - s.receipts.length,
          findingsRemaining: 200 - s.findings.length,
        },
        instructions: chatReviewInstructions,
      };
    },
    async record(actor: Actor, raw: unknown, signal: AbortSignal) {
      const input = checked(chatRecordInput, raw),
        s = await load(actor, { handle: input.handle }, signal);
      const requestHash = digest(input.assessments),
        prior = s.recordedBatches.find((b) => b.id === input.batchId);
      if (prior) {
        if (prior.hash !== requestHash)
          throw new ChatReviewError('REVIEW_INVALID_INPUT');
        return panelValue(s);
      }
      version(s, input.expectedVersion);
      let batch = nextBatch(s);
      if (batch?.id !== input.batchId) batch = nextBatch(s, 5);
      if (batch?.id !== input.batchId) batch = nextBatch(s, 1);
      // Preserve exact pre-upgrade prefixes stopped by an oversized passage.
      // New packet truncation never matches the old prefix's distinct ID.
      if (
        batch?.id !== input.batchId &&
        availableUnits(s).length < s.document.units.length
      )
        batch =
          [nextBatch(s, undefined, true), nextBatch(s, 5, true)].find(
            (candidate) => candidate?.id === input.batchId,
          ) ?? null;
      if (
        !batch ||
        batch.id !== input.batchId ||
        input.assessments.length !== batch.units.length ||
        new Set(input.assessments.map((a) => a.unitId)).size !==
          batch.units.length ||
        batch.units.some(
          (u) => !input.assessments.some((a) => a.unitId === u.id),
        )
      )
        throw new ChatReviewError('REVIEW_INVALID_INPUT');
      for (const a of input.assessments) {
        const u = s.document.units.find((u) => u.id === a.unitId)!;
        for (const f of a.findings) {
          if (!uniqueQuote(u.text, f.claim))
            throw new ChatReviewError('REVIEW_INVALID_INPUT');
          const start = u.start + u.text.indexOf(f.claim),
            end = start + f.claim.length;
          if (
            u.eligibilityText !== undefined &&
            u.eligibilityText.slice(start - u.start, end - u.start) !== f.claim
          )
            throw new ChatReviewError('REVIEW_INVALID_INPUT');
          if (
            u.file &&
            s.document.draft?.sources[u.file]?.slice(start, end) !== f.claim
          )
            throw new ChatReviewError('REVIEW_INVALID_INPUT');
          if (u.citationSpans.some((c) => start < c.end && end > c.start))
            throw new ChatReviewError('REVIEW_INVALID_INPUT');
          const id = digest([s.handle, u.id, start, end, f.kind]);
          if (s.findings.some((v) => v.view.id === id))
            throw new ChatReviewError('REVIEW_INVALID_INPUT');
          const at = u.text.indexOf(f.claim);
          s.findings.push({
            view: {
              id,
              kind: f.kind,
              reason: f.reason,
              manuscript: {
                ...u.passage,
                ...(u.file && s.document.draft
                  ? {
                      locator: {
                        kind: 'tex' as const,
                        file: u.file,
                        startLine: s.document.draft.sources[u.file]!.slice(
                          0,
                          start,
                        ).split(/\r\n|\r|\n/u).length,
                        endLine: s.document.draft.sources[u.file]!.slice(
                          0,
                          end,
                        ).split(/\r\n|\r|\n/u).length,
                      },
                    }
                  : {}),
                text: f.claim,
                before: (u.passage.before ?? '') + u.text.slice(0, at),
                after:
                  u.text.slice(at + f.claim.length) + (u.passage.after ?? ''),
                receipt: digest([u.passage.receipt, start, end, f.claim]),
              },
              evidence: [],
              proposal: null,
              decision: 'pending',
            },
            unitId: u.id,
            start,
            end,
            ambiguous: f.ambiguous,
            edits: [],
            proposalRevisions: 0,
          });
        }
        s.assessed.push(u.id);
      }
      if (s.findings.length > 200) throw new ChatReviewError('REVIEW_LIMIT');
      s.recordedBatches.push({ id: input.batchId, hash: requestHash });
      return save(actor, s, input.expectedVersion, signal);
    },
    async source(actor: Actor, raw: unknown, signal: AbortSignal) {
      const input = checked(chatSourceInput, raw),
        s = await load(actor, { handle: input.handle }, signal),
        previous = s.version;
      if (s.sourceReads >= 80) throw new ChatReviewError('REVIEW_LIMIT');
      s.sourceReads++;
      let selected: PreparedSource[] = [];
      if (input.sourceId) {
        const found = s.document.sources.find((v) => v.id === input.sourceId);
        if (!found) throw new ChatReviewError('REVIEW_SOURCE_UNAVAILABLE');
        selected = [found];
      } else {
        const publicationUrl = canonicalPmlrUrl(input.searchTerms!);
        const exact = exactSourceQuery(input.searchTerms!);
        const arxivPdf = selectedArxivPdf(input.searchTerms!);
        const webUrl = exact
          ? undefined
          : publicEvidenceUrl(input.searchTerms!);
        selected = publicationUrl
          ? s.document.sources
              .filter(
                (source) =>
                  source.publication?.publicationUrl === publicationUrl,
              )
              .slice(0, 3)
          : s.document.sources
              .filter((v) =>
                webUrl
                  ? v.record?.source === 'public-web' &&
                    v.locator.kind === 'web' &&
                    v.locator.url === webUrl
                  : cachedSourceMatches(input.searchTerms!, v) &&
                    (exact?.kind !== 'arxiv' ||
                      (arxivPdf
                        ? archivedArxivPdfUrl(v) === arxivPdf
                        : v.access === 'abstract')),
              )
              .slice(0, 3);
        if (!selected.length && deps.evidence) {
          const discovered = await deps.evidence.search(
            input.searchTerms!,
            signal,
          );
          for (const d of discovered.slice(
            0,
            publicationUrl || arxivPdf ? 20 : 3,
          )) {
            if (exact && !exactSourceMatches(exact, d.record)) continue;
            if (
              exact?.kind === 'arxiv' &&
              d.access !== 'abstract' &&
              (!arxivPdf || archivedArxivPdfUrl(d) !== arxivPdf)
            )
              continue;
            if (publicationUrl) {
              if (
                !d.publication ||
                !d.record ||
                !publicationRecordMatches(d.record, d.publication) ||
                d.publication.publicationUrl !== publicationUrl ||
                digest(d.text) !== d.publication.pageTextSha256 ||
                d.locator.kind !== 'pdf' ||
                d.locator.physicalPage !== d.publication.physicalPage ||
                d.identityOrigin !== 'retrieved'
              )
                throw new ChatReviewError('REVIEW_SOURCE_UNAVAILABLE');
              if (s.document.draft) {
                const binding = bindExistingBibliography(
                  s.document.draft,
                  d.record,
                  d.publication,
                );
                if (binding) d.bibliographyBinding = binding;
                else delete d.bibliographyBinding;
              }
            }
            if (!s.document.sources.some((v) => v.id === d.id)) {
              if (s.document.sources.length >= 40) break;
              s.document.sources.push(d);
            }
            const retained = s.document.sources.find((v) => v.id === d.id)!;
            if (exact && !exactSourceMatches(exact, retained.record)) continue;
            if (
              arxivPdf &&
              retained.access === 'abstract' &&
              d.access === 'abstract'
            )
              retained.limitations = [
                ...new Set([...retained.limitations, ...d.limitations]),
              ];
            if (selected.length < 3) selected.push(retained);
          }
        }
      }
      const passages = [];
      for (const src of selected) {
        const start = input.start ?? 0;
        if (
          start >= src.text.length ||
          start < 0 ||
          (/[\uDC00-\uDFFF]/u.test(src.text[start] ?? '') &&
            /[\uD800-\uDBFF]/u.test(src.text[start - 1] ?? ''))
        )
          throw new ChatReviewError('REVIEW_INVALID_INPUT');
        let end = Math.min(src.text.length, start + 6000);
        if (/[\uD800-\uDBFF]/u.test(src.text[end - 1] ?? '')) end--;
        const text = src.text.slice(start, end);
        const id = digest([
          s.handle,
          s.document.revision,
          s.sourceGeneration,
          src.id,
          start,
          end,
          text,
        ]);
        const receipt = {
          id,
          sourceId: src.id,
          start,
          end,
          passage: { text, locator: src.locator, receipt: id },
        };
        if (!s.receipts.some((r) => r.id === id)) {
          if (s.receipts.length >= 60)
            throw new ChatReviewError('REVIEW_LIMIT');
          s.receipts.push(receipt);
        }
        passages.push({
          ...receipt,
          title: src.title,
          identityOrigin: src.identityOrigin,
          access: src.access,
          limitations: src.limitations,
          nextStart: end < src.text.length ? end : null,
        });
      }
      const panel = await save(actor, s, previous, signal);
      const pdfScope = selected.filter(
        (source) =>
          source.locator.kind === 'pdf' &&
          (source.publication || archivedArxivPdfUrl(source)),
      );
      return {
        panel,
        passages,
        ...(s.document.draft
          ? {
              sourceLookupHints: pmlrBibliographyHints(s.document.draft).map(
                (hint) => ({
                  ...hint,
                  action:
                    'Read this exact canonical publicationUrl with searchTerms to retrieve bounded original PMLR PDF pages. Bibliography metadata is a hint, not support.',
                }),
              ),
            }
          : {}),
        ...(pdfScope.length
          ? {
              relatedSources: s.document.sources
                .filter(
                  (source) =>
                    source.locator.kind === 'pdf' &&
                    pdfScope.some(
                      (selectedSource) =>
                        (archivedArxivPdfUrl(selectedSource) &&
                          archivedArxivPdfUrl(source) &&
                          selectedSource.work === source.work) ||
                        (source.publication &&
                          selectedSource.publication &&
                          source.publication.publicationUrl ===
                            selectedSource.publication.publicationUrl),
                    ),
                )
                .map((source) => ({
                  sourceId: source.id,
                  locator: source.locator,
                  title: source.title,
                })),
            }
          : {}),
        limitations: passages.length
          ? []
          : ['No permitted text found. This is not evidence of absence.'],
      };
    },
    async propose(actor: Actor, raw: unknown, signal: AbortSignal) {
      const input = checked(chatProposeInput, raw),
        s = await load(actor, { handle: input.handle }, signal);
      version(s, input.expectedVersion);
      const f = s.findings.find((f) => f.view.id === input.findingId);
      if (!f || f.view.decision !== 'pending')
        throw new ChatReviewError('REVIEW_INVALID_INPUT');
      if (f.proposalRevisions >= 2) throw new ChatReviewError('REVIEW_LIMIT');
      const evidence = input.evidence.map((e) => {
        const receipt = s.receipts.find((r) => r.id === e.receiptId),
          src = receipt
            ? s.document.sources.find((v) => v.id === receipt.sourceId)
            : undefined;
        if (!receipt || !src || !uniqueQuote(receipt.passage.text, e.quote))
          throw new ChatReviewError('REVIEW_INVALID_INPUT');
        return { assessment: e, receipt, source: src };
      });
      if (
        new Set(input.evidence.map((e) => e.receiptId)).size !==
        input.evidence.length
      )
        throw new ChatReviewError('REVIEW_INVALID_INPUT');
      f.view.evidence = evidence.map(({ receipt, source, assessment }) => ({
        id: receipt.id,
        title: source.title,
        identityOrigin: source.identityOrigin,
        access: source.access,
        passage: receipt.passage,
        limitations: [
          ...source.limitations,
          'ChatGPT proposed ' + assessment.support + ': ' + assessment.grounds,
          'Exact selected evidence quote: ' + assessment.quote,
        ],
      }));
      const fullySupported =
        evidence.length > 0 &&
        evidence.every((e) => e.assessment.support === 'supported');
      let blocked =
        evidenceLimit(input.stopReason)?.reason ??
        (!fullySupported
          ? 'Evidence does not fully support this proposed correction.'
          : f.ambiguous
            ? 'Attribution is ambiguous; clarify before acceptance.'
            : undefined);
      let after = input.replacement ?? f.view.manuscript.text;
      let edits: CitationEdit[] = [];
      if (!blocked && input.replacement === f.view.manuscript.text)
        blocked = unchangedCorrectionReason;
      if (!blocked && s.document.format === 'latex') {
        const u = s.document.units.find((u) => u.id === f.unitId)!,
          first = evidence[0]!;
        const draft = s.document.draft!;
        if (f.view.kind === 'citation-support')
          blocked =
            'Replacing an existing citation requires a source-specific correction preview; adding another citation does not resolve it.';
        else if (input.replacement)
          blocked =
            'Source prose replacements need a separately validated source-edit preview; citation additions are supported here.';
        else if (!first.source.record)
          blocked = 'Bibliography identity is unavailable.';
        else {
          const gap: Gap = {
            id: f.view.id,
            revision: s.document.revision,
            file: u.file!,
            line:
              u.passage.locator.kind === 'tex'
                ? u.passage.locator.startLine
                : 1,
            column: 1,
            start: f.start,
            end: f.end,
            claim: f.view.manuscript.text,
            kind:
              f.view.kind === 'citation-support'
                ? 'uncited-claim'
                : (f.view.kind as Gap['kind']),
            reason: f.view.reason,
            ambiguous: f.ambiguous,
            citationKeys: u.citationKeys,
            contextHash: digest(u.passage),
          };
          const quoteAt = first.receipt.passage.text.indexOf(
            first.assessment.quote,
          );
          const ev: SourceEvidence = {
            id: first.receipt.id,
            revision: gap.revision,
            claimId: gap.id,
            identity: 'verified',
            ...(first.source.identityOrigin === 'supplied'
              ? { identityBasis: 'supplied-snapshot-metadata' as const }
              : {}),
            relevance: 'candidate',
            record: first.source.record,
            ...(first.source.publication && first.source.bibliographyBinding
              ? {
                  existingBibliography: {
                    publication: first.source.publication,
                    binding: first.source.bibliographyBinding,
                  },
                }
              : {}),
            original: candidateFromRecord(first.source.record),
            scope:
              first.source.access === 'abstract'
                ? 'abstract-only'
                : 'full-text-passage',
            support: 'supported',
            passage: {
              text: first.assessment.quote,
              start: quoteAt,
              end: quoteAt + first.assessment.quote.length,
              locator: JSON.stringify(first.source.locator),
            },
            inspectedText: first.receipt.passage.text,
            qualifications: first.assessment.grounds,
            chain: [],
            limitations: first.source.limitations,
          };
          const template = manuscriptCitationTemplate(draft, {
            id: 'operator-generic-cite@1',
            citationCommand: 'cite',
            punctuation: 'before',
            required: ['authors', 'year'],
          });
          const preview = formatCitation(draft, gap, ev, template);
          if (preview.status !== 'proposed') blocked = preview.reason;
          else {
            edits = preview.edits;
            const composed = composeProposedSources(draft, edits);
            after = composed[u.file!]!.slice(
              f.start,
              f.end +
                (composed[u.file!]!.length - draft.sources[u.file!]!.length),
            );
          }
        }
      } else if (
        !blocked &&
        input.replacement === undefined &&
        after === f.view.manuscript.text
      ) {
        const titles = evidence.map((e) => e.source.title).join('; ');
        after = f.view.manuscript.text + ' [Proposed citation: ' + titles + ']';
      }
      if (!blocked && s.document.format === 'latex' && !hasSourceChange(edits))
        blocked = missingSourceChangeReason;
      if (!blocked && s.document.format === 'latex') {
        try {
          composeProposedSources(s.document.draft!, [
            ...acceptedEdits(s),
            ...edits,
          ]);
        } catch {
          blocked = 'This edit conflicts with an already accepted change.';
        }
      }
      f.view.proposal = {
        id: digest([
          s.handle,
          f.view.id,
          input,
          evidence.map((e) => e.receipt.id),
        ]),
        before: f.view.manuscript.text,
        after,
        canAccept: !blocked,
        ...(blocked ? { blockedReason: blocked } : {}),
        ...(edits.length
          ? {
              edits: edits.map(({ file, before, after }) => ({
                file,
                before,
                after,
              })),
            }
          : {}),
      };
      f.edits = blocked ? [] : edits;
      f.proposalRevisions++;
      f.question = input.question;
      f.stopReason = input.stopReason;
      return save(actor, s, input.expectedVersion, signal);
    },
    /** Only integration's authenticated app capability may expose this method. */
    async decide(actor: Actor, raw: unknown, signal: AbortSignal) {
      const input = checked(chatDecisionInput, raw),
        s = await load(actor, { handle: input.handle }, signal),
        hash = digest([input.findingId, input.action, input.expectedVersion]);
      const prior = s.decisions.find((v) => v.key === input.idempotencyKey);
      if (prior) {
        if (prior.hash !== hash)
          throw new ChatReviewError('REVIEW_INVALID_INPUT');
        return panelValue(s);
      }
      version(s, input.expectedVersion);
      const f = s.findings.find((v) => v.view.id === input.findingId);
      if (!f) throw new ChatReviewError('REVIEW_INVALID_INPUT');
      if (input.action === 'accept') {
        if (
          !f.view.proposal?.canAccept ||
          (f.view.decision !== 'accepted' && evidenceLimit(f.stopReason)) ||
          (s.document.format === 'latex'
            ? !hasSourceChange(f.edits)
            : !hasCorrection(f.view.proposal, 'pdf'))
        )
          throw new ChatReviewError('REVIEW_PROPOSAL_BLOCKED');
        if (s.document.format === 'latex') {
          try {
            composeProposedSources(s.document.draft!, [
              ...acceptedEdits(s).filter((e) => !f.edits.includes(e)),
              ...f.edits,
            ]);
          } catch {
            throw new ChatReviewError('REVIEW_PROPOSAL_BLOCKED');
          }
        }
        f.view.decision = 'accepted';
      } else
        f.view.decision =
          input.action === 'reject'
            ? 'rejected'
            : input.action === 'undo'
              ? 'pending'
              : 'unresolved';
      if (s.decisions.length >= 400) throw new ChatReviewError('REVIEW_LIMIT');
      s.decisions.push({ key: input.idempotencyKey, hash });
      return save(actor, s, input.expectedVersion, signal);
    },
    async export(
      actor: Actor,
      raw: unknown,
      signal: AbortSignal,
    ): Promise<ReviewExport> {
      const input = checked(chatExportInput, raw),
        s = await load(actor, { handle: input.handle }, signal);
      let result: ReviewExport;
      if (input.kind === 'review-report') {
        result = {
          filename: 'rai-review.html',
          mimeType: 'text/html; charset=utf-8',
          bytes: Buffer.from(renderReviewReport(panelValue(s)), 'utf8'),
        };
      } else {
        if (
          !s.document.draft ||
          !s.findings.some((f) => f.view.decision === 'accepted')
        )
          throw new ChatReviewError('REVIEW_EXPORT_UNAVAILABLE');
        const proposed = composeProposedSources(
          s.document.draft,
          acceptedEdits(s),
        );
        const changed = Object.fromEntries(
          Object.entries(proposed).filter(
            ([path, text]) => s.document.draft!.sources[path] !== text,
          ),
        );
        if (!Object.keys(changed).length)
          throw new ChatReviewError('REVIEW_EXPORT_UNAVAILABLE');
        if (input.kind === 'accepted-source-zip')
          result = {
            filename: 'rai-accepted-sources.zip',
            mimeType: 'application/zip',
            bytes: sourceProposalZip(changed),
          };
        else {
          const access = await current(actor, s, signal, true);
          if (
            !access.archive ||
            createHash('sha256').update(access.archive).digest('hex') !==
              s.rawHash
          )
            throw new ChatReviewError('REVIEW_EXPORT_UNAVAILABLE');
          const entries = await readProjectArchive(access.archive, signal);
          result = {
            filename: 'rai-corrected-project.zip',
            mimeType: 'application/zip',
            bytes: writeProjectArchive(entries, changed),
          };
        }
      }
      await current(actor, s, signal);
      return result;
    },
  };
}
export type ChatReviewService = ReturnType<typeof createChatReviewService>;
