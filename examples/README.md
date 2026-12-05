# Manuscripts to try in RAi

Start with **[Calibrating Confidence in Neural Classifiers](manuscripts/Calibrating_Confidence_in_Neural_Classifiers.zip)**. Download the ZIP and upload it to RAi in ChatGPT **without extracting it**. Follow the [professor's quickstart](../docs/professor-quickstart.md) for the connection and review steps.

These are short, original **synthetic teaching manuscripts**, not published research papers or accuracy benchmarks. They cite the real paper [On Calibration of Modern Neural Networks — Guo et al., ICML 2017](https://proceedings.mlr.press/v70/guo17a.html). The source PDF is linked, not redistributed. Each ZIP includes its manuscript, bibliography, illustrative CSV and license; no answer key is included in the upload.

| ZIP                                                                                                                                            | What to use it for                                                                                                                                                                    |
| ---------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| [Calibrating_Confidence_in_Neural_Classifiers.zip](manuscripts/Calibrating_Confidence_in_Neural_Classifiers.zip)                               | First review: two source-backed statements need citations; one deliberately overbroad statement cannot be supported by this source.                                                   |
| [Calibrating_Confidence_in_Neural_Classifiers_With_Citations.zip](manuscripts/Calibrating_Confidence_in_Neural_Classifiers_With_Citations.zip) | Comparison: the actual earlier RAi export with the two supported citations added. The deliberately overbroad statement is still present, so this is not a fully corrected manuscript. |

## What to look for

Both ZIPs are one page with six prepared paragraphs and less than 3 KB each. In the latest live ChatGPT test on deployed `dc24a9b`, RAi assessed all six paragraphs, checked all four recorded evidence questions, offered two supported citation additions and blocked acceptance of the unsupported universal claim. The actual downloaded accepted-only ZIP is byte-identical to the comparison archive. Both included archives passed unmodified XeLaTeX/BibTeX compilation. Save, Undo and the original valid citation/toy-data preservation were also checked. This was an AI-operated engineering rehearsal, not independent human acceptance or evidence of general accuracy.

- The calibration-factors statement and the definition of temperature scaling should be checked against the real source. Look for an actual citation addition in the proposed change.
- The claim that temperature scaling guarantees better error detection on every dataset and deployment domain exceeds the source. Do not accept an unsupported replacement citation.
- The existing valid citation and the manuscript's own clearly labeled toy observations should be preserved.

Source access and model judgments can vary. Check the evidence and coverage in your own run; do not assume a fixed number of findings means the review is correct. Keep an unavailable source explicitly unresolved.

The [manifest](manifest.json) records archive hashes. The [validation receipt](../docs/evidence/professor-examples-20261205.json) separates the earlier native rehearsal from the current archive and compilation checks.
