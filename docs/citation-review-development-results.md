# First ChatGPT passage-support development result

The added RAi prompt did not improve agreement with the dataset labels in this first small run.
Both conditions detected all six constructed errors. The RAi condition flagged more cases labelled
Correct. These observations identify a development problem; they do not establish the performance
of the full plugin or independently adjudicated citation-review accuracy.

## Observed results

The frozen [protocol](citation-review-development-pilot.md) used 12 SciCiteVal context/passage pairs
from three ML paper families: six Correct and six Incorrect labels. No failed, missing or abstained
case was excluded. The standalone scorer was committed before inference at
`9118dfbb883678768dffae50980c1ba5d78311c1`.

| Metric against the existing dataset labels | Competent generic prompt | RAi passage-workflow prompt |
| ------------------------------------------ | ------------------------ | --------------------------- |
| Label agreement                            | 10/12                    | 7/12                        |
| Incorrect cases flagged                    | 6/6                      | 6/6                         |
| Correct-labelled cases flagged             | 2/6                      | 5/6                         |
| Missing assessments or abstentions         | 0/12                     | 0/12                        |
| Structurally valid assessments             | 12/12                    | 12/12                       |
| Exact quote provenance checks passed       | 12/12                    | 12/12                       |

Per-family agreement was respectively 4/4 versus 2/4 for `paper_1`, 3/4 versus 2/4 for `paper_3`,
and 3/4 versus 3/4 for `paper_6`. Repeated/sibling cases are not independent papers. Exact quotes
and structural validity do not validate the semantic judgments or their reasons.

## Conditions and evidence

Both runs used the actual ChatGPT UI, Chat mode, visible Medium power and fresh temporary chats
with **Unpersonalized** selected. The UI explicitly stated that memory, plugins and custom
instructions would be ignored. Both received the same uploaded reviewer packet and were instructed
to use only its passages, without browsing or outside knowledge. The order was generic first,
then RAi. Only the pre-frozen workflow guidance differed; no feedback, hints, regenerated answer
or revised prompt was supplied.

The underlying model ID/revision, token usage, monetary cost of ChatGPT product usage and backend
processing latency were not exposed. They remain unknown. Equal visible settings do not establish
an identical underlying API model. No reliable latency or token-cost comparison is reported.
No native RAi plugin or retrieval tool was used in this component comparison.

The first complete replies were captured as the assistant message's rendered plain text; neither
was a preformatted/code block. Their UTF-8 file hashes match the browser-captured text hashes.
No JSON substring extraction, fence stripping, quote repair or selection of a later answer occurred.
Raw answers, chat URLs and capture metadata stay in ignored results, outside Git.

| Frozen/captured artifact          | SHA-256                                                            |
| --------------------------------- | ------------------------------------------------------------------ |
| Input packet                      | `2d56024cfa5d39219df21763a33a9a8c789a09d77952263bc38b65d69b964a8a` |
| V2 preparation manifest           | `0d7ff0533c454ce2680c0c0d48207252b3078f879383b708f9b35abe803ee20d` |
| Generic first reply               | `e439101b571f52d97c96669e9a9a304a6d5c6da6be5558d046caf8a9326664ae` |
| RAi first reply                   | `e60b1ffe5653ad0398016fef9b3422debe2f811f4b55bf9ce1720f1f2c88f430` |
| Original paired aggregate (@1)    | `1ee0c87212c1fd8be7370a17116ef15f483988bbb3bf8dd27a561099d0d15259` |
| Post-review paired aggregate (@2) | `356be1b0e34fba6a066ef3fc56af91f6ce4fc2494ee39d8da7bf7b619d68c6da` |

Review after inference found that the initial Python decoder accepted bare non-JSON numeric tokens.
Scorer `@2` rejects `NaN`, `Infinity` and `-Infinity`, including in extra fields, while preserving
duplicate-key and strict UTF-8 rejection. It records a new scorer hash and separate aggregate without
overwriting the original. All condition metrics and raw-response hashes were checked identical;
neither actual reply contains those invalid tokens. This post-run correction does not alter prompts,
gold or denominators, and is not represented as having been frozen before inference. The current
protocol command reproduces the `@2` aggregate. Thirteen synthetic Python tests include the failing
regression and valid quoted-token controls. The source dataset is [SciCiteVal](https://aclanthology.org/2026.lrec-1.125/),
with rights and source/version details recorded in the [dataset survey](citation-review-datasets.md).
This subset contains adapted QASA contexts and controlled distortions, rather than a representative
sample of naturally wrong citations in complete drafts.

## Interpretation and next test

Semantic rationale review and researcher adjudication remain **pending**. Initial error-analysis
hypotheses include treating unavailable paper-wide evidence as partial support and overchecking
minor qualifications. Several contexts make assertions about an entire paper while providing only
a passage. That scope mismatch needs explicit adjudication; it is not a reason to remove cases or
change the recorded labels after seeing the result.

Review the disagreements with researchers, align evidence scope with the claim, and distinguish
material citation errors from unavailable evidence and minor wording advice. Any revised prompt is
a development variant and must be frozen before testing new paper families. A later comparison must
also test the actual tools, retrieval, whole-manuscript coverage, missing citations and the native
ChatGPT workflow. Three development families, one order and one answer per condition cannot support
a general superiority claim.

New OpenRouter and AWS spending for this session was zero. ChatGPT product usage was not assigned
a fabricated zero token/cost value; earlier project spending remains unknown.
