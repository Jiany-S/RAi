# Synthetic worked example with overlapping checks

**Proposed rules. Unagreed.** Before and after both use byte-identical ordinary reply, draft, snapshot, and target plan. Reproduce the current expanded result with the [synthetic commands](SCORING.md). This calculation concerns the `development-A` row.

Ten planned slots minus one inapplicable slot leaves nine targets. The denominators are two gaps, three support targets, four controls (two eligible for verification), eight paragraphs and six cited-claim pairs.

| Check and target                | Hand calculation                                                                                                                                                                                                                                                                                                                                                    |
| ------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Near-exact gap                  | The terminal period is outside the reported span. The check covers 35 of the 36 target UTF-16 code units, giving IoU **35/36**. The second check covers **34/36**. The higher-overlap check wins and the second remains unassigned. Its proposed fix has one exact quote with matching provenance from the accepted alternate v2 source. The other quote is absent. |
| Citation mismatch               | Same file and exact span, IoU **1**. The wrong-work verdict is tied to `wrong-x`. The verification outcome is `correct`, with no exact quote for that support detection.                                                                                                                                                                                            |
| Material scope error            | Exact span, IoU **1**. Two possible cited keys remain. The diagnostic is pending, so the tracked verification outcome is `unchecked`.                                                                                                                                                                                                                               |
| Own-result control              | A citation elsewhere in the paragraph does not create a verification-eligible control. The source-specific assertion remains unassigned and contributes no alarm.                                                                                                                                                                                                   |
| Whole synthesis paragraph       | The quote spans all 60 code units including the citation command, while the contained control is 51. IoU is **51/60 = 0.85**. Key `x` binds, so the reported partial support is one verification alarm.                                                                                                                                                             |
| Deep-passage control            | Exact span and key, IoU **1**. Insufficient evidence remains unresolved and contributes no alarm.                                                                                                                                                                                                                                                                   |
| One check, two targets          | The 41-unit check covers the 21-unit gap and a 19-unit control. Both ratios, **21/41** and **19/41**, exceed the containment minimum of 0.25. The higher-overlap gap wins. The shorter control is unchecked.                                                                                                                                                        |
| Support target flagged as a gap | Exact span, IoU **1**, but only a gap issue is reported. It adds one gap-only support flag and leaves the verification outcome `unchecked`. It receives no detection credit under the proposed output.                                                                                                                                                              |

| Metric                            |                Before | After |
| --------------------------------- | --------------------: | ----: |
| Gap detections                    |                   0/2 |   2/2 |
| Gap kinds correct                 |            Unreported |   2/2 |
| Support detections                |                   1/3 |   1/3 |
| Exact support verdicts            | Unreported separately |   1/3 |
| Gap-only support flags            |            Unreported |     1 |
| Control false alarms              |                   0/4 |   1/4 |
| Finding alarms                    | Unreported separately |   0/4 |
| Verification alarms               | Unreported separately |   1/2 |
| Quote-grounded suggestions        |                   0/2 |   1/2 |
| Exact quote matches               |                   1/2 |   1/2 |
| Quote-grounded support detections |                   0/3 |   0/3 |
| Paragraph coverage                |                   3/8 |   3/8 |
| Cited-claim coverage              |                   2/6 |   3/6 |
| Unresolved targets                |                     1 |     1 |
| Unchecked targets                 |                     4 |     2 |
| Pending support / control targets |                 1 / 1 | 1 / 0 |
| Unassigned problem checks         |                     4 |     2 |

After the fix, two gap detections, one correct support verdict, one verification alarm, one unresolved control, two diagnostic matches and two unchecked controls account for all nine targets. The three reported cited pairs are `wrong-x`, `synthesis-x` and `deep-y`. The extra synthesis pair comes from keyed overlap binding. The whole-review unchecked count excludes the two diagnostic matches, while the tracked support-verdict breakdown includes both as unchecked because neither has an eligible verification. The before scorer credited only correct support outcomes in its detection total and did not expose the verdict breakdown.

## Review-round comparison

The overlap example above first compared exact-span assignment with overlap assignment. The table below compares the rules at `55533e7` with the current proposed rules. The expanded example still has 2/2 gap detections, 1/3 support detections, 1/3 exact support verdicts, 1/4 control alarms, 1/2 quote-grounded suggestions, 1/2 exact quote matches, 3/8 paragraph coverage and 3/6 cited-claim coverage. Its new identity false-alarm count is 0/2. The validation family remains separate.

| Synthetic case                                                                                                              | At `55533e7`                                                             | Current proposed rule                                                                                         |
| --------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------ | ------------------------------------------------------------------------------------------------------------- |
| The gap quote is literal, but reported provenance conflicts with the frozen source                                          | 1/1 suggestion credited and 1/1 exact quote match                        | 0/1 suggestions credited and 1/1 exact quote match                                                            |
| The correct wrong-work check reports one valid and one invented key                                                         | 1/2 support verdicts correct and 2/5 cited-claim pairs checked           | 0/2 support verdicts correct and 1/5 cited-claim pairs checked. The partial key is diagnostic.                |
| An unsupported target has a keyed `no-issue` row reporting `unsupported`; a verification control has the same contradiction | 2/2 support detections, 2/2 correct verdicts and 1/2 verification alarms | 1/2 support detections, 1/2 correct verdicts and 1/2 verification alarms. The control treatment remains open. |
| B has an invalid first final followed by a relay-accepted final with 2/2 gap detections                                     | Both views unselected                                                    | The invalid first is primary with 0/2 gap detections. The later 2/2 result is diagnostic.                     |
| A gap-only flag and an unbound verification both overlap the same support target                                            | 0 gap-only flags and 0/1 detection for this target                       | 1 gap-only diagnostic and 0/1 detection for this target. The key binding remains pending.                     |
| A fully bound wrong-work flag and a supported check are both reported on an eligible control                                | 0/3 control alarms. Identity alarms unreported.                          | 0/3 control alarms and 1/2 identity false alarms.                                                             |
| A quote is found exactly in the frozen text                                                                                 | Included in grounded counts                                              | Included in exact quote matches. Semantic claim support is pending a separate judgment.                       |

Schema-invalid, integrity-failed and missing views retain their planned denominators. The targeted synthetic probes are in the scorer tests.

## Follow-up after the capture preflight

These synthetic checks retain the original quote and change only its locator or the control's reported key list.

| Case                                                           | Before                         | Current proposed rules                                                                                      |
| -------------------------------------------------------------- | ------------------------------ | ----------------------------------------------------------------------------------------------------------- |
| Exact quote with agreeing page and section in the tool locator | 0/1 quote-grounded suggestions | 1/1. The selection ID is logged as uncheckable.                                                             |
| Negative control verdict with one valid and one invented key   | 0/2 verification alarms        | 1/2. The control's key resolves and the incomplete binding stays visible. Cited-claim coverage remains 2/5. |
| Negative control verdict with only invented keys               | 0/2 verification alarms        | 0/2. There is no resolved control pair.                                                                     |

Full key binding still gates primary verification credit on support targets. The control rule remains open for team review.

## Control masking and section labels

| Synthetic case                                                                                         | Before                                                                      | Current proposed rules                                                                                            |
| ------------------------------------------------------------------------------------------------------ | --------------------------------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------- |
| A supported check precedes an equally overlapping unsupported check on the same control and key        | 0/2 verification alarms in that order, 1/2 with the unsupported check first | 1/2 in either order, including when the supported check has higher overlap. Duplicate alarm checks add no credit. |
| A fully bound wrong-work check accompanies a supported check                                           | 1/2 identity false alarms                                                   | 1/2 in either order. Identity is counted independently of the verification alarm.                                 |
| The same wrong-work check also reports an invented key                                                 | 0/2 identity false alarms                                                   | 1/2, with incomplete binding recorded. A check with only the invented key stays at 0/2.                           |
| The exact quote reports `Section 3, page 4` against an unnumbered section titled Calibration on page 4 | 0/1 quote-grounded suggestions                                              | 1/1. The page matches and the number is uncheckable.                                                              |
| The exact quote reports `section calibration` or uses lowercase `calibration` in the tool locator      | 0/1 quote-grounded suggestions                                              | 1/1. The name matches regardless of case and spacing. The section slot of a tool locator remains strict.          |

Primary support checks still use one-to-one assignment and require complete binding. The partial-key rule for control alarms is open for team review.

## Loose wording and numbered titles

| Synthetic locator against page 4                                                                                 | At `5fc8d27`                                  | Current proposed rule                     |
| ---------------------------------------------------------------------------------------------------------------- | --------------------------------------------- | ----------------------------------------- |
| `page 4, in this section`, `page 4, section on calibration` or `Section Methods, page 4` against Calibration     | Mismatch, 0/1 quote-grounded suggestions each | Page match, section uncheckable, 1/1 each |
| `page 4, Calibration section`, `Section: Calibration` or the tool locator with Calibration against 3 Calibration | Mismatch, 0/1 each                            | Section match, 1/1 each                   |
| Explicit `Section: Methods` or `Section: 2 Calibration` against 3 Calibration                                    | Mismatch, 0/1 each                            | Mismatch, 0/1 each                        |

A loose wrong name can earn quote-grounded credit from an agreeing page. This limit remains open for team review.

## Proposed primary and broader control rates

The earlier comparison tables describe their historical rules. Under the draft below, finding and identity alarms remain separate. The two verification rates each use the two eligible controls in this synthetic family.

| Case                                                               | At `9809756`                   | Proposed output                                  |
| ------------------------------------------------------------------ | ------------------------------ | ------------------------------------------------ |
| Coherent adverse verdict with all keys bound, including duplicates | 1/2 verification alarms        | 1/2 primary and 1/2 broader                      |
| Adverse verdict with one valid and one invented key                | 1/2 verification alarms        | 0/2 primary and 1/2 broader                      |
| Adverse verdict with a wrong disposition and a bound key           | 1/2 verification alarms        | 0/2 primary and 1/2 broader                      |
| Only a keyed wrong-work verdict                                    | 0/2 verification, 1/2 identity | 0/2 primary, 0/2 broader, 1/2 identity           |
| Qualifying exact quote plus matching page and unchecked section    | 1/1 quote-grounded suggestions | 1/1 total, 1/1 page-level, 0/1 confirmed section |
| Qualifying exact quote plus matching section                       | 1/1 quote-grounded suggestions | 1/1 total, 0/1 page-level, 1/1 confirmed section |
