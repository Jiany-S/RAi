# Demo and sprint review

The current reproducible demo is project-only; see README launch commands.
pnpm demo:projects loads the synthetic JSON fixture, creates a profile through REST, reads it
through the actual compiled MCP process, updates its version through REST and checks listing.
It leaves the synthetic record persisted. Each run has new UUIDs/timestamps.
Run pnpm verify for real PG/MCP, owner isolation, timeout, schema and privacy evidence.
No provider credentials or paid inference are used.

The shared full MVP demo remains issue #8: source-backed profile → explicit offline or live
OpenAlex → Radar with paper links and explanations → authorized synthetic EML → triage →
pretrained draft or explicitly labeled offline template → human reject/approve (internal only).
Execute a separate live OpenAlex run before claiming live integration. Record commit/runtime,
mode/provider/strategy, provenance and safe usage metadata. Never mix fixture and live claims.

Amir supplies versioned paper/EML fixtures, deduplication/retry/rate-limit evidence.
Jad supplies deterministic rankings, invalid-model/outage fallback evidence, and transactional
approval replay/expiry/hash/version invalidation tests. Jiany connects their reviewed PRs and
runs the full chain over REST and MCP. Do not replace missing workflows with demo stubs.

Poster/review evidence: PI problem, architecture and trust boundaries, source-backed profiles,
deterministic/model/human steps, quality comparisons with labeled held-out cases when available,
latency/tokens/cost/retries, tool errors, human handoff and unresolved permissions.
The four-case synthetic parity smoke tests evaluation plumbing only. No research performance
has been measured. Collaborator Scout remains outside Sprint 1.
