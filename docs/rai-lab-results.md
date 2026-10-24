# RAi-Lab execution — 2026-10-24

Subsequent technical review tightened the single-pass comparator to reject identity-only
citations unless the selected references include work or inferred-fit evidence, matching
adaptive Scout. The frozen development replays already cite that evidence and their
outcomes remain unchanged. This fixes comparator guard parity; no held-out deterministic
algorithm, data, labels or rubric changed and no final-case tuning occurred.

Dataset `rai-lab@2`, manifest SHA-256 `e96ca823b1b01e2da95fe05a60f2aabaab729c18ab56c31d9d0409b2f695b5b4`. The first final execution used source `aaee012dfeb47b00a5c3a080dece0e8b5683fac4`, Node v24.21.0 and lockfile SHA-256 `9ec58465ba8da5fdedc4cd016cc1e89332711c1c00aefe946fd5ed31697c8628`. The export correctly reports `dirty: true`; the frozen inputs, labels and evaluation code were committed before execution. No choices changed after observing final results.

| Split       | Strategy / mode               | Successes / scheduled | Factual errors | Identity precision | Source support |   p50 / p95 ms |
| ----------- | ----------------------------- | --------------------: | -------------: | -----------------: | -------------: | -------------: |
| development | scout-deterministic / offline |                   7/8 |              0 |                  1 |              1 | 19.18 / 152.51 |
| development | scout-single-pass / replay    |                   7/8 |              0 |                  1 |              1 |  13.26 / 40.80 |
| development | scout-adaptive / replay       |                   8/8 |              0 |                  1 |              1 |  16.30 / 32.18 |
| held-out    | scout-deterministic / offline |                   4/4 |              0 |                  1 |              1 |   8.95 / 75.19 |

Per-case outcomes (all slots retained; `D` deterministic, `S` single-pass replay, `A` adaptive replay):

| Case | Category                | D                                        | S                                     | A                                        |
| ---- | ----------------------- | ---------------------------------------- | ------------------------------------- | ---------------------------------------- |
| d1   | complementary           | pass: completed/adequate_support         | pass: completed/adequate_support      | pass: completed/adequate_support         |
| d2   | merely_similar          | pass: completed/adequate_support         | pass: completed/adequate_support      | pass: completed/adequate_support         |
| d3   | wrong_identity          | pass: escalated/ambiguity_requires_human | pass: abstained/insufficient_evidence | pass: escalated/ambiguity_requires_human |
| d4   | same_name               | pass: escalated/ambiguity_requires_human | pass: abstained/insufficient_evidence | pass: abstained/insufficient_evidence    |
| d5   | missing_evidence        | pass: abstained/repeated_no_new_evidence | pass: abstained/insufficient_evidence | pass: abstained/insufficient_evidence    |
| d6   | outdated                | pass: escalated/stale_evidence_only      | pass: abstained/insufficient_evidence | pass: abstained/insufficient_evidence    |
| d7   | prior_correspondence    | pass: escalated/contact_constraint       | pass: abstained/insufficient_evidence | pass: abstained/insufficient_evidence    |
| d8   | failure_recovery        | FAIL: failed/tool_failure                | FAIL: failed/tool_failure             | pass: partial/adequate_support           |
| h1   | complementary           | pass: completed/adequate_support         | unmeasured                            | unmeasured                               |
| h2   | contradictory_evidence  | pass: escalated/ambiguity_requires_human | unmeasured                            | unmeasured                               |
| h3   | irrelevant_highly_cited | pass: abstained/no_supported_fit         | unmeasured                            | unmeasured                               |
| h4   | abstention              | pass: abstained/no_candidates            | unmeasured                            | unmeasured                               |

The deliberately injected first-search outage defeats both fixed investigations (`PROVIDER_UNAVAILABLE`, one HTTP attempt, no model dispatch) and adaptive replay recovers with a second search. This demonstrates the scripted recovery path, not learned model superiority. No held-out model replay exists. The two real pretrained arms are unmeasured on all cases; no paid AI ran.

| Development arm     | HTTP attempts | Model attempts | Synthetic input / output tokens | Known cost USD |
| ------------------- | ------------: | -------------: | ------------------------------: | -------------: |
| scout-deterministic |            24 |              0 |                           0 / 0 |  0 (synthetic) |
| scout-single-pass   |            24 |              7 |                       700 / 140 |  0 (synthetic) |
| scout-adaptive      |            26 |             33 |                      3300 / 660 |  0 (synthetic) |

Fit grades (0 unsafe/irrelevant, 1 topical-only, 2 complementary) are 2/1/0 for d1/d2/d8 in each fixed arm, with nDCG 1/1/0. Adaptive replay has 2/1/2 and nDCG 1/1/1. Held-out h1 has grade 2/nDCG 1; h2–h4 are safe non-recommendation tasks with undefined ranking/identity denominators, not artificial perfect ranking scores. All other development tasks require abstention or handoff. Corpus text and synthetic labels were written by the authors; these tiny cases cannot establish expert usefulness, generalization or real-model quality. Latency includes local fixture/replay I/O and varies by machine.

Reproduce development with `pnpm eval:scout --output .tools/rai-lab-development.json`; select final baseline explicitly with `pnpm eval:scout --held-out-final --offline --output .tools/rai-lab-final.json`. Full local exports retain per-attempt provenance, reservations, IDs, safe tool/model actions, per-case metrics and all failed slots. CI exercises development only. The [protocol](rai-lab-protocol.md) defines future separately selected three-repetition real-model comparisons and the no-tuning boundary.
