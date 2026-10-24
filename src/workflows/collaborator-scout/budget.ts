/**
 * LOCAL Scout budget ledger for issue #24 (SC4). Reconcile the usage snapshot with `ScoutUsageV1`
 * (#22) and the pricing manifest loader (`SCOUT_PRICING_FILE`, #22/#24).
 *
 * Pure and deterministic: time comes from an injected clock, money is integer micro-USD, and every
 * paid or network call must be reserved before dispatch and settled afterwards. A refused reservation
 * is a terminal condition for the run (`budget_exhausted`, `timed_out` or `failed`), never partial
 * success. Unknown billed usage keeps its conservative reservation: unknown never frees budget.
 */
import {
  SCOUT_CEILINGS,
  type FailureState,
  type ScoutCeilings,
} from './contracts.js';
import type { ScoutAttempt } from '../../observability/scout-usage.js';

export type Provenance = 'measured' | 'estimated' | 'unknown' | 'synthetic';
export type HttpPurpose = 'request' | 'page' | 'retry';

/** Operator-supplied rates for one pretrained model and (optionally) a metered HTTP provider. */
export interface RateTable {
  /** Manifest version and hash, preserved with every estimate. */
  readonly version: string;
  readonly sha256: string;
  readonly model?: {
    readonly modelId: string;
    readonly inputTokenBound?: 'utf8-bytes-plus-128@1';
    /** USD per million tokens equals micro-USD per token. */
    readonly inputUsdPerMillionTokens: number;
    readonly outputUsdPerMillionTokens: number;
  };
  readonly requestUsdUpperBound?: number;
}

export const REFUSALS = [
  'HTTP_ATTEMPTS',
  'MODEL_INVOCATIONS',
  'COMBINED_ATTEMPTS',
  'TOKENS',
  'SPEND',
  'DEADLINE',
  'RATE_UNAVAILABLE',
  'RETURNED_AUTHORS',
  'INSPECTED_CANDIDATES',
  'WORKS_PER_CANDIDATE',
  'RECOMMENDATIONS',
] as const;
export type Refusal = (typeof REFUSALS)[number];

/** Which persisted terminal state a refusal produces. */
export function terminalFor(refusal: Refusal): FailureState {
  switch (refusal) {
    case 'DEADLINE':
      return 'timed_out';
    case 'RATE_UNAVAILABLE':
      return 'failed';
    default:
      return 'budget_exhausted';
  }
}

export type Reservation<T> =
  | ({ readonly ok: true } & T)
  | {
      readonly ok: false;
      readonly refusal: Refusal;
      readonly terminal: FailureState;
    };

export interface HttpTicket {
  readonly id: number;
  readonly purpose: HttpPurpose;
  /** Per-call timeout: at most 5 s, clipped to the remaining run time. */
  readonly timeoutMs: number;
}
export interface ModelTicket {
  readonly id: number;
  readonly timeoutMs: number;
  readonly reservedTokens: number;
  readonly reservedMicroUsd: number;
}
export interface HttpSettlement {
  readonly outcome: 'success' | 'failure' | 'cancelled';
  readonly billedMicroUsd?: number;
}
export interface ModelSettlement {
  readonly outcome: 'success' | 'failure' | 'cancelled' | 'invalid_output';
  readonly inputTokens?: number;
  readonly outputTokens?: number;
  readonly billedMicroUsd?: number;
}

export interface LedgerOptions {
  readonly httpProvider?: 'openalex' | 'offline_fixture';
  readonly modelProvider?: 'pretrained' | 'offline_replay';
  /** Tighter requested ceilings. A request can lower a ceiling, never raise it. */
  readonly requested?: Partial<
    Pick<
      ScoutCeilings,
      | 'returnedAuthors'
      | 'inspectedCandidates'
      | 'worksPerCandidate'
      | 'recommendations'
      | 'httpAttempts'
      | 'modelInvocations'
      | 'combinedAttempts'
      | 'tokens'
      | 'spendMicroUsd'
    >
  >;
  /** Injected clock in epoch milliseconds, and the absolute run deadline on that clock. */
  readonly now: () => number;
  readonly deadlineAtMs: number;
  readonly rates?: RateTable;
  /** True when the HTTP provider charges per request (a rate is then required). */
  readonly meteredHttp?: boolean;
}

export interface UsageSnapshot {
  readonly http: {
    attempts: number;
    networkRequests: number;
    retries: number;
    pages: number;
    failed: number;
  };
  readonly model: { attempts: number; retries: number; failed: number };
  readonly combinedAttempts: number;
  readonly tokens: {
    knownInput: number;
    knownOutput: number;
    knownTotal: number;
    /** Reserved for calls still in flight. */
    pendingReserved: number;
    /** Conservative reservations kept for calls whose usage was never observed. */
    unknownReserved: number;
  };
  readonly spendMicroUsd: {
    measured: number;
    estimated: number;
    pendingReserved: number;
    unknownReserved: number;
  };
  readonly unknownObservations: number;
  readonly discoveredAuthors: number;
  readonly inspectedCandidates: number;
  readonly ratesVersion: string | null;
  readonly ratesSha256: string | null;
  readonly firstRefusal: Refusal | null;
}

const nonnegativeInteger = (value: number): boolean =>
  Number.isSafeInteger(value) && value >= 0;
const validRate = (value: number): boolean =>
  Number.isFinite(value) && value >= 0;
const microUsd = (usd: number): number => Math.ceil(usd * 1_000_000);
const cost = (
  inputTokens: number,
  outputTokens: number,
  model: NonNullable<RateTable['model']>,
): number =>
  Math.ceil(
    inputTokens * model.inputUsdPerMillionTokens +
      outputTokens * model.outputUsdPerMillionTokens,
  );
const lower = (server: number, requested: number | undefined): number =>
  requested === undefined
    ? server
    : nonnegativeInteger(requested)
      ? Math.min(server, requested)
      : 0;

export function createBudgetLedger(options: LedgerOptions) {
  const c = SCOUT_CEILINGS;
  const r = options.requested ?? {};
  const limits = {
    returnedAuthors: lower(c.returnedAuthors, r.returnedAuthors),
    inspectedCandidates: lower(c.inspectedCandidates, r.inspectedCandidates),
    worksPerCandidate: lower(c.worksPerCandidate, r.worksPerCandidate),
    recommendations: lower(c.recommendations, r.recommendations),
    httpAttempts: lower(c.httpAttempts, r.httpAttempts),
    modelInvocations: lower(c.modelInvocations, r.modelInvocations),
    combinedAttempts: lower(c.combinedAttempts, r.combinedAttempts),
    tokens: lower(c.tokens, r.tokens),
    spendMicroUsd: lower(c.spendMicroUsd, r.spendMicroUsd),
  };
  let nextId = 0;
  const observations = new Map<number, ScoutAttempt & { started: number }>();
  let httpOperation = 0,
    httpRetry = 0,
    modelOperation = 0,
    modelRetry = 0;
  let finalized = false;
  const finalizedTickets = new Set<number>();
  let firstRefusal: Refusal | null = null;
  const http = {
    attempts: 0,
    networkRequests: 0,
    retries: 0,
    pages: 0,
    failed: 0,
  };
  const model = { attempts: 0, retries: 0, failed: 0 };
  const tokens = { knownInput: 0, knownOutput: 0, pending: 0, unknown: 0 };
  const spend = { measured: 0, estimated: 0, pending: 0, unknown: 0 };
  let unknownObservations = 0;
  let discovered = 0;
  const inspected = new Set<string>();
  const worksFor = new Map<string, number>();
  const openHttp = new Map<number, number>();
  const openModel = new Map<
    number,
    { tokens: number; microUsd: number; input: number; output: number }
  >();

  const refuse = (
    refusal: Refusal,
  ): { ok: false; refusal: Refusal; terminal: FailureState } => {
    firstRefusal ??= refusal;
    return { ok: false, refusal, terminal: terminalFor(refusal) };
  };
  const remainingMs = () => options.deadlineAtMs - options.now();
  const combined = () => http.attempts + model.attempts;
  const tokensUsed = () =>
    tokens.knownInput + tokens.knownOutput + tokens.pending + tokens.unknown;
  const spendUsed = () =>
    spend.measured + spend.estimated + spend.pending + spend.unknown;

  const ledger = {
    observations(): ScoutAttempt[] {
      return [...observations.values()].map(
        ({ started: _started, ...record }) => {
          void _started;
          return structuredClone(record);
        },
      );
    },
    limits,
    remainingMs,
    deadlineAtMs: options.deadlineAtMs,
    ratesModelId: options.rates?.model?.modelId,
    ratesInputTokenBound: options.rates?.model?.inputTokenBound,
    recordNetworkRequests(count: number): void {
      if (!nonnegativeInteger(count)) throw new Error('invalid network count');
      http.networkRequests += count;
    },
    /** Outbound HTTP: reserve before the request, including every page and retry. */
    reserveHttp(
      purpose: HttpPurpose = 'request',
    ): Reservation<{ ticket: HttpTicket }> {
      if (finalized || remainingMs() <= 0) return refuse('DEADLINE');
      if (http.attempts >= limits.httpAttempts) return refuse('HTTP_ATTEMPTS');
      if (combined() >= limits.combinedAttempts)
        return refuse('COMBINED_ATTEMPTS');
      let reserved = 0;
      if (options.meteredHttp) {
        const rate = options.rates?.requestUsdUpperBound;
        if (rate === undefined || !validRate(rate))
          return refuse('RATE_UNAVAILABLE');
        reserved = microUsd(rate);
        if (!nonnegativeInteger(reserved)) return refuse('RATE_UNAVAILABLE');
        if (spendUsed() + reserved > limits.spendMicroUsd)
          return refuse('SPEND');
      }
      const id = ++nextId;
      http.attempts += 1;
      if (purpose === 'retry') httpRetry++;
      else {
        httpOperation++;
        httpRetry = 0;
      }
      observations.set(id, {
        id,
        operationId: `http-${httpOperation}`,
        kind: 'http',
        provider: options.httpProvider ?? 'unknown',
        retryOrdinal: httpRetry,
        networkRequests: options.httpProvider === 'openalex' ? 1 : 0,
        outcome: 'pending',
        durationMs: 0,
        started: options.now(),
        tokenProvenance: 'unknown',
        costProvenance:
          options.httpProvider === 'offline_fixture' ? 'synthetic' : 'unknown',
        ...(options.httpProvider === 'offline_fixture' ? { costUsd: 0 } : {}),
      });
      if (purpose === 'retry') http.retries += 1;
      if (purpose === 'page') http.pages += 1;
      spend.pending += reserved;
      openHttp.set(id, reserved);
      return {
        ok: true,
        ticket: {
          id,
          purpose,
          timeoutMs: Math.min(c.httpCallTimeoutMs, remainingMs()),
        },
      };
    },
    settleHttp(ticket: HttpTicket, settlement: HttpSettlement): void {
      if (finalizedTickets.has(ticket.id)) return;
      const reserved = openHttp.get(ticket.id);
      if (reserved === undefined)
        throw new Error('unknown or already settled HTTP ticket');
      if (
        settlement.billedMicroUsd !== undefined &&
        !nonnegativeInteger(settlement.billedMicroUsd)
      )
        throw new Error('invalid HTTP settlement');
      openHttp.delete(ticket.id);
      const observation = observations.get(ticket.id)!;
      observation.outcome = settlement.outcome;
      observation.durationMs = Math.max(0, options.now() - observation.started);
      if (settlement.billedMicroUsd !== undefined) {
        observation.costUsd = settlement.billedMicroUsd / 1_000_000;
        observation.costProvenance =
          options.httpProvider === 'offline_fixture' ? 'synthetic' : 'measured';
      }
      spend.pending -= reserved;
      if (settlement.outcome !== 'success') http.failed += 1;
      if (!options.meteredHttp) return;
      if (settlement.billedMicroUsd !== undefined)
        spend.measured += settlement.billedMicroUsd;
      else {
        // Billing unknown: keep the conservative reservation so unknown cannot free the budget.
        spend.unknown += reserved;
        unknownObservations += 1;
      }
      if (
        spendUsed() > limits.spendMicroUsd ||
        (settlement.billedMicroUsd !== undefined &&
          settlement.billedMicroUsd > reserved)
      )
        refuse('SPEND');
    },
    /** The gate handed to a provider so it reserves an attempt before every outbound request. */
    httpGate() {
      return {
        reserve: (purpose: HttpPurpose = 'request') => {
          if (firstRefusal) return null;
          const reservation = ledger.reserveHttp(purpose);
          return reservation.ok ? reservation.ticket : null;
        },
        settle: (ticket: HttpTicket, settlement: HttpSettlement) =>
          ledger.settleHttp(ticket, settlement),
        remaining: () => limits.httpAttempts - http.attempts,
      };
    },
    /**
     * Model invocation: reserve the clipped input plus maximum output tokens, and a cost upper bound
     * when the call is paid. A paid call without an applicable rate is refused.
     */
    reserveModel(input: {
      inputTokensUpperBound: number;
      maxOutputTokens: number;
      paid: boolean;
      retry?: boolean;
    }): Reservation<{ ticket: ModelTicket }> {
      if (finalized || remainingMs() <= 0) return refuse('DEADLINE');
      if (model.attempts >= limits.modelInvocations)
        return refuse('MODEL_INVOCATIONS');
      if (combined() >= limits.combinedAttempts)
        return refuse('COMBINED_ATTEMPTS');
      if (
        !nonnegativeInteger(input.inputTokensUpperBound) ||
        !nonnegativeInteger(input.maxOutputTokens)
      )
        return refuse('TOKENS');
      const reservedTokens =
        input.inputTokensUpperBound + input.maxOutputTokens;
      if (!nonnegativeInteger(reservedTokens) || reservedTokens === 0)
        return refuse('TOKENS');
      if (tokensUsed() + reservedTokens > limits.tokens)
        return refuse('TOKENS');
      let reservedMicroUsd = 0;
      if (input.paid) {
        const rate = options.rates?.model;
        if (
          !rate ||
          !rate.modelId.trim() ||
          !validRate(rate.inputUsdPerMillionTokens) ||
          !validRate(rate.outputUsdPerMillionTokens)
        )
          return refuse('RATE_UNAVAILABLE');
        reservedMicroUsd = cost(
          input.inputTokensUpperBound,
          input.maxOutputTokens,
          rate,
        );
        if (!nonnegativeInteger(reservedMicroUsd))
          return refuse('RATE_UNAVAILABLE');
        if (spendUsed() + reservedMicroUsd > limits.spendMicroUsd)
          return refuse('SPEND');
      }
      const id = ++nextId;
      model.attempts += 1;
      if (input.retry) modelRetry++;
      else {
        modelOperation++;
        modelRetry = 0;
      }
      const provider =
        options.modelProvider ?? (input.paid ? 'pretrained' : 'offline_replay');
      observations.set(id, {
        id,
        operationId: `model-${modelOperation}`,
        kind: 'model',
        provider,
        ...(options.rates?.model?.modelId
          ? { modelId: options.rates.model.modelId }
          : {}),
        retryOrdinal: modelRetry,
        // A failed SDK invocation may stop before network dispatch (for example credential lookup).
        networkRequests: provider === 'pretrained' ? null : 0,
        outcome: 'pending',
        durationMs: 0,
        started: options.now(),
        tokenProvenance: 'unknown',
        costProvenance: provider === 'offline_replay' ? 'synthetic' : 'unknown',
        ...(provider === 'offline_replay' ? { costUsd: 0 } : {}),
      });
      if (input.retry) model.retries += 1;
      tokens.pending += reservedTokens;
      spend.pending += reservedMicroUsd;
      openModel.set(id, {
        tokens: reservedTokens,
        microUsd: reservedMicroUsd,
        input: input.inputTokensUpperBound,
        output: input.maxOutputTokens,
      });
      return {
        ok: true,
        ticket: {
          id,
          timeoutMs: Math.min(c.modelCallTimeoutMs, remainingMs()),
          reservedTokens,
          reservedMicroUsd,
        },
      };
    },
    settleModel(
      ticket: ModelTicket,
      settlement: ModelSettlement,
      provenance: Provenance = 'measured',
    ): void {
      if (finalizedTickets.has(ticket.id)) return;
      const open = openModel.get(ticket.id);
      if (!open) throw new Error('unknown or already settled model ticket');
      if (
        (settlement.inputTokens !== undefined &&
          !nonnegativeInteger(settlement.inputTokens)) ||
        (settlement.outputTokens !== undefined &&
          !nonnegativeInteger(settlement.outputTokens)) ||
        (settlement.billedMicroUsd !== undefined &&
          !nonnegativeInteger(settlement.billedMicroUsd))
      )
        throw new Error('invalid model settlement');
      openModel.delete(ticket.id);
      const observation = observations.get(ticket.id)!;
      observation.outcome = settlement.outcome;
      if (
        observation.provider === 'pretrained' &&
        (settlement.outcome === 'success' ||
          settlement.inputTokens !== undefined ||
          settlement.outputTokens !== undefined)
      )
        observation.networkRequests = 1;
      observation.durationMs = Math.max(0, options.now() - observation.started);
      observation.tokenProvenance = provenance;
      if (settlement.inputTokens !== undefined)
        observation.inputTokens = settlement.inputTokens;
      if (settlement.outputTokens !== undefined)
        observation.outputTokens = settlement.outputTokens;
      if (settlement.billedMicroUsd !== undefined) {
        observation.costUsd = settlement.billedMicroUsd / 1_000_000;
        observation.costProvenance =
          provenance === 'synthetic' ? 'synthetic' : 'measured';
      } else if (
        settlement.inputTokens !== undefined &&
        settlement.outputTokens !== undefined &&
        options.rates?.model &&
        provenance !== 'synthetic'
      ) {
        observation.costUsd =
          cost(
            settlement.inputTokens,
            settlement.outputTokens,
            options.rates.model,
          ) / 1_000_000;
        observation.costProvenance = 'estimated';
      }
      tokens.pending -= open.tokens;
      spend.pending -= open.microUsd;
      if (settlement.outcome !== 'success') model.failed += 1;
      const known =
        settlement.inputTokens !== undefined &&
        settlement.outputTokens !== undefined;
      const conservativeInput = Math.max(
        open.input,
        settlement.inputTokens ?? 0,
      );
      const conservativeOutput = Math.max(
        open.output,
        settlement.outputTokens ?? 0,
      );
      if (known) {
        tokens.knownInput += settlement.inputTokens!;
        tokens.knownOutput += settlement.outputTokens!;
      } else {
        // A partial report cannot release a reservation, but an observed overrun must increase it.
        tokens.unknown += conservativeInput + conservativeOutput;
        unknownObservations += 1;
      }
      if (
        (settlement.inputTokens !== undefined &&
          settlement.inputTokens > open.input) ||
        (settlement.outputTokens !== undefined &&
          settlement.outputTokens > open.output) ||
        tokensUsed() > limits.tokens
      )
        refuse('TOKENS');
      if (open.microUsd === 0 && settlement.billedMicroUsd === undefined)
        return; // unpaid or replay call
      if (settlement.billedMicroUsd !== undefined)
        spend.measured += settlement.billedMicroUsd;
      else if (known && options.rates?.model && provenance !== 'synthetic')
        spend.estimated += cost(
          settlement.inputTokens!,
          settlement.outputTokens!,
          options.rates.model,
        );
      else
        spend.unknown +=
          options.rates?.model && provenance !== 'synthetic'
            ? Math.max(
                open.microUsd,
                cost(
                  conservativeInput,
                  conservativeOutput,
                  options.rates.model,
                ),
              )
            : open.microUsd;
      if (
        spendUsed() > limits.spendMicroUsd ||
        (settlement.billedMicroUsd !== undefined &&
          settlement.billedMicroUsd > open.microUsd)
      )
        refuse('SPEND');
    },
    /** Settle abandoned calls synchronously before publishing terminal usage. Late adapters are inert. */
    finalizePending(outcome: 'cancelled' | 'failure' = 'failure'): void {
      if (finalized) return;
      finalized = true;
      for (const id of [...openHttp.keys()]) {
        ledger.settleHttp(
          { id, purpose: 'request', timeoutMs: 0 },
          { outcome },
        );
        finalizedTickets.add(id);
      }
      for (const [id, open] of [...openModel]) {
        ledger.settleModel(
          {
            id,
            timeoutMs: 0,
            reservedTokens: open.tokens,
            reservedMicroUsd: open.microUsd,
          },
          { outcome },
        );
        finalizedTickets.add(id);
      }
    },
    /** Discovery caps. */
    admitAuthors(count: number): number {
      const admitted = Math.max(
        0,
        Math.min(count, limits.returnedAuthors - discovered),
      );
      discovered += admitted;
      return admitted;
    },
    reserveInspection(authorId: string): Reservation<object> {
      if (inspected.has(authorId)) return { ok: true };
      if (inspected.size >= limits.inspectedCandidates)
        return refuse('INSPECTED_CANDIDATES');
      inspected.add(authorId);
      return { ok: true };
    },
    reserveWorks(authorId: string, count: number): Reservation<object> {
      const next = (worksFor.get(authorId) ?? 0) + count;
      if (count < 1 || next > limits.worksPerCandidate)
        return refuse('WORKS_PER_CANDIDATE');
      worksFor.set(authorId, next);
      return { ok: true };
    },
    recommendationLimit(requested?: number): number {
      return Math.max(
        0,
        Math.min(requested ?? limits.recommendations, limits.recommendations),
      );
    },
    checkRecommendations(count: number): Reservation<object> {
      return count > limits.recommendations
        ? refuse('RECOMMENDATIONS')
        : { ok: true };
    },
    snapshot(): UsageSnapshot {
      return {
        http: { ...http },
        model: { ...model },
        combinedAttempts: combined(),
        tokens: {
          knownInput: tokens.knownInput,
          knownOutput: tokens.knownOutput,
          knownTotal: tokens.knownInput + tokens.knownOutput,
          pendingReserved: tokens.pending,
          unknownReserved: tokens.unknown,
        },
        spendMicroUsd: {
          measured: spend.measured,
          estimated: spend.estimated,
          pendingReserved: spend.pending,
          unknownReserved: spend.unknown,
        },
        unknownObservations,
        discoveredAuthors: discovered,
        inspectedCandidates: inspected.size,
        ratesVersion: options.rates?.version ?? null,
        ratesSha256: options.rates?.sha256 ?? null,
        firstRefusal,
      };
    },
  };
  return ledger;
}
export type BudgetLedger = ReturnType<typeof createBudgetLedger>;
