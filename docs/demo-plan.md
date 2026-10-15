# Demo and sprint review

The original project-only demo remains available; see README launch commands.
pnpm demo:projects loads the synthetic JSON fixture, creates a profile through REST, reads it
through the actual compiled MCP process, updates its version through REST and checks listing.
It leaves the synthetic record persisted. Each run has new UUIDs/timestamps.
Run pnpm verify for real PG/MCP, owner isolation, timeout, schema and privacy evidence.
No provider credentials or paid inference are used.

The joint implemented demo is `pnpm demo:workflows`: source-backed synthetic profile → fixture
Radar over actual compiled MCP → authorized synthetic EML over HTTP → MCP deduplication and
offline-template drafting → pending persisted draft. It prints a manual review command and stops.
Run `pnpm drafts:review <project-id> <draft-id>` in a trusted terminal to inspect the exact content
and make an internal-only decision. Do not script a human approval. `pnpm demo:workflows --live`
adds a separately labeled real OpenAlex call using the public synthetic profile; no model is called.

The shared full MVP target remains issue #8: source-backed profile → explicit offline or live
OpenAlex → Radar with paper links and explanations → authorized synthetic EML → triage →
pretrained draft or explicitly labeled offline template → human reject/approve (internal only).
Execute a separate live OpenAlex run before claiming live integration. Record commit/runtime,
mode/provider/strategy, provenance and safe usage metadata. Never mix fixture and live claims.

Amir supplies versioned paper/EML fixtures, deduplication/retry/rate-limit evidence.
Jad supplies deterministic rankings and invalid-model/outage evidence (pretrained errors never silently
fall back to templates). Amir's follow-up integrates Jad's helpers with persistence and transactional
approval replay/expiry/hash/version invalidation tests. Jiany connects their reviewed PRs and
runs the full chain over REST and MCP. Do not replace missing workflows with demo stubs.

## Executed integration evidence — 2026-10-15

At 12:13 UTC on the integration branch based on e02fbec (source-equivalent to merged main 0de33aa),
the compiled Node 24.15.0 REST TCP server and separate compiled MCP stdio processes ran against
disposable PostgreSQL 17 with all migrations applied. The user's existing `.env` and database were
preserved. The normal versioned demo created an owned synthetic profile, returned one fixture Radar
recommendation with complete/no-warning status, imported and deduplicated synthetic EML, and persisted
a pending offline-template draft with zero model tokens/cost.

A separate explicit trusted-human **test fixture** then issued a proof for the synthetic draft,
recorded an internal rejection over compiled MCP, confirmed persisted rejected state and received
HTTP 409 `APPROVAL_REPLAYED` when replaying the same decision through REST. This did not impersonate
an actual human approval and is not a production proof-issuance endpoint. The manual TTY command
remains the operator review path; scripted/piped approval refusal is separately tested.

The same run separately exercised real anonymous OpenAlex through the production REST Radar binding:
three recommendations, live/openalex mode, complete/no warnings, zero retries, API-reported costUsd
0.001. This uses only the public synthetic profile, not private project data. Raw ephemeral output is
ignored at `.tools/joint-demo-result.json`; its IDs refer to the disposable database, which was removed.
No real Bedrock model was invoked. No expert-labeled triage/Radar quality result is established.

Final `pnpm verify` passed: typecheck, lint, format, 308 default tests, 36 PostgreSQL tests, unchanged
four-case synthetic smoke and build. New database cases cover cross-owner/project references, model
failure without fallback, invalid usage/output, persistence after reconnect, concurrent proof/decision
races, expiry/version/hash mismatch, edit/reissue invalidation, cancelled lock waits and forced-write
rollback. Engineering correctness evidence remains separate from research quality.

Poster/review evidence: PI problem, architecture and trust boundaries, source-backed profiles,
deterministic/model/human steps, quality comparisons with labeled held-out cases when available,
latency/tokens/cost/retries, tool errors, human handoff and unresolved permissions.
The four-case synthetic parity smoke tests evaluation plumbing only. No research performance
has been measured. Collaborator Scout remains outside Sprint 1.
