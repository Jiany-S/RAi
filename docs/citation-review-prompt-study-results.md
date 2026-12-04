# Citation-review workflow study: results and next decisions

November 29, 2026. Related: #145, #170, the [frozen protocol](citation-review-prompt-study.md),
the [original judgment audit](citation-review-error-analysis.md), and the
[evaluation contract](citation-review-evaluation.md).

**The added prompting stages and passage tools did not demonstrate a quality gain over the
competent generic reviewer.** On the twelve new-family validation cases, generic review matched
nine labels, the shorter decision rule and both claim-first workflows matched eight, and generic
review with passage tools matched seven. Evidence-first validation has twelve unassessed cases
because its rendered export is invalid JSON; that is not a measured semantic score of zero.

These are exploratory judgments about supplied claim–passage pairs. They do not measure the
complete RAi plugin, manuscript citation-gap detection, source identity, researcher usefulness or
literature completeness. Researcher adjudication of scope, materiality and rationale grounding is
still pending. The qualitative interpretation below is unblinded and Codex-assisted.

## What was actually tested

The study recorded responses across all planned attempts, including failures. Across **18 planned
attempts and 27 ChatGPT model turns**, it retained the first answer
from every intermediate and final stage. There are 24 unique contexts, reviewed under six
conditions: **144 planned final case judgments**, not 144 independent papers. Development and
validation each contain twelve contexts from three source-paper families. The new families are
[Deep Visualization](https://arxiv.org/abs/1506.06579),
[SqueezeNet](https://arxiv.org/abs/1602.07360), and
[NetVLAD](https://arxiv.org/abs/1511.07247). Their metadata was checked; the experiment supplied
bounded passages, not independently retrieved full papers.

The conditions were competent generic review, a shorter decisive-proposition rule, evidence-only
facts followed by review, claim-only normalization followed by review, generic review with passage
tools, and normalized review with those tools. Instructions and selection rules were frozen before
generating the validation reviewer packet; inputs, code and tool outputs were bound before inference. No study prompt was revised
after seeing an answer. The original pilot remains unchanged. Its historical 10/12 versus 7/12
comparison is separate from the new generic control because batching and shared instructions changed.

The tools executed RAi's actual case-local snapshot search plus exact sentence/span ledgers and
lexical number/negation cues. They restructure the same supplied passages and add no publication
facts. This was an attached-output experiment, not native MCP tool use. The tool packet adds text
and repetition: the validation packet is 99,154 bytes. The two validation normalization stages
produced 48,058 and 52,631 bytes of intermediate output. Bytes are not tokens, latency or cost.

The requested ChatGPT UI configuration was GPT-6.2, Medium (2/5), Temporary and Unpersonalized.
The served model revision, underlying sampling parameters, complete host/file-processing behavior,
tokens and product cost were not exposed. Attempt starts followed the frozen order; independent
chats overlapped and later stages were interleaved. Operator elapsed time is not model latency.
No OpenRouter or AWS inference was used, and no backend model call was added to RAi.

## Measured results

Each phase has six Correct-labelled and six Incorrect-labelled cases. Agreement counts a flagged
Incorrect case or accepted Correct case. Deferral and unassessed cases remain in the planned
denominator. A flag is a partial/unsupported verdict, not automatically an adjudicated citation error.

| Condition                     | Development agreement /12 | Validation agreement /12 | Validation Incorrect flagged /6 | Validation Correct flagged /6 | Validation unassessed |
| ----------------------------- | ------------------------: | -----------------------: | ------------------------------: | ----------------------------: | --------------------: |
| Generic                       |                         8 |                        9 |                               5 |                             2 |                     0 |
| Minimal decision rule         |                         8 |                        8 |                               4 |                             2 |                     0 |
| Evidence-first                |                        7* |                      0** |                             0** |                           0** |                    12 |
| Claim-first normalization     |                         7 |                        8 |                               5 |                             3 |                     0 |
| Generic + passage tools       |                      5*** |                        7 |                               4 |                             3 |                     0 |
| Normalization + passage tools |                         7 |                        8 |                               5 |                             3 |                     0 |

\* Evidence-first development includes six parseable final judgments from an operator-confirmed
failed workflow: reloading a Temporary chat lost its earlier stage. Those judgments remain in
the official score, but do not establish successful evidence-first execution. Development joint
schema–quote–label agreement is 6/12, versus label-only agreement of 7/12.

\** The final rendered export is invalid JSON. All twelve cases are unassessed. The zero counts
are retained observations of this export pipeline, not evidence that the reasoner detected no errors.

\*** Generic-tools development includes six unassessed cases from another invalid rendered export.
The completed development-A judgments match generic on all six verdicts.

There are no validation abstentions among parsed judgments. Generic and minimal each defer one
development case. Across all planned judgments, **126/144 are structurally valid and 125/144 have
valid exact quotations**. These mechanical checks do not establish semantic support. Normalized
and normalized-tools return identical verdicts on **all 24 contexts**; this is a sample observation,
not proof that tools never help.

## Why the errors persist

**Source scope is still being confused with verdict aggregation.** The development paper-wide
absence statements (`case_0bc1bbcdf93f`, `case_3ba5240cb0b0`, `case_d28353e56ad4`) cannot be
established from excerpt silence. Validation `case_90548fa82665` similarly combines supported
dataset facts with a paper-wide omission statement. The reviewers often recognize the access limit
but disagree over whether to accept, flag or defer the whole context. More sentence locations do
not supply the absent evidence. Preserve the original scope and distinguish an unresolved evidence
request from a demonstrated contradiction.

**Decomposition can strengthen a disputed literal reading.** For `case_bd06d5629ba9`, generic
and minimal accept the description of four selected settings. Normalized and tool-assisted review
require proof of the four highest-ranked settings, sometimes also questioning cross-class scope.
This adds a false alarm under the frozen Correct label. Whether that wording materially overclaims
requires researcher judgment; exact quotation does not settle it. This is a reason to test concise
material-proposition checks, not to discard important qualifiers indiscriminately.

**A correct flag can have the wrong causal explanation.** In `case_7055234eb634`, generic flags
equal versus roughly equal partitions; minimal and generic-tools accept the approximation conveyed
by the surrounding wording. The intended mutation concerns entire-dataset versus subset use. The
passage describes full-dataset partitioning and subset use for some experiments. The label match
does not prove detection of that mutation or resolve the intended scope.

**Extracting an atom does not ensure the final decision uses it.** All five conditions with valid
validation exports accept Incorrect-labelled `case_924635c8575d`, involving total versus partial
response. Both normalization stages explicitly preserve the partial-response proposition and its
uncertain meaning, yet final judgments accept the pixel-contribution procedure. The failure is not
simply omitted extraction. Its scientific materiality and the proposed aggregation rule need review.

**Clear conflicts already work with generic review.** All five valid validation conditions flag
Gaussian-to-Bayesian substitution (`case_96b7893eb566`), a universal filter-size requirement
(`case_1719658262e3`), reversed stride effects (`case_6d3dfc4cc405`), and place-to-object task
substitution (`case_7236941c5d2f`). Development review also identifies the changed numerical results
in `case_41fe185ebf57`. The extra tools add no detections on those examples. In
`case_e85321f466a8`, reviewers recognize the numbers; disagreements concern baseline terminology
and end-to-end training. Numeric extraction alone is not the central missing capability.

These observations are consistent with research emphasizing attribution scope and evidence access,
including [AttributionBench](https://aclanthology.org/2024.findings-acl.886/) and
[claim normalization for citation verification](https://arxiv.org/abs/2608.30145).
[Attribute First, then Generate](https://aclanthology.org/2024.acl-long.182/) motivated an
evidence-first adaptation. Those studies do not validate this implementation or transfer their
results to RAi; this study also did not reproduce their full retrieval/generation systems.

## Execution and interpretation limits

- One development evidence-first attempt changed conversation and lost stage context. The frozen
  scorer checks intermediate presence/UTF-8 only, so its zero automatic workflow errors must not be
  presented as zero execution failures. The separate execution audit records the failure.
- Four rendered exports are invalid JSON: development-A evidence-first stage one, development-B
  normalization stage one, development-B generic-tools final, and validation evidence-first final.
  Mathematical typesetting was observed in the latter final exports; the validation metadata records
  two math elements. Raw model serialization is **not established**. No JSON was repaired, no later
  answer replaced a first answer, and no failed case was removed.
- Seven intermediate exports have the requested parseable structure. Of 420 mechanically checked
  intermediate quote spans, 419 match their own original input. This is an export/structure check;
  collective semantic coverage and faithful normalization remain unadjudicated.
- Three early finals lack persisted post-send message hashes. Their composer hashes match the
  pinned instruction characters exactly after the documented DOM omission of all LF characters.
  That does not create raw-dispatch evidence. Two exact send timestamps remain unknown.
- Public benchmark familiarity, pretraining contamination and earlier upstream exposure are not
  ruled out. The analysis is unblinded, source scope/materiality can be disputed, and there is one
  first response per condition/packet. Three validation paper families cannot support a general
  superiority claim or a ranking based on parsed subsets.
- Extra stages use extra effort; attached tools repeat evidence and add input bytes. Neither
  equal-budget performance nor isolated search-algorithm causality was established.

## What to do next

1. **Keep judgment concise and make the evidence requirement explicit.** Ask for the decisive
   material proposition, what is supported/conflicting/unestablished, the inspected scope, and why
   the difference matters. Mandatory full inventories are not justified by this result. This is a
   candidate policy for the next test, not a newly validated prompt winner.
2. **Improve source access before adding another critic.** Reuse `SelectedPassage`,
   `SourceEvidence.inspectedText`, locators and revision/claim/content bindings in
   `src/references/audit/evidence.ts`, plus the existing quote validator in
   `src/references/support/index.ts`. Wire the authorized adapter and expose access limits. Request
   broader permitted source text or an appropriate primary source when the excerpt cannot answer
   the question. Search non-discovery must stay distinct from a proven absence or fabrication.
3. **Keep structural tools advisory.** Preserve surrounding evidence and actual source versions.
   Exact matches, absent words and number cues must not automatically decide semantics. Avoid a
   second verifier or new dependency merely to duplicate existing span/provenance machinery.
4. **Adjudicate before another freeze.** Preserve these labels and scores. Separately annotate
   materiality, source scope, rationale grounding and intended-mutation detection. Any revised
   prompt needs fresh validation families. Add natural manuscript gaps and own-results/common-
   knowledge/nearby-citation controls; this support benchmark cannot substitute for them.
5. **Finish the native workflow and raw-trace evaluation.** Jiany owns the actual host path (#150),
   Amir source/evidence integration (#144), and Jad the controlled comparison (#145). Preflight
   TeX-rich round trips before another measured batch. Use the API runner for reproducible raw
   payloads, explicit model/provider settings and cost accounting, and a separate actual ChatGPT
   pilot for researcher decisions and review time. Keep generic/RAi tools, sources and budgets
   matched; test expanded source access as its own factor. Retain one paragraph coverage sweep
   with targeted evidence work and revision-bound rescanning; extra whole-paper passes remain
   unproven variants.

## Reproduction and validation evidence

Prompt/selection freeze: `29ffd4e`. Pre-inference implementation: `0507b3039acea1db40eb3d76143dbab6ac4affeb`.
Private public-dataset working artifacts remain ignored under
`results/sciciteval-prompt-study-v1/`; no source passages, gold or raw conversations are published.

| Artifact                    | SHA-256                                                            |
| --------------------------- | ------------------------------------------------------------------ |
| Frozen manifest             | `2dd72172165e91aeee83453ddd96fc908b5efe4d3fddc89624847532a9b4bf09` |
| First official score        | `eb8ad98ce7165a1ac9dc5ca983c00b8951652795fe6201d6ccda355a00f95546` |
| Complete execution audit v2 | `44df82059e93c74707254783a20ece6a494421f2bb5dac69a6ba3f49a7ba5fcc` |

The partial execution-audit v1 remains preserved and covers only fourteen captures. V2 covers all
27; it rechecks 123 source/capture/input files without changing them. The official score was
independently recomputed byte for byte, with a separate classification/quote recount. These are
Codex-assisted engineering audits, not independent researcher approval.

```text
python scripts/citation_review_study_data.py verify --manifest-sha256 2dd72172165e91aeee83453ddd96fc908b5efe4d3fddc89624847532a9b4bf09
python scripts/citation_review_study_score.py --manifest-sha256 2dd72172165e91aeee83453ddd96fc908b5efe4d3fddc89624847532a9b4bf09 score --output <new-output-path>
```

The nine new synthetic Python tests passed after the run, and all frozen bindings verified.
Pre-inference validation also passed thirteen unchanged pilot tests, eighteen focused Node tests,
typecheck, scoped lint and formatting; exact frozen-head Linux CI passed. Local formatting and
frozen-binding verification passed with Node 24.13.0/pnpm 10.32.1. The full local `pnpm verify`
outcome and current report-head CI are recorded on #170. No test or cached replay is presented as
semantic-quality evidence.
