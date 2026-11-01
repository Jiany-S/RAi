# Sprint 3 pull-request merge audit

Prepared November 1, 2026 for the explicit request to verify and merge the current
PRs. PR #50 was merged with its existing approvals and passing checks as
`b39bd55c6d5080f15acc8ad7d2035d984e2828d5`. The delivery branch contains that main
commit and the complete source histories below. Use a merge commit for the final
delivery; squashing would discard the ancestry used to reconcile the stacked PRs.

| PR                                            | Source head     | Review evidence at audit                                    | Delivery treatment                                                                 |
| --------------------------------------------- | --------------- | ----------------------------------------------------------- | ---------------------------------------------------------------------------------- |
| [#50](https://github.com/Jiany-S/RAi/pull/50) | `738f130`       | Amir and Jad approved; CI passed                            | Merged to main                                                                     |
| [#51](https://github.com/Jiany-S/RAi/pull/51) | `7dffab2`       | Jad approved this identity head; reconnect finding resolved | Included in #58; protected-main retarget reports fresh review required             |
| [#52](https://github.com/Jiany-S/RAi/pull/52) | `735c78b`       | Amir requested changes for reconnect/reaccept recovery      | Original commits included; recovery fix and regressions are in #58                 |
| [#53](https://github.com/Jiany-S/RAi/pull/53) | `75c2e1a`       | Amir requested an unavailable-Context removal path          | Original commits included; editor/provenance fix and browser regression are in #58 |
| [#54](https://github.com/Jiany-S/RAi/pull/54) | `fb5891b`       | Jad approved; CI passed                                     | Included in #58                                                                    |
| [#55](https://github.com/Jiany-S/RAi/pull/55) | `572df3e`       | Jad approved; CI passed                                     | Microsoft feasibility record merged into #58, feature still disabled               |
| [#56](https://github.com/Jiany-S/RAi/pull/56) | `d61c7b6`       | Jad approved; CI passed                                     | Included in #58                                                                    |
| [#57](https://github.com/Jiany-S/RAi/pull/57) | `a75d2b0`       | Jad approved; role/readiness findings resolved; CI passed   | Included in #58                                                                    |
| [#58](https://github.com/Jiany-S/RAi/pull/58) | Current PR head | Complete integrated tree needs a current teammate review    | Final protected-main candidate                                                     |

Prior slice approvals are evidence for those exact source heads. They are not an
approval of later integration commits. In particular, the unchanged #52/#53 heads
still contain their reported defects. The final review must inspect their fixes
in #58 before the combined implementation reaches main. Amir, who raised those
findings, should confirm them on the final candidate. Do not dismiss a requested
change merely to clear a merge check or treat an indirect merged flag as proof of
review. Preserve the original discussions and author identities.

## Resolution evidence to review

- The integration review also found revision recovery, expired-token refresh and
  source reselection defects. Current acceptance now supersedes identical stale
  bindings; replacing changed text requires the owner's explicit choice in the
  workspace. Unit, workspace-route and PostgreSQL regressions cover recovery,
  isolation, preserved decisions and invalid replacement rollback. Active Google
  grants can refresh before the local-access check, with authority and exact
  scope rechecked afterward. A browser regression covers selecting, deselecting
  and reselecting a source whose deselected DTO reports it unavailable.
- Reconnect/reaccept: `src/domain/project-memory/service.ts` binds current review
  authority to field, text and source reference. An explicit current acceptance
  recovers its own fact without reviving a different stale fact. The two targeted
  cases are in `tests/unit/project-memory.test.ts`.
- Unavailable Context: `web/client.ts` offers an optional Context editor, preserves
  unchanged provenance and permits removal of stale Context. The browser case
  `removing unavailable source-backed Context restores workflow access` covers the
  blocked workflow, removal and recovered workflow in `tests/browser/workspace.spec.ts`.
- Earlier identity and database-role findings have fixes in the reviewed slice
  heads and regression coverage. Generated migrations 0005–0010 include snapshots
  and journal entries; previously applied 0000–0004 remain unchanged.
- Jad's ownership request on #50 is reflected in the plan, CODEOWNERS and #47:
  Jiany owns memory/review/retrieval integration; Amir owns source/extraction;
  Jad owns frontend, visuals, browser/end-to-end testing and delivery UX. Existing
  contributor commit authorship is retained.

## Merge and release controls

Main requires strict `validate`, at least one approval, code-owner review and
resolved conversations, with administrator enforcement. Do not disable those
protections, self-approve the final Jiany-authored PR, rewrite contributor history
or push directly to main. Recheck the exact approved head and main revision before
merging. Reconcile each original PR only after its commits are demonstrably
reachable from main, retaining links to the final review and merge.

The latest checks and tested head are recorded on #58. Local validation outcomes,
including environment failures, must be distinguished from CI. The historical
GitGuardian interpolation-placeholder finding has a documented false-positive
triage; it is not a clean scan and scanning must remain enabled.

Merging code does not complete Sprint 3 acceptance. The one-account browser login
and actual authenticated MCP read are recorded in [the hosting runbook](hosted-mcp.md).
Populated-project/write tests, staged two-user isolation and lifecycle cases,
approved real Drive/eligible Overleaf acceptance, governance/retention decisions
and final human sign-off remain outstanding. Source access stays off and the sync
worker stays undeployed until the applicable gates are met. Microsoft remains
an explicitly blocked P1 investigation. Frozen evaluation inputs and baselines
are unchanged; this integration performs no training or automatic email sending.
