# A narrow, evaluable advantage for RAi

December 2 scope review, on `codex/uncited-draft-workflow`. This is a prospective
research decision, not a positive model result or a change to the default host.
The current product remains manuscript citation review, including uncited drafts.

**December 2 follow-up:** the two proposed headroom probes are now complete.
The [reference audit and numerical probe](citation-review-headroom-results.md)
established neither model-quality headroom nor an assisted advantage. The
[contextual reference-finding experiment](citation-review-contextual-retrieval-results.md)
also failed its development floor; both models recovered all eight originals in
their top three, and the new optional tool was unused. Preserve the earlier lean
candidate. The prospective choices below remain the pre-probe plan, not a current
recommendation to repeat those unsuccessful tasks or a claim that their gates passed.

The subsequent [native ChatGPT diagnostic](citation-review-native-reference-search-results.md)
used explicit GPT-6.2 High and the complete 64,183-record LitSearch metadata library.
One request covered twelve development questions: macro known-target Recall@5 was
79.2%, nine questions recovered all targets, and all 37 source/quote records matched.
The three incomplete recoveries do not establish scientific-quality errors: useful
alternatives answer two broad questions, and one missed target requires body evidence.
There is no native assisted arm or comparable native token count. Keep the four
reserved questions closed and test selected body evidence before claiming a quality gap.

## Decision

Prioritize **verified reference integrity and citation completion** for the next
measured application task. Continue numerical source-support work as the next
quality hypothesis. Broad judgments about naturally missing citations remain an
important product goal, but are a poor sole benchmark before independent expert
adjudication. The existing qualitative disagreements do not support treating a
model judge or the original publication's citation presence as an infallible oracle.

A researcher should be able to ask: account for every citation/reference in this
selected project; check that each record identifies the intended work; report
provable conflicts and access failures; prepare only justified corrections; and
return a consistent current draft/bibliography. This has observable final state.
It is useful even when the underlying model's scientific judgment is unchanged.

The course's actual application rubric asks for a credible matched baseline,
protected final cases, independent checks of final state, failure denominators,
and measured operating constraints. It does not prescribe a 10–20% improvement.
The user's desired improvement is our prospective research target, not a promised
result or an instructor requirement. The authoritative local rubric is
`C:/Users/jijos/Desktop/EECE 503P/project/EECE503P - Project grading rubric.pdf`.

## Scope comparison

| Area                                                  | Ground truth available                                                                              | Existing reuse                                                                         | Near-term decision                                                           |
| ----------------------------------------------------- | --------------------------------------------------------------------------------------------------- | -------------------------------------------------------------------------------------- | ---------------------------------------------------------------------------- |
| Natural missing citations and literature completeness | Expert necessity/credit labels; an open field has no exhaustive relevant-source list                | Paragraph coverage and discovery                                                       | Keep in product; no automatic necessity gold or broad completeness claim     |
| Existing-citation semantic support                    | Expert judgments; qualifiers and citation clusters can remain disputed                              | Selected-source review                                                                 | Continue bounded diagnosis; retire failed extra prompting                    |
| Reference identity, metadata and citation consistency | Frozen publisher/registry records, known corruptions, canonical identities and parsed graph         | BibTeX/LaTeX parsers, resolvers, matcher, export                                       | First evaluation target                                                      |
| Quantitative claims against source tables             | Expert benchmark labels; typed numerical facts and independently recomputed operations              | Selected-source preparation; table cells currently omitted                             | Second quality candidate after a headroom pilot                              |
| Revision-safe citation edits/export                   | Explicit requested edits, current revision and final file/graph checks                              | Existing preview/decision/export and stale-state controls                              | Include as final-state/reliability outcomes, separate from semantic accuracy |
| Retraction/correction/version status                  | Positive official notice links and dated snapshots; absent notices do not establish a clean history | OpenAlex exposes a retraction field; Crossref base record currently drops update links | Bounded follow-up, not an immediate claim or competing source engine         |

## Evidence and its limits

[GhostCite](https://arxiv.org/html/2602.06718v2) documents bibliographic generation
and verification failures and a real researcher verification burden. It is a
motivation for testing reference integrity, not an estimate of today's native
ChatGPT or our requested GPT-6.2 model. Its own limitations state that third-party
search flags may not activate native toolchains and its verifier relies on title
similarity. Do not import its invalid/nonexistent labels without appropriate
identity and manual checks, or call non-discovery fabrication.

[SciTab](https://aclanthology.org/2023.emnlp-main.483/) contains expert-verified
scientific table claims with `supports`, `refutes` and `not enough info` labels.
Exact classification scoring removes the need to ask another model which output
sounds better. The labels can still have semantic ambiguity; paper-family splits
and an independent check of disputed/numerical cases remain necessary. Its repository
publishes a MIT license, but the underlying paper/table rights still need explicit
handling before redistribution or product ingestion. Dataset access in this scope
review was limited to schema/license metadata; the full labeled data were not opened.

[SciTaT](https://aclanthology.org/2025.findings-acl.199/) motivates combined table/text
reasoning. [SciTaRC](https://arxiv.org/html/2603.08910v2) provides expert answers and
reasoning plans, but its primary evaluation uses a model judge; strict text match
penalizes equivalent free-form answers. Its code and data licenses also differ.
Neither is a ready-made deterministic answer oracle for this project. Gold plans
must never become reviewer hints. No benchmark's historical model score proves
current GPT headroom.

Our own [latest source-access comparison](citation-review-source-access-results.md)
had identical six-case verdicts, failed its quality gate and used 18.6% fewer
reported input tokens. The [uncited-draft comparison](citation-review-single-report-results.md)
also tied on quality and left one family missing. Its development efficiency went
the opposite way. These motivate replication, not a general 15–20% savings claim.

## First experiment and ground truth

The next development pilot should use four new, non-healthcare manuscript/project
families with realistic multi-file citation inventories and approximately 20–40
reference records per family. Source licensing, family exposure checks and a fixed
selection rule must precede acquisition. It is not yet an enrolled or frozen model
experiment. Preserve originals and evaluator-only transformations separately.

Use positive authoritative records and independently verified, known changes:
DOI pointing to another real work, mixed title/authors/identifier fields, missing
bibliography entries and duplicate/conflicting keys. Include valid case/accents,
author-initial and venue variants, genuine preprint/published manifestations, and
unaltered records. An untouched published bibliography is not automatically clean.
Ambiguous intended identity stays unresolved unless the task explicitly supplies
the authoritative intended identifier. A known mutation supports controlled-error
evaluation, not the prevalence or recall of natural errors.

Construct gold from independently verified publisher/registry records and the
mutation ledger, never from RAi's matcher predictions. Preserve disagreements
between records as unresolved and document accepted legitimate manifestations.
Reference integrity and artifact correctness do not establish that a scientific
claim is supported or that a naturally missing citation has been found.

Report these separately:

- Exhaustive inventory/coverage over the supported selected project.
- Correct identity/conflict/unresolved disposition for each issued reference.
- Detection of actual planted conflicts with a decisive field witness against an
  authoritative record that the reviewer actually received. A correct verdict
  citing the wrong work or wrong field does not count as grounded detection.
- False flags and unwanted edits on verified valid controls.
- Unavailable lookup handling; unavailable and not-found are never fabrication.
- Final citation graph, accepted metadata corrections, compilation where supported,
  unchanged scientific prose and rejection of stale revisions. Strict byte fidelity
  counts only where the task requests it; harmless formatting is not a semantic error.
- Every attempted first output, malformed/partial/failed task and its usage.

Original records, seeded changes and expected facts are evaluator-owned. Reviewer
packets contain only the actual draft/bibliography and permitted observations.
Freeze code, input seals, prompts, catalogs, all effective budgets, source policy,
ordering, model/operator and scorer before first inference. After pilot diagnosis,
freeze a separate unseen paper-family validation cohort; do not call development
families fresh again or adjust validation gold to help either condition.

## Baselines and an honest target

Use competent ordinary GPT with full selected-file access and useful search/code
capabilities, the same model plus RAi's tools with generic instructions, and a
simple deterministic parser/lookup/matcher baseline. The latter tests where an
agent is actually necessary. Reuse the existing ports, rather than building another
retrieval engine. Match scientific information, source pools and underlying request
budgets; expose and explain tool/package differences. Do not deny ordinary GPT
obvious sources, coding or complete-file reads. A subscription proxy remains
distinct from a native ChatGPT product pilot.

First measure headroom. If ordinary review is near ceiling on verified references,
do not keep adding obscure traps or weaken its prompt to obtain a quality gap.
Use development evidence to choose **one** primary validation claim and freeze it:

- Quality target: at least **10 percentage points** higher paper-averaged grounded
  conflict F1, without worse valid-control handling or added critical identity errors.
- Efficiency target when quality is already near ceiling: at least **15% fewer
  total reported input/output tokens**, with the same correct final task outcomes,
  no extra critical errors, and no increase in model actions, wrappers or underlying requests.

These are candidate thresholds for the later freeze, not two post-hoc routes to
declare victory on one validation set. Report task completion and per-type outcomes
alongside F1. Count the usage of failed attempts. Show individual paper results,
paired effect sizes and uncertainty clustered by paper family; repeat the selected
comparison on independent families before a general advantage claim. Token fields
are not verified billed cost or native ChatGPT latency. Retain actual/unknown dollars.

If both an accurate ordinary baseline and deterministic code already solve the
task at comparable cost, stop this line. The second candidate is numerical citation
verification: preserve complete permitted tables/headers/footnotes, let GPT choose
the relevant metric/comparator, and use deterministic calculation with source-cell
receipts. Give ordinary GPT the same raw evidence and calculation capabilities.
Start with a fixed expert-labeled development slice and inspect actual failures
before implementing more tools. Do not assume calculator access alone produces a win.

## Work completed in this scope review

The current candidate, project charter, implementation boundaries, original course
rubric and source research were inspected. Main remains separate from this feature
branch. Existing matcher/resolver/parser capability can be reused; retraction notices
are not already preserved by the base Crossref contract.

A judge-free [reference-disposition scorer prototype](../scripts/citation_integrity_score.py)
now checks canonical
receipts and decisive mismatch witnesses, inventory completeness, stale revisions
and false flags. Its synthetic counterexamples must recognize correct outcomes and
reject wrong-work/wrong-reason credit, undelivered evidence, fabricated extra rows,
omissions, duplicates, access-failure accusations and malformed output. This is
grader mechanics only, with zero model or HTTP calls. It is not measured citation
accuracy or a new completed pilot. Six additional unit checks cover these
counterexamples, denominator loss, malformed receipt/status values, duplicate gold
and order invariance. Its version/hash and checks are recorded in
[the mechanics receipt](evidence/citation-integrity-scoring-mechanics.json).

Reproduce without model credentials or external data:

```sh
python scripts/citation_integrity_score.py
python -m unittest discover -s tests/unit -p citation_integrity_score_test.py -v
```

The scorer expects evaluator-owned `revision` and `references` with unique
`referenceId`, expected `status`, accepted delivered receipts and, for conflicts,
accepted decisive field witnesses. The reviewer returns its revision and one
disposition per issued reference with a receipt and appropriate field witness.
Delivered receipt IDs come from captured operator context, not the model's claim
that it inspected something. Missing, extra, duplicate, stale or malformed output
is a zero-score failed task. A correct conflict label with wrong/undelivered proof
counts as an unsupported accusation and missed grounded detection. This prototype
does not yet load/freeze real data, orchestrate models or grade file exports.

No default host/API catalog, teammate-owned integration, release PR, source grants
or product direction is changed by this decision. No paid inference, new quality
result, human acceptance or claimed 10–20% advantage is established here.
