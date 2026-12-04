# ChatGPT-native UI and UX implementation handoff

**Target: today, 4 December 2026 (Asia/Beirut).** Two independent workstreams cover every F1-F8 finding. The scope is the integrated review experience inside ChatGPT, with the small project/source portal supporting it.

## Start here

1. [Parallel file ownership, frozen API and independent testing](parallel-contract.md)
2. [Complete implementation plan](implementation-plan.md), [PDF](implementation-plan.pdf), and [editable task backlog](implementation-plan.json)
3. [Synthetic resume fixtures](fixtures/README.md) and [success schema](review-list-response.schema.json)
4. [Original UX grading findings](ux-review-baseline.json) and [pinned source map](source-map.json)

| Owner         | Work                                                                                                       | Files                                                                         |
| ------------- | ---------------------------------------------------------------------------------------------------------- | ----------------------------------------------------------------------------- |
| Amir (@AmzBG) | Saved reviews/list/resume, persistence, transport recovery and accepted-output reliability                 | Backend/service/store/bridge modules and their API/security/integration tests |
| Jad (@Jadjnm) | Intake/copy, layout, source preparation, compact findings, progress, project/resume UI and accessibility   | Native client/styles/presentation and portal view modules and their UI tests  |
| Jiany         | Compose both PRs; one final resource/cache bump, shared-doc consolidation and actual native release checks | Integration-only files listed in the contract                                 |

The two source/test ownership lists have **no overlapping files**. Neither owner waits for the other issue: Jad uses fixtures and the existing panel/bridge contracts; Amir implements the documented wire shape independently. Both open PRs against `codex/chatgpt-native-prototype`.

## Base and resources

The native code base is **`9dbeb54b58e1f93dcc0076fd077114f8cd942b23`**, from [PR #194](https://github.com/Jiany-S/RAi/pull/194). [Its CI](https://github.com/Jiany-S/RAi/actions/runs/47333201282) succeeded. The publication branch adds documentation and synthetic fixtures, with no runtime behavior changes. Implementation branches start at the publication commit supplied in the two issues, so the code, plan and fixtures are present together. Do not start from historical desktop `e36dd20` or old `main`.

#191 is already incorporated into #187; #194 includes the parent foundation. Coding does not wait for the parent stack to merge into main. Preserve the current grouped/conditional source fixes and direct-download preference already in this base.

Use Node 24+, pnpm 10.32.1 and Docker/Linux containers for integration checks. The existing actual-component preview needs no account, model key or paid inference. Actual ChatGPT checks require authorized account access and are recorded separately from fixtures. Follow [the pinned native setup guide](https://github.com/Jiany-S/RAi/blob/9dbeb54b58e1f93dcc0076fd077114f8cd942b23/docs/chatgpt-ui-team-handoff.md).

## Delivery

Submit a useful checkpoint early and complete your owned changes/tests today where feasible. Keep exact blocked/skipped checks visible. Core implementation is roughly 7.5-15.5 focused person-hours total, not 13 calendar days. The physical-human comparison study is separate. Required peer review and final composed native checks remain real release gates.

The prior detailed plan's task dependencies are **integration relationships, not implementation start blockers**; this ownership/wire contract controls the parallel split. Nobody changes the peer's files or invents approval.

Prepared with Codex assistance.
