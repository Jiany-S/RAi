# Sprint 2 presenter walkthrough

Target: about five minutes after preparation. Use the committed synthetic replay
and disposable PostgreSQL; the audience sees reproducible engineering behavior.
The [closeout](sprint-2-closeout.md) records the verified baseline and limitations.

## Prepare

Use Node 24+, pnpm 10.32.1 and Docker Linux containers. Run from the repository root:

```sh
pnpm install --frozen-lockfile
pnpm build
pnpm eval:scout --output results/scout-development.json
pnpm demo:rehearsal
```

`pnpm eval:scout` writes the development report to the given path and prints no
report to the terminal; `results/` exists in the checkout and generated reports are
ignored. `pnpm demo:rehearsal` prints one JSON document. Have the development report,
rehearsal output, [Scout platform](scout-platform.md) and
[CI evidence](https://github.com/Jiany-S/RAi/actions/runs/40100164437) ready to show.
Each new run emits its own commit, dirty indicator, hashes, IDs, timestamp and timings;
use its actual values. A checkout with uncommitted changes reports
`workingTreeDirty: true`. The commands need no `.env`, paid API credentials or existing
application database. The rehearsal creates and deletes its own PostgreSQL container.

## Talk track and observable evidence

| Approximate time | Say / show                                                                                                                                                                    | Observable evidence                                                                                                                                                                                                  |
| ---------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| 0:00–0:40        | “A PI needs collaborators whose identity, recent work and fit can be traced to sources. Scout investigates within allowed actions and budgets, then recommends or hands off.” | Project → discovery → author/works investigation → ranked recommendation → durable records. Point to the source/evidence boundary in the platform docs.                                                              |
| 0:40–1:30        | “This run uses a fictional project and strict authored model replay. It tests the shipped workflow; it is not live inference.” Start or show the rehearsal output.            | `commit`, `workingTreeDirty`, `runtime`, fixture hashes and the `transport` field (compiled REST TCP/MCP stdio, disposable PostgreSQL 17). `scout.executionMode` is `offline_replay`.                                |
| 1:30–2:20        | “Both adapters return the same supported ranking. The deterministic comparator shares evidence and guardrails.”                                                               | Successful built-in parity assertions; `scout.status` is `completed`, `scout.ranking`, `steps: 3`, `httpAttempts: 3` (fixture HTTP), `logicalModelAttempts: 3` (replay) and `realNetworkRequests: 0`.                |
| 2:20–3:10        | “Preparing a response is separate from showing it. Display acknowledgment and feedback are explicit and survive reconnect.”                                                   | `responses: 1`, `explicitSyntheticExposures: 1`, `feedback: 1`, `reconnected: true` and `verifiedOutcomes: 0`. The same feedback event is submitted twice and stored once.                                           |
| 3:10–3:50        | “Ownership and version checks still apply after execution.”                                                                                                                   | `historicalStale: true`; the rehearsal asserts stale presentation rejection. `failureChecks` shows 401 missing auth, 404 foreign owner, 400 missing import attestation, `PROVIDER_UNAVAILABLE` and a 404 send route. |
| 3:50–4:30        | “The engineering baseline also preserves Radar, authorized EML, drafting and internal review.”                                                                                | `draft.status` is `pending_review`; `fixtureReview` shows a synthetic internal rejection and replay `APPROVAL_REPLAYED`; injection is stored as untrusted. CI run 40100164437 records 915 tests at `963e7c1`.        |
| 4:30–5:00        | “The development pilot records every scheduled comparison: 7/8 deterministic, 7/8 single-pass replay, 8/8 adaptive replay. The adaptive recovery was scripted.”               | Each `reports` entry in the development report has `summary.taskSuccesses` and `summary.scheduled`; case d8 is the retained outage failure for the fixed arms. `realModelComparisons` is `unmeasured`.               |

The successful rehearsal emits its JSON only after its assertions finish. Explain
which assertions support the summarized output; a field alone is not independent
proof of parity or persistence. Present the table's counts only for the pinned demo
fixtures and actual matching output. Generated IDs refer to disposable records.
Real-model quality and independent expert usefulness remain unmeasured.

## Finish and questions

- For “Did a person approve this?”, explain that the rehearsal uses an explicitly
  synthetic trusted-human fixture (`fixtureReview.scope`). The normal persisted workflow
  stops for the real operator's separate interactive review; this walkthrough scripts no
  human choice.
- For “Is adaptive better?”, show the controlled replay limitation and outage case.
  Refer to separate [paper benchmark](paper-benchmark.md) and
  [SciFact supplement](scifact-supplement.md) reports for their own retrieval tasks.
- For “Does it send outreach?”, show the no-send boundary. Scout recommendations,
  presentations and feedback do not grant authority to communicate externally.
- If a command fails, retain the typed failure and report the demo as incomplete.
  The dated CI output is fallback evidence, clearly labeled as a prior run. Replaying a
  saved export is not a new execution.

Avoid live-provider or real-model flags during this walkthrough. Those require
separate selection and provenance/budget evidence. Do not open final case/label files,
regenerate frozen replays or change scoring to improve the presentation.
