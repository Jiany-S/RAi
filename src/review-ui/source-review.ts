import { z } from 'zod';
import { fingerprint } from '../references/audit/scan.js';
import type { EvidencePreparationDependencies } from '../references/audit/evidence.js';
import { createCitedVerification } from '../references/review/cited-verification.js';
import type { AuthorizedSourceSelection } from '../references/review/cited-verification.js';
import { createSourceCorpus } from '../references/retrieval/source-corpus.js';
import type {
  AuthorizedSourceDocument,
  SourceWindow,
} from '../references/retrieval/source-corpus.js';
import { answerSchema } from '../references/support/index.js';
import {
  parseInput,
  ReviewTransportError,
  sessionInput,
  revisionId,
} from './contracts.js';
import type { ReviewSessions } from './service.js';
import type { ResolvedRecord } from '../connectors/resolver.js';

export const SOURCE_REVIEW_VERSION = 'rai-cited-source-review@1';
export const SOURCE_CATALOG_LIMITATIONS = Object.freeze([
  'retrieval-is-not-support',
  'supplied-text-is-not-literature-completeness',
]);
export const ABSTRACT_ACCESS_LIMITATION = 'inspect-abstract-from-metadata';
const claimSpan = z.strictObject({
  start: z.int().min(0).max(2_097_152),
  end: z.int().positive().max(2_097_152),
  text: z.string().min(1).max(2000),
});
const exactClaim = z.strictObject({ text: z.string().min(1).max(2000) });
const textQuote = z.union([
  answerSchema.shape.sentenceQuotes.element,
  z.strictObject({ text: z.string().min(1).max(800) }),
]);
const sourceAnswer = answerSchema.extend({
  sentenceQuotes: z.array(textQuote).max(3),
  abstractQuotes: z.array(textQuote).max(3),
});
function locateText(source: string, text: string, base = 0) {
  const start = source.indexOf(text);
  if (start < 0 || source.lastIndexOf(text) !== start)
    throw new ReviewTransportError('TEXT_ANCHOR_NOT_UNIQUE');
  return { text, start: base + start, end: base + start + text.length };
}
export const citedContextInput = sessionInput.extend({
  offset: z.int().min(0).max(2000).default(0),
  maxOccurrences: z.int().min(1).max(10).default(5),
  maxBytes: z.int().min(1000).max(48_000).default(24_000),
});
export const sourceAccessInput = sessionInput.extend({
  request: z.discriminatedUnion('operation', [
    z.strictObject({ operation: z.literal('catalog') }),
    z.strictObject({
      operation: z.literal('search'),
      query: z.string().trim().min(1).max(300),
      work: z.string().min(1).max(300).optional(),
      maxResults: z.int().min(1).max(5).optional(),
    }),
    z.strictObject({
      operation: z.literal('read'),
      sourceId: z.string().min(1).max(128),
      start: z.int().min(0).max(120_000),
      maxBytes: z.int().min(128).max(8000).optional(),
    }),
  ]),
});
export const citedInspectInput = sessionInput.extend({
  request: z.discriminatedUnion('operation', [
    z.strictObject({
      operation: z.literal('inspect'),
      occurrenceId: revisionId,
      claim: z.union([claimSpan, exactClaim]),
      selectionId: revisionId.optional(),
    }),
    z.strictObject({
      operation: z.literal('follow-reference'),
      pairId: revisionId,
      evidenceId: revisionId,
      offset: z.int().min(0).max(12_000),
      intent: z.literal('original-contribution'),
      selectionId: revisionId.optional(),
    }),
  ]),
});
export const citedAssessmentInput = sessionInput.extend({
  pairId: revisionId,
  evidenceId: revisionId,
  attribution: z.strictObject({
    host: z.string().trim().min(1).max(120),
    model: z.string().trim().min(1).max(120),
  }),
  grounds: z.enum([
    'supporting-text',
    'conflicting-text',
    'absence-from-inspected-text',
    'insufficient-context',
  ]),
  claimScope: z.enum(['local', 'source-wide', 'literature-wide']),
  materiality: z.enum(['substantive', 'wording-only', 'uncertain']),
  answer: sourceAnswer,
});
export const citedReportInput = sessionInput.extend({
  section: z.enum(['pairs', 'warnings']).default('pairs'),
  offset: z.int().min(0).max(1_000_000).default(0),
  maxPairs: z.int().min(1).max(10).default(5),
  maxBytes: z.int().min(1000).max(48_000).default(24_000),
});
type Snapshot = ReturnType<ReviewSessions['trustedSnapshot']>;
type Queue = ReturnType<typeof createCitedVerification>;
type Pair = Extract<
  Awaited<ReturnType<Queue['inspect']>>,
  { ok: true }
>['value'];
type ScopeDecision = Pick<
  z.infer<typeof citedAssessmentInput>,
  'grounds' | 'claimScope' | 'materiality'
>;
interface Workspace {
  generation: string;
  sourceBinding: string;
  revoked: boolean;
  queue: Queue;
  corpus: ReturnType<typeof createSourceCorpus>;
  windows: Map<string, SourceWindow>;
  records: Map<string, Pair>;
  decisions: Map<string, ScopeDecision>;
}
function warningDescriptor(
  values: readonly string[],
  tool = 'rai_review_cited_report',
) {
  return {
    count: values.length,
    sha256: fingerprint(values),
    tool,
    section: 'warnings',
  };
}
const withinPage = (value: unknown, maxBytes: number) =>
  Buffer.byteLength(
    JSON.stringify({
      schemaVersion: SOURCE_REVIEW_VERSION,
      status: 'ok',
      result: value,
    }),
    'utf8',
  ) <= Math.min(maxBytes, 46_000);

function hostedSourceIdentity(record: ResolvedRecord) {
  const metadataOmissions: string[] = [];
  const bounded = (field: string, value: string | null, bytes: number) => {
    if (value !== null && Buffer.byteLength(value, 'utf8') > bytes) {
      metadataOmissions.push(field);
      return null;
    }
    return value;
  };
  const authors = record.authors
    .slice(0, 5)
    .filter((name) => Buffer.byteLength(name, 'utf8') <= 500);
  if (authors.length !== record.authors.length)
    metadataOmissions.push('authors');
  return {
    title: bounded('title', record.title, 4000),
    url: bounded('sourceUrl', record.sourceUrl, 4000),
    doi: bounded('doi', record.doi, 1200),
    arxivId: record.arxivId,
    year: record.year,
    venue: bounded('venue', record.venue, 1000),
    authors,
    authorCount: record.authors.length,
    source: record.source,
    retrievedAt: record.retrievedAt,
    metadataOmissions,
    metadataSha256: fingerprint(record),
    identityMode: 'supplied-snapshot-observations',
  };
}

/**
 * Opt-in, local host composition. The host supplies the authorized corpus.
 * Model arguments cannot add a source, fetch a URL, authorize access or approve an edit.
 */
export class ReviewSourceSessions {
  readonly #workspaces = new Map<string, Workspace>();
  constructor(
    readonly sessions: ReviewSessions,
    readonly options: {
      resolution: EvidencePreparationDependencies['resolution'];
      sources: (snapshot: Snapshot) => readonly AuthorizedSourceDocument[];
      reportTool?: string;
      includeInspectedText?: boolean;
      provenanceLimitations?: readonly string[];
    },
  ) {}

  #state(input: { sessionId: string; revision: string }) {
    const snapshot = this.sessions.trustedSnapshot({
      sessionId: input.sessionId,
      revision: input.revision,
    });
    const live = new Map(
      this.sessions.list().map((row) => [row.sessionId, row.generation]),
    );
    for (const [id, workspace] of this.#workspaces)
      if (live.get(id) !== workspace.generation) this.#workspaces.delete(id);
    const sources = this.options.sources(snapshot);
    const sourceBinding = fingerprint(sources);
    let state = this.#workspaces.get(snapshot.sessionId);
    if (
      state?.generation === snapshot.generation &&
      (state.revoked || state.sourceBinding !== sourceBinding)
    ) {
      state.revoked = true;
      throw new ReviewTransportError('SOURCE_SCOPE_CHANGED');
    }
    if (!state || state.generation !== snapshot.generation) {
      const corpus = createSourceCorpus(sources);
      state = {
        generation: snapshot.generation,
        sourceBinding,
        revoked: false,
        queue: createCitedVerification(snapshot.draft, {
          reviewId: snapshot.sessionId + ':' + snapshot.generation,
          resolution: this.options.resolution,
          ...(snapshot.selection ? { selection: snapshot.selection } : {}),
        }),
        corpus,
        windows: new Map(),
        records: new Map(),
        decisions: new Map(),
      };
      this.#workspaces.delete(snapshot.sessionId);
      this.#workspaces.set(snapshot.sessionId, state);
    }
    return { snapshot, state };
  }
  #stillCurrent(snapshot: Snapshot, state: Workspace) {
    const current = this.sessions.trustedSnapshot({
      sessionId: snapshot.sessionId,
      revision: snapshot.revision,
    });
    if (snapshot.signal.aborted || current.generation !== snapshot.generation)
      throw new ReviewTransportError('STALE_REVISION');
    if (
      state.revoked ||
      this.#workspaces.get(current.sessionId) !== state ||
      fingerprint(this.options.sources(current)) !== state.sourceBinding
    ) {
      state.revoked = true;
      throw new ReviewTransportError('SOURCE_SCOPE_CHANGED');
    }
  }
  #admit(state: Workspace, windows: readonly SourceWindow[]) {
    const fullText = windows.filter((window) => window.kind === 'source-text');
    const units: AuthorizedSourceSelection[] = fullText.map((window) => ({
      sourceId:
        'window:' +
        fingerprint([
          window.sourceId,
          window.sourceTextSha256,
          window.start,
          window.end,
        ]),
      work: window.work,
      authorization: window.authorization,
      text: window.text,
      start: 0,
      end: window.text.length,
      ...(window.page === undefined ? {} : { page: window.page }),
      section: window.section ?? 'Selected source text',
      ...(window.role === undefined ? {} : { role: window.role }),
      ...(window.references === undefined
        ? {}
        : { references: window.references }),
    }));
    const receipts = state.queue.addSelections(units);
    const admitted = new Map(
      receipts.map((receipt, index) => [fullText[index]!.id, receipt]),
    );
    return windows.map((window) => {
      if (window.kind === 'abstract')
        return {
          ...window,
          selectionId: null,
          selection: null,
          limitations: [
            ...new Set([...window.limitations, ABSTRACT_ACCESS_LIMITATION]),
          ],
        };
      const receipt = admitted.get(window.id)!;
      state.windows.set(receipt.selectionId, structuredClone(window));
      return {
        ...window,
        selectionId: receipt.selectionId,
        selection: receipt,
      };
    });
  }
  /** Trusted handoff of an already admitted full-text window, using the current review. */
  selectedWindow(input: {
    sessionId: string;
    revision: string;
    selectionId: string;
  }) {
    const { snapshot, state } = this.#state(input);
    const window = state.windows.get(input.selectionId);
    this.#stillCurrent(snapshot, state);
    if (!window) throw new ReviewTransportError('INVALID_SOURCE_SELECTION');
    return structuredClone(window);
  }
  context(raw: unknown) {
    const input = parseInput(citedContextInput, raw);
    const { snapshot, state } = this.#state(input);
    const listed = state.queue.list(input.offset);
    const { limitations, ...coverage } = state.queue.coverage();
    const base = {
      schemaVersion: SOURCE_REVIEW_VERSION,
      generation: snapshot.generation,
      revision: snapshot.revision,
      coverage,
      warnings: warningDescriptor(limitations, this.options.reportTool),
    };
    const rows = [];
    for (const occurrence of listed.occurrences.slice(
      0,
      input.maxOccurrences,
    )) {
      const row = {
        ...occurrence,
        context: state.queue.context(occurrence.id),
      };
      const nextOffset =
        rows.length + 1 < listed.occurrences.length ||
        listed.nextOffset !== null
          ? input.offset + rows.length + 1
          : null;
      if (
        !withinPage(
          { ...base, occurrences: [...rows, row], nextOffset },
          input.maxBytes,
        )
      ) {
        if (!rows.length)
          throw new ReviewTransportError('CITED_CONTEXT_TOO_LARGE');
        break;
      }
      rows.push(row);
    }
    this.#stillCurrent(snapshot, state);
    const result = {
      ...base,
      occurrences: rows,
      nextOffset:
        input.offset + rows.length < input.offset + listed.occurrences.length ||
        listed.nextOffset !== null
          ? input.offset + rows.length
          : null,
    };
    if (!withinPage(result, input.maxBytes))
      throw new ReviewTransportError('CITED_CONTEXT_TOO_LARGE');
    return result;
  }
  access(raw: unknown) {
    const input = parseInput(sourceAccessInput, raw);
    const { snapshot, state } = this.#state(input);
    const request = input.request;
    if (request.operation === 'catalog') {
      this.#stillCurrent(snapshot, state);
      return {
        schemaVersion: SOURCE_REVIEW_VERSION,
        generation: snapshot.generation,
        revision: snapshot.revision,
        catalog: state.corpus.metadata(),
        limitations: [...SOURCE_CATALOG_LIMITATIONS],
      };
    }
    if (request.operation === 'search') {
      const result = state.corpus.search({
        query: request.query,
        ...(request.work === undefined ? {} : { work: request.work }),
        ...(request.maxResults === undefined
          ? {}
          : { maxResults: request.maxResults }),
      });
      const hits = this.#admit(state, result.hits);
      this.#stillCurrent(snapshot, state);
      return { ...result, schemaVersion: SOURCE_REVIEW_VERSION, hits };
    }
    const result = state.corpus.read({
      sourceId: request.sourceId,
      start: request.start,
      ...(request.maxBytes === undefined ? {} : { maxBytes: request.maxBytes }),
    });
    const window = result.window
      ? this.#admit(state, [result.window])[0]!
      : null;
    this.#stillCurrent(snapshot, state);
    return { ...result, schemaVersion: SOURCE_REVIEW_VERSION, window };
  }
  async inspect(raw: unknown, caller: AbortSignal) {
    const input = parseInput(citedInspectInput, raw);
    const { snapshot, state } = this.#state(input);
    const signal = AbortSignal.any([
      caller,
      snapshot.signal,
      AbortSignal.timeout(60_000),
    ]);
    let result: Awaited<ReturnType<Queue['inspect']>>;
    if (input.request.operation === 'inspect') {
      const request = input.request;
      const context = state.queue.context(request.occurrenceId);
      const claim =
        'start' in request.claim
          ? request.claim
          : context
            ? locateText(context.text, request.claim.text, context.start)
            : request.claim;
      result = await state.queue.inspect(
        {
          revision: input.revision,
          occurrenceId: request.occurrenceId,
          claim,
          ...(request.selectionId === undefined
            ? {}
            : { selectionId: request.selectionId }),
        },
        signal,
      );
    } else {
      const request = input.request;
      result = await state.queue.followReference(
        {
          revision: input.revision,
          pairId: request.pairId,
          evidenceId: request.evidenceId,
          offset: request.offset,
          intent: request.intent,
          ...(request.selectionId === undefined
            ? {}
            : { selectionId: request.selectionId }),
        },
        signal,
      );
    }
    this.#stillCurrent(snapshot, state);
    if (
      result.ok &&
      result.value.evidence &&
      this.options.provenanceLimitations
    ) {
      result.value.evidence.limitations.push(
        ...this.options.provenanceLimitations,
      );
    }
    if (result.ok)
      state.records.set(result.value.claim.id, structuredClone(result.value));
    return {
      ...result,
      schemaVersion: SOURCE_REVIEW_VERSION,
      limitations: [
        'host-judgment-required',
        'excerpt-silence-is-not-contradiction',
      ],
    };
  }
  record(raw: unknown) {
    const input = parseInput(citedAssessmentInput, raw);
    const { snapshot, state } = this.#state(input);
    const { label } = input.answer;
    const uncertain =
      input.grounds === 'absence-from-inspected-text' ||
      input.grounds === 'insufficient-context';
    const problem = label === 'unsupported' || label === 'partially-supported';
    if (
      (uncertain && label !== 'not-enough-evidence') ||
      (problem && input.materiality !== 'substantive') ||
      (label === 'unsupported' && input.grounds === 'supporting-text') ||
      (label === 'supported' && input.grounds === 'conflicting-text')
    ) {
      return {
        ok: false as const,
        schemaVersion: SOURCE_REVIEW_VERSION,
        reason: 'scope-review-required',
        requestedLabel: label,
        recorded: false,
        limitation:
          'Use not-enough-evidence for absence, uncertain materiality or unavailable context; direct quoted conflicts remain host proposals.',
      };
    }
    const pair = state.records.get(input.pairId);
    if (!pair)
      return {
        ok: false as const,
        reason: 'unknown-pair',
        schemaVersion: SOURCE_REVIEW_VERSION,
      };
    if (!pair.evidence?.inspectedText)
      return {
        ok: false as const,
        reason: 'evidence-not-inspected',
        schemaVersion: SOURCE_REVIEW_VERSION,
      };
    const answer = {
      ...input.answer,
      sentenceQuotes: input.answer.sentenceQuotes.map((quote) =>
        'start' in quote ? quote : locateText(pair.claim.claim, quote.text),
      ),
      abstractQuotes: input.answer.abstractQuotes.map((quote) =>
        'start' in quote
          ? quote
          : locateText(pair.evidence!.inspectedText!, quote.text),
      ),
    };
    const result = state.queue.recordAssessment({
      revision: input.revision,
      pairId: input.pairId,
      evidenceId: input.evidenceId,
      attribution: input.attribution,
      answer,
    });
    this.#stillCurrent(snapshot, state);
    if (result.ok) {
      state.records.set(result.value.claim.id, structuredClone(result.value));
      state.decisions.set(result.value.claim.id, {
        grounds: input.grounds,
        claimScope: input.claimScope,
        materiality: input.materiality,
      });
    }
    return { ...result, schemaVersion: SOURCE_REVIEW_VERSION };
  }
  report(raw: unknown) {
    const input = parseInput(citedReportInput, raw);
    const { snapshot, state } = this.#state(input);
    const { limitations, ...coverage } = state.queue.coverage();
    const base = {
      schemaVersion: SOURCE_REVIEW_VERSION,
      sessionId: input.sessionId,
      revision: snapshot.revision,
      generation: snapshot.generation,
      coverage,
      warnings: warningDescriptor(limitations, this.options.reportTool),
      section: input.section,
      exportKind: 'semantic-proposals-only',
      humanAcceptance: 'not-recorded-by-model-tools',
      limitations: [
        'coverage-is-not-resolution',
        'source-wide-absence-is-not-established-by-search',
        ...(this.options.provenanceLimitations ?? []),
      ],
    };
    if (input.section === 'warnings') {
      const items: { index: number; text: string }[] = [];
      for (
        let index = input.offset;
        index < Math.min(limitations.length, input.offset + input.maxPairs);
        index++
      ) {
        const row = { index, text: limitations[index]! };
        const nextOffset = index + 1 < limitations.length ? index + 1 : null;
        if (
          !withinPage(
            { ...base, items: [...items, row], records: [], nextOffset },
            input.maxBytes,
          )
        ) {
          if (!items.length)
            throw new ReviewTransportError('CITED_REPORT_TOO_LARGE');
          break;
        }
        items.push(row);
      }
      const result = {
        ...base,
        items,
        records: [],
        nextOffset:
          input.offset + items.length < limitations.length
            ? input.offset + items.length
            : null,
      };
      this.#stillCurrent(snapshot, state);
      if (!withinPage(result, input.maxBytes))
        throw new ReviewTransportError('CITED_REPORT_TOO_LARGE');
      return result;
    }
    type FollowedPair = Extract<
      Awaited<ReturnType<Queue['followReference']>>,
      { ok: true }
    >['value'];
    const records = [...state.records.values()];
    const rows = [];
    for (const pair of records.slice(
      input.offset,
      input.offset + input.maxPairs,
    )) {
      const window = pair.provenance
        ? state.windows.get(pair.provenance.selectionId)
        : undefined;
      // Only the domain follow-reference result carries this server-held lineage.
      const followUp =
        'parentEvidenceId' in pair ? (pair as FollowedPair) : null;
      const row = {
        pairId: pair.claim.id,
        bindingId: pair.bindingId,
        occurrenceId: pair.occurrenceId,
        followUp: followUp
          ? {
              parentEvidenceId: followUp.parentEvidenceId,
              parentMarker: { ...followUp.parentMarker },
              parentQuote: { ...followUp.parentQuote },
              hop: followUp.hop,
            }
          : null,
        claim: {
          id: pair.claim.id,
          revision: pair.claim.revision,
          file: pair.claim.file,
          start: pair.claim.start,
          end: pair.claim.end,
          text: pair.claim.claim,
        },
        evidence: pair.evidence
          ? {
              id: pair.evidence.id,
              identity: pair.evidence.identity,
              scope: pair.evidence.scope,
              support: pair.evidence.support,
              inspectedWork: pair.evidence.inspectedWork,
              source: pair.evidence.record
                ? this.options.includeInspectedText
                  ? hostedSourceIdentity(pair.evidence.record)
                  : {
                      title: pair.evidence.record.title,
                      url: pair.evidence.record.sourceUrl,
                    }
                : null,
              locator: pair.evidence.passage?.locator ?? null,
              evidenceQuotes: pair.evidence.evidenceQuotes ?? [],
              qualifications: pair.evidence.qualifications,
              limitations: [
                ...pair.evidence.limitations,
                ...(this.options.provenanceLimitations ?? []),
              ],
              ...(this.options.includeInspectedText
                ? { inspectedText: pair.evidence.inspectedText }
                : {}),
            }
          : null,
        provenance: pair.provenance,
        sourceWindow: window
          ? {
              sourceId: window.sourceId,
              sourceTextSha256: window.sourceTextSha256,
              start: window.start,
              end: window.end,
              scope: 'supplied-text-unit',
            }
          : null,
        scopeDecision: state.decisions.get(pair.claim.id) ?? null,
        limitations: pair.limitations,
      };
      const nextOffset =
        input.offset + rows.length + 1 < records.length
          ? input.offset + rows.length + 1
          : null;
      if (
        !withinPage(
          { ...base, records: [...rows, row], items: [], nextOffset },
          input.maxBytes,
        )
      ) {
        if (!rows.length)
          throw new ReviewTransportError('CITED_REPORT_TOO_LARGE');
        break;
      }
      rows.push(row);
    }
    const result = {
      ...base,
      items: [],
      records: rows,
      nextOffset:
        input.offset + rows.length < records.length
          ? input.offset + rows.length
          : null,
    };
    this.#stillCurrent(snapshot, state);
    if (!withinPage(result, input.maxBytes))
      throw new ReviewTransportError('CITED_REPORT_TOO_LARGE');
    return result;
  }
  /** Durable guidance projection only. It cannot restore queue authority or approvals. */
  snapshot(raw: unknown) {
    const input = parseInput(sessionInput, raw);
    const first = this.report({ ...input, maxPairs: 10, maxBytes: 48000 });
    const records = [...first.records];
    let next = first.nextOffset;
    while (next !== null) {
      const page = this.report({
        ...input,
        offset: next,
        maxPairs: 10,
        maxBytes: 48000,
      });
      records.push(...page.records);
      next = page.nextOffset;
    }
    const warnings: { index: number; text: string }[] = [];
    let offset: number | null = 0;
    while (offset !== null) {
      const page = this.report({
        ...input,
        section: 'warnings',
        offset,
        maxPairs: 10,
        maxBytes: 48000,
      });
      warnings.push(...page.items);
      offset = page.nextOffset;
    }
    return {
      schemaVersion: SOURCE_REVIEW_VERSION,
      revision: input.revision,
      coverage: first.coverage,
      records,
      warnings,
      limitations: first.limitations,
    };
  }
}
