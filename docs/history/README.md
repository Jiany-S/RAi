# Retained historical work

The active product is citation review under [#141](https://github.com/Jiany-S/RAi/issues/141)
and [the delivery plan](../delivery-plan.md). These files preserve earlier work and recovery paths.

- [Repository README before consolidation](legacy-platform.md): earlier launch/workflow descriptions.
- [Platform archive](platform/README.md): earlier component guides, sprint plans and evaluation records.
- [Sprint 1](platform/sprint-1.md), [Sprint 2](platform/sprint-2.md), [Sprint 3](platform/sprint-3.md): historical platform scope.
- [Scout platform](platform/scout-platform.md): earlier discovery workflow and its engineering evidence.
- [Earlier reference-checker disposition](../citation-review-pr-disposition.md): retained and deferred reference-recovery work.
- [Prompt-study results](../citation-review-prompt-study-results.md): preserved exploratory negative results, including invalid/partial captures.
- [Consolidation audit](../repo-consolidation.md): exact retained commits, selective reuse and deferred unique PRs.
- [November 29 audit](repo-consolidation-2026-11-29.md): original 54-PR retention and 70-issue disposition.

Remote branches are preserved. Closed/superseded PRs remain linked to the canonical replacement;
unique deferred code is not described as merged. Frozen study code/prompts/data are unchanged.
Historical measured-run manifests refer to their original commits and authorized artifact bundles;
the current merged code must receive new execution pins before fresh inference.

Legacy launch commands use the `legacy:` prefix. The old Compose app requires `--profile legacy`
and builds Docker's `legacy` target. Managed citation identity is configured separately from old
local-token helpers. Earlier Radar/Inbox/Scout results are not citation-review results.
