# Sprint 2 closeout — 2026-10-24

Sprint 2's implementation and controlled evaluation deliverables are merged.
[Milestone 2](https://github.com/Jiany-S/RAi/milestone/2) and issues #22–#28 are closed.
This record consolidates evidence at accepted main
`963e7c1faf14e5f78ebedd04ca7c95f50612aff5`; documentation follow-up
[#38](https://github.com/Jiany-S/RAi/issues/38) supplies this closeout and the
[presenter walkthrough](sprint-2-demo.md). The [initial plan](sprint-2.md) remains a
historical design and allocation record.

## Accepted deliverables

| Issue                                           | Shipped scope                                                                                                                                                       | Accepted PRs / evidence                                                                                                                                                                    |
| ----------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| [#22](https://github.com/Jiany-S/RAi/issues/22) | Owned run/step/candidate/ranking records; separate prepared responses, explicit presentations, feedback and verified outcomes                                       | [#35](https://github.com/Jiany-S/RAi/pull/35), [storage lifecycle](scout-platform.md#lifecycle-and-transaction-boundaries), additive migration 0004                                        |
| [#23](https://github.com/Jiany-S/RAi/issues/23) | Bounded researcher discovery, canonical IDs, source-backed identity/works and partial/failure reporting                                                             | [#33](https://github.com/Jiany-S/RAi/pull/33), [provider contract](researcher-discovery.md)                                                                                                |
| [#24](https://github.com/Jiany-S/RAi/issues/24) | Deterministic and adaptive Scout, evidence-dependent allowed actions, central attempt/time/token/spend ceilings, uncertainty/handoff and strict development replays | [#30](https://github.com/Jiany-S/RAi/pull/30), [Scout core](scout.md)                                                                                                                      |
| [#25](https://github.com/Jiany-S/RAi/issues/25) | Owner/version-checked REST/MCP execution and persisted read/presentation/feedback/delete operations                                                                 | [#35](https://github.com/Jiany-S/RAi/pull/35), [API contract](api-contracts.md), [platform](scout-platform.md)                                                                             |
| [#26](https://github.com/Jiany-S/RAi/issues/26) | Shared all-attempt/unknown-usage evaluation contract; frozen real-paper keyword/BM25 pilot; separately approved development/validation supplement                   | [#31](https://github.com/Jiany-S/RAi/pull/31), [#32](https://github.com/Jiany-S/RAi/pull/32), [#34](https://github.com/Jiany-S/RAi/pull/34), [#37](https://github.com/Jiany-S/RAi/pull/37) |
| [#27](https://github.com/Jiany-S/RAi/issues/27) | Frozen twelve-case synthetic Scout pilot, guarded scoring and deterministic/single-pass/adaptive comparators with isolated splits                                   | [#36](https://github.com/Jiany-S/RAi/pull/36), [protocol](rai-lab-protocol.md), [published outcomes](rai-lab-results.md)                                                                   |
| [#28](https://github.com/Jiany-S/RAi/issues/28) | Compiled REST TCP/MCP stdio Scout chain, persistence after reconnect, explicit synthetic presentation/feedback, and Sprint 1 regressions                            | [#35](https://github.com/Jiany-S/RAi/pull/35), [demo plan](demo-plan.md), `scripts/demo-scout.mjs`                                                                                         |

PR links preserve actual authorship, review and merge history. This closeout adds no
teammate sign-off or new operator approval. The dataset decision for #26 accepted
explicitly documented limitations; issue closure is not a stronger scientific claim.

## Verification and provenance

[Exact-main CI run 40100164437](https://github.com/Jiany-S/RAi/actions/runs/40100164437)
passed at `963e7c1` on 2026-10-24 with Node 24 and locked pnpm 10.32.1:

| Check                                 | Observed result                             |
| ------------------------------------- | ------------------------------------------- |
| Unit                                  | 665 passed                                  |
| E2E                                   | 12 passed                                   |
| Security                              | 61 passed                                   |
| Failure cases                         | 119 passed                                  |
| PostgreSQL integration                | 58 passed                                   |
| Total                                 | **915 passed: 857 default + 58 PostgreSQL** |
| Typecheck / lint / strict formatting  | Passed                                      |
| Synthetic parity smoke                | 4/4; plumbing evidence                      |
| Build and compiled REST/MCP rehearsal | Passed                                      |

Independent local checks used the same clean revision, Node **24.21.0**, pnpm
**10.32.1**, Docker **29.2.0** and disposable PostgreSQL **17**. Build passed.
Development evaluation recorded all 24 scheduled comparisons:

| Strategy                                 | Controlled task successes | Scheduled |
| ---------------------------------------- | ------------------------- | --------- |
| Deterministic                            | 7                         | 8         |
| Fixed investigation / single-pass replay | 7                         | 8         |
| Adaptive replay                          | 8                         | 8         |

The deliberately injected search outage remains a failure for the two fixed
investigations; the authored adaptive replay performs a second search and recovers.
That scripted difference demonstrates recovery mechanics, not learned superiority.
No data, rubric, prompts or policies were changed from these results. The published
[RAi-Lab results](rai-lab-results.md) retain the earlier separately selected final
evaluation; this closeout did not rerun it or inspect its case/label files.

The clean local compiled rehearsal completed at **2026-10-24T15:57:05.251Z** in
**38.466 seconds**. Actual REST TCP and MCP stdio processes exercised:

- Equal Scout recommendations, evidence and terminal status across adapters;
  deterministic scientific-result comparison with zero baseline model attempts.
- Awaited durable records, one explicit synthetic presentation, idempotent feedback
  and reread after closing/reconnecting the MCP client/database pool.
- Historical output after a profile edit and rejection of stale presentation,
  foreign ownership, unauthenticated calls and missing import authorization.
- Existing Radar/EML/draft/review behavior, consumed-decision replay rejection,
  unavailable-model errors, untrusted injection and absence of sending capabilities.

Scout recorded three logical HTTP attempts and three replay model attempts, with
zero real provider network requests. The output contained three steps, one prepared
response, one synthetic exposure, one feedback event and **zero verified outcomes**.
All disposable records were removed on exit. Runtime `.env`, operator credentials
and existing application databases were not used. Initial attempts made while Docker
was unavailable did not reach application checks and are not counted as passing runs.

Local raw exports are ignored and machine-specific: `.tools/main-scout-development.json`
and `.tools/main-rehearsal-docker-ready.log` in the verification checkout. The rehearsal
export includes commit/dirty status, runner/fixture hashes, runtime, elapsed time and
individual safe outcomes; these files are not required to reproduce the run. Both
checkouts were clean after these baseline checks. CI on the closeout PR validates its
own documentation revision separately; the baseline counts above are not a claim that
an uncommitted or later revision was the source of those historical runs.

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
  records. The rehearsal's simulated human channel is not a new actual human review,
  and synthetic feedback is not independent expert assessment.
- Optional live discovery, real-model latency/tokens/cost, a new built application
  image and deployment-specific hardening were not measured by this closeout.
  Sprint 1's earlier operator/image evidence remains in its [own closeout](sprint-1-closeout.md).

## Reproduction and handoff

From a clean repository checkout with Node 24+, pnpm 10.32.1 and Docker Linux containers:

```sh
pnpm install --frozen-lockfile
pnpm format
pnpm verify
pnpm eval:scout
pnpm demo:rehearsal
```

`pnpm verify` includes static checks, formatting, default/PostgreSQL suites, smoke and
build. Scout evaluation and the compiled rehearsal are separate commands; CI also
runs the rehearsal after build. These default commands use no paid model or live
provider. Acquisition and final-evaluation commands are documented in their individual
protocols and are not part of this closeout reproduction sequence.

Next work should start from the accepted engineering baseline: a separately selected,
budgeted real-model development comparison and independent usefulness assessment,
followed by evidence-driven hardening. These are future work, not authorized inference
or a Sprint 3 commitment. The [failure matrix](failure-matrix.md) and
[rubric map](rubric-map.md) identify the current evidence and remaining boundaries.
Development and this documentation were AI-assisted; no course-specific disclosure
form or submission policy has been supplied. A presenter must follow the actual course
requirements before submission; this record asserts no grade or credit award.
