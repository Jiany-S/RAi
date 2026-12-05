# December 5 delivery plan

Current submission audit: [readiness checklist](submission-readiness-20261205.md) and
[application report](final-technical-report.md). The ordering and open milestones below are the
earlier delivery plan, not proof of the current deployed revision. Main now includes #209;
the unsupervised professor handoff gate is still unpassed.

Canonical board: [#141](https://github.com/Jiany-S/RAi/issues/141). Consolidated candidate:
[#174](https://github.com/Jiany-S/RAi/pull/174), `codex/dec5-release-consolidation`, then main after
the required checks and independent approving review. Preserve original branches and frozen runs.
The December 1 consolidation brings #175–#183 into that candidate, including Jad's #176;
use [the containment record](repo-consolidation.md) instead of continuing the old PR stack.

## Product outcome

A researcher imports/selects a supported manuscript, reviews missing and questionable citations
with inspectable evidence and explicit limits, inspects proposed corrections, and exports guidance.
ChatGPT reasons; deterministic tools track scope, provenance, coverage and revisions. Researcher
decisions remain a separate authenticated channel. No implicit backend model or user model key.

The primary complete journey starts with source ZIP/LaTeX/BibTeX. PDF is retained as a read-only
review requirement, with page/quote guidance and honest extraction coverage. Its existing intake
is not yet whole-draft citation review. Do not delay the first complete source journey for live
Overleaf/GitHub synchronization or new browser/history integrations.

## Active ownership

| Issue                                             | Owner   | Next reviewable result                                                                                                                                              |
| ------------------------------------------------- | ------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| [#150](https://github.com/Jiany-S/RAi/issues/150) | Jiany-S | One authenticated account/project/import/review/evidence/decision/export journey on the actual target ChatGPT account; focused review UI and repeatable launch      |
| [#144](https://github.com/Jiany-S/RAi/issues/144) | AmzBG   | Connect the owned source lifecycle to gap and cited-source evidence, with authorized retrieval, explicit scope, exact versions and one confirmed formatting profile |
| [#145](https://github.com/Jiany-S/RAi/issues/145) | Jadjnm  | Execute a frozen fair comparison; retain failures, per-type results and actual/unknown costs; produce reproducible results/report/poster evidence                   |
| [#112](https://github.com/Jiany-S/RAi/issues/112) | AmzBG   | Adjudicated citation cases and one authorized real-draft pilot with genuine accepted/edited/rejected outcomes and review time                                       |
| [#146](https://github.com/Jiany-S/RAi/issues/146) | Jiany-S | Bounded read-only PDF review with validated page/quote anchors, after the first source-ZIP path works                                                               |
| [#141](https://github.com/Jiany-S/RAi/issues/141) | Jiany-S | Release integration, acceptance evidence and final submission checklist                                                                                             |

Older overlapping issues are consolidated into these owners; closing them does not certify
unfinished acceptance criteria. Historical PR retention is in [the audit](repo-consolidation.md).

## Integration order and contracts

1. Review and validate the consolidated candidate, then merge through normal protection.
2. Jiany stabilizes account/native-file handoff and the focused UI on the owned snapshot contract.
3. Amir binds both gap and cited-evidence paths to the same owner, source grant, snapshot and
   revision lifecycle. Check authority before/after asynchronous reads. The independently frozen
   local corpus port must not become a hosted revocation claim without this composition.
4. Agree on one versioned tool/source/report profile for the live evaluation. Jad adapts the
   controller and scorer to that profile, freezes inputs/instructions/settings and runs it.
5. Record actual-account acceptance, researcher pilot evidence, a real failure, and reproduction
   from a clean checkout. Keep PDF as a separate, explicitly measured input capability.

These current profiles are **not interchangeable**:

| Profile                | Implemented boundary                                                 | Remaining work                                                         |
| ---------------------- | -------------------------------------------------------------------- | ---------------------------------------------------------------------- |
| Local review core      | Eight review tools, loopback decisions, generic previews             | Does not establish authenticated remote ownership                      |
| Local source extension | Thirteen tools, `rai-source-snapshot@1`, trusted selected corpus     | Bind to owned hosted source/decision lifecycle                         |
| Hosted project/review  | Owned intake/catalog plus source-ZIP paragraph triage                | Cited evidence, decisions and saved reports are separate gates         |
| API/offline evaluator  | Eight-tool controller, `citation-review-sources@1`, Fairmeta fixture | Versioned adaptation before evaluating the newer source/hosted profile |

## Evaluation and research decisions

Use a competent baseline. Separate ordinary-file GPT, generic tools, and tools plus RAi guidance;
match model/source/budget where required and report remaining access/compute confounds. One
paragraph sweep plus targeted evidence checks is the current policy; extra critic/passes are
development hypotheses, not automatic additions.

The earlier prompt study found no demonstrated improvement. Preserve its reports, code, first
outputs and failed captures. The new three-family study has 13 provisional targets/controls,
including only two citation-needed cases: it starts testing, not broad missing-citation evidence.
Adjudicate separately and add a versioned natural-gap/control pilot without silently relabeling
old results. A quote match or empty finding list does not prove semantic correctness.

Report gaps caught, false alarms, supported suggestions, existing-citation/support coverage,
unresolved work, formatting/export validity and real review time separately. Scripted fixtures
do not create model results or researcher feedback. Never repair a failed first response or
exclude a failed attempt merely to improve a score.

Prefer one explicitly configured funded model/provider for the controlled API work; OpenRouter
is the team's intended route. Bedrock remains an optional adapter, not another parallel delivery
track. Verify pricing, prior spend, persistent reservations and limits before paid calls. No paid
inference in CI or the host path. A UI/agent browser failure must not prevent the team from
operating the frozen relay or running a separately identified controlled API comparison.

## Release acceptance

- Actual account/import and active draft/version are visible; repeat uploads do not create noise.
- Review shows location, issue, reason, inspected source/version/scope, proposed fix and decision.
- Coverage and resolution are separate; changed drafts invalidate stale work.
- Researcher decisions/export use the authenticated operator path; model tools cannot approve.
- Demonstrate unavailable evidence or a stale revision as well as the successful journey.
- A clean checkout reproduces the offline fixture and approved measured results with documented
  authorized inputs. Private artifacts and source licensing remain explicit.
- Deliver the report, poster, traces, failure analysis, threat model and setup evidence required by
  the course. Green CI, a liveness response or a large PR count does not satisfy these outcomes.

## Deferred breadth

Live connected-source synchronization, browser history, a custom extension, direct Overleaf
writeback, broader opportunity-discovery workflows and calibrated fabrication probabilities are
outside this release. Retained legacy code and unmerged unique commits are recovery material,
not a second active roadmap. The DOI/arXiv acceptance fix imported from #125 does not certify
end-to-end equivalence of every legacy subject alias; downstream identity comparison remains explicit.
