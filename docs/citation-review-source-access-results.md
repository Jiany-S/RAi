# Matched selected-source access: development results

**All 12 first reviews and 12 blinded judgments completed, but the predeclared
quality gate failed.** The source package and competent ordinary review gave the
same verdict on all six cases. The package used 19 model responses versus 21 and
18.6% fewer reported input tokens. These are descriptive efficiency signals, not
a demonstrated detection, cost or researcher-time advantage.
[Counts and frozen hashes](evidence/citation-source-access-development.json).

## What was tested

The [previous natural support diagnostic](citation-review-natural-support-results.md)
exposed two concrete access problems: preparation discarded figure captions, and
the source package lacked the ordinary reviewer's complete-file read. A subsequent
purpose/modality prompt did not pass its diagnostic and is retired. This comparison
tests the repaired source package with the exact competent generic instruction in
both conditions, without another mandatory critique pass.

G has ordinary literal/regex file search, bounded complete-file reading and a
computational span helper. T has the selected-source lexical search/read tools,
the same complete-file read and the same helper. Both get identical scientific
text, complete native paragraph and markers, candidate identity, extraction scope,
output schema and budgets. Both can read all supplied source text. Permitted
figure/table labels and captions are included in both; figure images, table cells,
layout, notes and supplements remain uninspected. Common caption recovery therefore
cannot be credited as a T-over-G fact advantage.

The cohort contains six natural citation contexts from six citing works in three
disjoint cited-source families: HIV life expectancy, metformin mechanisms and
vaccine side effects. Each family contributes one original ACCURATE record and one
original material-error record. These are project-new cases from the corpus's
official Train split, selected by a fixed rule before support inference. They are
adapted development, not untouched held-out validation. Model pretraining exposure
is unknown. No citations were planted or removed.

The original modality-stratified enrollment stopped with zero pairs. Before any
support-reviewer inference, a separate plan removed that unnecessary sampling
requirement and ignored all modality outputs. The fixed source queue, permissions,
provenance checks and cumulative request cap stayed in force. All incomplete
preparation, unused coder outputs and setup failures remain retained and counted.

## How the comparison was run

Prompts, models, runtime, code, catalogs, inputs, ordering, budgets, judging and
the decision gate were frozen before the first support review. Each condition ran
in a fresh text-only context using the same requested `gpt-6.2-sol/xhigh` model.
Reviewers had only the allowlisted virtual source tools: no callable filesystem,
shell, browser, connected Drive, memory or delegation access. This is tool-level
context isolation, not a claim of an operating-system sandbox.

Each review allowed five model responses, six logical source operations, sixteen
selected tools and 25 minutes. Exact first bytes were saved before validation;
none were replaced or repaired. Two fresh `gpt-6.2-sol/max` judges assessed each
anonymous pair, with X/Y order swapped. Judges saw the complete permitted source,
native paragraph and each report's actually submitted evidence, but no condition
names, catalogs, costs, original labels or prior outcomes. Style could still reveal
a condition. The original labels were opened only after all 24 terminal outcomes.
Model judges are provisional assessments, not independent domain experts.

## Outcomes

| Cited-source family  | Original label   | Ordinary G          | Source package T    |
| -------------------- | ---------------- | ------------------- | ------------------- |
| HIV life expectancy  | ACCURATE         | Needs qualification | Needs qualification |
| HIV life expectancy  | NOT_SUBSTANTIATE | Needs qualification | Needs qualification |
| Metformin mechanism  | ACCURATE         | Needs qualification | Needs qualification |
| Metformin mechanism  | OVERSIMPLIFY     | Suitable            | Suitable            |
| Vaccine side effects | CONTRADICT       | Unsuitable          | Unsuitable          |
| Vaccine side effects | ACCURATE         | Suitable            | Suitable            |

Both conditions agreed with three of six released labels, flagged two of three
released ACCURATE controls and detected two of three released material-error
records for reasons endorsed by both judges. Neither the disagreements nor the
judges' agreement justifies changing the original labels or presenting these
counts as a settled accuracy rate.

Judge one's total ordinal utility was 12 versus 12; judge two's was 11 versus 12,
G versus T. Both preferred T's fuller explanation on the life-expectancy control,
but only one assigned an additional utility point. Both preferred G's explanation
on the other HIV case without changing its utility score. No case met the frozen
joint material-win definition. The gate required at least two net utility points
under each judge and jointly endorsed material wins in two distinct families,
without added serious unsupported credit or mandatory work. It did not pass.

There is a narrower signal: both judges counted four unnecessary evidence requests
in G and zero in T, across the two metformin cases from one source family. The
actual G reports contain `seek-evidence` actions for FDA background and three
neighboring mechanism/premise claims; T records those uncertainties without adding
tasks. G's prose does not explicitly say those tasks are mandatory. The judges'
burden counts interpret the structured actions within the selected-candidate scope. Those
claims could warrant follow-up in a whole-draft missing-citation review. It does
not establish reduced researcher burden, greater gap recall or a general quality
advantage. Neither judge counted a serious unsupported citation recommendation in
either condition.

## Shared problems and what they mean

The HIV control disagreement concerns how a qualified North American study
contributes to a broad comparison and a citation cluster whose other works are
unavailable. T made the new-ART-initiator restriction and remaining numerical gap
clearer; that detail did not change the paired verdict. A selected source's limits
alone cannot resolve support from the entire cluster.

In the other HIV case, both caught the unsupported comparative quality-of-life
claim. Both judges also found a remaining weakness: the reports did not fully
check the magnitude and timing implied by substantial recent improvements in
efficacy and tolerability. The available source's qualitative regimen summary
does not settle those qualifiers. This is a clause-reconciliation problem after
relevant evidence has already been delivered, rather than evidence of a need for
more searches or another full review pass.

The metformin control includes an ATP-synthesis consequence inside its citation
cluster; both reviewers and judges questioned that consequence while preserving
the Complex I evidence. The released OVERSIMPLIFY record instead ends at the
qualified Complex I statement. Both conditions and judges accepted that statement.
The two original records give the same article-title evidence span and no annotator
rationale. The later ATP/AMPK continuation is outside the released record's quoted
context, so it cannot be asserted as the reason for that label. Its possible
continuing attribution is a separate whole-paragraph coverage question. Expert
adjudication must distinguish mechanistic inference, candidate fitness and wider
paragraph coverage. No label is changed here.

Both conditions grounded the vaccine error in actual age denominators and retained
the numerical control. This family supplied no quality separation.

## Effort, provenance and decision

| Six-case reviewer totals              |       G |       T |
| ------------------------------------- | ------: | ------: |
| Model responses, including final      |      21 |      19 |
| Selected tools, including span helper |      21 |      20 |
| Logical source operations             |      11 |      11 |
| Reported CLI input tokens             | 491,259 | 399,732 |
| Reported CLI output tokens            |  42,668 |  39,319 |

The response reduction is 9.5%; the input-token reduction is 18.6%. There was no
efficiency alternative in the frozen gate. Stateless dispatch retransmits retained
history, so these token fields are not verified billable cost, cache savings,
latency or author time. The requested model's served revision, subscription
dollars and provider retries are unknown. Project paid model API calls and
review-time source HTTP were zero.

Common preparation used 56 actual GETs: 52 before direct selection and four after.
Four prior modality-coder calls were unused; twelve of sixteen coded contexts were
unclassifiable and six additional staged contexts were unissued. The old zero-pair
preparation and two pre-dispatch setup failures remain recorded. They are not
successful support reviews. A separately pinned entrypoint resolved an import-cycle
freeze failure before inference without changing the frozen scientific controller.

Rehashing verified all 12 saved review outcomes, artifacts and final response
bytes against the aggregate. Admission validated 100 assertion spans and 38
delivered evidence quotes. These checks establish provenance and valid submission,
not semantic correctness or complete scientific coverage.

Keep the complete-file access and caption-preserving projection as experimental
repairs. Do not promote the retired guidance or claim an accuracy win. The most
specific remaining hypothesis is to reconcile the exact material qualifiers
against evidence already delivered, while keeping selected-candidate findings
separate from unresolved paragraph coverage. That hypothesis needs a new frozen
comparison; retuning these six cases cannot validate it. Any efficiency or
researcher-burden claim also needs a prospectively defined replication.

This study does not test uncited-draft gap recall, whole-manuscript completion,
native ChatGPT's normal web/PDF capabilities or researcher acceptance. The earlier
uncited-draft comparison remains two quality ties with a missing third family.
Default hosted tools, teammate integration and repository direction are unchanged.
Private inputs, first bytes, evidence, labels and judgments remain under
`.tools/citation-source-access-comparison-next/`.
