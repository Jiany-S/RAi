# Shared evaluation contract v1

This is the focused shared-interface part of #26, for paper ranking and #27's
Scout runner. It does not establish dataset access, model quality or completion of
either benchmark. The existing `DecisionStrategy`, workflow outputs and domain
error vocabulary are unchanged.

## Calling the runner

`evaluate(strategy, cases, context, equals, options?)` still returns one result
array. Existing four-argument callers remain valid. Each case separates `input`
from `expected`; only `input` and a fresh `DecisionContext` reach `decide`.
Neither the observer nor the strategy receives the case's expected answer from
the harness. Callers must also keep annotations/rationales out of `input` and
model-visible fixtures; the generic harness cannot inspect their meaning.

Each case has a unique bounded `id`, `split` (`development`, `validation`,
`held-out`) and data `provenance` (`synthetic`, `consented`, `public-dataset`).
An upstream final test maps to `held-out`, never development or validation.
The manifest must retain its original split name/membership and source rights;
`public-dataset` describes provenance, not a redistribution license.

`options.repetitions` is frozen before execution, defaults to one, and accepts
1–100. Execution is sequential: each case in supplied order, then its repetitions
in zero-based order. Every scheduled slot returns a result with `repetition`,
`executionOrder`, unique `runId`, split/provenance and strategy ID/version.
Each slot gets a fresh signal linked to the parent signal and a fresh run ID,
retaining the parent's correlation ID. This isolates per-run context; adapters
must reset their own state or key it by the supplied run ID.

No automatic retry occurs. A provider retry belongs inside the strategy's budget
gate and must appear as another attempt. `repetitions` means independent protocol
runs, never retries or best-of selection. #27 freezes three runs per case for
non-deterministic pretrained comparisons and one for deterministic/replay checks;
the generic harness does not infer a strategy's scientific protocol.

## Telemetry adapter

The optional `options.observe(execution)` reads a synchronous telemetry snapshot
after the strategy settles, including after it throws. Its argument contains only
`caseId`, `repetition`, `executionOrder`, `runId`. A strategy may instead expose
the local `EvaluationStrategy.observeEvaluation` hook; options take precedence.
This extension does not modify the production `DecisionStrategy` interface.

```ts
const results = await evaluate(strategy, cases, context, rubric, {
  repetitions: 1,
  metadata: {
    schemaVersion: 1,
    fixtureVersion: 'fixture-v1',
    configurationSha256: frozenConfigurationHash,
  },
  observe: ({ runId }) => snapshots.get(runId)!,
});
```

An `EvaluationObservation` has `schemaVersion: 1`, execution `mode`,
`attemptsComplete`, `attempts`, optional terminal/error codes and optional
`reservedBudget`. Missing snapshots must fail validation or return an explicitly
incomplete observation. Never reuse a previous execution's snapshot. Record
attempts as calls settle, including failures, so the observer can retain their
usage even when `decide` throws. A malformed or throwing observer produces
`telemetryErrorCode: OUTPUT_INVALID`, incomplete accounting and unknown totals.
It also fails a successful execution; an existing typed decision failure keeps
its original code. Invalid raw observations and exception messages are omitted.

Each `EvaluationAttempt` contains:

- `operationId`, `kind: http | model`, public provider and optional model ID;
- `outcome`, duration, zero-based `retryOrdinal`, `networkRequests: 0 | 1`;
- optional sanitized error code and optional input/output token or USD observations.

One HTTP request or model invocation is one logical attempt; a retry increments
the ordinal for the same operation. New operations have distinct IDs and ordinal
zero. Complete streams reject duplicate keys, gaps, provider/model changes within
an operation and retries after success. Incomplete streams may have gaps but
still reject duplicates and reversed ordinals. HTTP attempts do not carry model
token fields. Arrays are bounded to 128 attempts; Scout must still enforce its
smaller 10 HTTP / 8 model / 18 combined ceilings before dispatch.

Each observation is strict: unknown keys, unsafe error strings, invalid versions,
nonfinite/negative measurements, fractional tokens and oversized identifiers or
arrays are rejected. Numeric bounds keep bounded-array sums finite and exact for
integer tokens. Metadata only admits bounded public version/ID fields, SHA-256
hashes and bounded sampling settings. It excludes free-form prompts, labels,
private config, exception text and chain of thought. Adapters must supply public
values in those fields; a hash is a reference, not anonymization.

## Known usage, unknown usage and provenance

Each present measurement is `{ value, provenance }`, where provenance is
`measured`, `estimated` or `synthetic`. Estimates also require `sourceVersion`
and `sourceSha256` for the pinned rate/estimation source. Missing measurements
remain absent. In particular, measured Bedrock tokens do not establish measured
USD: USD derived from pinned prices is estimated. Each attempt has only one cost
observation, preventing simultaneous provider-charge/estimate double counting.
Conservative retained reservations are separate from billed/estimated usage in
`reservedBudget`; they do not become usage or get released by this reporter.

The result's `usage` exposes, per field:

- `knownValue`: a subtotal of recorded measurements;
- `unknownCount`: recorded relevant attempts lacking that measurement;
- `value`: present only if the stream is complete and no relevant measurement is missing;
- `provenance`: measured, estimated, synthetic, mixed, or unknown.

Tokens sum model attempts; cost sums HTTP and model attempts, including retries
and failed calls. A failed call with unknown billed usage keeps its field missing.
Provider/model groups remain distinct in `providerUsage`. The top-level optional
`inputTokens`, `outputTokens`, `costUsd` are compatibility projections of complete
totals. They never project a known subtotal as a complete total.

`accounting` reports observed HTTP/model/retry counts alongside complete counts
and real network requests. Complete counts are `null` for an uninstrumented or
incomplete stream; zero recorded calls does not prove zero actual calls.
`unknownCount` only counts recorded missing measurements: when accounting is
incomplete, the number of unrecorded attempts is also unknown. An invoked failure
with no attempt records is conservatively incomplete even if its observer asserts
completeness. Complete explicitly instrumented local computation may legitimately
report zero attempts and measured zero usage. The synthetic parity baseline
explicitly attests its synthetic zeros and retains its four passing smoke cases.

Execution `mode` is separate from case data provenance and discovery mode:

- `live` can combine measured real model requests with synthetic offline tool evidence;
- `offline` makes no real network requests;
- `offline_replay` uses `offline_replay` model-provider records with synthetic usage;
- `synthetic` explicitly identifies synthetic execution; an absent observer yields `unknown`.

Every offline attempt records zero real network requests while consuming its
logical attempt unit. Synthetic usage on a real network request is rejected.
Replay-provider records cannot carry measured/estimated model usage or real
network requests. A mixed execution retains each provider's provenance; a run's
`live` label alone does not establish live model inference or model quality.

## Outcomes and denominators

Every scheduled slot remains in the result array, including malformed outputs,
provider errors, timeouts, stale projects, budget failures and cancellation before
dispatch. `strategyInvoked: false` distinguishes pre-dispatch cancelled slots;
those slots have unknown provider-attempt counts and never reuse telemetry.
Cancellation after `decide` returns still rejects a fresh success. The harness
propagates the supplied signal; production adapters remain responsible for
enforcing deadlines and preventing calls after cancellation/budget exhaustion.

`terminalState` distinguishes `completed`, `partial`, `abstained`, `escalated`,
`failed`, `cancelled`, `timed_out`, `budget_exhausted`, `stale_project`.
An answer mismatch can be completed with `passed: false`. A rubric can accept a
safe abstention/escalation. Failure terminal states always force `passed: false`
and omit the returned decision. A successful observer cannot overwrite a thrown
failure. `ApplicationError` codes registered in `errorStatus` are preserved;
unknown exceptions become `DECISION_FAILED` without messages or stack traces.
Native abort/timeout errors map to the existing operation codes. The approved
`BUDGET_EXHAUSTED` code is accepted in evaluation observations before its domain
addition; future registered storage codes will be preserved rather than renamed.
For a separately typed provider budget error, its adapter supplies the closed
budget terminal/code through the validated observation. Such an observation may
refine `DECISION_FAILED`; it cannot overwrite a registered `ApplicationError`.
An arbitrary thrown object's `code` is never trusted.

`accuracy` uses **all scheduled results** in its denominator. It rejects mixed
splits, data provenance, strategy ID/version and known execution modes: report
those groups separately. Unknown telemetry stays in its protocol's denominator;
callers must supply one frozen execution protocol, including its failed slots,
and may not combine protocols merely because their telemetry is unknown. Reports must
also show terminal counts, failure codes, unknown usage, per-case outcomes and
variability; do not select only successful runs or pool live evidence with model
replays. Ranking metrics and scientific-fit rubrics are benchmark-owned and must
show their own numerators/denominators alongside all failed/abstained runs.
No missing paid-model measurement is filled using replay evidence.

## Verification

`tests/unit/evaluation-contract.test.ts` exercises unknown usage, explicit
synthetic zeros, partial/complete multi-provider observations, retry validity,
budget/stale/cancel/timeout outcomes, safe exceptions, telemetry failures,
fixed repetitions, split/provenance boundaries and the annotation input boundary.
The existing foundation smoke remains a separate four-case compatibility check.
