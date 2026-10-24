# Demo and sprint review

Use the [Sprint 2 presenter walkthrough](sprint-2-demo.md) for the short demonstration
and the [closeout](sprint-2-closeout.md) for current scope, validation and limitations.
The sections below retain earlier execution records with their original dates and totals.

## Scout integration — 2026-10-24

`pnpm demo:rehearsal` now also runs Project Profile → researcher discovery → three
adaptive investigations → source-backed ranking → durable run → explicit synthetic
presentation → feedback. It compares REST/MCP and deterministic scientific results,
reconnects to PostgreSQL, rejects foreign ownership and stale presentation, and checks
that a rating never creates a verified task outcome. The frozen demo model is a strict
development replay: three logical decisions, three fixture HTTP attempts, zero real
network requests. This is engineering evidence; no real model or human quality score
is implied. Scout records include hashes, versions, bounded steps and unknown usage.

The initial integration branch passed 842 default and 58 PostgreSQL tests. Subsequent
exact-main CI on `963e7c1` passed 857 default and 58 PostgreSQL tests, static checks,
four synthetic smoke cases, build and the compiled rehearsal. The clean local run on
that revision passed at `2026-10-24T15:57:05.251Z`, using Node 24.21.0 and disposable
PostgreSQL 17. See the closeout for provenance. Run the command again for fresh runtime,
fixture hashes, source revision and individual assertion evidence; a new run has new IDs/times.

Latest coordinator validation, built-image status and actual user-selected internal rejection:
[2026-10-18 closeout](sprint-1-closeout.md). Historical runs below retain their original scope;
the coordinator's subsequent operator decision is separate from their simulated review fixtures.

## Clean-checkout engineering rehearsal

With Node 24+, pnpm 10.32.1 and Docker Linux containers running:

```sh
pnpm install --frozen-lockfile
pnpm build
pnpm demo:rehearsal
# Separately, opt into a real anonymous OpenAlex request using the public synthetic profile:
pnpm demo:rehearsal --live
```

No `.env`, provider key, model access or existing application/database is required. The runner creates
PostgreSQL 17, applies migrations, generates ephemeral owner credentials, launches actual compiled
REST TCP and MCP stdio processes and deletes its disposable records/container on exit. It does not
load or change the user's local `.env`. Child processes receive only required configuration; the
normal workflow demo also strips the human review credential and other actors from its MCP child.

The rehearsal prints fixture hashes normalized to LF, runtime, source commit, dirty-tree indicator,
runner hash, elapsed time, paper URLs/explanations/provenance, retrieval status, triage match signals
and safe usage. It asserts EML deduplication, persisted internal rejection/replay, missing-auth and
foreign-owner rejection, missing import attestation, unavailable pretrained inference without silent
fallback, injection text remaining untrusted/pending, and absence of send/proof-issuance tools.
The rejection is explicitly a **synthetic trusted-human fixture**, not a person's review. The normal
`demo:workflows` still stops for the actual operator's manual review. No real-model inference runs.

CI runs the offline rehearsal after build; it never runs the live option. The full shared #8 closeout
still belongs to Jiany and the team, including an actual human review demonstration and sprint review.
Expert labels, held-out quality evaluation and approved real-model evidence remain pending. Amir's
fixture/provider/live-retrieval and reproducibility contribution does not close those shared obligations.

### Executed follow-up — 2026-10-16

On main baseline 352eef5 plus this rehearsal branch, Node 24.15.0 / pnpm 10.32.1 / Docker 29.8.2:

- `pnpm verify` passed static checks, **337 default + 45 PostgreSQL tests = 382 tests**, unchanged
  four-case synthetic smoke and build.
- `node scripts/rehearse-workflows.mjs` passed the disposable offline chain and all negative checks.
- `node scripts/rehearse-workflows.mjs --live` passed the same checks and separately exercised real
  anonymous OpenAlex at 16:53 UTC: three recommendations, complete/no warnings, zero retries,
  API-reported costUsd 0.001. Public paper IDs were W2120650681, W2140927567 and W2745101843.

Raw local JSON is ignored under `.tools/rehearsal-offline.json` and `.tools/rehearsal-live.json`.
These development runs correctly marked the working tree dirty and recorded the runner/fixture hashes;
they are not claimed as executions of an already committed clean revision. CI exercises the committed
offline rehearsal independently. No existing credentials/database changed and no real person, model
quality result or expert label was fabricated. The Docker production-image build remains unverified;
this rehearsal validates compiled Node entry points with containerized PostgreSQL, not a built app image.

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
