# Sprint 2 closeout — 2026-10-24

Sprint 2's implementation and controlled evaluation deliverables are merged at main
`963e7c1faf14e5f78ebedd04ca7c95f50612aff5`, and issues #22–#28 are closed. Documentation
follow-up [#38](https://github.com/Jiany-S/RAi/issues/38) supplies this closeout and the
[presenter walkthrough](sprint-2-demo.md). [Milestone 2](https://github.com/Jiany-S/RAi/milestone/2)
was reopened solely for that documentation follow-up and remains open while #38 is open.
The [initial plan](sprint-2.md) remains a historical design and allocation record.

Main has since moved to the [Sprint 3 plan](sprint-3.md) (PR
[#50](https://github.com/Jiany-S/RAi/pull/50), merged as `b39bd55`). That change added only
the plan and a README entry point; the Sprint 2 evidence below still describes `963e7c1`.

## Accepted deliverables

| Issue                                           | Shipped scope                                                                                                                                                       | Merged PRs / evidence                                                                                                                                                                      |
| ----------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| [#22](https://github.com/Jiany-S/RAi/issues/22) | Owned run/step/candidate/ranking records; separate prepared responses, explicit presentations, feedback and verified outcomes                                       | [#35](https://github.com/Jiany-S/RAi/pull/35), [storage lifecycle](scout-platform.md#lifecycle-and-transaction-boundaries), additive migration 0004                                        |
| [#23](https://github.com/Jiany-S/RAi/issues/23) | Bounded researcher discovery, canonical IDs, source-backed identity/works and partial/failure reporting                                                             | [#33](https://github.com/Jiany-S/RAi/pull/33), [provider contract](researcher-discovery.md)                                                                                                |
| [#24](https://github.com/Jiany-S/RAi/issues/24) | Deterministic and adaptive Scout, evidence-dependent allowed actions, central attempt/time/token/spend ceilings, uncertainty/handoff and strict development replays | [#30](https://github.com/Jiany-S/RAi/pull/30), [Scout core](scout.md)                                                                                                                      |
| [#25](https://github.com/Jiany-S/RAi/issues/25) | Owner/version-checked REST/MCP execution and persisted read/presentation/feedback/delete operations                                                                 | [#35](https://github.com/Jiany-S/RAi/pull/35), [API contract](api-contracts.md), [platform](scout-platform.md)                                                                             |
| [#26](https://github.com/Jiany-S/RAi/issues/26) | Shared all-attempt/unknown-usage evaluation contract; frozen real-paper keyword/BM25 pilot; coordinator-approved development/validation supplement                  | [#31](https://github.com/Jiany-S/RAi/pull/31), [#32](https://github.com/Jiany-S/RAi/pull/32), [#34](https://github.com/Jiany-S/RAi/pull/34), [#37](https://github.com/Jiany-S/RAi/pull/37) |
| [#27](https://github.com/Jiany-S/RAi/issues/27) | Frozen twelve-case synthetic Scout pilot, guarded scoring and deterministic/single-pass/adaptive comparators with isolated splits                                   | [#36](https://github.com/Jiany-S/RAi/pull/36), [protocol](rai-lab-protocol.md), [published outcomes](rai-lab-results.md)                                                                   |
| [#28](https://github.com/Jiany-S/RAi/issues/28) | Compiled REST TCP/MCP stdio Scout chain, persistence after reconnect, explicit synthetic presentation/feedback, and Sprint 1 regressions                            | [#35](https://github.com/Jiany-S/RAi/pull/35), [demo plan](demo-plan.md), `scripts/demo-scout.mjs`                                                                                         |

PR links preserve actual authorship, review and merge history. GitHub records approving
reviews on #30–#34. #35–#37 were merged with review comments but no recorded approving
review. This closeout adds no teammate sign-off or new operator approval. The SciFact
supplement for #26 was approved by the coordinator with explicitly documented limitations
([supplement protocol](scifact-supplement.md)); issue closure is not a stronger scientific
claim.

## Verification and provenance

[Exact-main CI run 40100164437](https://github.com/Jiany-S/RAi/actions/runs/40100164437)
(push to `main` at `963e7c1`, 2026-10-24) passed with Node v24.21.0 and locked pnpm 10.32.1.
Counts below are taken from that run's log:

| Check                                 | Observed result                             |
| ------------------------------------- | ------------------------------------------- |
| Unit                                  | 665 passed (41 files)                       |
| E2E                                   | 12 passed (5 files)                         |
| Security                              | 61 passed (10 files)                        |
| Failure cases                         | 119 passed (7 files)                        |
| PostgreSQL integration                | 58 passed (5 files)                         |
| Total                                 | **915 passed: 857 default + 58 PostgreSQL** |
| Typecheck / lint / strict formatting  | Passed                                      |
| Synthetic parity smoke                | 4/4; plumbing evidence                      |
| Build and compiled REST/MCP rehearsal | Passed                                      |

Later CI runs report the same 915 tests and passing rehearsal for documentation-only
revisions: [run 40110263193](https://github.com/Jiany-S/RAi/actions/runs/40110263193) on
the original closeout head `e0ab4d4` (PR [#39](https://github.com/Jiany-S/RAi/pull/39),
closed unmerged) and [run 41318301396](https://github.com/Jiany-S/RAi/actions/runs/41318301396)
on main `b39bd55`. They are not new runtime evidence; no runtime code changed between
these revisions.

The compiled rehearsal in CI run 40100164437 reported `commit` `963e7c1…`,
`workingTreeDirty: false`, `runtime` `v24.21.0`, timestamp `2026-10-24T13:56:11.961Z` and
`elapsedMs` 9205. Its transport field states actual compiled REST TCP and MCP stdio
processes with disposable PostgreSQL 17. The rehearsal asserts:

- Equal Scout recommendations, evidence and terminal status across adapters;
  deterministic scientific-result comparison with zero baseline model attempts.
- Durable records, one explicit synthetic presentation, feedback submitted twice with
  the same event ID and stored once, and reread after closing/reconnecting the MCP client.
- Historical output after a profile edit, rejection of a stale presentation
  (`STALE_PROJECT`), foreign ownership, unauthenticated calls and missing import
  authorization.
- Existing Radar/EML/draft/review behavior, consumed-decision replay rejection
  (`APPROVAL_REPLAYED`), unavailable-model errors, untrusted injection and absence of a
  send route.

Its `scout` block reported `executionMode: offline_replay`, three fixture HTTP attempts
(`httpAttempts`), three logical replay model attempts (`logicalModelAttempts`),
`realNetworkRequests: 0`, three steps, one prepared response, one synthetic exposure,
one feedback event and **zero verified outcomes**. Disposable records are deleted on exit.

Development evaluation is published in [RAi-Lab results](rai-lab-results.md) for dataset
`rai-lab@2`. All 24 scheduled development comparisons are recorded:

| Strategy                                 | Controlled task successes | Scheduled |
| ---------------------------------------- | ------------------------- | --------- |
| Deterministic                            | 7                         | 8         |
| Fixed investigation / single-pass replay | 7                         | 8         |
| Adaptive replay                          | 8                         | 8         |

The deliberately injected search outage (case d8) remains a failure for the two fixed
investigations; the authored adaptive replay performs a second search and recovers.
That scripted difference demonstrates recovery mechanics, not learned superiority.
No data, rubric, prompts or policies were changed from these results. The published
results also retain the separately selected deterministic held-out baseline (4/4); this
closeout did not rerun it or inspect its case/label files. The CI workflow has no
`pnpm eval:scout` step; it is a separate command.

PR #39's description also reported a separate local clean-checkout rehearsal and
development comparison. Their raw exports were machine-local and are not in the
repository, so their timings and environment details are not used as evidence here.

## Evaluation scope and limits

- RAi-Lab uses author-written synthetic evidence and judgments, eight development
  cases and four separately gated final cases. Author knowledge and small sample
  size limit conclusions. Strict replay is not real pretrained inference; real-model
  comparisons and independent expert usefulness remain **unmeasured**.
- The [ScholarCatalyst pilot](paper-benchmark.md#execution-evidence) reports all 16
  frozen keyword/BM25 slots over its shared pool. Its inspiration judgments and
  upstream final-test provenance are kept separate from topical relevance and
  development data; the closeout neither reacquired nor rescored them.
- The [SciFact supplement](scifact-supplement.md) reports all 32 scheduled
  development/validation slots. [Results](scifact-results.md) retain queries with
  no annotated evidence and the validation tie. Biomedical evidence retrieval,
  origin-proxy grouping and unverified person/temporal isolation do not establish
  PI collaborator usefulness or remove the ScholarCatalyst limitations.
- Presentation acknowledgment, delivery, ratings and verified outcomes have separate
  records. The rehearsal's simulated human channel is not an actual human review,
  and synthetic feedback is not independent expert assessment.
- Optional live discovery, real-model latency/tokens/cost, a new built application
  image and deployment-specific hardening were not measured by this closeout.
  Sprint 1's earlier operator/image evidence remains in its [own closeout](sprint-1-closeout.md).

## Reproduction and handoff

From a clean repository checkout with Node 24+, pnpm 10.32.1 and Docker Linux containers:

```sh
pnpm install --frozen-lockfile
pnpm verify
pnpm eval:scout --output results/scout-development.json
pnpm build
pnpm demo:rehearsal
```

`pnpm verify` includes static checks, formatting, default/PostgreSQL suites, smoke and
build. Its `format:check` step expects LF line endings; on a Windows checkout with
CRLF conversion it reports every file, so use an LF checkout or run Prettier with
`--end-of-line auto`. `pnpm eval:scout` prints no report to the terminal and writes it
to the `--output` path; generated files under `results/` are ignored by Git. The
compiled rehearsal runs from `dist/` (built by `pnpm build`) and prints one JSON
document after its assertions pass. These commands use
no paid model or live provider. Acquisition and final-evaluation commands are
documented in their individual protocols and are not part of this sequence. A new run
reports its own commit, dirty indicator, IDs, timestamps and timings.

Real-model Scout comparison and independent usefulness assessment remain deferred.
The [Sprint 3 plan](sprint-3.md) is platform work and does not schedule them; it also
does not authorize inference or new evaluation. Deployment-specific hardening is Sprint
3 planned work and is unverified. The [failure matrix](failure-matrix.md) and
[rubric map](rubric-map.md) identify the current evidence and remaining boundaries.
A presenter must follow the actual course requirements before submission; this record
asserts no grade or credit award.
