# Scorer and family result tables

**Proposed rules. Unagreed.** The included fixtures and results are synthetic. Each family gets its own table. The scorer retains both alternative final views without choosing either when final selection is unresolved.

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

The scorer imports the tracked `spanOverlap`, 0.50 standard and 0.25 containment thresholds, and `KIND_MAPPING`. Located spans must share the virtual file. Eligible matches are assigned one to one within each track by descending intersection over union. Finding and verification tracks are independent. Equal overlaps retain check order, then target order. The JSON records the finding and verification matches separately, including check index and overlap. A control can have both matches and contributes at most one combined alarm. The converter still requires the stated claim text to be an exact substring of the source.

Gap findings match gaps and controls. Key-bound verifications match support targets and verification-eligible controls. The seven tracked support verdicts are reported separately. Detection includes `correct` and `detected`; exact verdict agreement counts only `correct`. A matched gap finding alarms on any control. A matched verification alarms on an eligible control for unsupported or partially supported. Wrong-work alone does not create a verification alarm. A matched `problem` typed `other` or `metadata-version` also counts in the finding alarm total.

For cited pairs, the converter applies the same overlap thresholds and selects the highest overlap for each supplied key. A highest-overlap tie for a key stays ambiguous. An omitted key may bind only a unique overlapping frozen pair. Pending citation-scope cases and gap-only flags on support targets are diagnostic, with no credit in the shown detection counts. Whether gap-only support flags should count remains undecided. The overall unchecked count covers targets with neither a primary nor diagnostic match. The support-verdict unchecked count also includes support targets without eligible verification even when a diagnostic exists.

## Differences from the tracked scorer

| Difference                                                                                                     | Reason                                                                                                                                                                                                                                                  |
| -------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Matched `other` and `metadata-version` problems count as finding alarms on controls.                           | The proposed shared-review mapping treats these as control alarms even though the tracked scorer has no corresponding finding kinds. These rows do not credit gap or support targets.                                                                   |
| Diagnostics are assigned only after eligible primary matches and do not award detections or alarms.            | A missing or ambiguous claim-key link and a gap-only support flag are open study decisions.                                                                                                                                                             |
| Supported suggestions and grounded counts use reported review text and exact frozen source quotes.             | A has no server preview or verified identity. The outputs keep these structural observations distinct from semantic correctness or approval.                                                                                                            |
| Every planned applicable label remains in its denominator. Valid incomplete reviews retain what they reported. | The study preserves failures and incomplete coverage across all three arms. The operator target plan supplies applicability. There is no tracked default adjudication filter or whole-run zeroing for partial coverage or tool errors in this proposal. |
| A and both B/C final views are kept under the study plan. Server coverage and tool errors are separate.        | The tracked two-condition scorer relies on native session reports. A has only its saved reply, and a B/C relay acceptance cannot choose a scoring view or establish shared-schema validity.                                                             |

See the [before-and-after worked arithmetic](WORKED-EXAMPLE.md).
