# Whole-draft citation review poster outline

**Draft. Proposed rules are unagreed. Measured results pending.**

## Question

Can a reviewer find grounded citation issues and avoid false alarms across a whole draft with a fixed source corpus? The conditions are ordinary files (A), tools with generic instructions (B), and the same tools plus citation-review guidance (C).

## Methods panel

Show the three-arm flow from the frozen multi-file draft, paragraph inventory and source snapshot, through the first saved replies, to separate family results. Balance the order as A/B/C, B/C/A and C/A/B. Retain invalid, incomplete and missing attempts in the planned inventory. Score the first identifiable final in each arm, retain later relay-accepted finals as diagnostics and flag earlier unclear replies. Show quote-grounded suggestions, control alarms, identity false alarms, paragraph coverage and cited-claim coverage independently.

Use one panel per family. The figures are planned denominators. Populate result panels from the [empty scorer tables](REPORT-DRAFT.md#empty-result-tables).

| Planned family                  | Gap targets | Support targets | Controls | Paragraphs | Cited-claim pairs        | Result |
| ------------------------------- | ----------: | --------------: | -------: | ---------: | ------------------------ | ------ |
| Development · `2608.18656v1`    |           1 |               2 |        2 |        119 | Pending frozen inventory | —      |
| Validation one · `2609.11029v1` |           1 |               2 |        1 |         78 | Pending frozen inventory | —      |
| Validation two · `2609.06218v2` |           0 |               2 |        2 |        120 | Pending frozen inventory | —      |

## Context panel

Jiany-S's development pilot compared a competent generic prompt with the RAi passage-workflow prompt on supplied passages. Label agreement was **10/12 vs. 7/12**. Both flagged **6/6** incorrect-labelled cases, and they flagged **2/6 vs. 5/6** correct-labelled cases, respectively. This was a passage-support component comparison. It provides no performance measurement for the full plugin. [Tracked pilot results by Jiany-S](https://github.com/Jiany-S/RAi/blob/486f447a8419b5b8085a4f67e3758310d9621a63/docs/citation-review-development-results.md#observed-results)

Jiany-S reported an exploratory supplied-passage study that did not demonstrate a quality gain from added review stages or passage tools. On the 12 validation cases, generic review agreed with 9 labels and generic review with passage tools agreed with 7. The evidence-first rendered export left all 12 validation cases unassessed. The findings concern supplied passages. This study asks about whole-draft review. [Tracked results by Jiany-S](https://github.com/Jiany-S/RAi/blob/3e66b4f99fbc885c27fe1c9df062ba9f6e87d4ce/docs/citation-review-prompt-study-results.md#measured-results)

## Interpretation panel

- B versus C holds the tool profile fixed for the guidance question. File access changes with A, so A versus B compares workflows. Actual reading of attachments is unobserved.
- Final-review coverage is self-reported. Separate relay records show tool-assessed coverage for B/C. Semantic claim support is pending a separate judgment linking the passage to the claim. Gap-only support flags, incomplete citation bindings and contradictory dispositions on support targets yield diagnostics without credit. Treatment of contradictory control alarms remains open.
- One planned attempt per arm per family, with no repeats. Record visible settings. Any unexposed served model ID or revision remains unknown.
- Prepared labels are provisional. Each validation family has at most one prepared gap target. Show family results independently and limit any gap-detection claim to those slots.

## Conclusion panel and gates

Leave the conclusion empty until measured results are available. Pending gates include the real-session capture and delivery checks, packet verification, agreement on scoring rules and exact-head measured freeze approval. Preserve both first and relay-accepted views when they differ while the choice remains open.

If no measured runs are available, display:

> Only the capture, conversion, scoring, and freeze pipeline was exercised with scripted inputs. No measured reviewer runs were completed. These checks establish pipeline behavior and support no claim about comparative citation-review quality.
