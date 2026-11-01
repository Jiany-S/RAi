# Reviewed project memory — #47

October 30 integration update: the [delivery integration](s3-delivery-integration.md)
installs the PostgreSQL source-authority adapter and generated migration behind the
explicit source policy gate. The original slice's pending integration notes below
are superseded by that runbook. Real provider/deployed acceptance remains pending.

The independent domain and PostgreSQL repository are implemented. Production installation
is gated on the shared identity/connection/selected-document contracts, migration integration
and real-source acceptance. This change does not close #47 or install a runtime fallback.

`src/domain/project-memory/` provides strict bounded source/proposal/review schemas,
deterministic extraction of explicit structured aims/methods/keywords/context, idempotent
proposals, explicit accept/reject decisions, conflicting/superseded history, atomic profile
updates and owner-scoped lexical retrieval. Extraction never changes a Project Profile.
The current extractor records source statements, line locators, revision/epoch/content hash
and `structured-text@1`; it dispatches no model and does not infer scientific facts from
unstructured text. The schema keeps source statements distinct from future inferred conclusions.

Accepted updates require the current owner, project version, source selection/availability
and matching revision/epoch/hash. Decisions are content-bound and replay-safe. Re-extraction
cannot resurrect unchanged rejected content. Concurrent accepted updates advance the profile
once; remaining pending proposals become conflicting and need another explicit decision.
Review, profile and decision writes share one transaction and roll back together.

When an owner accepts an unchanged fact from the current source revision, the
service replaces its stale profile binding and marks the older accepted proposal
superseded while retaining both decisions. Changed text requires an explicit
replacement choice: the review request may name up to 50 distinct old proposal
IDs in `replaces`. Each must be an accepted stale fact from the same owned project,
document and field. The workspace offers unchecked replacement choices; accepting
without choosing them preserves the old facts and their workflow review guard.
Replacement and the new acceptance commit atomically. Reject requests cannot
replace facts, and a choice never revives unrelated stale source material.

The PostgreSQL implementation uses parameterized owned predicates, project row locking,
bounded reads and statement/lock deadlines. It requires a `LockedSourceAuthority` adapter
that verifies and locks account/connection/selection/document authority in that same
transaction without network dispatch. Jiany/Amir must agree its shared lock order and
source contracts before production binding. The caller must recheck authority at workflow
dispatch/commit boundaries. Unavailable reviewed context is excluded from retrieval;
the workflow guard refuses a profile still containing affected accepted source references.

`docs/proposals/project-memory-storage.sql` is a schema proposal, not an applied migration
or reserved sequence number. Jiany must integrate generated SQL/snapshot/journal, shared
account/document foreign keys, retention/deletion rules and upgrade evidence. Existing
migrations 0000–0004 are unchanged. Tests apply the proposal only in disposable PostgreSQL
and use a synthetic locked selected-source table; no real provider integration is claimed.

The in-memory implementation is explicitly a fixture for unit/browser development and
is never installed by production composition. Private-data consent, retention, backups
and model-egress gates still apply. Review history and present availability are separate;
the integration must implement the approved deletion/quarantine policy before real data.

Validation uses `tests/unit/project-memory.test.ts` and
`tests/integration/project-memory.test.ts`: provenance/bounds, unchanged rejections,
idempotent decisions, cross-owner rejection, stale sources/profile edits, transaction
rollback, reconnect, lexical isolation, concurrent revocation and cancellation during
verification. Run `pnpm format`, `pnpm verify` and the compiled rehearsal with Node 24,
pnpm 10.32.1 and Docker. Frozen benchmark data/strategies are unchanged; no final evaluation,
paid inference, source acquisition or private-source ingestion is part of this change.
