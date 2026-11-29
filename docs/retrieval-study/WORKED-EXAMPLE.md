# Synthetic worked example with overlapping checks

**Proposed rules. Unagreed.** Before and after both use byte-identical ordinary reply, draft, snapshot, and target plan. Reproduce the current expanded result with the [synthetic commands](SCORING.md). This calculation concerns the `development-A` row.

Ten planned slots minus one inapplicable slot leaves nine targets. The denominators are two gaps, three support targets, four controls (two eligible for verification), eight paragraphs and six cited-claim pairs.

| Check and target                | Hand calculation                                                                                                                                                                                                                                                                                                                              |
| ------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Near-exact gap                  | The terminal period is outside the reported span. The check covers 35 of the 36 target UTF-16 code units, giving IoU **35/36**. The second check covers **34/36**. The higher-overlap check wins and the second remains unassigned. Its proposed fix has one grounded quote from the accepted alternate v2 source. The other quote is absent. |
| Citation mismatch               | Same file and exact span, IoU **1**. The wrong-work verdict is tied to `wrong-x`. The verification outcome is `correct`, with no grounded quote for that support detection.                                                                                                                                                                   |
| Material scope error            | Exact span, IoU **1**. Two possible cited keys remain. The diagnostic is pending, so the tracked verification outcome is `unchecked`.                                                                                                                                                                                                         |
| Own-result control              | A citation elsewhere in the paragraph does not create a verification-eligible control. The source-specific assertion remains unassigned and contributes no alarm.                                                                                                                                                                             |
| Whole synthesis paragraph       | The quote spans all 60 code units including the citation command, while the contained control is 51. IoU is **51/60 = 0.85**. Key `x` binds, so the reported partial support is one verification alarm.                                                                                                                                       |
| Deep-passage control            | Exact span and key, IoU **1**. Insufficient evidence remains unresolved and contributes no alarm.                                                                                                                                                                                                                                             |
| One check, two targets          | The 41-unit check covers the 21-unit gap and a 19-unit control. Both ratios, **21/41** and **19/41**, exceed the containment minimum of 0.25. The higher-overlap gap wins. The shorter control is unchecked.                                                                                                                                  |
| Support target flagged as a gap | Exact span, IoU **1**, but only a gap issue is reported. It adds one gap-only support flag and leaves the verification outcome `unchecked`. It receives no detection credit under the proposed output.                                                                                                                                        |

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
| Supported suggestions             |                   0/2 |   1/2 |
| Grounded quotes                   |                   1/2 |   1/2 |
| Grounded support detections       |                   0/3 |   0/3 |
| Paragraph coverage                |                   3/8 |   3/8 |
| Cited-claim coverage              |                   2/6 |   3/6 |
| Unresolved targets                |                     1 |     1 |
| Unchecked targets                 |                     4 |     2 |
| Pending support / control targets |                 1 / 1 | 1 / 0 |
| Unassigned problem checks         |                     4 |     2 |

After the fix, two gap detections, one correct support verdict, one verification alarm, one unresolved control, two diagnostic matches and two unchecked controls account for all nine targets. The three reported cited pairs are `wrong-x`, `synthesis-x` and `deep-y`. The extra synthesis pair comes from keyed overlap binding. The whole-review unchecked count excludes the two diagnostic matches, while the tracked support-verdict breakdown includes both as unchecked because neither has an eligible verification. The before scorer credited only correct support outcomes in its detection total and did not expose the verdict breakdown.

The two B views remain unselected. Schema-invalid, integrity-failed and missing views retain their planned denominators. The validation table remains separate from development.
