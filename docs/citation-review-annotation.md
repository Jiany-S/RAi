# Citation-review annotation proposal

Draft for Amir’s review. Annotation rules, source access, and the citation template are pending agreement.

## Labeling rules

Anchor each label to the smallest exact claim span that preserves its meaning. Record the file, zero-based half-open UTF-16 offsets, verbatim claim, and source identity where known. Record a DOI and version where distinguishable, or a versioned arXiv ID. List acceptable alternatives only when inspected evidence supports the same claim and the attribution is appropriate.

| Label               | Rule                                                                                                                                                     |
| ------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Natural gap         | An authorized draft makes an externally grounded claim that needs a source and lacks clear local or continuing attribution.                              |
| Unmarked removal    | Remove a known supporting citation from an authorized copy. Require the surviving text to remain intact and independently citation-worthy.               |
| Wrong citation      | The cited identity or version differs from the intended or appropriate work. Record the identity evidence.                                               |
| Unsupported claim   | The inspected cited text fails to support the material assertion. Preserve access uncertainty and distinguish contradiction from missing detail.         |
| Inflated claim      | The source supports a narrower assertion. Record the unsupported scope, effect size, population, certainty, or causal language.                          |
| Attribution error   | The claim assigns an idea, finding, or contribution to the wrong work or obscures whose contribution it is.                                              |
| Secondary credit    | A secondary source reports a specific original contribution that warrants direct credit. Inspect the original where authorized and record access limits. |
| Own result          | The draft explicitly identifies the finding as its own, with usable internal context.                                                                    |
| Common knowledge    | A reader in the target field can reasonably treat the assertion as background knowledge without source-specific evidence.                                |
| Nearby attribution  | A nearby citation clearly governs this claim in context.                                                                                                 |
| Valid synthesis     | The cited synthesis supports a synthesis-level statement and is appropriate for the credit being given.                                                  |
| Correctly supported | The cited work and version support the actual claim at its stated scope and strength.                                                                    |

## Evidence and adjudication

Reviewers in every comparison arm receive the same versioned draft, bibliography, allowed sources, and access limits. Claims about support and credit need the cited or candidate passage and enough surrounding context to judge it. Use abstract-only cases when the abstract is the authorized scope and record that limitation. Record missing text or conflicting identity evidence as an access or adjudication issue. Keep PDF and TeX variants, revisions, and exports in the same paper-family split.

Have a second annotator independently assess each claim, source role, and acceptable alternative. Mark one annotation as `single` and independent concurrence as `agreed`. Where judgments differ, retain each annotator’s reasoning in evaluator-only disagreement notes. An adjudicator records the resolution and rationale under `adjudicated`, or records competing judgments under `disputed` if evidence remains insufficient. Decide the treatment of disputed items before freeze.

For a controlled removal, preserve the key, exact removed citation text, and original source identity in evaluator-only labels. Strip the selected citation without placeholders. Remove the old bibliography entry when otherwise unused and exclude cases where a retained citation exposes the removed key. Verify the edited draft and all reviewer-facing files and text for leaks. Give reviewers only the authorized snapshot and case-specific source access. Keep original manuscripts, mutation logs, gold labels, and evaluator manifests outside reviewer tool, search, and file access. The synthetic fixture keeps reviewer files in `inputs/`, evaluator-only labels in `gold/`, and the evaluator-only `manifest.json` in the parent directory.

## Open questions

- Which citation template and version should the first papers use?
- Which sources and versions can be shared for each case, and who will adjudicate support and credit disagreements?
- What PDF extraction snapshot and page anchors should annotations use, and how should extraction failures and disputed labels enter the denominators?
