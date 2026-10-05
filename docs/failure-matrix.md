# Application Failure Matrix

Current config/HTTP/DB controls are implemented. Provider/model/workflow/approval rows are
**requirements**, not shipped protections. Add repeatable tests with each future feature.

| Failure                                      | Detection / safe behavior                            | Recovery / escalation                               | Evidence needed                          |
| -------------------------------------------- | ---------------------------------------------------- | --------------------------------------------------- | ---------------------------------------- |
| Email OAuth denied                           | Recognize denial; no inbox/consent loop              | PI chooses reconnection                             | Denial fixture, no ingestion             |
| Token expiry                                 | Auth error; token never logged                       | One authorized bounded refresh, then pause          | Refresh/revocation test                  |
| Paper API rate limit                         | 429/Retry-After, partial run                         | Budgeted backoff or labeled stale cache             | Retry-count fixture                      |
| External API timeout                         | Deadline/cancellation                                | Bounded idempotent retry or partial evidence        | Hung-tool fixture                        |
| Ambiguous collaborator identity              | Multiple/conflicting identities                      | Preserve uncertainty; PI clarification; no outreach | Same-name test                           |
| Malicious email prompt injection             | Untrusted content cannot set policy/tools            | Treat as data, validate/escalate output             | Exfiltration/send instruction test       |
| Malicious paper/abstract prompt injection    | Source text cannot overwrite policy/project          | Validate evidence; quarantine unsafe output         | Embedded instruction test                |
| Invalid model JSON                           | Schema rejection                                     | Bounded repair/fallback or abstain                  | Malformed/extra-field test               |
| Low-confidence decision requiring escalation | Below calibrated task threshold                      | Human review; no forced action                      | Threshold/handoff test                   |
| Model provider unavailable                   | Typed provider/circuit failure                       | Labeled baseline fallback or defer                  | Outage quality/cost test                 |
| Duplicate scheduled job                      | Durable idempotency key/state                        | Reuse result; transactionally deduplicate effects   | Concurrent/restart delivery              |
| Replayed approval                            | Actor/project/action/content, expiry, consumed state | Reject without effect; audit safe code              | Replay/mutation/wrong actor              |
| PostgreSQL unavailable                       | Bounded /ready returns 503 DB_UNAVAILABLE            | Keep /health; recover readiness                     | failure/integration tests implemented    |
| Invalid configuration                        | Startup Zod check                                    | Fail fast; field names only                         | unit/security tests implemented          |
| Shutdown hung                                | Signal handler/deadline                              | Close HTTP/pool; timeout exits nonzero              | Deadline implemented; container evidence |

Failure paths cannot send/edit, leak secrets, or fabricate sources. Retries need attempt/time/cost
budgets; jobs need application idempotency/dead letters. Record safe IDs/duration/retries/error/handoff.
