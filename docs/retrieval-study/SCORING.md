# Scorer and family result tables

**Proposed rules. Unagreed.** The included fixtures and results are synthetic. Each family gets its own table. The first identifiable final is primary in every arm. A malformed identifiable final stays invalid and keeps its denominators. A different relay-accepted final is diagnostic. Earlier replies of unclear intent are flagged, with any independent operator observation recorded separately.

## Reproduce

From the worktree root, use fresh IDs. Names beginning with `overlap-` build the expanded example.

```powershell
$example = 'overlap-rehearsal'
node --import tsx evals/retrieval-study/make-example.ts $example
node --import tsx evals/retrieval-study/tables.ts "results/retrieval-study/observations/example-$example/observations.json" "results/retrieval-study/examples/$example/target-plan.json" overlap-rehearsal-tables --diagnostic
```

The example command is diagnostic. For freeze-bound results, use `--freeze results/retrieval-study/freezes/FREEZE_ID`. The scorer checks the observation freeze digest, operator plan receipt, exact nine assignments, family hashes, cited pairs, and target plan bytes before scoring. It then reconverts the retained captures from the frozen operator plan, refuses any differing observations, and scores the reconverted data.

Applicable labels in `citation-review-proposed-target-plan@1` use `citation-review-cases@1`. Each family binds a converter draft ID, revision, draft hash and snapshot hash. Target cited-pair IDs refer to the frozen neutral operator inventory. Inapplicable slots remain visible without entering applicable denominators.

## Matching and outcomes

The scorer imports the tracked `spanOverlap`, 0.50 standard and 0.25 containment thresholds, and `KIND_MAPPING`. Located spans must share the virtual file. Finding and primary verification matches use one-to-one assignment by descending intersection over union. Equal overlaps retain check order, then target order. The JSON records finding, primary verification and control alarm matches separately, including check index and overlap. A control can have both matches and contributes at most one combined alarm. The converter still requires the stated claim text to be an exact substring of the source.

Gap findings match gaps and controls. The seven tracked support verdicts are reported separately. Detection includes `correct` and `detected`. Exact verdict agreement counts `correct`. An unsupported or partially-supported assessment needs a `problem` disposition to earn either credit. Contradictory checks appear in the JSON and cannot preempt eligible verification on a support target.

Both proposed verification rates use the number of verification-eligible controls as their denominator. A control contributes at most once to each numerator. Eligible checks share the file, meet the overlap threshold and resolve at least one key to the control pair. A neutral check cannot suppress an alarm. Overlap selects the trace among eligible signals.

- **Primary control alarm rate.** The check reports unsupported or partially supported, the disposition is `problem`, and all keys bind under the same rule as primary support verification.
- **Broader adverse-signal rate.** The check reports unsupported or partially supported and has a resolved key on that control. Partial-key links and contradictory dispositions can enter this rate. A primary alarm is also a broader signal.

Finding alarms are unchanged. A matched gap finding or a matched `problem` typed `other` or `metadata-version` counts on any control, with all controls as the denominator. Wrong-work identity alarms retain their existing separate verification-control rate. A wrong-work verdict alone contributes to identity. If a row also makes an adverse support assessment, that assertion is evaluated independently under the two support alarm rules. The JSON `falseAlarms` count is the union of finding alarms and primary verification alarms, once per control. It is no longer the combined column in the table.

For cited pairs, the converter applies the same overlap thresholds and selects the highest overlap for each supplied key. A highest-overlap tie for a key stays ambiguous. All reported keys must resolve for primary support-target verification and cited-claim coverage. An omitted key may bind a unique overlapping frozen pair. Partial matches remain visible. When at least one key resolves to a control's pair, an incomplete link can contribute a broader adverse signal or a wrong-work identity alarm. The corresponding trace records the binding status. The primary alarm rate requires complete binding. These rules remain proposed. Paragraph-only bindings remain diagnostic. Gap-only support flags are diagnostic and earn zero detection or verdict credit. A gap-only flag can be shown alongside an unresolved citation binding when there is no eligible verification for that target. The overall unchecked count excludes diagnostics. The support-verdict unchecked count includes support targets with only a diagnostic.

A quote-grounded suggestion requires a nonempty reported fix, a reported supported verdict, an exact quote from a permitted frozen source, and consistent provenance. The converter preserves the reported and frozen work, version, scope and locator alongside the exact quote match. It checks page, section and source/hash/UTF-16 components against the named unit, including comma-separated locators and tool locators such as `Page N / <section> / selection <id>`. Section names ignore case, extra spaces and a trailing period. A numbered title also matches by its name alone. Only a conflicting explicit `Section: <name>`, a conflicting section in the tool locator, or a different bare section number against a numbered title can produce a section mismatch. Loose forms such as `section <name>` and `<name> section` match an agreeing name and otherwise stay uncheckable. A bare section number is uncheckable against an unnumbered title. A limitation remains open for team review. A wrong name in loose wording can still earn quote-grounded suggestion credit when another locator part agrees, as in `page 4, Methods section` or `page 4, Appendix B`. Each part records its reported text and status. A locator matches when at least one part agrees and no recognized part contradicts the unit. Free text and selection IDs are recorded as `uncheckable`; selection IDs are not attested by the frozen snapshot. Uncheckable parts can accompany a matching locator. A matched page with an uncheckable section is **page-level grounding**. Only a matched section verifies section provenance. Each qualifying quote carries one locator grounding category. The page-level and section-confirmed quote-grounded counts can overlap when a suggestion has separate qualifying quotes. Summing the columns would double-count those suggestions. Both use the planned gap denominator. A locator with no checkable match or an unverified reported version earns no suggestion credit. Quote-grounded support detections count detections with a literal quote match. Semantic claim support is pending a separate judgment linking the passage to the claim.

## Differences from the tracked scorer

| Difference                                                                                                                  | Reason                                                                                                                                                                                                                      |
| --------------------------------------------------------------------------------------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Matched `other` and `metadata-version` problems count as finding alarms on controls.                                        | The proposed shared-review mapping treats these as control alarms.                                                                                                                                                          |
| Partial key links, contradictory support dispositions on support targets and gap-only support flags have diagnostic traces. | A trace preserves what the reviewer reported. Primary support credit requires a complete key link and a coherent disposition. A partially bound adverse control verdict can still count in the broader adverse-signal rate. |
| Wrong-work control alarms are reported independently.                                                                       | Citation identity is distinct from a verification alarm based on the support verdict.                                                                                                                                       |
| Quote-grounded suggestions use reported fixes and exact frozen quotes with consistent provenance.                           | A has no server preview. The metric records text grounding and provenance consistency. Researcher judgment about semantic support remains pending.                                                                          |
| All planned applicable targets remain in the denominators.                                                                  | The study preserves failures and partial coverage. No tracked default adjudication filter or whole-run zeroing applies.                                                                                                     |
| The first identifiable final is primary in A, B and C. Server coverage and errors are separate.                             | A has a saved reply. The later relay-accepted reply in B or C can be compared as a diagnostic.                                                                                                                              |

## Changed table fields

| At `9809756`                                   | Proposed draft                                                     | Denominator                    |
| ---------------------------------------------- | ------------------------------------------------------------------ | ------------------------------ |
| Control alarms (finding or broad verification) | Primary control alarm rate (coherent, fully bound adverse support) | Verification-eligible controls |
| Verification alarms                            | Broader adverse-signal rate                                        | Verification-eligible controls |
| Finding alarms                                 | Finding alarms, same count                                         | All applicable controls        |
| Identity false alarms                          | Identity false alarms, same count                                  | Verification-eligible controls |
| Quote-grounded suggestions                     | Quote-grounded suggestions, same count                             | Applicable gap targets         |
| No separate page-level column                  | Page-level quote-grounded suggestions                              | Applicable gap targets         |
| No separate section column                     | Section-confirmed quote-grounded suggestions                       | Applicable gap targets         |

The JSON adds separate target flags and traces for broader adverse signals and records locator grounding on evidence and suggestions. The primary verification trace and count exclude partial and contradictory rows. Other table fields keep their existing definitions. See the [before-and-after worked arithmetic](WORKED-EXAMPLE.md).
