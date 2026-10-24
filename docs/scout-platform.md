# Scout persistence and REST/MCP integration

Issues #22/#25 install the reviewed Scout core in the existing modular monolith.
Migration `0004_scout_records` adds owned runs, steps, candidates, recommendations,
prepared responses, explicit presentations, feedback and independently verified outcomes.
Its SQL, snapshot and journal belong together; migrations 0000–0003 are unchanged.
Every relationship uses composite owner/project/run keys and every repository operation
derives the owner from authenticated context. No new service or sending surface is added.

## Use and reproduction

From Node 24 / pnpm 10.32.1 with Docker:

```sh
pnpm install --frozen-lockfile
pnpm build
pnpm demo:rehearsal
```

The disposable rehearsal starts actual compiled REST TCP and MCP stdio processes and
migrates a temporary PostgreSQL 17 database. It demonstrates a synthetic owned profile,
adaptive investigation, deterministic comparison, evidence-backed ranking, committed
records, explicitly simulated human display, idempotent feedback, reread after MCP pool
reconnect and historical stale reads after a profile edit. It preserves the Sprint 1
Radar/EML/draft/review/no-send checks. It never opens `.env`, uses an existing database,
calls a paid model or infers a real human approval. Fixture and source hashes are reported.

For a local development server, apply migrations normally and set
`SCOUT_REPLAY_FILE=evals/fixtures/scout-demo-replay.jsonl` and
`SCOUT_REPLAY_CASE=scout-demo`. Use `scout-demo-profile.json`, limit 1 and unchanged default
budgets for this exact replay. Every observation must match its frozen hash; other
projects/budgets fail loudly rather than receive a canned response or a live fallback.
The operator-only `pnpm exec tsx scripts/freeze-scout-demo.ts` authors this one synthetic
development replay; CI consumes the committed file without regenerating it. It does not
load RAi-Lab holdouts or ScholarCatalyst annotations.

## Operations

All operations require an authenticated owner. IDs in REST paths are authoritative;
duplicate body IDs and extra owner/query fields are rejected.

| REST                                                           | MCP                      | Purpose                                    |
| -------------------------------------------------------------- | ------------------------ | ------------------------------------------ |
| `POST /v1/projects/:projectId/scout`                           | `rai_collaborator_scout` | Execute and commit Scout                   |
| `GET /v1/projects/:projectId/scout/runs/:runId`                | `rai_scout_get`          | Owned record read/export                   |
| `POST /v1/projects/:projectId/scout/runs/:runId/presentations` | `rai_scout_present`      | Explicit display acknowledgement           |
| `POST /v1/projects/:projectId/scout/runs/:runId/feedback`      | `rai_scout_feedback`     | Rating/correction/rejection/preference     |
| `DELETE /v1/projects/:projectId/scout/runs/:runId`             | `rai_scout_delete`       | Delete the owned run and dependent records |

Execution accepts `expectedProjectVersion`, `mode: offline | live`,
`strategy: deterministic | pretrained`, `limit: 1..3` and optional tighter `budgets`
(`httpAttempts`, `modelInvocations`, `combinedAttempts`, `tokens`, `spendMicroUsd`).
The MCP input also includes `projectId`. The actor, run ID, frozen dates and absolute
deadline come from the server. Discovery mode and model execution mode are independent:
a real pretrained model over fixture tools is still live inference. `offline_replay`
never claims inference and cannot be combined with live researcher tools.

`SCOUT_TIMEOUT_MS` defaults to 60,000 and is capped at 120,000. Other operations retain
their existing default/cap. Per-call timeouts are clipped to the original absolute
deadline; no layer restarts the clock. Clients allow the effective Scout timeout plus
at least five seconds. The rehearsal uses 65-second client deadlines for the default.
The timeout is a ceiling, not a completion SLO.

Output binds run/project/generating version and exposes terminal state, stopping/error
code, candidate ranking, source evidence references/hashes, recommendation hashes,
multi-provider usage and `durable: true` only after commit. Failures return their safe
typed error (`BUDGET_EXHAUSTED` 429, `STORAGE_UNAVAILABLE` 503, cancellation 408,
timeout 504, stale 409); use the REST `x-run-id` or known MCP run ID to inspect records.
There is no fake successful partial response after budget/storage failure.

## Lifecycle and transaction boundaries

The initial `running` row is awaited before dispatch. The synchronous core recorder
feeds a bounded serialized writer (at most 32 steps); its projection omits raw model
rationale, prompts, tool payloads, private profile/email bodies and exception text.
Step times, closed action/outcome, parent sequence, evidence IDs and attempt counts remain.
Selection propensity and policy are null: confidence is never repurposed as propensity.
Terminal publication waits for queued writes and one transaction that locks project
then run, atomically checks the generating version, and commits candidates,
recommendations, response preparation and terminal state. A terminal row cannot be
overwritten by a different result. A pre-commit edit produces `stale_project` with no
recommendations. Completed historical output retains its original version; reads
derive `stale` after subsequent edits and reject exposure/feedback attribution to a
new version. Rerun Scout to generate a new version's recommendations.

Cancellation/deadline can race a commit. Cleanup uses the same actor and a separate
storage signal bounded by the original deadline plus three seconds. It can record the
terminal failure after the adapter returns an error, or leave an already committed
historical result intact. A running row still present five seconds after its deadline
is reconciled to `timed_out` on owned read, with absent output/usage rather than
invented measurements. Inspect the run before retrying; never overwrite a terminal run.
Database query/statement deadlines also remain bounded. Pino `MetricsRecorder` and
`runOperation` stay sanitized and best effort; they do not stand in for awaited storage.

## Usage and paid configuration

`ScoutUsageV1` records every reserved HTTP/model attempt, including retries/failures,
with operation/retry IDs, provider/model, duration and observed usage. Offline attempts
consume logical budgets with zero real network calls. A failed SDK call may not expose
whether it reached the network; that network count is null, not a guessed one or zero.
Missing tokens/cost remain unknown, and failed calls retain conservative reservations.
Provider/model groups and known subtotals stay separate. Totals are absent when any
component is unknown. Bedrock token observations are measured; derived USD is estimated.

The installed platform reads an operator JSON file (maximum 64 KiB) selected only through
`SCOUT_PRICING_FILE`, with this strict v1 structure:

```text
schemaVersion: 1
version: operator version ID
recordedAt: ISO UTC timestamp
currency: USD
rates: [
  { provider: pretrained, modelId: exact configured ID,
    sourceUrl, effectiveAt, verifiedAt,
    inputTokenBound: utf8-bytes-plus-128@1,
    inputUsdPerMillionTokens, outputUsdPerMillionTokens },
  { provider: openalex, sourceUrl, effectiveAt, verifiedAt, requestUsdUpperBound }
]
```

No actual rates are supplied or inferred. The operator verifies applicability and
the text-only token/framing bound. Rates are finite/nonnegative, unique by provider/model
and nonfuture; the selected model must have an applicable rate. Manifest version/hash
are retained for estimates. Missing rates disable paid dispatch. Set
`BEDROCK_SCOUT_MODEL_ID` and `AWS_REGION` separately from drafting and use the standard
AWS credential chain. `OPENALEX_API_KEY` enables an account and requires the central
metered-HTTP rate. No paid inference or provider account is used by CI. Real-model
quality and cost remain unmeasured until an explicitly configured operator run.

## Presentation, feedback and governance

A prepared REST/MCP response is an adapter event, never evidence of human display.
Presentations require a unique `eventId`, generating `expectedProjectVersion`, exact
ordered `recommendationIds`, their `contentHash`, `acknowledged: true`, and provenance
`human_acknowledged` or `synthetic_fixture`. The hash is SHA-256 of recursively key-sorted
JSON for that ordered subset (UTF-8, LF-normalized strings); use
`recommendationSetHash`. Acknowledgement is an explicit authenticated assertion, not
independent proof that the caller is human. The rehearsal uses `synthetic_fixture`.
No model/user-supplied actor ID is accepted, and no exposure is generated automatically.

Feedback requires an idempotent `eventId`, `exposureId`, displayed `recommendationId`,
generating version, `rubricVersion` and provenance. Choose one payload: rating 0–4,
correction text up to 500 characters, closed rejection reason, or pairwise preference
with a different displayed `otherRecommendationId`. Foreign run/exposure/recommendation
associations fail in both the repository and composite SQL constraints. Reusing an
event ID with different data returns conflict. Ratings, corrections, clicks, acceptance
and missing feedback never create ground truth. Verified outcomes use a separate
trusted verifier repository path with task version, explicit evidence, verifier identity
and verification status. There is deliberately no model-facing outcome-verification tool.

Use synthetic records until the existing data-governance consent/provider/retention
requirements are resolved. Reads/export require owner scope. The development retention
window is 90 days: expired runs are hidden, and `purgeExpired(context)` deletes up to 100
expired runs for that actor per call. Explicit run deletion cascades through its steps,
rankings, events and outcomes. Backup/provider-copy deletion requires a separate approved
deployment policy; this local cleanup does not claim to erase external copies.

Tests: `tests/integration/scout-platform.test.ts`, `tests/unit/scout-platform.test.ts`,
the core Scout security/failure tests, and the compiled disposable rehearsal.
