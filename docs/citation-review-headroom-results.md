# Reference and numerical headroom probes

December 2, 2026, on `codex/uncited-draft-workflow`. These two development probes
completed twenty first model reviews. Neither establishes a citation-quality
advantage. They leave the lean citation-review candidate unchanged.
[Counts and provenance](evidence/citation-headroom-development.json).

## Reference metadata: stop model tuning

Four source-derived project fixtures contained 94 distinct DOI-anchored reference
records, including 24 controlled conflicts and 70 valid controls. The fixtures
used complete bibliography/registry files and multi-file TeX stubs; they were not
four original full manuscripts. The task was consistency with the GIVEN DOI's
registry record, not intended-work recovery, citation necessity or source support.
Entry types and complete bibliography export were outside scoring.

G received competent generic instructions, complete-file reads and sandboxed
general Node code. T received the same plus the existing RAi parser/matcher batch
audit. Both used the same requested GPT-6.2-Sol/xhigh, inputs and budgets. A code-only
D baseline used that same batch audit without a model. No original labels were
opened by the coordinator until all eight first reviews were terminal.

| Outcome across all four fixtures        | Ordinary G | RAi-assisted T | Code only D |
| --------------------------------------- | ---------: | -------------: | ----------: |
| Correct grounded reference dispositions |      94/94 |          94/94 |       94/94 |
| Controlled conflicts detected           |      24/24 |          24/24 |       24/24 |
| Valid-control false flags               |       0/70 |           0/70 |        0/70 |
| Model responses                         |          8 |             12 |           0 |
| Selected tool calls                     |          4 |              8 |           0 |
| Reported input tokens                   |    135,525 |        222,474 |           0 |
| Reported output tokens                  |     11,668 |          7,805 |           0 |
| Combined reported tokens                |    147,193 |        230,279 |           0 |

T used 56.4% more combined tokens, with no quality gain. Its reviews rechecked the
batch audit through general code. D demonstrates that this narrow audit does not
require a model. D still has computation/preparation costs; zero model tokens is
not zero total resource cost. Retire this model-guidance line and keep mechanical
checks available as deterministic operations. Earlier token savings on other tasks
remain separate small-study findings.

All eight model attempts finished. A first launcher failure occurred before any
model call because an output parent directory was absent; it is retained separately.
Four valid venue representations were corrected to canonical capitalization before
any model inference, with both original and corrected preparation versions retained.
Ninety-four source records were checked against captured registry HTTP bodies.
Preparation captured 132 client GET operations; implicit redirects were not counted,
so the exact underlying HTTP total is unknown. Review-time source HTTP was zero.

## Numerical headroom: raw reference agreement is not accuracy

Twelve paper families supplied one original scalar question each from the official
SciTaRC release. Reviewers received the complete benchmark-relevant tables/captions,
general Node arithmetic and a competent prompt. They received no reference answer
or reasoning plan. Selection, precision-based scoring and budgets preceded inference.
All twelve first attempts finished: eleven answered and one remained unresolved.
Seven matched the published numeric answer within its reported decimal precision;
six matched under a strict 1e-6 tolerance. No RAi treatment was run on these questions.

The five apparent mismatches do not establish five GPT scientific errors:

| Disagreement                     | Source/math audit of the supplied evidence                                                                         |
| -------------------------------- | ------------------------------------------------------------------------------------------------------------------ |
| Linear MMLU extrapolation        | The printed endpoints yield 1.0734042553, matching the model; the reference is 1.10%.                              |
| Average multilingual accuracy    | The model's explicit 0.8175 proportion equals the reference's 81.75 percent. The scorer ignored the unit label.    |
| Ratio raised to mean uncertainty | The metric scope is ambiguous. A literal execution of the reference plan also does not reproduce its 1.016 answer. |
| PSNR/SSIM/LPIPS arithmetic       | Exact decimal arithmetic yields 8.6905905556, matching the model; the reference is 8.6918.                         |
| BIRD versus standard prompting   | The supplied comparator table is SPIDER. The model explicitly left the requested BIRD margin unresolved.           |

This is a coordinator source/math audit, not independent human adjudication. It
does not change the original references, outputs, scores or denominators. No
adjusted accuracy percentage is substituted. Do not use the 7/12 reference agreement
as a GPT error rate or tune an intervention to agree with questionable gold.
Unused candidate families remain excluded from this exposed development analysis.

The private source release is pinned at SciTaRC Git commit
`d96f4e7b0d312cf1bfc2cc16345cd150ba0fa78d`; code and data terms differ. Data are
used privately for this noncommercial course probe under the release's CC BY-NC
4.0 declaration. No raw tables, passages or private transcripts are redistributed.
[Primary SciTaRC paper](https://arxiv.org/html/2603.08910v2).

## Accounting and next decision

These are native Codex subscription proxies, not actual ChatGPT product measurements.
Served model revisions, subscription dollars and hidden provider retries are unknown.
No project-paid model API calls or model judges were used. Exact first bytes and
all setup failures remain private; no later reply replaced a first outcome.
Numerical source preparation used two captured, no-redirect/no-retry GitHub requests.

Return to citation-specific evidence acquisition and retrieval. Preserve the earlier
lean candidate, avoid mandatory extra critique passes, and require verified task
headroom plus valid controls before another quality claim. An original-reference
recovery experiment is a separate bounded component study; it cannot establish
natural-gap recall or scientific source support by itself.
