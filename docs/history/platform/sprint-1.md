# Sprint 1 — Working RAi MVP

[Milestone](https://github.com/Jiany-S/RAi/milestone/1). Current review: 2026-10-18,
main `f1ea96a` after reviewed PRs #17 and #18. See [closeout evidence](sprint-1-closeout.md)
for commands, results, failures and remaining human work.

## Delivered scope and ownership

| Issue                                                                | Owner                     | Implementation and evidence                                                                                    |
| -------------------------------------------------------------------- | ------------------------- | -------------------------------------------------------------------------------------------------------------- |
| [1 Project Profiles](https://github.com/Jiany-S/RAi/issues/1)        | Jiany-S                   | PostgreSQL source-backed facts, ownership, versioned updates; PR #9                                            |
| [2 REST/local MCP](https://github.com/Jiany-S/RAi/issues/2)          | Jiany-S                   | Shared project CRUD and all four production workflow bindings; PRs #9/#15; API docs                            |
| [3 Integration/security/CI](https://github.com/Jiany-S/RAi/issues/3) | Jiany-S                   | Safe metadata, cancellation, real database/transport checks, credential hardening and closeout validation      |
| [4 OpenAlex](https://github.com/Jiany-S/RAi/issues/4)                | AmzBG                     | Explicit live/offline retrieval, normalization, bounded faults; PRs #10/#11                                    |
| [5 Authorized EML](https://github.com/Jiany-S/RAi/issues/5)          | AmzBG                     | MIME limits, deterministic triage/matches, durable owner deduplication; PR #14                                 |
| [6 Radar](https://github.com/Jiany-S/RAi/issues/6)                   | Jadjnm                    | Stable ranking/explanations, source links, synthetic development manifest; PRs #12/#15/#17                     |
| [7 Draft/internal review](https://github.com/Jiany-S/RAi/issues/7)   | Jadjnm                    | Bedrock adapter or explicit template, editable persisted drafts, atomic review; PRs #13/#15/#16/#17            |
| [8 Demo/review](https://github.com/Jiany-S/RAi/issues/8)             | Shared; Jiany coordinates | Reproducible disposable REST/MCP chain and negative cases; PR #18; actual operator decision tracked separately |

Production composition installs all four reviewed workflow implementations. Uninstalled injected
workflows still fail with `WORKFLOW_UNAVAILABLE`. Missing/unavailable pretrained inference fails
explicitly; callers may choose `offline_template` in a separate request. No silent substitution occurs.
There is no sending, dashboard, OAuth, remote MCP, training or cascade optimization.

## Shared interfaces and migrations

`src/domain/project-profile/contracts.ts` defines source-backed fact DTOs. Profiles persist as
owner-scoped versioned JSONB; updates check expected versions atomically.
`src/workflows/contracts.ts` defines normalized papers/emails, injectable workflows, explicit
live/offline/pretrained/template modes and optional measured usage. REST, local MCP and CLI share
services; adapters contain no ranking or triage rules.

Migrations are additive and merged: 0000 foundation, 0001 projects, 0002 authorized EML,
0003 draft/review. Applied SQL and snapshots remain unchanged during closeout. Coordinate future
numbers with Jiany; never regenerate an applied migration.

Email associations and draft writes validate ownership/version inside their transaction.
Review locks project, draft, then proof; binds actor/project/draft/version/content hash/expiry;
and atomically consumes a single-use proof. Edits, reissuance and profile updates invalidate old
proofs. Only the separate authenticated operator CLI issues proofs after exact-content display
and an explicit choice. Agent credentials cannot establish human intent.
See [review boundaries](workflow-review.md), [contracts](../../api-contracts.md) and [architecture](architecture.md).

## Review and reproducibility

Contributors used their own identities: Jiany-S (Jiany Samara), AmzBG (Amir Bou Ghanem),
Jadjnm (Jad Elmoghraby). Jiany coordinated integration; Amir supplied connector/EML and persisted
workflow integration; Jad supplied ranking/model/review helpers and Radar closeout. Jiany reviewed
teammate PRs, including #17/#18, against source, tests and CI. GitHub records no submitted teammate
review on PR #15; no Jad approval is claimed. Amir/Jad should independently inspect the coordinator's
closeout to distribute review responsibility. AI-assisted reviews are identified as such.

Run `pnpm verify` with Node 24/pnpm 10.32.1 and Docker Linux containers. Run `pnpm eval:radar`
separately for synthetic ranking plumbing, `pnpm demo:rehearsal` for disposable compiled REST/MCP,
and `pnpm demo:rehearsal --live` separately for anonymous OpenAlex. The simulated review fixture
is not an actual operator decision.

## Remaining scope and submission

Expert labels, held-out comparisons, calibrated thresholds, real-model quality and Scout remain
later evaluation work. The ten-work Radar fixture is author-labeled synthetic development data.
Configuration/double tests do not prove approved paid-model access. Institutional permissions,
auth/TLS, scoped runtime DB roles and retention/deletion remain deployment work. Protect local
terminal, database and credential-file access.

Development and review were AI-assisted. No course-specific disclosure form or submission policy
was supplied; the team must apply the course's current rules to its submission. See
[demo/review plan](demo-plan.md) and [evaluation plan](evaluation-plan.md).
