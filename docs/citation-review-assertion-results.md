# Assertion workflow: development results, November 30, 2026

The implemented workflow is testable locally. The matched development comparison shows mostly
equivalent reviews and one narrow support-calibration advantage. It does **not** establish better
natural-manuscript citation detection than a competent generic GPT reviewer.

Read [the workflow and research rationale](citation-review-assertion-workflow.md) for contracts,
primary sources and product boundaries. Implementation begins at `226d7ed`, based on `c27d41c`.
This remains an experimental local profile; existing hosted integration is separate.

## Matched semantic comparison

Both conditions used the same requested `gpt-6.1-sol` alias/high reasoning through separately
assigned subscription operators, identical source pools, complete paragraphs, two real deterministic
search/read tools, response schema and budgets. The workflow condition added context-preserving
inventory, separate support/credit/source-role reasoning, prospective inquiries, contextual replay
and final reconciliation. Generic instructions already requested a careful complete citation review.

There were eight exposed-development real paragraph units: six Citation-Integrity contexts and two
paragraphs from a previously exposed manuscript family. A ninth packet contained twelve newly
authored fictional transfer controls. These are not fresh held-out real papers or human gold.
Selected source chunks remain independent containers with explicitly unverified publication identity;
metadata abstracts remain abstracts. Initial evidence was incomplete for the eight real units.

| Observation                           | Competent generic | Workflow guidance |
| ------------------------------------- | ----------------: | ----------------: |
| Controller attempts finished          |               9/9 |               9/9 |
| Real paragraphs reviewed              |                 8 |                 8 |
| Fictional control paragraphs reviewed |                12 |                12 |
| Actual search/read calls              |                16 |                19 |
| Model-response steps                  |                25 |                28 |
| Returned assertion records            |                79 |                73 |
| Exact assertion substring bindings    |             79/79 |             73/73 |
| Exact shown-evidence quote bindings   |             65/65 |             79/79 |

Counts include overlapping/duplicated assertions in the unchanged dataset paragraphs. They do not
measure unique material coverage or semantic accuracy. All first response bytes were preserved
before validation. Both conditions had an eight-step/seven-tool-call cap per packet. The fictional
packet already supplied complete authored evidence, so zero retrieval calls there are appropriate.

A separate reasoning agent reviewed condition-masked outputs, paragraph context and the selected
sources. Condition assignment varied by unit; output style could still reveal the intervention.
Its judgments are provisional model adjudication, not researcher labels or statistical evidence.
Two preliminary context concerns were withdrawn after checking fields omitted by the adjudicator's
compact extraction; the final audit used the complete permitted context. This correction is retained.

Seven real units were materially equivalent. Both reviewers identified the symptomatic-isolation
versus any-symptom construct mismatch, the infectious-specimen negation, and the source-wide date
cutoff issue. Both preserved the important own-result and legitimate joint-source controls and
left unavailable source/allocation questions unresolved.

The narrow difference occurred elsewhere in the long symptom/testing paragraph. The generic
reviewer marked a PCR-versus-antigen false-negative-rate comparison supported, using a passage
about imperfect sample collection. That passage does not establish the comparison. The workflow
reviewer kept it unverified and requested the relevant evidence. This is an avoided unsupported
support judgment, not proof that the manuscript's comparison is false or needs a new citation.
Both already found the paragraph's main 35% construct problem. No overall detection-rate improvement
can be inferred from this single difference.

Both conditions handled all twelve authored controls with materially equivalent scientific actions:
source-role invariance, citation-cluster order, sole-evidence removal producing unknown, universal
versus non-universal quantifiers, causal assertion versus hypothesis, and source-wide absence versus
an explicitly selected temporal subset. Passing these easy-to-interpret authored contrasts does not
establish generalization to unseen manuscripts.

The workflow used three more retrieval calls and three more response steps. Extra evidence counts
are not themselves a benefit; useful coverage and fewer unsupported judgments must justify overhead.
Exact served revision, internal reasoning compute, tokens and subscription-call cost are unknown.
No OpenRouter or AWS inference was used, and unknown cost was not replaced by zero.

## Structural workflow and operational failures

The separate six-tool MCP profile was exercised through the official SDK and the actual new domain
core. This is distinct from the shared-search/read semantic comparison above, which did not exercise
structural assertion gates. Its first three operational attempts retained two relay failures:

- The first list-review attempt published a null action after the operator misread the declaration
  result shape. It stopped without a terminal assessment.
- The first numerical-review attempt propagated missing handles after an inquiry had correctly
  stopped on duplicate/no-new evidence. The invalid call stopped that attempt without an assessment.
- The date-cutoff attempt completed inventory, inquiry, source retrieval, assessment and all report
  sections: four declared parts, one scoped conflict and three unknowns. The record remained an
  unaccepted proposal with semantic completeness unverified.

These are observed execution failures, not semantic verdicts or hidden successes. Separately
identified retries retain the original attempts and test corrected operator handling; they are
operational recovery evidence rather than independent replications. Do not report first-attempt
success as 3/3 or equate a controller finish with a fully resolved paper.

Both retries completed the actual tool sequence and all seven report sections. The list retry used
nineteen tool calls: five declared parts, two supported and three unknown. The numerical retry used
twenty: twenty parts, one supported, thirteen unknown and six outside external-support scope as own
methods. Both left zero declared assertions unassessed and retained partial semantic reviews.
The numerical record requested clarification of the 35% construct and incidence denominator rather
than claiming to verify the authors' assumptions or applying an edit.

This operational protocol intentionally made the model request all seven report sections. That is
audit overhead, not necessary scientific reasoning: the controller already saves the complete domain
report. A production workflow should collect/export those deterministic records without seven extra
reasoning turns. These call counts are not a measured native-ChatGPT latency or cost comparison.

## Software validation

Eighty-five new focused tests cover domain behavior, real SDK/stdio composition, native preflight,
controller/relay and evaluation-source access. An independent agent reproduced four defects and
verified their fixes: inventory completeness refinement, an asynchronous inquiry-state race,
stale/fatal MCP error handling, and large inventory export. Exact old bindings and source text stay
available through compact manifests plus separately paged assertions.

Local typecheck, lint and formatting passed. One full Windows run passed 1,910 tests but had a worker
startup timeout in unchanged `tests/security/local-auth.test.ts`; all nineteen tests there passed
separately. The nine remaining verification commands then passed: 99 database integration tests,
22 Python study tests, workflow/offline-pair/legacy smoke checks, TypeScript build, Docker build,
container startup/MCP smoke and retained workflow rehearsal. The original failed command is retained;
these separate successful checks do not relabel it as a successful `pnpm verify` invocation.

The complete [Linux CI validation](https://github.com/Jiany-S/RAi/actions/runs/46419590752) passed
on implementation commit `226d7ed`, including every test category, database tests, build and both
container checks. Later documentation-only commits require their own current CI status.

The current native evaluator also accepts all 78 and 120 paragraphs in the old source snapshots,
preserving the latter's two masked paragraphs. It indexes 39/41 selected text units, including
23/27 supplied record abstracts. This corrects the new measurement contract; it neither repairs
nor rescores historical outputs. All six earlier actual-ChatGPT first artifacts remain hash-identical.

## Decision and next experiment

Keep the small reasoning procedure and structural safeguards as an experimental candidate. Do not
ship failed few-shot calibration, add mandatory passes for every error type, or claim a literature
search is complete. The most useful general lesson is to check the actual relation established by
evidence: a plausible mechanism, topical match or valid source identity does not prove the claimed
comparison. Preserve complete context while making component-level uncertainty explicit.

Before a performance claim, freeze this candidate and test unseen manuscript families with a
competent matched baseline, reviewer-adjudicated material assertions and valid controls. Report
grounded findings/repairs, harmful additions, unresolved work, actual retrieval contributions and
review time separately. Keep hosted ChatGPT execution and researcher acceptance as separate gates.
Resolve workflow-handle/recovery ergonomics before relying on an unattended host demonstration.

Private research artifacts remain outside Git under `.tools/performance-next/v4/`: frozen inputs
and source maps, exact model responses, read receipts, condition-masked adjudication, integrity
checks, independent code review and complete verification logs. These are available in the working
environment; this public summary alone is not a clean-checkout reproduction of the private study.

## Checkpoint/export engineering diagnostic

The next implementation adds compact current state and controller-side report collection. The
six-tool local catalog is now `rai-assertion-local-mcp@2`; earlier model attempts used version 1.
An authored offline real-SDK fixture executes identical context, declaration, inquiry, source-read
and assessment actions, then compares model-driven report pagination with automatic collection:

| Scripted operational path   | Tool calls | Scripted model steps | Source calls |
| --------------------------- | ---------: | -------------------: | -----------: |
| Manual seven-section export |         13 |                   14 |            1 |
| Controller export           |          6 |                    7 |            1 |

Both paths retain the same final review, complete domain snapshot, exact receipt, terminal
assessment and all seven report sections. This establishes seven avoided administrative turns
in that fixture. It is not a new GPT run, accuracy gain, measured latency improvement or model
cost estimate. The previous semantic results remain unchanged. No paid inference is involved.

Regression coverage also exercises stopped-handle recovery, unknown/stale IDs, an in-flight
source call, bounded checkpoint size with 680 declared assertions, missing state pins, an edit
or content-identical revert during inference, retained unknown-cost accounting, invalid output
and private report-sink failure. A stale review cannot dispatch its next proposed tool call.
An incomplete report stays incomplete; automatic export cannot create semantic completeness
or researcher acceptance.

The export comparison is reproducible from a clean checkout with the pinned runtime:

```powershell
pnpm exec vitest run --project e2e tests/e2e/assertion-review-controller.test.ts
```

See [checkpoint contracts](citation-review-assertion-workflow.md#compact-working-state-and-controller-export).
Targeted acquisition and fresh-paper semantic comparisons remain the next performance work;
the administrative-call diagnostic does not answer whether RAi catches more citation errors.

The subsequent [fresh-manuscript model pilot](citation-review-fresh-results.md) executed nine
attempts on three new article families. Completed reviews tied on the labeled issues, with
substantial structural bookkeeping and one retained guided relay/controller failure. Its model
adjudication and scope limitations remain separate from this earlier exposed-paragraph study.
