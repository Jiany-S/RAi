# Whole-draft citation review study

**Draft. Proposed scoring rules are unagreed. Measured result cells are empty.**

## Question and arms

With the same frozen draft and selected source corpus, how do ordinary file review, tool-assisted review, and tool-assisted review with explicit citation guidance compare on quote-grounded suggestions, detections, control alarms and coverage?

| Arm | Reviewer workflow                                                                               |
| --- | ----------------------------------------------------------------------------------------------- |
| A   | Ordinary file access with the common review instruction and frozen attachments.                 |
| B   | Generic reviewer with the selected-source tools and common review instruction.                  |
| C   | Same tool profile, input and common instruction as B, with additional citation-review guidance. |

B versus C is the guidance comparison. A versus B compares complete workflows because the file and tool interfaces expose and navigate evidence differently.

## Method

Use the frozen multi-file draft, paragraph inventory and source snapshot for each family. Pin instructions, settings, capture and delivery routes, tool profile, scoring inputs and attempt assignments before measured review. Run development A/B/C, validation one B/C/A and validation two C/A/B. Match visible settings and use fresh temporary sessions. Apply a 10-response and 60-minute ceiling. B/C also use at most 60 dispatched tool calls including bootstrap, with at most six requests per response.

Keep the first exported reply for each turn. Preserve parse, capture and execution failures in their planned slots. Convert the same final-review shape in all arms. Score the first identifiable final in each arm, including invalid first finals in the planned result. Flag earlier replies of unclear intent and retain a different relay-accepted final as a diagnostic. Report quote-grounded suggestions, control alarms, identity false alarms, paragraph coverage and cited-claim coverage separately. Report tool errors and server coverage beside reviewer-reported coverage. [Study protocol](../citation-review-retrieval-study.md) · [Proposed scoring rules](SCORING.md)

## Limits and confounds

- File access in A changes how evidence is delivered, found and displayed. Reading of attachments is unobserved. Successful marker recovery establishes access to specific material, with whole-file reading still unknown.
- Paragraph coverage in the final review is self-reported. B/C separately record coverage for tool-assessed material. Exact quotes establish text grounding. Semantic claim support is pending a separate judgment linking the passage to the claim. Frozen provenance is checked for quote-grounded suggestions.
- Plan one attempt per arm per family, with no repeats. The design cannot estimate within-condition run-to-run variability.
- Record the visible model label and settings. The exact served model ID or revision remains unknown wherever the product does not expose it. Equal visible labels establish only that the displayed setting matched.
- Prepared labels are provisional. Independent researcher adjudication is pending. An absent or inaccessible passage supplies insufficient evidence. Preserve the distinction from contradiction.
- Each validation family has at most one prepared gap target. One has none. Limit conclusions about gap detection to these prepared slots. The small, closed corpus also limits generalization.
- The proposed rules give gap-only flags on support targets zero credit, require complete key binding and coherent dispositions for primary support credit, and keep paragraph-only bindings diagnostic. Whether contradictory support rows should continue to contribute to control alarms remains open. The proposed rule that a partially bound negative verdict can count as a control alarm also awaits agreement.

## Earlier evidence

Jiany-S's development pilot compared a competent generic prompt with the RAi passage-workflow prompt on supplied passages. Label agreement was **10/12 vs. 7/12**. Both flagged **6/6** incorrect-labelled cases, and they flagged **2/6 vs. 5/6** correct-labelled cases, respectively. This was a passage-support component comparison. It provides no performance measurement for the full plugin. [Tracked pilot results by Jiany-S](https://github.com/Jiany-S/RAi/blob/486f447a8419b5b8085a4f67e3758310d9621a63/docs/citation-review-development-results.md#observed-results)

Jiany-S reported an exploratory workflow study of supplied claim–passage pairs. Its new-family validation split had 12 cases across three paper families. Generic review agreed with 9 of 12 labels. The shorter rule and both claim-first conditions each agreed with 8 of 12. Generic review with passage tools agreed with 7 of 12. The evidence-first rendered export left all 12 validation cases unassessed. The study did not demonstrate a quality gain from the added stages or passage tools. Its scope was supplied-passage verification. [Tracked results by Jiany-S](https://github.com/Jiany-S/RAi/blob/3e66b4f99fbc885c27fe1c9df062ba9f6e87d4ce/docs/citation-review-prompt-study-results.md#measured-results)

## Empty result tables

These are the scorer columns with planned denominators from the public target-status manifest. An em dash is an unfilled result, including where the planned denominator is zero. The public manifest does not give a cited-claim-pair denominator. Populate that column from the frozen neutral pair inventory. Use actual server reports for server denominators. Keep family results separate. [Public target-status manifest](../../evals/manifests/citation-review-retrieval-target-status-v1.json)

### Development · `2608.18656v1`

Applicable slots 5. Inapplicable slots 2.

| Attempt | Arm | View    | Attempt state | Eligibility | Terminal reason | Review reason | Gaps detected | Gap kinds correct | Support detected | Support correct | Support outcomes | Quote-grounded support detections | Gap-only support flags | Control alarms | Finding alarms | Verification alarms | Identity false alarms | Quote-grounded suggestions | Exact quote matches | Paragraphs | Cited claims | Unresolved | Unchecked | Support pending | Control pending | Server paragraphs | Server cited pairs | Tool errors | Earlier unclear turns |
| ------- | --- | ------- | ------------- | ----------- | --------------- | ------------- | ------------: | ----------------: | ---------------: | --------------: | ---------------: | --------------------------------: | ---------------------: | -------------: | -------------: | ------------------: | --------------------: | -------------------------: | ------------------: | ---------: | -----------: | ---------: | --------: | --------------: | --------------: | ----------------: | -----------------: | ----------: | --------------------: |
| —       | A   | Pending | —             | —           | —               | —             |           —/1 |               —/1 |              —/2 |             —/2 |                — |                               —/2 |                      — |            —/2 |            —/2 |                 —/1 |                   —/1 |                        —/1 |                   — |      —/119 |            — |          — |         — |               — |               — |                 — |                  — |           — |                     — |
| —       | B   | Pending | —             | —           | —               | —             |           —/1 |               —/1 |              —/2 |             —/2 |                — |                               —/2 |                      — |            —/2 |            —/2 |                 —/1 |                   —/1 |                        —/1 |                   — |      —/119 |            — |          — |         — |               — |               — |                 — |                  — |           — |                     — |
| —       | C   | Pending | —             | —           | —               | —             |           —/1 |               —/1 |              —/2 |             —/2 |                — |                               —/2 |                      — |            —/2 |            —/2 |                 —/1 |                   —/1 |                        —/1 |                   — |      —/119 |            — |          — |         — |               — |               — |                 — |                  — |           — |                     — |

### Validation one · `2609.11029v1`

Applicable slots 4. Inapplicable slots 3.

| Attempt | Arm | View    | Attempt state | Eligibility | Terminal reason | Review reason | Gaps detected | Gap kinds correct | Support detected | Support correct | Support outcomes | Quote-grounded support detections | Gap-only support flags | Control alarms | Finding alarms | Verification alarms | Identity false alarms | Quote-grounded suggestions | Exact quote matches | Paragraphs | Cited claims | Unresolved | Unchecked | Support pending | Control pending | Server paragraphs | Server cited pairs | Tool errors | Earlier unclear turns |
| ------- | --- | ------- | ------------- | ----------- | --------------- | ------------- | ------------: | ----------------: | ---------------: | --------------: | ---------------: | --------------------------------: | ---------------------: | -------------: | -------------: | ------------------: | --------------------: | -------------------------: | ------------------: | ---------: | -----------: | ---------: | --------: | --------------: | --------------: | ----------------: | -----------------: | ----------: | --------------------: |
| —       | B   | Pending | —             | —           | —               | —             |           —/1 |               —/1 |              —/2 |             —/2 |                — |                               —/2 |                      — |            —/1 |            —/1 |                 —/0 |                   —/0 |                        —/1 |                   — |       —/78 |            — |          — |         — |               — |               — |                 — |                  — |           — |                     — |
| —       | C   | Pending | —             | —           | —               | —             |           —/1 |               —/1 |              —/2 |             —/2 |                — |                               —/2 |                      — |            —/1 |            —/1 |                 —/0 |                   —/0 |                        —/1 |                   — |       —/78 |            — |          — |         — |               — |               — |                 — |                  — |           — |                     — |
| —       | A   | Pending | —             | —           | —               | —             |           —/1 |               —/1 |              —/2 |             —/2 |                — |                               —/2 |                      — |            —/1 |            —/1 |                 —/0 |                   —/0 |                        —/1 |                   — |       —/78 |            — |          — |         — |               — |               — |                 — |                  — |           — |                     — |

### Validation two · `2609.06218v2`

Applicable slots 4. Inapplicable slots 3.

| Attempt | Arm | View    | Attempt state | Eligibility | Terminal reason | Review reason | Gaps detected | Gap kinds correct | Support detected | Support correct | Support outcomes | Quote-grounded support detections | Gap-only support flags | Control alarms | Finding alarms | Verification alarms | Identity false alarms | Quote-grounded suggestions | Exact quote matches | Paragraphs | Cited claims | Unresolved | Unchecked | Support pending | Control pending | Server paragraphs | Server cited pairs | Tool errors | Earlier unclear turns |
| ------- | --- | ------- | ------------- | ----------- | --------------- | ------------- | ------------: | ----------------: | ---------------: | --------------: | ---------------: | --------------------------------: | ---------------------: | -------------: | -------------: | ------------------: | --------------------: | -------------------------: | ------------------: | ---------: | -----------: | ---------: | --------: | --------------: | --------------: | ----------------: | -----------------: | ----------: | --------------------: |
| —       | C   | Pending | —             | —           | —               | —             |           —/0 |               —/0 |              —/2 |             —/2 |                — |                               —/2 |                      — |            —/2 |            —/2 |                 —/1 |                   —/1 |                        —/0 |                   — |      —/120 |            — |          — |         — |               — |               — |                 — |                  — |           — |                     — |
| —       | A   | Pending | —             | —           | —               | —             |           —/0 |               —/0 |              —/2 |             —/2 |                — |                               —/2 |                      — |            —/2 |            —/2 |                 —/1 |                   —/1 |                        —/0 |                   — |      —/120 |            — |          — |         — |               — |               — |                 — |                  — |           — |                     — |
| —       | B   | Pending | —             | —           | —               | —             |           —/0 |               —/0 |              —/2 |             —/2 |                — |                               —/2 |                      — |            —/2 |            —/2 |                 —/1 |                   —/1 |                        —/0 |                   — |      —/120 |            — |          — |         — |               — |               — |                 — |                  — |           — |                     — |

## Pending checks and fallback

The preflight did not establish byte-preserving whole-reply export. Both long pastes became attachments. Agree and verify capture and delivery for measured sessions. See the [preflight findings](REAL-SESSION-CHECK.md#findings-from-preflight-01). Agree scoring, record adjudication status, verify official packet byte counts and hashes, and approve an exact-head measured freeze with the selected tool profile and visible settings.

If no measured runs are available, use this wording:

> Only the capture, conversion, scoring, and freeze pipeline was exercised with scripted inputs. No measured reviewer runs were completed. These checks establish pipeline behavior and support no claim about comparative citation-review quality.
