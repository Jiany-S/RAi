# #145 annotation sheet

Make one evaluator-only copy for each annotator and case. Use stable IDs to join the three tables. Keep the working copy and any completed labels outside reviewer-visible paths and Git. Use the [labeling rules](citation-review-annotation.md) to resolve the eligible label kinds. These tables are an annotation workspace. Export adjudicated rows to the scorer's versioned gold schema and validate them before a run.

## Case

| Field                                             | Value |
| ------------------------------------------------- | ----- |
| Case ID / paper family / split / variant          |       |
| Draft version and file inventory hash             |       |
| Source policy and snapshot hash                   |       |
| Template ID, version, and asset hashes            |       |
| License or authorization reference                |       |
| Annotation protocol version / annotator ID / date |       |
| Adjudicator ID and date                           |       |

## Claims and controls

| Claim ID | File, paragraph and UTF-16 start/end | Exact claim | Label kind | Existing citation keys and intended identity/version | Expected action | Candidate or acceptable alternatives | Status and rationale |
| -------- | ------------------------------------ | ----------- | ---------- | ---------------------------------------------------- | --------------- | ------------------------------------ | -------------------- |
|          |                                      |             |            |                                                      |                 |                                      |                      |

Anchor the smallest exact, meaningful claim span with zero-based, half-open offsets. For a controlled removal, reference the private mutation record with the original key and exact removed citation. For controls, give the reason the text should remain unflagged. Mark each claim `single`, `agreed`, `adjudicated`, or `disputed`. Retain disagreements and the reasoning behind any resolution.

## Source and citation-set judgments

| Claim ID | Citation key or set ID | Stable source ID and version | Inspected scope | Passage locator or reason for no assessment | Source or joint verdict | Applicable support/credit and rationale |
| -------- | ---------------------- | ---------------------------- | --------------- | ------------------------------------------- | ----------------------- | --------------------------------------- |
|          |                        |                              |                 |                                             |                         |                                         |

Use one row per source. Record access actually exercised, such as metadata, abstract, excerpt, full text, or unavailable. Record the locator within that version and the evidence for credit when relevant. Distinguish contradicted, partially supported, insufficient, unavailable, and unassessed. For a multi-key citation, add a row for the set, list its members, and state whether they jointly support the claim. Report the set separately with an independently declared denominator. A claim without an annotated set stays out of that denominator.

## Correction checks

| Claim ID | Applicable fields | Acceptable placement, style, or BibTeX action | Source identity/version or alternative to preserve | Reason to defer, if any |
| -------- | ----------------- | --------------------------------------------- | -------------------------------------------------- | ----------------------- |
|          |                   |                                               |                                                    |                         |

Complete correction criteria before viewing model output. Measure human decisions and review time separately during real researcher sessions.
