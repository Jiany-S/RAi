# RD-05 bounded amendment: ResearchWatch state and search adaptation

Proposed November 4, 2026 for #63 with #60/#61/#62/#64/#65 dependencies. This
supplements [rw-study-draft-1](research-watch-evaluation-protocol.md); it does not
replace A-E, change frozen experiments or unlock the existing execution/spend
flags. No model experiment has run. No new infrastructure is required to test the
[four-layer contract](research-watch-interface.md).

## Smallest useful experiment

After scope/labels/consent approval, use one public-safe project family, four
sequential weekly release windows, three repetitions and four conditions below:
48 window outputs, or 12 complete independent timelines. This is a feasibility
probe; repetitions/windows do not create independent project families or prove
general utility. Start with archived public releases and human-authored approved
events; do not wait for daily production monitoring or collect private research.

| Condition         | Treatment                                                                                            | Fair-access rule                                                                                                                                                                                    |
| ----------------- | ---------------------------------------------------------------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| M0 static         | Protected watch and fixed development-selected query playbook; no durable dedup/presentation policy. | Receives the same raw pre-clock history and current constraint events; may reason about them in the current call. Its lack of a persistent state policy is the stated ablation, not hidden history. |
| M1 structured     | Same fixed playbook plus typed sightings/version/dismissal ledger and persistent dedup.              | Same underlying facts/sources/time/total resources; structured storage is not exclusive knowledge.                                                                                                  |
| M2 adaptive       | M1 plus bounded evidence-backed strategy revisions inside protected intent/policy.                   | Every revision proposal/validation/activation/rollback consumes budget and is logged. No extra source, model or hidden feedback.                                                                    |
| F strong frontier | Strong prompted same-model baseline with equivalent project, history, notes and source/tool access.  | May verify, dedup, maintain notes and adapt queries within the same bounds. Do not prohibit adaptation simply to make M2 win.                                                                       |

M2 minus M1 is the primary adaptation contrast. M1 minus M0 diagnoses persistent
history/dedup policy; M2 versus F tests value beyond an equivalent-context frontier
workflow. Map M2 to the existing D candidate and F to the strongest eligible
development-reviewed baseline; do not claim these are the same frozen A-E runs.
M0 is a mechanism ablation and cannot be the sole comparator.

M2 and F need the same explicitly approved activation policy, or the same
human-review process with its time charged. Propose-only suggestions that were
never activated cannot be reported as an adaptive-search treatment. An initial
free event/playbook replay can check invariants; it cannot measure LLM benefit.

Freeze a release timeline before execution. Include a no-change window, a
duplicate/new-version sighting, an explicit dismissal, and a professor-approved
constraint update effective at a stated window. These are proposed test events,
not observed user actions. Give all arms the exact same events at the same
simulated time. Each repetition starts fresh; keep state within its own timeline.
Human feedback is either the same predeclared replay for all or a separately
studied intervention; it cannot be selectively supplied to M2 from earlier outputs.

Use one model/revision, corpus/rights snapshot, cadence, notes allowance and total
budget envelope. Charge warm-up, maintenance, revision generation/checking,
retrieval, retries and final briefing, including human strategy-review time.
Unused budget is reported; no requirement to waste tokens. Current authorization
is USD 0 paid inference/API spend. The main protocol's illustrative cap already
needs adequacy review; this amendment neither raises nor spends it.

## Records and decision metrics

| Measure                      | Required denominator / interpretation                                                                                                                                                                                                                                                                    |
| ---------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Useful discoveries           | Existing expert-validated worthwhile lead count V per fixed five-slot scheduled output; failures/empty outputs zero, missing expert scores unknown/bounded. Distinct method connections, not clicks or matching hidden prose.                                                                            |
| Important-publication recall | Independent experts label a frozen pool before outputs are seen; retrieve eligible relevant works / all eligible labelled important works in that window. Also report labelled-pool coverage and excluded/unknown dates. Unjudged papers are not negatives; zero eligible positives => recall undefined. |
| Duplicate/irrelevant burden  | Repeated already-presented/dismissed connection slots and expert-irrelevant slots / five scheduled slots; report missing feedback and justified material-change resurfacing separately.                                                                                                                  |
| Detection delay              | First correct surfacing minus independently supported first eligible public/release availability; track index lag separately. Undetected important works are right-censored/misses, not removed from a fast-detection average.                                                                           |
| Objective fidelity/drift     | Expert checklist against unchanged intent/exclusions/targets for every active query revision and output; count unauthorized scope/filter changes and explain ambiguous synonym cases. A model's self-rating is not truth.                                                                                |
| Constraint changes           | Stale-strategy activations, post-update constraint violations and time to a valid revised strategy; compare the same effective-time events.                                                                                                                                                              |
| Resources/review effort      | All-attempt usage, total cost/unknown charges, latency and professor/operator review/correction minutes, including approval of revised queries.                                                                                                                                                          |

Two independent qualified reviewers assess utility, source correctness and fidelity
blind to condition; keep original disagreements and unresolved labels. Chronology
and redaction use [RD-03 gates](rd03-leakage-audit.md). A source that names a hidden
answer remains contaminated even if the strategy adapting to it looks successful.

**Proposed feasibility continuation rule, to agree before outcomes:** M2 exceeds
M1 by >=0.5 valid leads per five-slot output on this timeline, with no critical
source error, no unauthorized intent change, no worse important-paper recall and
resources within a reviewed cap; F must also be competitive under equal history.
This warrants a larger independent study only. If M1 matches M2, keep fixed queries
plus dedup. If F matches M2 with less effort, prefer the simpler frontier workflow.
Negative or ambiguous results do not justify a memory framework or more agents.

The only material amendment is this longitudinal mechanism test and the four-layer
state/adaptation log. A-E prompts, primary endpoints, protected benchmark freezes
and `rw-study-draft-1` configuration remain unchanged. Before execution, give the
amendment its own approved version/hash and resolve the same model/source/reviewer/
budget requirements. Jad reviews UX/feedback/effort/fidelity presentation; Amir
reviews the source timeline, dates, versions, relevance pool and leakage; Jiany
reviews parity/authority/accounting. No approval or trial result is implied here.
