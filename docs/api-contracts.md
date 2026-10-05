# API and interface contracts

Exactly two read-only GET routes expose public JSON; unknown routes return a sanitized 404 with NOT_FOUND.

| Endpoint | Success                             | Dependency failure                                 |
| -------- | ----------------------------------- | -------------------------------------------------- |
| /health  | 200 {"status":"ok","service":"rai"} | Independent of DB/providers                        |
| /ready   | 200 {"status":"ready"}              | 503 {"status":"not_ready","code":"DB_UNAVAILABLE"} |

x-correlation-id is returned; valid [A-Za-z0-9._-]{1,64} input is reused, otherwise a UUID is generated.
Internal request IDs are always fresh. IDs must contain no secrets. Readiness is a bounded SELECT 1,
not schema/worker/provider readiness. Unexpected handler errors expose REQUEST_ERROR only.

getHealth(): HealthStatus is pure and independent. MCP rai_health has no input fields and returns
the same structured payload plus JSON text. Official SDK annotations are read-only/idempotent/
non-destructive/closed-world; local stdio only.

## Contracts

- ReadinessProbe.check(): Promise<void>.
- DecisionStrategy<TInput,TOutput>: id/version/decide; context has run/correlation IDs and AbortSignal;
  Decision has value/confidence/explanation/sourceIds.
- EvaluationCase: stable ID/input/expected/split/provenance.
- EvaluationResult: strategy/version/pass/decision-or-error/duration/tokens/cost.
- MetricResult: name/value/unit/sampleCount.
- OperationRecord/MetricsRecorder: injected metadata-only latency/retry/token/cost/outcome/error recording.
- UntrustedInput: external text/source. TrustedInput: application-controlled setting after authenticating
  human intent. Validating structure grants no authority.

Future DTOs need validation/scopes/paging/deadlines/typed failures/retries/idempotency.
Action contracts must bind actor/project/action/content/expiry/single-use approval. None exist yet.
