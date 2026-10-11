# Application Failure Matrix

Current config/HTTP/DB/project authorization and generic workflow deadline/output controls are implemented.
OpenAlex now implements bounded retries, rate-limit handling, cancellation and partial results;
its dedicated tests exercise the actual connector with a controlled HTTP transport. Email deduplication,
model fallback and transactional approval remain **requirements**, not shipped protections.
Generic platform tests still use clearly labeled provider doubles.

| Failure                                      | Detection / safe behavior                            | Recovery / escalation                                 | Evidence needed                             |
| -------------------------------------------- | ---------------------------------------------------- | ----------------------------------------------------- | ------------------------------------------- |
| Email OAuth denied                           | Recognize denial; no inbox/consent loop              | PI chooses reconnection                               | Denial fixture, no ingestion                |
| Token expiry                                 | Auth error; token never logged                       | One authorized bounded refresh, then pause            | Refresh/revocation test                     |
| Paper API rate limit                         | 429/Retry-After, explicit partial/failure            | Bounded wait; refuse excessive delay; no silent cache | tests/failures/openalex.test.ts implemented |
| External API timeout                         | Deadline/cancellation                                | Bounded idempotent retry or partial evidence          | Hung-tool fixture                           |
| Ambiguous collaborator identity              | Multiple/conflicting identities                      | Preserve uncertainty; PI clarification; no outreach   | Same-name test                              |
| Malicious email prompt injection             | Untrusted content cannot set policy/tools            | Treat as data, validate/escalate output               | Exfiltration/send instruction test          |
| Malicious paper/abstract prompt injection    | Source text cannot overwrite policy/project          | Validate evidence; quarantine unsafe output           | Embedded instruction test                   |
| Invalid model JSON                           | Schema rejection                                     | Bounded repair/fallback or abstain                    | Malformed/extra-field test                  |
| Low-confidence decision requiring escalation | Below calibrated task threshold                      | Human review; no forced action                        | Threshold/handoff test                      |
| Model provider unavailable                   | Typed provider/circuit failure                       | Labeled baseline fallback or defer                    | Outage quality/cost test                    |
| Duplicate scheduled job                      | Durable idempotency key/state                        | Reuse result; transactionally deduplicate effects     | Concurrent/restart delivery                 |
| Replayed approval                            | Actor/project/action/content, expiry, consumed state | Reject without effect; audit safe code                | Replay/mutation/wrong actor                 |
| PostgreSQL unavailable                       | Bounded /ready returns 503 DB_UNAVAILABLE            | Keep /health; recover readiness                       | failure/integration tests implemented       |
| Invalid configuration                        | Startup Zod check                                    | Fail fast; field names only                           | unit/security tests implemented             |
| Shutdown hung                                | Signal handler/deadline                              | Close HTTP/pool; timeout exits nonzero                | Deadline implemented; container evidence    |

Platform evidence added in Sprint 1:

Authorized EML import now has executable malformed/oversized MIME, unsupported/binary content,
owner/project/attestation, duplicate-race, stale transaction, injection/no-network and log privacy
evidence. See [EML imports](email-import.md). Unsupported input fails with INVALID_INPUT;
missing/foreign projects share PROJECT_NOT_FOUND. No inbox OAuth, model or send behavior is implied.

| Failure                              | Safe behavior                                                                                                               | Evidence                                                   |
| ------------------------------------ | --------------------------------------------------------------------------------------------------------------------------- | ---------------------------------------------------------- |
| Missing/foreign project              | Identical PROJECT_NOT_FOUND, no workflow dispatch                                                                           | REST/MCP/security tests and real PG owner predicates       |
| Forged owner/invalid token           | Strict input rejection / fail closed                                                                                        | Unit and REST/MCP security tests                           |
| Concurrent profile update            | Owner/id/expectedVersion predicate; one update wins                                                                         | Real PostgreSQL integration                                |
| Stale long-running result            | Reject STALE_PROJECT                                                                                                        | Failure double changes version during dispatch             |
| Hung/cancelled delegate              | Deadline/cancellation response and AbortSignal                                                                              | Failure tests; no real provider implied                    |
| Invalid provider output              | OUTPUT_INVALID; raw exceptions sanitized                                                                                    | Malformed/foreign/mode mismatch doubles                    |
| Uninstalled workflow                 | WORKFLOW_UNAVAILABLE; no fixture success                                                                                    | REST/MCP and integration tests                             |
| Radar provider rate limit/outage     | Provider code propagates (RATE_LIMITED / PROVIDER_UNAVAILABLE)                                                              | tests/failures/radar.test.ts (fake providers)              |
| Radar cancelled before/during search | OPERATION_CANCELLED; ranking not run                                                                                        | tests/failures/radar.test.ts                               |
| Radar live provider missing          | WORKFLOW_UNAVAILABLE; never falls back to offline                                                                           | tests/unit/radar-workflow.test.ts, tests/e2e/radar.test.ts |
| Radar partial retrieval              | Recommendations kept; status/warnings are not exposed by the output contract (see docs/proposals/radar-retrieval-status.md) | tests/failures/radar.test.ts                               |
| Radar paper-text injection           | Paper text is only tokenized; no special treatment                                                                          | tests/unit/radar-rank.test.ts                              |
| Profile aims/context leakage         | Public-API query uses keywords and methods only                                                                             | tests/security/radar-privacy.test.ts                       |

Provider writes must enforce their own transactional invariants. A cancelled write can already have
committed; inspect state before retry. Platform post-run checks cannot roll back a committed review.

Failure paths cannot send/edit, leak secrets, or fabricate sources. Retries need attempt/time/cost
budgets; jobs need application idempotency/dead letters. Record safe IDs/duration/retries/error/handoff.

OpenAlex additionally bounds total time, request/body time, pages, record counts, abstract positions
and response bytes. Malformed optional metadata is omitted with INCOMPLETE_METADATA; unusable rows
are counted as INVALID_RECORDS. Provider faults after a usable page preserve explicitly partial
evidence; cancellation/deadline fails without returning stale success. See [validation](openalex.md).
