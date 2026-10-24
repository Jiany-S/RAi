import { expect, it } from 'vitest';
import {
  createBudgetLedger,
  terminalFor,
  type LedgerOptions,
  type RateTable,
} from '../../src/workflows/collaborator-scout/budget.js';
import { SCOUT_CEILINGS } from '../../src/workflows/collaborator-scout/contracts.js';

function clock(start = 1_000_000) {
  let now = start;
  return {
    now: () => now,
    advance: (ms: number) => {
      now += ms;
    },
    at: () => now,
  };
}
function ledger(
  extra: Partial<LedgerOptions> = {},
  deadlineMs = 120_000,
  c = clock(),
) {
  return {
    c,
    ledger: createBudgetLedger({
      now: c.now,
      deadlineAtMs: c.at() + deadlineMs,
      ...extra,
    }),
  };
}
const rates: RateTable = {
  version: 'rates-test-1',
  sha256: 'a'.repeat(64),
  model: {
    modelId: 'example-model',
    inputUsdPerMillionTokens: 3,
    outputUsdPerMillionTokens: 15,
  },
  requestUsdUpperBound: 0.001,
};
const call = { inputTokensUpperBound: 500, maxOutputTokens: 500, paid: false };

it('starts at the agreed server ceilings', () => {
  const { ledger: l } = ledger();
  expect(l.limits).toEqual({
    returnedAuthors: 10,
    inspectedCandidates: 3,
    worksPerCandidate: 5,
    recommendations: 3,
    httpAttempts: 10,
    modelInvocations: 8,
    combinedAttempts: 18,
    tokens: 8000,
    spendMicroUsd: 100_000,
  });
});

it('lets a request tighten a ceiling but never raise it', () => {
  const { ledger: l } = ledger({
    requested: { httpAttempts: 3, tokens: 99_999, recommendations: 9 },
  });
  expect(l.limits.httpAttempts).toBe(3);
  expect(l.limits.tokens).toBe(8000);
  expect(l.limits.recommendations).toBe(3);
});

it('allows exactly ten HTTP attempts and refuses the eleventh as budget_exhausted', () => {
  const { ledger: l } = ledger();
  for (let i = 0; i < 10; i++) expect(l.reserveHttp().ok).toBe(true);
  const refused = l.reserveHttp();
  expect(refused).toEqual({
    ok: false,
    refusal: 'HTTP_ATTEMPTS',
    terminal: 'budget_exhausted',
  });
  expect(l.snapshot().http.attempts).toBe(10);
  expect(l.snapshot().firstRefusal).toBe('HTTP_ATTEMPTS');
});

it('counts pages and retries as attempts', () => {
  const { ledger: l } = ledger();
  l.reserveHttp('request');
  l.reserveHttp('page');
  l.reserveHttp('page');
  l.reserveHttp('retry');
  const s = l.snapshot();
  expect(s.http).toMatchObject({ attempts: 4, pages: 2, retries: 1 });
  // Seven attempts remain; pagination and retries use the same allowance as first requests.
  for (let i = 0; i < 6; i++) l.reserveHttp(i % 2 ? 'retry' : 'page');
  expect(l.reserveHttp('retry').ok).toBe(false);
  expect(l.snapshot().http.attempts).toBe(10);
});

it('counts failed and cancelled attempts as consumed', () => {
  const { ledger: l } = ledger();
  const first = l.reserveHttp();
  if (!first.ok) throw new Error('unexpected');
  l.settleHttp(first.ticket, { outcome: 'failure' });
  const second = l.reserveHttp();
  if (!second.ok) throw new Error('unexpected');
  l.settleHttp(second.ticket, { outcome: 'cancelled' });
  expect(l.snapshot().http).toMatchObject({ attempts: 2, failed: 2 });
  expect(() => l.settleHttp(first.ticket, { outcome: 'success' })).toThrow();
});

it('allows exactly eight model invocations and refuses the ninth', () => {
  const { ledger: l } = ledger();
  for (let i = 0; i < 8; i++) {
    const r = l.reserveModel({
      ...call,
      inputTokensUpperBound: 100,
      maxOutputTokens: 100,
    });
    expect(r.ok).toBe(true);
    if (r.ok)
      l.settleModel(
        r.ticket,
        { outcome: 'success', inputTokens: 50, outputTokens: 20 },
        'synthetic',
      );
  }
  expect(
    l.reserveModel({ ...call, inputTokensUpperBound: 1, maxOutputTokens: 1 }),
  ).toEqual({
    ok: false,
    refusal: 'MODEL_INVOCATIONS',
    terminal: 'budget_exhausted',
  });
});

it('reaches exactly 18 combined attempts with 10 HTTP and 8 model, and refuses the 19th', () => {
  const { ledger: l } = ledger();
  for (let i = 0; i < 10; i++) l.reserveHttp();
  for (let i = 0; i < 8; i++)
    expect(
      l.reserveModel({
        inputTokensUpperBound: 10,
        maxOutputTokens: 10,
        paid: false,
      }).ok,
    ).toBe(true);
  expect(l.snapshot().combinedAttempts).toBe(18);
  expect(l.reserveHttp().ok).toBe(false);
  expect(
    l.reserveModel({
      inputTokensUpperBound: 1,
      maxOutputTokens: 1,
      paid: false,
    }).ok,
  ).toBe(false);
});

it('enforces a tighter combined ceiling across both categories', () => {
  const { ledger: l } = ledger({ requested: { combinedAttempts: 5 } });
  for (let i = 0; i < 3; i++) l.reserveHttp();
  for (let i = 0; i < 2; i++)
    l.reserveModel({
      inputTokensUpperBound: 10,
      maxOutputTokens: 10,
      paid: false,
    });
  expect(l.reserveHttp()).toMatchObject({
    ok: false,
    refusal: 'COMBINED_ATTEMPTS',
  });
  expect(
    l.reserveModel({
      inputTokensUpperBound: 10,
      maxOutputTokens: 10,
      paid: false,
    }),
  ).toMatchObject({
    ok: false,
    refusal: 'COMBINED_ATTEMPTS',
  });
});

it('reserves tokens before dispatch: 8,000 passes and 8,001 is refused', () => {
  const a = ledger().ledger;
  expect(
    a.reserveModel({
      inputTokensUpperBound: 7000,
      maxOutputTokens: 1000,
      paid: false,
    }).ok,
  ).toBe(true);
  const b = ledger().ledger;
  expect(
    b.reserveModel({
      inputTokensUpperBound: 7001,
      maxOutputTokens: 1000,
      paid: false,
    }),
  ).toMatchObject({
    ok: false,
    refusal: 'TOKENS',
    terminal: 'budget_exhausted',
  });
  expect(b.snapshot().model.attempts).toBe(0);
});

it('sums input and output tokens across invocations, including retries', () => {
  const { ledger: l } = ledger();
  const first = l.reserveModel({
    inputTokensUpperBound: 3000,
    maxOutputTokens: 1000,
    paid: false,
  });
  if (!first.ok) throw new Error('unexpected');
  l.settleModel(
    first.ticket,
    { outcome: 'success', inputTokens: 2500, outputTokens: 500 },
    'synthetic',
  );
  expect(l.snapshot().tokens).toMatchObject({
    knownInput: 2500,
    knownOutput: 500,
    knownTotal: 3000,
    pendingReserved: 0,
  });
  // 3,000 used: 5,000 more fits exactly, 5,001 does not.
  const retry = l.reserveModel({
    inputTokensUpperBound: 4000,
    maxOutputTokens: 1000,
    paid: false,
    retry: true,
  });
  expect(retry.ok).toBe(true);
  expect(l.snapshot().model.retries).toBe(1);
  expect(
    l.reserveModel({
      inputTokensUpperBound: 1,
      maxOutputTokens: 1,
      paid: false,
    }),
  ).toMatchObject({ ok: false, refusal: 'TOKENS' });
});

it('keeps the conservative reservation when usage is unknown, so unknown never frees budget', () => {
  const { ledger: l } = ledger();
  const r = l.reserveModel({
    inputTokensUpperBound: 4000,
    maxOutputTokens: 1000,
    paid: false,
  });
  if (!r.ok) throw new Error('unexpected');
  l.settleModel(r.ticket, { outcome: 'failure' });
  const s = l.snapshot();
  expect(s.tokens).toMatchObject({
    knownTotal: 0,
    unknownReserved: 5000,
    pendingReserved: 0,
  });
  expect(s.unknownObservations).toBe(1);
  expect(
    l.reserveModel({
      inputTokensUpperBound: 2500,
      maxOutputTokens: 501,
      paid: false,
    }),
  ).toMatchObject({ ok: false, refusal: 'TOKENS' });
  expect(
    l.reserveModel({
      inputTokensUpperBound: 2500,
      maxOutputTokens: 500,
      paid: false,
    }).ok,
  ).toBe(true);
});

it('refuses a paid call with no applicable rate, as a failed run', () => {
  const { ledger: l } = ledger();
  const r = l.reserveModel({ ...call, paid: true });
  expect(r).toEqual({
    ok: false,
    refusal: 'RATE_UNAVAILABLE',
    terminal: 'failed',
  });
  expect(l.snapshot().model.attempts).toBe(0);
  // An unpaid call (offline or replay) still works and costs nothing.
  expect(l.reserveModel(call).ok).toBe(true);
  expect(l.snapshot().spendMicroUsd).toMatchObject({ pendingReserved: 0 });
});

it('reserves a conservative cost before dispatch: the exact ceiling passes, one micro-USD less is refused', () => {
  // 500 input at 3 and 500 output at 15 micro-USD per token is 9,000 micro-USD.
  expect(
    ledger({ rates, requested: { spendMicroUsd: 9000 } }).ledger.reserveModel({
      ...call,
      paid: true,
    }).ok,
  ).toBe(true);
  expect(
    ledger({ rates, requested: { spendMicroUsd: 8999 } }).ledger.reserveModel({
      ...call,
      paid: true,
    }),
  ).toMatchObject({
    ok: false,
    refusal: 'SPEND',
    terminal: 'budget_exhausted',
  });
});

it('records an estimate from the pinned rates with the manifest version, and a measured charge when billed', () => {
  const { ledger: l } = ledger({ rates });
  const a = l.reserveModel({ ...call, paid: true });
  if (!a.ok) throw new Error('unexpected');
  expect(a.ticket.reservedMicroUsd).toBe(9000);
  l.settleModel(a.ticket, {
    outcome: 'success',
    inputTokens: 100,
    outputTokens: 50,
  });
  const b = l.reserveModel({ ...call, paid: true });
  if (!b.ok) throw new Error('unexpected');
  l.settleModel(b.ticket, {
    outcome: 'success',
    inputTokens: 10,
    outputTokens: 10,
    billedMicroUsd: 77,
  });
  const s = l.snapshot();
  expect(s.spendMicroUsd).toMatchObject({
    estimated: 100 * 3 + 50 * 15,
    measured: 77,
    pendingReserved: 0,
    unknownReserved: 0,
  });
  expect(s.ratesVersion).toBe('rates-test-1');
  expect(s.ratesSha256).toBe('a'.repeat(64));
});

it('holds the reserved cost when spend is unknown', () => {
  const { ledger: l } = ledger({ rates, requested: { spendMicroUsd: 18_000 } });
  const a = l.reserveModel({ ...call, paid: true });
  if (!a.ok) throw new Error('unexpected');
  l.settleModel(a.ticket, { outcome: 'failure' });
  expect(l.snapshot().spendMicroUsd.unknownReserved).toBe(9000);
  expect(l.reserveModel({ ...call, paid: true }).ok).toBe(true); // 9,000 + 9,000 is exactly 18,000
  expect(l.reserveModel({ ...call, paid: true })).toMatchObject({
    ok: false,
    refusal: 'SPEND',
  });
});

it('requires a rate for a metered HTTP provider and reserves its upper bound', () => {
  expect(ledger({ meteredHttp: true }).ledger.reserveHttp()).toMatchObject({
    ok: false,
    refusal: 'RATE_UNAVAILABLE',
    terminal: 'failed',
  });
  // 0.001 USD per request is 1,000 micro-USD: a 1,000 limit passes once, then is exhausted.
  const { ledger: l } = ledger({
    meteredHttp: true,
    rates,
    requested: { spendMicroUsd: 1000 },
  });
  const first = l.reserveHttp();
  if (!first.ok) throw new Error('unexpected');
  expect(l.reserveHttp()).toMatchObject({ ok: false, refusal: 'SPEND' });
  l.settleHttp(first.ticket, { outcome: 'success', billedMicroUsd: 1000 });
  expect(l.snapshot().spendMicroUsd).toMatchObject({
    measured: 1000,
    pendingReserved: 0,
  });
  expect(l.reserveHttp()).toMatchObject({ ok: false, refusal: 'SPEND' });
});

it('keeps a metered request reservation when the charge is unknown', () => {
  const { ledger: l } = ledger({ meteredHttp: true, rates });
  const t = l.reserveHttp();
  if (!t.ok) throw new Error('unexpected');
  l.settleHttp(t.ticket, { outcome: 'failure' });
  expect(l.snapshot().spendMicroUsd.unknownReserved).toBe(1000);
  expect(l.snapshot().unknownObservations).toBe(1);
});

it.each([1001, 2500])(
  'retains an observed HTTP charge of %i and flags any conservative reservation overrun',
  (billedMicroUsd) => {
    const { ledger: l } = ledger({
      meteredHttp: true,
      rates,
      requested: { spendMicroUsd: 2000 },
    });
    const reservation = l.reserveHttp();
    if (!reservation.ok) throw new Error('unexpected');
    l.settleHttp(reservation.ticket, { outcome: 'success', billedMicroUsd });
    expect(l.snapshot()).toMatchObject({
      firstRefusal: 'SPEND',
      http: { attempts: 1, failed: 0 },
      spendMicroUsd: { measured: billedMicroUsd, pendingReserved: 0 },
    });
    expect(terminalFor(l.snapshot().firstRefusal!)).toBe('budget_exhausted');
  },
);

it.each(['page', 'retry'] as const)(
  'refuses an in-method %s after an HTTP reservation overrun even below the total spend ceiling',
  (purpose) => {
    const { ledger: l } = ledger({
      meteredHttp: true,
      rates,
      requested: { spendMicroUsd: 10000 },
    });
    const gate = l.httpGate();
    const first = gate.reserve('request');
    if (!first) throw new Error('unexpected');
    gate.settle(first, { outcome: 'success', billedMicroUsd: 1001 });
    expect(gate.reserve(purpose)).toBeNull();
    expect(l.snapshot()).toMatchObject({
      firstRefusal: 'SPEND',
      http: { attempts: 1, pages: 0, retries: 0 },
      spendMicroUsd: { measured: 1001, pendingReserved: 0 },
    });
  },
);

it('caps discovery: ten authors, three inspected candidates, five works each, three recommendations', () => {
  const { ledger: l } = ledger();
  expect(l.admitAuthors(7)).toBe(7);
  expect(l.admitAuthors(5)).toBe(3);
  expect(l.admitAuthors(1)).toBe(0);
  expect(l.snapshot().discoveredAuthors).toBe(10);
  for (const id of [
    'https://openalex.org/A1',
    'https://openalex.org/A2',
    'https://openalex.org/A3',
  ])
    expect(l.reserveInspection(id).ok).toBe(true);
  expect(l.reserveInspection('https://openalex.org/A2').ok).toBe(true); // already inspected
  expect(l.reserveInspection('https://openalex.org/A4')).toMatchObject({
    ok: false,
    refusal: 'INSPECTED_CANDIDATES',
    terminal: 'budget_exhausted',
  });
  expect(l.reserveWorks('https://openalex.org/A1', 5).ok).toBe(true);
  expect(l.reserveWorks('https://openalex.org/A1', 1)).toMatchObject({
    ok: false,
    refusal: 'WORKS_PER_CANDIDATE',
  });
  expect(l.reserveWorks('https://openalex.org/A2', 3).ok).toBe(true);
  expect(l.reserveWorks('https://openalex.org/A2', 2).ok).toBe(true);
  expect(l.reserveWorks('https://openalex.org/A2', 1).ok).toBe(false);
  expect(l.reserveWorks('https://openalex.org/A3', 0).ok).toBe(false);
  expect(l.recommendationLimit()).toBe(3);
  expect(l.recommendationLimit(5)).toBe(3);
  expect(l.recommendationLimit(2)).toBe(2);
  expect(l.checkRecommendations(3).ok).toBe(true);
  expect(l.checkRecommendations(4)).toMatchObject({
    ok: false,
    refusal: 'RECOMMENDATIONS',
  });
});

it('clips per-call timeouts to the remaining run time and times out at the deadline', () => {
  const c = clock();
  const { ledger: l } = ledger({}, 20_000, c);
  const http = l.reserveHttp();
  const model = l.reserveModel({ ...call });
  if (!http.ok || !model.ok) throw new Error('unexpected');
  expect(http.ticket.timeoutMs).toBe(5000);
  expect(model.ticket.timeoutMs).toBe(15_000);
  c.advance(17_000);
  const late = l.reserveHttp();
  if (!late.ok) throw new Error('unexpected');
  expect(late.ticket.timeoutMs).toBe(3000); // clipped to the 3,000 ms left
  c.advance(2999);
  const last = l.reserveModel({ ...call });
  if (!last.ok) throw new Error('unexpected');
  expect(last.ticket.timeoutMs).toBe(1);
  c.advance(1);
  expect(l.reserveHttp()).toEqual({
    ok: false,
    refusal: 'DEADLINE',
    terminal: 'timed_out',
  });
  expect(l.reserveModel({ ...call })).toMatchObject({
    ok: false,
    refusal: 'DEADLINE',
  });
});

it('hands a provider a gate that reserves before every request and returns null when exhausted', () => {
  const { ledger: l } = ledger({ requested: { httpAttempts: 2 } });
  const gate = l.httpGate();
  expect(gate.remaining()).toBe(2);
  const first = gate.reserve('request');
  expect(first).not.toBeNull();
  expect(gate.remaining()).toBe(1);
  const second = gate.reserve('retry');
  expect(second).not.toBeNull();
  expect(gate.reserve('page')).toBeNull();
  gate.settle(first!, { outcome: 'failure' });
  gate.settle(second!, { outcome: 'success' });
  expect(l.snapshot().http).toMatchObject({
    attempts: 2,
    retries: 1,
    failed: 1,
  });
});

it('maps every refusal to a persisted terminal state', () => {
  expect(terminalFor('HTTP_ATTEMPTS')).toBe('budget_exhausted');
  expect(terminalFor('MODEL_INVOCATIONS')).toBe('budget_exhausted');
  expect(terminalFor('COMBINED_ATTEMPTS')).toBe('budget_exhausted');
  expect(terminalFor('TOKENS')).toBe('budget_exhausted');
  expect(terminalFor('SPEND')).toBe('budget_exhausted');
  expect(terminalFor('DEADLINE')).toBe('timed_out');
  expect(terminalFor('RATE_UNAVAILABLE')).toBe('failed');
});

it('uses integer micro-USD so the 0.10 ceiling is exact', () => {
  expect(SCOUT_CEILINGS.spendMicroUsd).toBe(100_000);
  expect(Number.isInteger(SCOUT_CEILINGS.spendMicroUsd)).toBe(true);
});

it.each(['inputTokensUpperBound', 'maxOutputTokens'] as const)(
  'rejects invalid individual %s before reserving a model attempt',
  (field) => {
    for (const value of [
      -100,
      NaN,
      Infinity,
      -Infinity,
      0.5,
      Number.MAX_SAFE_INTEGER + 1,
    ]) {
      const { ledger: l } = ledger({
        rates,
        requested: { spendMicroUsd: 150 },
      });
      expect(
        l.reserveModel({
          inputTokensUpperBound: 200,
          maxOutputTokens: 200,
          paid: true,
          [field]: value,
        }),
      ).toMatchObject({ ok: false, refusal: 'TOKENS' });
      expect(l.snapshot()).toMatchObject({
        model: { attempts: 0 },
        tokens: { pendingReserved: 0 },
        spendMicroUsd: { pendingReserved: 0 },
      });
    }
  },
);

it('rejects cancelling negative token components even when their sum and discounted spend fit', () => {
  const { ledger: l } = ledger({
    rates: {
      ...rates,
      model: {
        ...rates.model!,
        inputUsdPerMillionTokens: 1,
        outputUsdPerMillionTokens: 1,
      },
    },
    requested: { spendMicroUsd: 150 },
  });
  expect(
    l.reserveModel({
      inputTokensUpperBound: -100,
      maxOutputTokens: 200,
      paid: true,
    }),
  ).toMatchObject({ ok: false, refusal: 'TOKENS' });
  expect(l.snapshot().model.attempts).toBe(0);
});

it.each(['inputUsdPerMillionTokens', 'outputUsdPerMillionTokens'] as const)(
  'rejects invalid model pricing %s before dispatch',
  (field) => {
    for (const value of [-1, NaN, Infinity, -Infinity, Number.MAX_VALUE]) {
      const { ledger: l } = ledger({
        rates: { ...rates, model: { ...rates.model!, [field]: value } },
      });
      expect(l.reserveModel({ ...call, paid: true })).toMatchObject({
        ok: false,
        refusal: 'RATE_UNAVAILABLE',
        terminal: 'failed',
      });
      expect(l.snapshot().model.attempts).toBe(0);
      expect(l.snapshot().tokens.pendingReserved).toBe(0);
    }
  },
);

it('reserves positive fractional pricing conservatively, including fractions below one micro-USD', () => {
  const { ledger: l } = ledger({
    rates: {
      ...rates,
      model: {
        ...rates.model!,
        inputUsdPerMillionTokens: 1e-10,
        outputUsdPerMillionTokens: 0,
      },
    },
  });
  const result = l.reserveModel({
    inputTokensUpperBound: 1,
    maxOutputTokens: 0,
    paid: true,
  });
  expect(result.ok && result.ticket.reservedMicroUsd).toBe(1);
});

it('rejects invalid metered HTTP rates without corrupting attempt or spend counters', () => {
  for (const requestUsdUpperBound of [-1, NaN, Infinity, Number.MAX_VALUE]) {
    const { ledger: l } = ledger({
      rates: { ...rates, requestUsdUpperBound },
      meteredHttp: true,
    });
    expect(l.reserveHttp()).toMatchObject({
      ok: false,
      refusal: 'RATE_UNAVAILABLE',
    });
    expect(l.snapshot()).toMatchObject({
      http: { attempts: 0 },
      spendMicroUsd: { pendingReserved: 0 },
    });
  }
});

it('fails closed on noninteger or nonfinite requested ceilings', () => {
  for (const value of [-1, 0.5, NaN, Infinity]) {
    const { ledger: l } = ledger({
      requested: { tokens: value, spendMicroUsd: value },
    });
    expect(l.limits).toMatchObject({ tokens: 0, spendMicroUsd: 0 });
    expect(l.reserveModel(call).ok).toBe(false);
  }
});

it('keeps pending reservations intact when invalid settlement data would reduce accounted usage', () => {
  for (const value of [-1, NaN, Infinity, 0.5]) {
    const { ledger: l } = ledger({ rates, meteredHttp: true });
    const model = l.reserveModel({ ...call, paid: true });
    const http = l.reserveHttp();
    if (!model.ok || !http.ok) throw new Error('unexpected');
    for (const field of ['inputTokens', 'outputTokens', 'billedMicroUsd']) {
      expect(() =>
        l.settleModel(model.ticket, {
          outcome: 'success',
          inputTokens: 1,
          outputTokens: 1,
          [field]: value,
        }),
      ).toThrow('invalid model settlement');
      expect(l.snapshot().tokens.pendingReserved).toBe(1000);
    }
    expect(() =>
      l.settleHttp(http.ticket, { outcome: 'success', billedMicroUsd: value }),
    ).toThrow('invalid HTTP settlement');
    expect(l.snapshot().spendMicroUsd.pendingReserved).toBe(10000);
    l.settleModel(model.ticket, { outcome: 'failure' });
    l.settleHttp(http.ticket, { outcome: 'failure' });
    expect(l.snapshot().tokens.unknownReserved).toBe(1000);
  }
});
it.each(['inputTokens', 'outputTokens'] as const)(
  'retains a partial %s overrun and the unknown component conservatively',
  (field) => {
    const { ledger: l } = ledger({ rates });
    const reservation = l.reserveModel({
      inputTokensUpperBound: 100,
      maxOutputTokens: 100,
      paid: true,
    });
    if (!reservation.ok) throw new Error('unexpected refusal');
    l.settleModel(reservation.ticket, { outcome: 'success', [field]: 200 });
    expect(l.snapshot()).toMatchObject({
      firstRefusal: 'TOKENS',
      tokens: { knownTotal: 0, pendingReserved: 0, unknownReserved: 300 },
      unknownObservations: 1,
    });
    expect(l.snapshot().spendMicroUsd.unknownReserved).toBeGreaterThan(
      reservation.ticket.reservedMicroUsd,
    );
  },
);
it.each(['inputTokens', 'outputTokens'] as const)(
  'does not release tokens or spend for a partial %s report below its bound',
  (field) => {
    const { ledger: l } = ledger({ rates });
    const reservation = l.reserveModel({
      inputTokensUpperBound: 100,
      maxOutputTokens: 100,
      paid: true,
    });
    if (!reservation.ok) throw new Error('unexpected refusal');
    l.settleModel(reservation.ticket, { outcome: 'success', [field]: 1 });
    expect(l.snapshot()).toMatchObject({
      firstRefusal: null,
      tokens: { knownTotal: 0, pendingReserved: 0, unknownReserved: 200 },
      spendMicroUsd: {
        pendingReserved: 0,
        unknownReserved: reservation.ticket.reservedMicroUsd,
      },
      unknownObservations: 1,
    });
  },
);
