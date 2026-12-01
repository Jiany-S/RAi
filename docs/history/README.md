# Retained historical work

The active product is citation review under [#141](https://github.com/Jiany-S/RAi/issues/141)
and [the delivery plan](../delivery-plan.md). These files preserve earlier work and recovery paths.

## How RAi evolved

1. **October 12, 2026.** Research Radar ranked papers against a research topic using a keyword
   baseline and tested the rankings on synthetic examples.
   [Radar workflow](https://github.com/Jiany-S/RAi/commit/073c4c48b93e3cfe83ed4e836bbe539a724da008)
2. **October 23.** Scout used scholarly providers to investigate potential collaborators, record
   evidence for its assessments, and track spending.
   [Scout investigation](https://github.com/Jiany-S/RAi/commit/529af895f63ccda5ca83b19a999505a1a0dc4de3)
3. **November 15.** The reference checker gained a 60-paper arXiv benchmark and a LaTeX locator for
   editing individual citations.
   [Benchmark selection](https://github.com/Jiany-S/RAi/commit/9f62e5d3cecd78f4fc409b769923893f64798d7b) ·
   [LaTeX citation locator](https://github.com/Jiany-S/RAi/commit/06d6040a6e518ad3e4650876987266c48185dcee)
4. **November 28.** RAi shifted to checking claims and missing citations in manuscripts. The local
   review tools supplied draft context and source evidence while the researcher controlled edits.
   [Citation-review pivot](https://github.com/Jiany-S/RAi/commit/bcf11fcae900a54eb13802ad02183c6ae0bff08d) ·
   [Local review tools](https://github.com/Jiany-S/RAi/commit/a72d2d8daee6c29168a60b9d1630f3d3f00ce9f4)
5. **November 29.** Citation review became the default in the release candidate. The hosted
   source-ZIP workflow connected authenticated review decisions to saved reports.
   [Release consolidation](https://github.com/Jiany-S/RAi/commit/d33b3d9a2182282b1f63bea989ea37f07c0a54bf) ·
   [Hosted review](https://github.com/Jiany-S/RAi/commit/61937cf0a850f15765191012185844a6ae6e73ee)
6. **November 30–December 1.** Public-paper tests found an evidence ID conflict when two retrieval
   routes found the same source. The fix included provenance in the ID. Both model retests reached
   the deadline before delivering reports. A separate comparison found a useful-evidence gain in
   one of five pairs with extra model turns overall.
   [Evidence ID fix](https://github.com/Jiany-S/RAi/commit/4d375d55c3b6be14fe01eb2e6f74618c678c866a) ·
   [Retest results](https://github.com/Jiany-S/RAi/commit/bcc5a24894bdb0ec3b0ecc125e7ed54c63722c59) ·
   [Retrieval comparison](https://github.com/Jiany-S/RAi/commit/8b9673b56e922c309aba6f21bb07bd39b62bda07)

## Earlier documentation

- [Repository README before consolidation](legacy-platform.md): earlier launch/workflow descriptions.
- [Sprint 1](../sprint-1.md), [Sprint 2](../sprint-2.md), [Sprint 3](../sprint-3.md): historical platform scope.
- [Scout platform](../scout-platform.md): earlier discovery workflow and its engineering evidence.
- [Earlier reference-checker disposition](../citation-review-pr-disposition.md): retained and deferred reference-recovery work.
- [Prompt-study results](../citation-review-prompt-study-results.md): preserved exploratory negative results, including invalid/partial captures.
- [Consolidation audit](../repo-consolidation.md): exact retained commits, selective reuse and deferred unique PRs.

Remote branches are preserved. Closed/superseded PRs remain linked to the canonical replacement;
unique deferred code is not described as merged. Frozen study code/prompts/data are unchanged.
Historical measured-run manifests refer to their original commits and authorized artifact bundles;
the current merged code must receive new execution pins before fresh inference.

Legacy launch commands use the `legacy:` prefix. The old Compose app requires `--profile legacy`
and builds Docker's `legacy` target. Managed citation identity is configured separately from old
local-token helpers. Earlier Radar/Inbox/Scout results are not citation-review results.
