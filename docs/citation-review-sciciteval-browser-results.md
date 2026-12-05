# Recorded ChatGPT passage comparison: 59 counted pairs

December 5, 2026. **Native GPT matched the dataset label on 48/59 cases (81.4%); the
RAi policy/plugin-context arm matched on 47/59 (79.7%).** Both detected 28/30 labelled
citation errors. These are similar observed scores with a one-case gap, not proof of
equivalence or RAi superiority. This is an exploratory supplied-passage component comparison,
not a full RAi backend or whole-manuscript evaluation. Researcher adjudication remains pending.

Issue: [#145](https://github.com/Jiany-S/RAi/issues/145). The earlier
[development pilot](citation-review-development-pilot.md),
[evaluation protocol](citation-review-evaluation.md) and whole-project/retrieval experiments
are distinct studies and retain their original denominators and conclusions.

## Counted results

| Measure                           |    Native GPT | RAi policy/plugin context |
| --------------------------------- | ------------: | ------------------------: |
| Dataset-label agreement           | 48/59 (81.4%) |             47/59 (79.7%) |
| Labelled citation errors detected | 28/30 (93.3%) |             28/30 (93.3%) |
| Finding precision                 | 28/37 (75.7%) |             28/38 (73.7%) |
| F1                                |         83.6% |                     82.4% |
| Correct-labelled controls flagged |  9/29 (31.0%) |             10/29 (34.5%) |
| Specificity                       | 20/29 (69.0%) |             19/29 (65.5%) |
| Assessed / schema-valid           |    59/59 each |                59/59 each |
| Unassessed / abstentions          |         0 / 0 |                     0 / 0 |

There are 118 counted first replies from 59 distinct contexts and 42 source-paper families.
The confusion counts are native TP 28 / FP 9 / FN 2 / TN 20 and RAi TP 28 / FP 10 / FN 2 / TN 19.
The two arms return the same verdict on 56/59 cases. Native alone matches the label on two pairs;
RAi alone matches on one. The paired two-sided exact McNemar value is 1.0, descriptive only.

The paired paper-family bootstrap uses 10,000 draws, seed 6205. RAi minus native label agreement
is -1.69 percentage points, with a percentile 95% interval from -7.81 to +3.51 points. This
accounts for repeated cases within a paper; it does not remove sequential-selection or
reporting-cutoff bias and does not establish equivalence.

| Batch                                    | Counted pairs | Paper families | Native agreement | RAi agreement |
| ---------------------------------------- | ------------: | -------------: | ---------------: | ------------: |
| Original expansion                       |            30 |             15 |    21/30 (70.0%) | 21/30 (70.0%) |
| First extension                          |            15 |  15 additional |     15/15 (100%) | 14/15 (93.3%) |
| Second extension, after paired exclusion |            14 |  12 additional |    12/14 (85.7%) | 12/14 (85.7%) |

## Selection, exclusions and interpretation

The source is SciCiteVal's Correct/Incorrect QASA-derived records: adapted answers and
controlled citation distortions paired with exact supplied evidence from real papers.
This is not a natural-error prevalence sample or an audit of actual published citation mistakes.
Labels are provisional reference judgments; a disagreement need not be a semantic model error.
Unrelated citations, whole-manuscript missing references, editing and researcher acceptance
are outside this comparison.

The original expansion is exposed development: some families and dataset serialization were
already encountered. The extensions were chosen after prior results, favoring difficult
lexical/technical mutations and cases with sufficient supplied text. Each extension excludes
the preceding families and contexts; these are not preregistered representative held-out samples.
Their original frozen selection rules and pre-inference sufficiency reviews are archived.

Two reporting decisions occurred **after outcomes were known**:

1. Second-extension case 07 had a confirmed blank first RAi answer. One authorized regeneration
   produced a nonblank answer. At the user's request, the entire pair was then excluded from
   both arms. The frozen 15-pair plan and both first replies remain archived; neither the blank
   nor the regeneration is counted. Removing the pair changed that batch from native 13/15
   versus RAi 12/15 first-attempt agreement to the counted 12/14 tie.
2. A subsequent 11-pair extension was run and inspected, then excluded in its entirety at the
   user's request. None of its inputs, responses or scores enters this 59-pair publication.
   The reporting cutoff was therefore selected after those outcomes, not fixed prospectively.

The report discloses these decisions rather than presenting the resulting count as an independent
confirmation. Original outputs, reference labels and scoring rules were not rewritten to make
the two arms match. The similar observed performance description must retain these limitations.

Both arms flag the second extension's Correct controls concerning LSTM variant versus
hyperparameter effects (case 09) and gate-activity correlation versus causal explanation (case 12).
In the first extension, RAi additionally flags a Correct ColBERT control for omitted BERT
base/large qualifiers. These scope/materiality decisions need researcher adjudication.

## What was actually run

Each context/arm was sent in a fresh normal Chat conversation with visible **High** reasoning,
counterbalanced starting arm and overlapping generations where possible. The user requested
GPT-6.2; the UI did not expose the served model ID/revision. It would be incorrect to assert a
verified exact model build. Account memory/custom-instruction conditions were not independently
verified; the common execution instructions prohibit using memories or other chats.

The native arm receives a competent generic scientific-review prompt. The other receives the
frozen `sciciteval-passage-policy@1` adaptation plus an explicit `rai-staging` selection. Both
receive the same exact context and cited passage, verdict definitions, JSON schema and short
reason instruction. Gold labels remain evaluator-only and were not supplied to either chat.
The first batch uses its original inline prompts; later batches use their own frozen prompt
bytes, so their separate manifests and batch breakdown remain visible.

This measures policy/plugin context under supplied evidence. Plugin selection does not prove
backend tool execution. Source retrieval, project imports, whole-manuscript navigation,
decision/export workflows and the remote deployed backend revision are not established here.
The source checkout recorded for this evaluation is `d33b3d9a2182282b1f63bea989ea37f07c0a54bf`;
the publication is based on main `aef039514d818762066d16fa9b4325a3bd681300`. Neither pin identifies
the remote plugin deployment. Lockfile/runtime pins are in the public provenance receipt.

## Scoring, quotations and usage

The unchanged original scorer is byte-pinned as
`fcee5191d4630a28e747db36d011ca492bd414f41960aa1ed8d60cbafc178269`.
Correct agrees only with `supported`; Incorrect agrees with `partially-supported` or
`unsupported`. Abstentions, missing or unparsable replies receive no agreement credit.
Label agreement is separate from strict schema, exact quotation and rationale correctness.
An exact quote alone does not prove a semantic judgment.

Quote rates are **not pooled**. Original 30 captured rendered `innerText`, which was confirmed
to collapse spaces. Later batches preserve DOM `textContent` and rendered text separately.
The capture-sensitive joint quote/label metric is also omitted from the combined bootstrap.
The first extension's literal quote passes are native 13/15 and RAi 15/15; the two native
mismatches replace nonbreaking spaces with ordinary spaces. The counted second extension has
14/14 exact-quote passes in each arm. Capture representation makes the original batch's literal
quote scores unsuitable for a model quote-quality comparison.

Actual total/reasoning tokens, subscription cost, HTTP requests and hidden provider rounds
remain **unknown**, not zero. The user waived unavailable usage accounting. Previously retained
visible-text estimates are not total usage and are not combined into an efficiency claim.
Sanitized start/capture timestamps are available, but include observation/queue overhead and
do not establish standardized model-response latency. The replay performs no new inference.

## Reproduce from a clean checkout

The [public evidence bundle](evidence/sciciteval-browser-20261205/README.md) contains exact
pre-inference manifests, prompts/requests, selected inputs and gold provenance; 120 first-reply
artifacts (118 counted, two excluded); sanitized capture receipts; upstream URLs/licenses and
hashes; and expected per-batch/combined metrics. No private chat URLs, account UI, machine paths,
credentials or later-11 artifacts are published. The frozen archive is protected against Git
newline conversion and Prettier reformatting.

Python 3.10+ and the standard library suffice; Python 3.14.3 was used for publication/replay.
No network, credentials, packages or ChatGPT login are needed:

```sh
python scripts/replay-sciciteval-browser.py
python scripts/replay-sciciteval-browser.py --bootstrap
python docs/evidence/sciciteval-browser-20261205/archive/original30/scorer_test.py
python tests/unit/sciciteval_browser_replay_test.py
```

The first command must report 59 pairs / 42 families / 118 counted first replies, native 48/59,
RAi 47/59 and 28/30 error recall in each arm. The second also recomputes the published bootstrap.
The last commands check frozen scoring boundaries and publication integrity failures, including
modified input/response bytes, a missing reply and a shifted or one-sided exclusion. This is
deterministic rescoring of retained outputs, not a repeat of stochastic ChatGPT generation.

The dataset attribution and source revisions are retained in
[the credit file](evidence/sciciteval-browser-20261205/ATTRIBUTION.md): SciCiteVal declares CC BY 4.0,
and the pinned QASA release includes its MIT notice. No source passage or captured task reply
was edited during export. Hashes establish byte integrity, not a trusted timestamp or expert
validation. New inference would require its own frozen settings/access plan and must keep the
published evaluator gold inaccessible to the reviewer model.

Publication check outcomes are recorded in
[`verification.json`](evidence/sciciteval-browser-20261205/verification.json).
Earlier software tests on `d33b3d9` are separate from these model-quality measurements; this
results publication does not claim to revalidate that old checkout or a remote release.
