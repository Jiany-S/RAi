# Submission readiness: December 5, 2026

**Professor hands-off gate: NOT PASSED in full.** The repaired live follow-up below completed
**201/201** prepared paragraphs without a Continue prompt. The earlier old-build **0/201**
failure and `oauth_token_invalid_grant` remain recorded as first failures. Independent human
acceptance, new-account onboarding and the complete current-build input matrix remain open.

## Live follow-up and professor examples

Start the tryout with the [professor's quickstart](professor-quickstart.md) and
[two short example ZIPs](../examples/README.md). The [sanitized live receipt](evidence/professor-handoff-20261205.json)
pins deployment `5fc6e16d-f8cd-4dd4-83bd-42a9f946a198` to tracked source `dc24a9b`, including
the audit fixes and merged #217; [required CI 47540522682](https://github.com/Jiany-S/RAi/actions/runs/47540522682)
passed. Migration 0015 completed after a matching history preflight. Temporary operator database
credentials were removed and independently verified absent; web configuration was unchanged.
Health/readiness returned 200 and the live 35-tool catalog exposed single-unit recovery.

The unchanged original technical ZIP then completed in a normal native ChatGPT turn: **201/201**
assessed, **12/12** evidence questions accounted for, five reviewed and seven explicitly unavailable,
zero unchecked. The review window opened, an AI-operated Dismiss saved and survived Refresh.
This run offered no source correction, so accepted-source export is a separate example check.
The approved 24-hour idle / 7-day maximum / 5-second-overlap rotation settings persisted after
reload; the same identity succeeded after **18m26s idle**, beyond the previous 15-minute limit.
Seven-day operation and independent new-user sign-up are not established.

The sections below retain the original audit's version boundaries and first outcomes. They must
be read with this later live follow-up rather than treated as the latest deployment description.

## Start points and version boundaries

- Professor/user setup: [connect RAi in ChatGPT](connect-rai-chatgpt.md). A custom connection was created and the embedded intake rendered on an existing Pro account. Free-plan eligibility, a fresh independent identity, and long-lived renewal are not established.
- Application report: [final technical report](final-technical-report.md).
- Earlier pinned reproduction: [rubric evidence index](rubric-map.md).
- Current code candidate: [PR #216](https://github.com/Jiany-S/RAi/pull/216), source revision `fd348a3`, composing main `8db45dc` (including #209, #210, #211 and #213) with the audit fixes. The original `9476535` base and earlier outcomes remain recorded separately. The final documentation update does not change this tested source.
- Live service observed in the signed-in Railway dashboard: deployment `b51581c6-8543-44d0-bfe7-17f00f82cd5c`, labeled `af6e3afe25d24ac3ae1fbb625a27e8dddec4aa30`, still older than this candidate. This is a dashboard/receipt association, not an independent attestation of every backend byte. Health and readiness returned HTTP 200.

## Official requirements checked

The audit read the original six-page project guide, five-page grading rubric, and eleven-page grading slides from the course project directory. It used Path A, the 13 Application criteria, and the requirement for repo, setup, tests/results, traces/metrics, failure/security analysis, technical report, and poster/live demo. It does not assign a self-awarded grade.

| Criterion                         | Evidence and current limitation                                                                                                                                                                                  |
| --------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| 1. User and workflow              | Technical researchers; manuscript citation verification and approval. [Report §1](final-technical-report.md#1-user-problem-and-acceptance-criteria). Independent researcher observation/pilot remains missing.   |
| 2. Success and user value         | Explicit full journey and acceptance gate. Earlier native controlled export succeeds; latest ordinary full-paper request fails.                                                                                  |
| 3. Agentic design                 | ChatGPT handles semantic review; deterministic code handles boundaries/state; researcher accepts. [Architecture](citation-review-architecture.md), report §§2–3.                                                 |
| 4. Baseline and test design       | Matched supplied-passage and acquisition studies; offline 59-pair replay now published through #213. No overall accuracy advantage or formal equivalence established. Nine-slot three-arm study remains not run. |
| 5. Final task completion          | Controlled native and PostgreSQL end-to-end evidence exists. Ordinary original-paper first attempt is 0/201; unsupervised completion remains blocked.                                                            |
| 6. Tools, state and interface     | Embedded intake, exact evidence, versioned decisions, saved reports, accepted-only export. Native and legacy/local profiles remain distinct.                                                                     |
| 7. Traces and diagnosis           | Versioned public evidence receipts plus sanitized December 5 audit receipt. Private manuscript contents and handles remain outside Git.                                                                          |
| 8. Operating constraint and cost  | Packet/storage/transfer limits and failure outcomes measured. Native billed tokens/cost and cost per successful researcher task remain unknown.                                                                  |
| 9. Failure handling               | [Failure matrix](failure-matrix.md); interrupted upload, stale sources, invalid evidence, source-size regression and auth renewal failure retained.                                                              |
| 10. Security and human control    | [Threat model](threat-model.md), ownership and capability tests, model tools cannot approve. High/critical production advisories patched; lower-severity advisories and institutional retention review remain.   |
| 11. Error analysis and regression | Red/green source regression, legacy budget-reason reopening test, original failed native attempt retained. Semantic adjudication by independent researchers remains missing.                                     |
| 12. Engineering quality           | Strict TypeScript, pinned dependencies, full validation command, protected main/code-owner review. See exact check disposition below.                                                                            |
| 13. Reproducibility and report    | [Final application report](final-technical-report.md), setup route, evidence receipts, existing offline demo. Independent replication and final release acceptance remain open.                                  |

## Audit findings and concrete changes

1. Preserved all reachable original source text within the importer's existing 1,000,000-byte source budget. The original technical ZIP retained 53 file blocks and 204,493 extracted bytes after the local fix. The old 128 KiB ceiling had discarded the end/bibliography. Per-call 24,000-byte and PDF extraction caps did not increase.
2. Integrated the evidence-stop repair and added old-checkpoint coverage: access-unavailable and budget stops cannot authorize corrections; reopening an already blocked legacy proposal shows the actual budget reason.
3. Applied narrow Zod, body-parser, and cross-spawn dependency patches. Production audit high/critical counts moved from 4/1 to 0/0; low/moderate counts remained 6/15.
4. Added a current custom-MCP setup guide and consolidated report/readiness entry points. Older experimental results keep their original dates, data, and limitations.
5. Kept older saved v4 cards compatible with the distinct budget outcome introduced on main: their private app payload uses `unavailable` with the explicit budget reason; stored/model outcomes and traversal retain `budget-limited`. The actual SDK test proves the unchanged service panel fails the old enum and the app payload passes it without enabling acceptance.

## Check disposition

The machine-readable [audit receipt](evidence/submission-audit-20261205.json) is the current result ledger. Full verification is recorded only when the complete command finishes; an interrupted run and focused rerun are labeled separately. No paid model API experiment was run in this audit.

| Check                                          | Observed result                                                                                                                                                                                                                                                 |
| ---------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Focused evidence workflow/client/report checks | 165/165 passed before the final source-size change                                                                                                                                                                                                              |
| New source-size regression                     | Failed before fix; all 5 processor tests passed after fix                                                                                                                                                                                                       |
| Composed current-main regression checks        | 74/74 passed across source processor, exact original-source/legacy excerpt review, evidence workflow and actual SDK continuation/saved-card compatibility                                                                                                       |
| Authorized original ZIP extraction             | 53 files / 204,493 text bytes; no `SOURCE_TEXT_LIMIT`, original input unchanged                                                                                                                                                                                 |
| Real PostgreSQL owned-review journey preflight | 1/1 passed using disposable Docker PostgreSQL                                                                                                                                                                                                                   |
| Integrated source candidate `fd348a3`          | [Full CI 47537889740](https://github.com/Jiany-S/RAi/actions/runs/47537889740) passed: 3,457 TypeScript tests across 237 files, 34 Python study tests, type checking, lint/format, evaluation, build and container checks.                                      |
| Escaped-source persistence regression          | 28/28 real PostgreSQL repository tests passed locally; final CI's 110 integration tests include the new near-budget ZIP persistence/reopen case. Forward migration 0015 permits 8 MiB serialized JSON while source text stays at 1 MiB and PDF text at 128 KiB. |
| Production dependency audit                    | 0 high, 0 critical; 15 moderate, 6 low                                                                                                                                                                                                                          |
| 59-pair scoring replay from PR #213            | Exit 0; reproduced ordinary 48/59 and RAi 47/59, both error recall 28/30                                                                                                                                                                                        |
| Current tracked-tree hygiene                   | 1,041 tracked files / 184 Markdown files inspected by a bounded pattern/link scan; no confirmed credential found. This is not a full security audit or a Git-history scan.                                                                                      |
| Native custom connection                       | Creation/profile/intake passed; later token renewal failed; cached same-account reconnect recovered                                                                                                                                                             |
| Native ordinary original-paper review          | **Failed**, 0/201 assessed; no finished review, decisions or export                                                                                                                                                                                             |

## Release blockers and final submission checks

- Source candidate `fd348a3` passed full required CI. Obtain independent code-owner approval and current-head CI before merging the final documentation update. Apply generated migration 0015 before deploying the larger source-intake code; publish and verify the intended revision before counting native retests as candidate acceptance.
- Repeat normal PDF, original source ZIP, selected TeX dependencies, and authorized GitHub journeys against that deployment. For the full-paper gate, no follow-up Continue, Retry, special hints, or output repair is allowed. Preserve all first outcomes.
- Verify account renewal over the intended tryout interval and independent new-account onboarding. A successful cached reconnect does not clear renewal reliability.
- Complete decisions, Undo, saved reopening, evidence navigation, accepted-only export and unrepaired compile on the ordinary native candidate run. PDF guidance must not claim an edited PDF.
- The owner clarified that the poster belonged to the earlier poster session; a new poster is not a blocker for this final repository handoff. Keep the final presentation and AI-use disclosure with the submission. Final submission upload is outside this repository check and has not been verified.
- Keep the [professor handoff gate](professor-handoff-gate.md) unpassed until the native first-attempt criteria actually pass. Do not promise arbitrary-paper bug-free reliability.
