# Repository consolidation audit

Date: November 29, 2026. Status: **retention audit complete; protected release merge pending**.

[Release PR #174](https://github.com/Jiany-S/RAi/pull/174), on
`codex/dec5-release-consolidation` with base `main`, is the canonical release candidate.
Source, owned-project, evaluator and study histories have been combined on that candidate.
This document records retained history and backlog disposition decisions. PR #174 records current
CI, closure receipts and merge state; this audit does not certify completed product acceptance.

The original 54 PRs close as superseded only after the combined candidate's CI
passes. Branches and history are preserved. A superseded closure records the disposition
below; it does not mean every original branch was merged or every requested feature completed.
PR #174 still needs main's required checks, an approving code-owner review from another
collaborator, and resolved conversations before a normal merge. Integration, AI review and user
authorization do not supply that approval or permit a protection bypass.

## Audit basis and retained checkpoints

The complete pre-cleanup inventory recorded **54 open PRs and 70 open issues** on November 29.
The first issue page contained 54 genuine issues; a second page completed the inventory. The
initial `before.json` is preserved, with `complete-issues-before.json` recording the full issue set.
Their main checkpoint was `e8b759fb7ade06942848a02051d199e6e1ec9625`. No original open PR head
was an ancestor of that main checkpoint. The read-only ancestry audit compared all 54 heads
against main and the six candidate histories below, before consolidation.

| History           | Retained tip                               | Role                                                                    |
| ----------------- | ------------------------------------------ | ----------------------------------------------------------------------- |
| Foundation        | `49d849d772e2272ace202503b4fdf3009382d4d7` | Citation-review foundation and accepted dependencies                    |
| Source review     | `dfadb37d0bd82932efd71f01c606219b24b31f27` | Bounded source retrieval and scope-aware review                         |
| Owned projects    | `0fda8dbe4e45c932a370fdd06bb1b56f55612377` | Owned project intake and bounded review bridge                          |
| Current evaluator | `1570323f1c0f5762061d7d2ece3fca84aad65fdf` | Integrated evaluator and adapted offline rehearsal/template content     |
| Actual study      | `3e66b4f99fbc885c27fe1c9df062ba9f6e87d4ce` | Actual negative-study research code, results provenance and limitations |
| Matched runs      | `5baa05ec97c17cf3f852151195011f77dbc2652d` | Matching-settings gate; already an ancestor of the current evaluator    |

These histories were retained through history-preserving candidate merges. The integration
checkpoint before the current documentation/launch cleanup edits is
`bb4844f6b96e47c02bd69a9fb6db8d07d30c958f`. It also contains the targeted arXiv change selected
from #125: original `8401d9edb0a77300cf010f3b91045a2dc364f0cb`, cherry-picked as `bb4844f`.
That selection establishes connector acceptance of legacy subject-qualified identifiers only;
downstream legacy alias handling remains unconfirmed.

| Operator snapshot             | SHA-256                                                            |
| ----------------------------- | ------------------------------------------------------------------ |
| `before.json`                 | `4a921b6ddd1932ca5f81bbf32fdd3232f2a780794e94c16cdd2645716555effe` |
| `ancestry.json`               | `cb378bff3410520f845093a6f1f35fdbb1f6a11ec29e0eef8a2101e21ea0050e` |
| `complete-issues-before.json` | `fc747cdbd9d80dee70188df65d64dceb3f24887359040167d41e2fd3b08fbd33` |

These ignored operator records contain public repository metadata. No gold annotations,
private manuscripts, reviewer inputs, source passages or secrets are included in this document.

The original-head accounting is **23 exactly contained**, **1 partial implementation (#122)**,
**1 selective change (#125)**, **2 content-equivalent adaptations (#165 and #171)**, and
**27 deferred original heads**. Exact containment means the original head is a Git ancestor of
an audited retained tip. Content equivalence and selected file reuse are narrower statements.
Stable patch-ID checks did not establish additional whole-PR equivalence. For #122, all three
non-merge delta commits were already contained, while two merge-only commits were not; their
empty combined conflict diffs do not make the original head an ancestor.

For the old platform stack, same-path blob comparisons found selected changed `src/` files
reused in owned `0fda8db`: #51 (7), #56 (1), #57 (4), and #58 (24). These counts overlap and are
not counts of independently retained features. None of the original platform heads is exactly
contained. Other adapted code may exist; this audit does not infer functional equivalence from
similar names or from the presence of older dependencies.

## Disposition of every original open PR

All rows are superseded-closure decisions, applied only after combined CI. Deferred work remains
available in its original branch/history. Its closure will not assert implementation or acceptance.

| PR                                              | Original title                                                                       | Disposition                                 | Retained tip or deferral reason                                                                                                                                                                                               |
| ----------------------------------------------- | ------------------------------------------------------------------------------------ | ------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| [#51](https://github.com/Jiany-S/RAi/pull/51)   | feat: add managed Auth0 identity and secure connected accounts                       | Deferred original head                      | Selected identity/connection schemas, migrations and secret-box files reused through owned `0fda8db` (7 identical changed src/ files); the complete Auth0/connection stack and its unique changes remain deferred under #150. |
| [#52](https://github.com/Jiany-S/RAi/pull/52)   | feat(memory): bounded source extraction and atomic fact review (#47)                 | Deferred original head                      | Unique project-memory extraction and fact-review changes remain on the historical branch; this is outside the first citation-project journey.                                                                                 |
| [#53](https://github.com/Jiany-S/RAi/pull/53)   | feat(workspace): reviewed-source browser journey and secure adapters (#46)           | Deferred original head                      | Historical reviewed-source workspace and secure-adapter journey remains deferred; current host/UI acceptance is tracked by #150.                                                                                              |
| [#54](https://github.com/Jiany-S/RAi/pull/54)   | feat(drive): bounded OAuth and explicitly selected document reader                   | Deferred original head                      | Google Drive OAuth and selected-document reader remain deferred connector breadth; selected authenticated source access needs its own acceptance.                                                                             |
| [#55](https://github.com/Jiany-S/RAi/pull/55)   | docs(microsoft365): audit Selected permission gates and acceptance plan              | Deferred original head                      | Microsoft 365 Selected-permission audit remains historical connector planning; no Microsoft 365 implementation or acceptance is claimed.                                                                                      |
| [#56](https://github.com/Jiany-S/RAi/pull/56)   | feat(documents): owned ingestion, bounded extraction and atomic source versions      | Deferred original head                      | Overleaf ZIP primitive reused through owned `0fda8db` (1 identical changed src/ file); the original ingestion/source-version stack and unique changes remain deferred.                                                        |
| [#57](https://github.com/Jiany-S/RAi/pull/57)   | feat: authenticated remote MCP and secure staging controls                           | Deferred original head                      | Selected MCP authorization schema, migration and error files reused through owned `0fda8db` (4 identical changed src/ files); the complete remote hosting/staging stack remains deferred pending current #150 acceptance.     |
| [#58](https://github.com/Jiany-S/RAi/pull/58)   | Integrate Sprint 3 identity, sources, reviewed workspace and authenticated MCP       | Deferred original head                      | Selected identity, authorization, document/memory/sync schema and primitive files reused through owned `0fda8db` (24 identical changed src/ files); the broad Sprint 3 integration is not imported as a whole.                |
| [#67](https://github.com/Jiany-S/RAi/pull/67)   | docs: substantiate research redirection and frontier comparison design               | Deferred original head                      | Opportunity-discovery research direction is superseded by citation-review scope #141; retain its history without treating it as current citation-review evidence.                                                             |
| [#68](https://github.com/Jiany-S/RAi/pull/68)   | feat(workspace): redesign research workspace UI and widen browser coverage (#46)     | Deferred original head                      | Historical workspace redesign/browser coverage remains deferred; current thin hub and host journeys are owned by #150.                                                                                                        |
| [#69](https://github.com/Jiany-S/RAi/pull/69)   | docs: close Sprint 2 with verified evidence and presenter walkthrough (#38)          | Deferred original head                      | Sprint 2 closeout and presenter evidence remain historical; they do not establish current release readiness.                                                                                                                  |
| [#70](https://github.com/Jiany-S/RAi/pull/70)   | fix(sync): decide due and expiry by the database clock                               | Deferred original head                      | Unique background-sync database-clock fix remains deferred with the historical sync stack; no current acceptance is claimed.                                                                                                  |
| [#71](https://github.com/Jiany-S/RAi/pull/71)   | feat(workspace): readable states, routing and session-safe loading                   | Deferred original head                      | Historical workspace routing/loading refinements remain deferred; current host/UI requirements are tracked by #150.                                                                                                           |
| [#72](https://github.com/Jiany-S/RAi/pull/72)   | test(browser): add security and acceptance journeys for the workspace                | Deferred original head                      | Historical workspace browser/security journeys remain deferred; they do not substitute for tests of the current host.                                                                                                         |
| [#74](https://github.com/Jiany-S/RAi/pull/74)   | fix(providers): fence failed revisions and secure Google Picker tokens               | Deferred original head                      | Unique provider revision-fencing/Google Picker hardening remains deferred with its provider stack; current security acceptance remains required.                                                                              |
| [#121](https://github.com/Jiany-S/RAi/pull/121) | feat(references): OpenAlex and Semantic Scholar resolver adapters                    | Exactly contained                           | Foundation `49d849d`; original resolver head retained in the candidate history.                                                                                                                                               |
| [#122](https://github.com/Jiany-S/RAi/pull/122) | feat(references): record matcher with field-level evidence                           | Partial implementation retained             | All 3 non-merge delta commits are contained through foundation `49d849d`; 2 merge-only commits and the original head are not exact ancestors. No whole-head containment claim.                                                |
| [#123](https://github.com/Jiany-S/RAi/pull/123) | feat(models): vendor-neutral completions and per-paper cost ledger                   | Exactly contained                           | Foundation `49d849d`; original adapter head retained. API mode remains explicit; no implicit host-path inference.                                                                                                             |
| [#125](https://github.com/Jiany-S/RAi/pull/125) | feat(arxiv): paced candidate resolver with recorded Atom fixtures                    | Selective connector acceptance fix retained | Original `8401d9e` was cherry-picked as `bb4844f`. This covers connector acceptance of legacy subject-qualified arXiv IDs only; downstream legacy alias handling remains unconfirmed.                                         |
| [#126](https://github.com/Jiany-S/RAi/pull/126) | feat(connectors): DBLP title/DOI resolver with recorded SPARQL evidence              | Deferred original head                      | Earlier DBLP dependency code is present through foundation; the current branch has an unmatched follow-up that is deferred for a separate scoped connector review. The complete PR is not retained.                           |
| [#128](https://github.com/Jiany-S/RAi/pull/128) | feat(reference-check): seeded error-injection engine (RC-04)                         | Deferred original head                      | Unique legacy error-injection changes remain deferred; any reuse needs explicit control, split and annotation contracts under #145/#112.                                                                                      |
| [#129](https://github.com/Jiany-S/RAi/pull/129) | feat(reference-check): blinding and scrambling engine (RC-05)                        | Deferred original head                      | Unique legacy blinding/scrambling changes remain deferred; current evaluator integration does not import this whole branch.                                                                                                   |
| [#130](https://github.com/Jiany-S/RAi/pull/130) | feat(reference-check): benchmark builder and the first 10 development papers (RC-06) | Deferred original head                      | Legacy first-paper benchmark builder and data follow-up remain deferred; provenance, permission and labels require explicit review under #145/#112.                                                                           |
| [#131](https://github.com/Jiany-S/RAi/pull/131) | feat(grobid): bounded local PDF reference reports                                    | Deferred original head                      | Legacy GROBID PDF reference-report branch remains deferred; current PDF guidance is #146 and does not imply whole-draft PDF review.                                                                                           |
| [#132](https://github.com/Jiany-S/RAi/pull/132) | feat(references): accepted-verdict patches and evidence reports                      | Deferred original head                      | Unique accepted-verdict patch/report changes remain deferred; current edit previews do not constitute import of this whole reference-repair branch.                                                                           |
| [#133](https://github.com/Jiany-S/RAi/pull/133) | feat(references): paper-wide resolution with persistent index observations           | Exactly contained                           | Foundation `49d849d`; original paper-resolution head retained.                                                                                                                                                                |
| [#134](https://github.com/Jiany-S/RAi/pull/134) | feat(reference-check): frozen development parser acceptance (RC-11)                  | Deferred original head                      | Legacy parser-acceptance branch remains deferred with its benchmark prerequisites; current parser checks are not proof that this complete branch was imported.                                                                |
| [#135](https://github.com/Jiany-S/RAi/pull/135) | feat(reference-check): scorer, metrics and sanity systems (RC-20)                    | Deferred original head                      | Unique legacy scorer changes remain deferred; the current evaluator is retained through `1570323`, not by importing the complete old scorer branch.                                                                           |
| [#136](https://github.com/Jiany-S/RAi/pull/136) | test(references): batch randomized Git-apply fixtures on Windows                     | Deferred original head                      | Legacy patch-writer batching change remains deferred with #132; current validation does not make the old branch an ancestor.                                                                                                  |
| [#137](https://github.com/Jiany-S/RAi/pull/137) | feat(references): claim-support judge with verified abstract quotes                  | Exactly contained                           | Foundation `49d849d`; original support-validator head retained; quote validation is not semantic approval.                                                                                                                    |
| [#138](https://github.com/Jiany-S/RAi/pull/138) | feat(references): rank citation swaps with BM25 and support judgments                | Deferred original head                      | Unique advisory citation-swap workflow remains deferred from the first citation-addition workflow; it needs separate evidence and acceptance.                                                                                 |
| [#139](https://github.com/Jiany-S/RAi/pull/139) | feat(references): add draft citation audit MCP tools                                 | Exactly contained                           | Foundation `49d849d`; original audit-tool head retained.                                                                                                                                                                      |
| [#140](https://github.com/Jiany-S/RAi/pull/140) | feat(reference-check): evaluation harness, controls and shortcut audit               | Deferred original head                      | Unique legacy evaluation/generation harness remains deferred; the current evaluator does not import the whole stack or turn cached/synthetic outputs into new quality evidence.                                               |
| [#142](https://github.com/Jiany-S/RAi/pull/142) | Build the host-driven citation-review plugin foundation                              | Exactly contained                           | Foundation `49d849d`, retained through source `dfadb37` and the other integrated tips.                                                                                                                                        |
| [#152](https://github.com/Jiany-S/RAi/pull/152) | Verify existing citations against authorized passages                                | Exactly contained                           | Source `dfadb37`; original cited-claim evidence head retained.                                                                                                                                                                |
| [#153](https://github.com/Jiany-S/RAi/pull/153) | Recognize the arXiv work DOI for an exactly pinned citation                          | Exactly contained                           | Source `dfadb37`; original pinned arXiv DOI-alias head retained.                                                                                                                                                              |
| [#154](https://github.com/Jiany-S/RAi/pull/154) | Follow claim-local references for original-source attribution                        | Exactly contained                           | Source `dfadb37`; original source-follow-up head retained.                                                                                                                                                                    |
| [#155](https://github.com/Jiany-S/RAi/pull/155) | Choose authorized source passages per cited claim                                    | Exactly contained                           | Source `dfadb37`; original explicit passage-selection head retained.                                                                                                                                                          |
| [#156](https://github.com/Jiany-S/RAi/pull/156) | Review whole papers in the API controller through typed context views                | Exactly contained                           | Evaluator `1570323` and study `3e66b4f`; original typed-context head retained.                                                                                                                                                |
| [#157](https://github.com/Jiany-S/RAi/pull/157) | Reject conflicting identifiers before awarding citation recovery                     | Deferred original head                      | Unique conflict-identifier follow-up on the legacy #140 harness remains deferred with that stack; no whole-branch integration is claimed.                                                                                     |
| [#158](https://github.com/Jiany-S/RAi/pull/158) | Add owned citation projects and deterministic PDF/source intake                      | Exactly contained                           | Owned `0fda8db`; original owned-project intake head retained.                                                                                                                                                                 |
| [#160](https://github.com/Jiany-S/RAi/pull/160) | Add citation-review case contracts and an offline scorer                             | Exactly contained                           | Evaluator `1570323` and study `3e66b4f`; original case-contract/scorer head retained.                                                                                                                                         |
| [#161](https://github.com/Jiany-S/RAi/pull/161) | Add a budgeted, offline-tested API runner for citation-review experiments            | Exactly contained                           | Evaluator `1570323` and study `3e66b4f`; original bounded API-runner head retained.                                                                                                                                           |
| [#162](https://github.com/Jiany-S/RAi/pull/162) | Build frozen source snapshots for citation-review runs                               | Exactly contained                           | Evaluator `1570323` and study `3e66b4f`; original source-snapshot head retained.                                                                                                                                              |
| [#163](https://github.com/Jiany-S/RAi/pull/163) | Search the frozen source snapshot with deterministic BM25                            | Exactly contained                           | Evaluator `1570323` and study `3e66b4f`; original deterministic source-search head retained.                                                                                                                                  |
| [#164](https://github.com/Jiany-S/RAi/pull/164) | Score verified citation-review run artifacts end to end                              | Exactly contained                           | Evaluator `1570323` and study `3e66b4f`; original run-artifact scorer head retained.                                                                                                                                          |
| [#165](https://github.com/Jiany-S/RAi/pull/165) | Add the pinned Fairmeta citation template for the development smoke                  | Content-equivalent after adaptation         | Template content retained in current evaluator tip `1570323`; the original PR head is not an exact ancestor.                                                                                                                  |
| [#166](https://github.com/Jiany-S/RAi/pull/166) | Fix experiment cost admission and non-advancing report pages                         | Exactly contained                           | Evaluator `1570323` and study `3e66b4f`; original admission/view fix head retained.                                                                                                                                           |
| [#167](https://github.com/Jiany-S/RAi/pull/167) | Add a frozen citation-support pilot and first ChatGPT results                        | Exactly contained                           | Study `3e66b4f`; original development pilot head and its evidence limits retained.                                                                                                                                            |
| [#168](https://github.com/Jiany-S/RAi/pull/168) | Bind owned source snapshots to bounded host-driven review sessions                   | Exactly contained                           | Owned `0fda8db`; original owned-review bridge head retained.                                                                                                                                                                  |
| [#169](https://github.com/Jiany-S/RAi/pull/169) | Require matching settings before pairing citation-review runs                        | Exactly contained                           | Matched-run `5baa05e`, contained in evaluator `1570323`; original compatibility head retained.                                                                                                                                |
| [#170](https://github.com/Jiany-S/RAi/pull/170) | Evaluate six citation-review workflows and report exploratory results                | Exactly contained                           | Study `3e66b4f`; actual negative-study research code and recorded limitations retained. This is distinct from the synthetic offline rehearsal in #171.                                                                        |
| [#171](https://github.com/Jiany-S/RAi/pull/171) | Rehearse and verify the offline paired citation review                               | Content-equivalent after adaptation         | Offline paired rehearsal retained in evaluator tip `1570323`; the original PR head is not an exact ancestor. Synthetic rehearsal does not replace the actual study in #170.                                                   |
| [#173](https://github.com/Jiany-S/RAi/pull/173) | Add bounded source retrieval and scope-aware citation review                         | Exactly contained                           | Source `dfadb37`; original bounded retrieval/scope-review head retained.                                                                                                                                                      |

## Six active issues after cleanup

The intended board had six active issues, aligned with [the delivery plan](../delivery-plan.md).
These were the continuing work items. PR #174 records the issue-edit receipts and live inventory;
closed historical criteria are implemented only where explicit evidence is linked.

| Issue                                             | Owner        | Continuing scope                                                                                |
| ------------------------------------------------- | ------------ | ----------------------------------------------------------------------------------------------- |
| [#141](https://github.com/Jiany-S/RAi/issues/141) | Jiany / team | Citation-review direction, delivery umbrella and integration decisions                          |
| [#150](https://github.com/Jiany-S/RAi/issues/150) | Jiany        | Canonical host, thin hub, ChatGPT UI, identity/project journey and real-host release acceptance |
| [#144](https://github.com/Jiany-S/RAi/issues/144) | Amir         | Inspectable evidence, owned source integration and citation-reliability boundaries              |
| [#145](https://github.com/Jiany-S/RAi/issues/145) | Jad          | Frozen evaluation, measured comparison, analysis and report; retain the actual negative study   |
| [#112](https://github.com/Jiany-S/RAi/issues/112) | Amir         | Researcher labels/adjudication and authorized real-draft pilot                                  |
| [#146](https://github.com/Jiany-S/RAi/issues/146) | Jiany        | **P1:** bounded PDF review guidance after the complete source-ZIP journey                       |

Of the other 64 original issues, three have concrete completed prerequisites:
[#82](https://github.com/Jiany-S/RAi/issues/82) through merged
[#118](https://github.com/Jiany-S/RAi/pull/118),
[#83](https://github.com/Jiany-S/RAi/issues/83) through merged
[#124](https://github.com/Jiany-S/RAi/pull/124), and
[#84](https://github.com/Jiany-S/RAi/issues/84) through merged
[#117](https://github.com/Jiany-S/RAi/pull/117). The other 61 will be folded into the six active
issues or deferred with links; they must not all be marked implemented. Historical opportunity
discovery, broad connector/workspace stacks, legacy generation harnesses and stretch work remain
deferred unless a continuing issue explicitly adopts a bounded part.

## Completion and evidence boundaries

Local verification of the combined candidate passed 1,832 non-integration tests, 97 PostgreSQL
integration tests and 22 Python study tests, plus formatting, types, lint, build and both current
and retained historical offline rehearsals. The new container smoke also exercised fail-closed
default startup and the actual eight-tool citation MCP catalog/open/report, with no container
network, published ports or private environment forwarding. Exact pushed-head CI is recorded in
PR #174; these engineering checks do not measure citation-review quality.

Cleanup is complete only when PR #174 records combined CI, superseded PR closures and the six-issue
inventory. The canonical PR remains subject to the normal main-branch review and merge gates.
Preserve every old branch and its authorship;
continue development from the candidate, then from main only after its merge is actually recorded.

The eight-tool evaluator, thirteen-tool local source profile and hosted owned-review profile
remain separate capability surfaces until a versioned integration and its checks connect them.
Local stdio/loopback checks do not establish authenticated ChatGPT hosting or remote durability.
The actual negative study retained through #170 is research evidence with its recorded limits;
the offline rehearsal retained from #171 is engineering evidence. Neither synthetic checks nor
this repository cleanup establishes human adjudication, researcher acceptance, whole-draft PDF
review, literature completeness or superior citation-review quality.
