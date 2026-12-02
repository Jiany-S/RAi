# Literature audit: a narrow citation-review weakness

Audit date: December 2, 2026. This reviews the supplied literature review against
the primary methods and results of its five most relevant papers. It does not
independently reproduce those experiments or verify every vendor comparison.

The useful hypothesis is precise: a reviewer can recognize a relevant source
while overlooking an unsupported condition, denominator, population or degree of
certainty in the manuscript. The evidence supports testing that hypothesis. It
does not establish an RAi advantage on the current ChatGPT product.

## What the primary studies establish

| Study                                                                              | Verified result                                                                                                                                                                                                                                               | Consequence for RAi                                                                                                                                                                                                                                                                                                                                                                                                                                 |
| ---------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| [VeriCite](https://arxiv.org/html/2611.38957v1)                                    | On 1,453 supplied citation/evidence instances, GPT-6.1 Sol scored 59.09 macro-F1 on ten error categories and 93.19 after collapsing the same predictions to correct/incorrect. Partial-evidence F1 was 0.28 on 25 examples.                                   | A wrong error category can still be a correct error flag. The low category score alone cannot establish a large pool of missed citation errors. Score the grounded correction separately. The labels combine constructed errors, model-generated material and human annotation; expert validation covered subsets.                                                                                                                                  |
| [ForceBench](https://aclanthology.org/2026.findings-emnlp.1577/)                   | Across 198 fixed-evidence claim pairs and four older models, strict ranking failures fell from 374/792 to 194/792. A short warrant-focused prompt matched the elaborate rubric. Ties, malformed answers and refusals counted as failures.                     | Test a short instruction within the existing answer. Ranking failure is not necessarily a wrong binary verdict or harmful edit. The generic and warrant conditions also changed score labels. GPT-6.2 and whole-manuscript correction were not tested.                                                                                                                                                                                              |
| [CNCV](https://arxiv.org/pdf/2608.30145)                                           | Its 144-instance test gave GPT-5-mini 0.60 versus 0.69 macro-F1. Both winning classifier inputs used the raw claim; the improvement came with evidence retrieved using an automatically normalized query. Table 6 compares the best automated configurations. | Query preparation is worth investigating. Do not silently replace the manuscript claim with a narrowed claim when judging support. The framework uses extra normalization/retrieval inference; its costs and result do not transfer to the hosted no-hidden-inference path. The repository's `normalized_claim` is human-produced and must remain outside ordinary reviewer inputs. [Data schema](https://github.com/IntelligentBibliometrics/CNCV) |
| [Language Models Make New Research Sound Old](https://arxiv.org/html/2611.23546v1) | GPT-6 Astra explicitly reported open status on 3/40 original answers and 38/40 rebuilt answers. On a separate balanced 60-question set, explicit correct status rose from 47% to 90% with full-text checking; rewording alone reached 85%.                    | This is a useful example of overclaiming related work. The intervention adds judgment, checks and a fixed final template, with largely model-based assessment. These are research-status results, not citation-accuracy percentages or equal-compute evidence for another mandatory critique pass.                                                                                                                                                  |
| [AtomCite](https://arxiv.org/html/2609.05802)                                      | On 928 injected page-citation cases, GPT-5.6 Sol scored 93.0% versus 88.4% direct prompting and 90.6% sequential matched-budget comparison. Its claim-level method outperformed its atomic-decomposition variant.                                             | Page images can supply evidence missing from text. This task and older model differ from scholarly whole-source review. Do not infer that more claim splitting helps: its decomposition analysis reports compounded false alarms. Native GPT must receive the same image access in a fair comparison.                                                                                                                                               |

Paper availability does not establish dataset reuse rights. A working first-party
data artifact and its terms must be checked before enrolling benchmark records.
No benchmark test records or gold labels were opened for this audit.

The metadata-only check found reachable author-linked CNCV files at revision
`8ceace299980f8c32d88c178be801744db49b7c4`, including natural partial-support
instances. Explicit dataset reuse terms remain unverified, and its schema does
not document separate surrounding paragraphs. ForceBench and VeriCite working
first-party dataset releases were not verified. None was enrolled in a new test.

## What our actual failures add

The [native whole-project comparison](citation-review-whole-project-native-results.md)
retained all four first attempts and the two original returned ZIPs. Ordinary
ChatGPT applied four grounded target fixes across two manuscripts. RAi supplied
zero grounded fixes and finished partial reviews. Ordinary ChatGPT also left two
controlled semantic errors unchanged: ordered joint slices attributed to
LLaVA-Med, and an AURC coverage definition restricted to correctly classified
inputs. This is a development result on two families, with provisional model
judgments, not an overall accuracy estimate.

The subsequent exposed diagnostic supplied both decisive primary-source passages
with complete literal TeX/BibTeX. Two isolated generic GPT-6.2 Sol/xhigh CLI
requests proposed all six target corrections, including both semantic repairs.
Two independent model judges agreed, with no false correction on the six scoped
controls. The predeclared no-headroom gate therefore stopped both candidate
guidance slots without making those requests.

That diagnostic differs from native ChatGPT in model surface and source selection;
it does not prove that source delivery alone caused the change. Its query was
selected from each already exposed missed clause. Reported CLI usage was
109,547 input and 15,004 output tokens, with reasoning included in output. This
is not a token-efficiency win. It shows that the known mistakes are reparable
when the necessary text is made usable.

An earlier fresh scoped-paragraph native baseline also resolved all nine enrolled
units, so repeatedly constructing similar short cases is a poor next use of
inference. The literature does not overturn that ceiling.

## Development decision

Retain one candidate: use existing permitted source operations to deliver a small
set of relevant primary-body passages during whole-draft review. A deterministic
reading-priority prototype can identify definition and procedure paragraphs;
selection is not a semantic verdict. Its current two-family success at selecting
the exposed paragraphs is a mechanical check, not a quality result. It still has
to choose the relevant work within citation clusters and succeed on new families.

If a separate wording intervention is tested, keep the original paragraph and
claim scope, and use one sentence within the same review response:

> Judge the cited claim as written; identify any specific wording the inspected
> source does not establish, preserve what it does establish, and leave unresolved
> parts explicit.

Do not add a mandatory extra model turn, a new assertion inventory, a hidden
normalization model, or the retired four-step frontier routine. Distinguish a
query rewrite from a scientific correction. A valid strong claim must remain a
control; automatically preferring weaker language cannot count as success.

Before a new quality claim, freeze selection, source access, prompts, budgets and
scoring. Keep evidence packaging and extra guidance as distinct comparisons. Use
new paper/source families with labels prepared independently of reviewer outputs.
Count grounded minimal repairs, valid-control false alarms, unresolved scope,
coverage and burden. Retain every failed or partial first attempt. Measure total
actions and available token counts; unknown native tokens or dollars stay unknown.
Stop a guidance comparison when the ordinary reviewer already resolves its targets.

The defensible aim is a reproducible narrow repair or efficiency gain. The
supplied literature offers testable mechanisms, not an existing RAi result.

## Subsequent bounded development

The [cue-routing comparison](citation-review-cue-routing-results.md) delivered
both exposed primary witnesses at rank one without evaluator-written queries.
The competent same-tools generic reviewer and automatic arm each proposed all
six selected target repairs under both model judges. All four first coverage
reports failed structural admission, and the automatic arm missed its efficiency
gate. Retire the broader automatic-read candidate as a default. The F02
definition-reading savings remain an unreplicated development lead.

A separately frozen compact-label repair admitted 86/86 and 132/132 assessments
in two selected final-state replays. One required an extra source call and model
response. The experimental evaluation helper preserves canonical request/revision
binding, but its scientific quality and native-product effect remain unmeasured.
This is a reporting repair; it does not reopen the stopped wording-only slots.
