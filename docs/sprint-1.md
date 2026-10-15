# Sprint 1 — Working RAi MVP

[Milestone](https://github.com/Jiany-S/RAi/milestone/1).

Current checkpoint (2026-10-15): Jiany's platform PR #9, Amir's OpenAlex/cancellation/EML PRs
#10/#11/#14 and Jad's Radar/drafting helper PRs #12/#13 are merged. Main is 0de33aa. Amir's
requested integration follow-up adds preserved Radar status, PostgreSQL drafts/proofs, atomic
review, manual review CLI and production bindings. It passed 344 engineering tests and an actual
compiled REST/MCP demo, with separately labeled live retrieval and simulated human test evidence.
See [workflow review](workflow-review.md) and [executed demo](demo-plan.md). New migration 0003 and
integration contracts still need teammate review; real-model and expert-labeled quality evaluation
remain pending. Original ownership stays Jiany (#2/#3), Jad (#6/#7), and shared (#8).

The audit, dependency table and implementation sequence below record the original platform planning
baseline, rather than the current completion state. Do not treat helper contracts as completed workflows.

## Audit baseline

Reviewed main at be97cf5 (preceded by 77cbf23), actual source, migrations, tests, MCP, CI, charter,
architecture, evaluation plan and rubric. Existing health/readiness, bounded PG pool, pg-boss factory,
MCP health, privacy conventions, synthetic evaluation, Docker and CI were preserved.
Discovered: only an infrastructure probe table; no project persistence/identity/business workflow;
evaluation is four synthetic parity cases, not research performance. Initial validation passed
typecheck/lint/format and 14 default tests, then failed at integration because Docker was unavailable.
Docker's stale Windows inference socket prevented startup. Its runtime directory was preserved
and recreated; Docker Desktop 4.47.0 / Engine 28.4.0 then responded successfully. No images/volumes reset.

Verified GitHub identities from collaborator access and account profiles: Jiany-S (Jiany Samara),
AmzBG (Amir Bou Ghanem), Jadjnm (Jad Elmoghraby). Existing author mapping matches Jiany-S.
No author configuration changed; no work attributed to teammates.

## Issues and implementation order

| Issue                                                                                 | Owner                       | Dependencies        | Platform PR status                                   |
| ------------------------------------------------------------------------------------- | --------------------------- | ------------------- | ---------------------------------------------------- |
| [1 Project Profiles, persistence, contracts](https://github.com/Jiany-S/RAi/issues/1) | Jiany-S                     | None                | Implemented                                          |
| [2 REST and local MCP](https://github.com/Jiany-S/RAi/issues/2)                       | Jiany-S                     | 1, 4–7              | Project tools implemented; workflow bindings pending |
| [3 Integration, security, AgentOps, CI](https://github.com/Jiany-S/RAi/issues/3)      | Jiany-S                     | 1–2, then providers | Platform checks implemented; full MVP checks pending |
| [4 OpenAlex](https://github.com/Jiany-S/RAi/issues/4)                                 | AmzBG                       | 1                   | Pending                                              |
| [5 Authorized EML triage](https://github.com/Jiany-S/RAi/issues/5)                    | AmzBG                       | 1                   | Pending                                              |
| [6 Radar baseline](https://github.com/Jiany-S/RAi/issues/6)                           | Jadjnm                      | 1, 4                | Pending                                              |
| [7 Pretrained draft / internal review](https://github.com/Jiany-S/RAi/issues/7)       | Jadjnm                      | 1, 5                | Pending                                              |
| [8 Seeded demo / sprint review](https://github.com/Jiany-S/RAi/issues/8)              | Shared; Jiany-S coordinates | 1–7                 | Project-only seed available; full demo pending       |

Amir can implement normalization and EML parsing against contracts while Jad develops fixture-based
ranking and drafting tests. Jad connects normalized papers/email after Amir's PRs.
Jiany reviews each integration and installs explicit WorkflowBindings in composition.ts after review.
Each contributor uses their own authenticated account/identity, feature branch, commits and PR.
Do not merge teammates automatically or close the entire sprint based on platform checks.

## Shared interfaces and migration ownership

Project profile DTOs live in src/domain/project-profile/contracts.ts. Aims/methods/keywords/context
each carry a source claim (kind/reference/recordedAt and optional URL/locator).
Profile snapshots are JSONB within an owner-scoped PostgreSQL projects row; updates atomically increment version.
Indexes support owner filtering and UUID cursor pagination. The repository cannot perform unscoped reads/updates.

src/workflows/contracts.ts defines normalized papers/emails, four WorkflowBindings, inputs/outputs,
explicit offline/live/pretrained/template modes and optional measured usage.
Workflow functions receive authenticated RequestContext (actor, run/correlation IDs, AbortSignal)
and the owned profile snapshot. They remain independently callable without HTTP/MCP.
Retries belong to connector/provider implementations, max five retries and within the supplied deadline;
respect bounded Retry-After, propagate cancellation, and return typed safe failures.
HTTP/MCP adapters never retry writes implicitly. Unknown tokens/cost remain absent.

Amir/Jad should import these contracts rather than invent transport-specific DTOs.
They must still verify ownership of referenced email/draft records, not merely the project.
Email deduplication needs a durable owner/project/content key. Draft/review persistence needs transactions.
Review must validate actor/project/draft/version/hash/expiry and consume a single-use human proof atomically.
Agent possession of a normal local token is not proof of human review.
Human proof issuance is Jad's authenticated human channel (for example a manual CLI); never give
the proof to an agent in a tool response. A reused proof or changed project/draft must fail.
An adapter's post-run version check cannot replace transactional review validation.

Jiany coordinates all new migration numbers. Migration 0000 is untouched; 0001 adds projects.
Teammates propose required email/draft tables before generating sequential migrations from the latest branch.

Amir's EML branch proposes migration 0002 for owner-deduplicated imports and explicit authorized
project/email associations, generated from main bc79e23. Contract changes add projectMatch and
deterministic_eml usage; Jiany should review these before merge and coordinate the next migration
with Jad's draft/review tables. Issue #4 has merged in PR #10; #5 is implemented on Amir's feature branch,
with publication authorized and teammate review pending. The synthetic EML demo is available; full #8 MVP depends on
Jad's Radar/draft/review. See email-import.md and email-validation.md for exact scope and evidence.
Do not concurrently regenerate the same migration journal or edit applied SQL.
No fine-tuning, reinforcement learning, cascade optimization, graph database, frontend, OAuth or send capability.

## Evidence and remaining work

Run pnpm verify on Node 24/pnpm 10 with Docker. Unit/e2e/security/failure tests use explicitly labeled
test doubles for provider faults; integration uses real PostgreSQL and actual MCP stdio.
Provider fault tests prove platform validation/deadlines/ownership, not working OpenAlex/LLM behavior.
The synthetic evaluation remains unchanged and cannot substantiate RAi quality.

Before claiming the full MVP, add real connector normalization/retries/rate-limit evidence; concurrent
duplicate EML ingestion; deterministic ranking/source links; invalid model responses; outage/template
fallback with explicit mode; approval replay, expiry and version/hash invalidation; and a full
REST/MCP seeded chain. A live OpenAlex run must be separately executed and recorded as live.
Expert labels and held-out comparisons remain future evaluation work; no performance result is invented.

AI-assisted platform development must be disclosed according to the course's current rules.
No course-specific disclosure form or policy was supplied; maintainers must confirm it before submission.
