# Citation-review dataset candidates

Primary-source reconnaissance, checked November 28, 2026. These resources cover different component
tasks; none alone establishes RAi's whole-manuscript missing-citation quality. No held-out label
files were inspected during reconnaissance. The [development pilot](citation-review-development-pilot.md)
separately reserves selected SciCiteVal ML families for development.

## Immediate choices

Use SciCiteVal for passage-support errors and contextual ACL-cite material for development controls.
CitationR is the strongest natural missing-reference lead, pending archive access and dataset terms.
Keep biomedical literature as taxonomy or transfer motivation, outside the course's
computing/engineering application evaluation. Own results, continuing attribution, valid review
synthesis, unavailable text and original-result credit still need targeted researcher adjudication.

| Resource and original sources                                                                                                                                                                                                                                                                                                        | Unit, labels and fit                                                                                                                                                                                                                                   | Access/license and split limitations                                                                                                                                                                                                                                                                                                                                         |
| ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| **SciCiteVal**, [LREC 2026 paper](https://aclanthology.org/2026.lrec-1.125/), [author card](https://huggingface.co/datasets/birdie0111/SciCiteVal/raw/main/README.md)                                                                                                                                                                | 1,034 context/evidence pairs: 302 Correct, 302 Incorrect, 430 Unrelated; five distortion subtypes. Correct/Incorrect derive from QASA; Incorrect is manually constructed. Unrelated cases are natural citations but use abstracts. ML/biology.         | Card declares **CC BY 4.0**. One packaged `train` file, not an official held-out partition. Annotation file preserves original QASA IDs. Group originals, distortions and source papers together; audit overlap with QASA-derived resources. Pilot pins revision `d0bcba167856c634237ee87afc564085ae3417b1`.                                                                 |
| **CitationR**, [LREC-COLING 2024 paper](https://aclanthology.org/2024.lrec-main.1196/), [author repository](https://github.com/ChainsawM/RMC)                                                                                                                                                                                        | Reviewer-identified missing references for 7,528 ICLR/NeurIPS submissions; extended candidate collection adds 40,810 papers. Strong whole-paper omission task match; no paragraph-local support/error gold.                                            | Base/extended archives are linked through Baidu Drive; not downloaded in reconnaissance. **Dataset license unknown** in checked README/repository; paper copyright is not data permission. Temporal split; additionally group resubmissions/versions. Reviewer suggestions are incomplete positives, not proof every alternative is wrong or every recommendation mandatory. |
| **ACL-cite (Gosangi et al.)**, [NAACL 2021 paper](https://aclanthology.org/2021.naacl-main.359/), [Zenodo v1](https://zenodo.org/records/4651554)                                                                                                                                                                                    | Over 2.7M ordered sentences from 17,440 ACL papers with section/paragraph context, marker-removed/raw text and binary citation-presence labels. Useful contextual development material.                                                                | **CC BY 4.0**, DOI `10.5281/zenodo.4651554`; document-level CSV splits. Presence is not an exhaustive expert judgment of need. Hide raw marker-bearing text/labels; group versions and check cross-resource overlap. An uncited sentence is not automatically a clean negative control.                                                                                      |
| **CiteWorth**, [ACL Findings 2021 paper](https://aclanthology.org/2021.findings-acl.157/), [author repo](https://github.com/copenlu/cite-worth), [data license](https://raw.githubusercontent.com/copenlu/cite-worth/master/data-license.txt)                                                                                        | Ordered sentence labels within paragraphs, citation presence, domains/sections/reference IDs. Useful domain/context diagnostic rather than natural missing-reference recall.                                                                           | HF `copenlu/citeworth`, S2ORC `20200705v1`; data **CC BY-NC 2.0**, code MIT. Group paper IDs, filter CS/engineering, hide citation spans and verify published split isolation. Cross-dataset and model-pretraining overlap remain risks.                                                                                                                                     |
| **SciCite / ACL-ARC**, [NAACL 2019 paper](https://aclanthology.org/N19-1361/), [author repo](https://github.com/allenai/scicite)                                                                                                                                                                                                     | SciCite: 11,020 intent-labelled citations, background/method/result comparison. ACL-ARC: 1,941 CL instances with finer functions. Helps build purpose-sensitive controls.                                                                              | Public archive links and citing/cited IDs; repository Apache 2.0, separate external-data/source-text terms not explicit in checked README. Verify before redistribution. Group paper families rather than assuming stratified instance splits isolate papers. Intent does not establish source support or original credit.                                                   |
| **SciFact / SciFact-Open**, [2020 paper](https://aclanthology.org/2020.emnlp-main.609/), [original license](https://raw.githubusercontent.com/allenai/scifact/master/LICENSE.md), [2022 Open paper](https://aclanthology.org/2022.findings-emnlp.347/), [Open schema](https://github.com/dwadden/scifact-open/blob/main/doc/data.md) | SciFact has 1,409 rewritten claims/5,183 abstracts, support/refutation/no-info and rationales. Open adds pooled evidence over 500K abstracts for 279 claims. Abstract verification; biomedical scope.                                                  | Original claims/annotations **CC BY 4.0**, abstracts **ODC-By 1.0**, code Apache 2.0. New Open annotation terms need verification. Open inherits original **test** claims; it is not independent development data. Pooled highlights are model-predicted, not human gold rationales; unjudged evidence is not automatically false.                                           |
| **Citation-Integrity**, [Bioinformatics 2024 paper](https://pmc.ncbi.nlm.nih.gov/articles/PMC11231046/), [author repo](https://github.com/ScienceNLP-Lab/Citation-Integrity)                                                                                                                                                         | 3,063 natural citation instances/100 reference papers with context and full-text evidence; includes contradiction, weak substantiation, misquote, oversimplification, indirect attribution and ambiguity. Best verified indirect-credit taxonomy here. | Repo software MIT; separate dataset/source-text redistribution terms unclear in checked README. Split by reference article 70/10/20; also group shared citing manuscripts. Biomedical-only transfer caveat. INDIRECT must not automatically invalidate a review used appropriately for synthesis; prioritized labels may hide multiple applicable errors.                    |
| **CiteCheck (Khajavi et al., 2026)**, [arXiv v2](https://arxiv.org/abs/2605.27700v2), [author schema/license](https://raw.githubusercontent.com/FirstPrinciplesLabs/citecheck/main/dataset/SCHEMA.md)                                                                                                                                | 982 physics bibliography entries across 42 collections; controlled valid/minor metadata/major fabricated-or-wrong-work labels. Identity/metadata diagnostic, not semantic support or missing-credit gold.                                              | Data explicitly **MIT**. Collection-based development/test partition; audit repeated originals and few-shot exemplar isolation. Hide original references/corruption notes/labels. Pin repo and asset hashes; v2 paper revised October 3, 2026.                                                                                                                               |
| **RefVerifier reproduction package**, [ATIQSER 2026 paper](https://arxiv.org/abs/2609.07652v1), [author repo](https://github.com/stefaniamocan/refverifier-atiqser26), [license notice](https://raw.githubusercontent.com/stefaniamocan/refverifier-atiqser26/main/LICENCE)                                                          | 153 manually annotated citance-reference rows/eight manuscripts, plus component datasets. Useful small workflow/reproducibility comparator; largely supported claims and system-assisted evidence/context refinement.                                  | Scripts/manifests MIT; underlying data retain source terms. Eight-manuscript text/label rights and completeness need checking; unpublished participant data are privacy-limited. Keep whole papers together and audit component overlap. Its dataset-license manifest conflicts with some current upstream terms; verify upstream directly.                                  |

## Generated-answer attribution is a different task

[Amazon RefChecker](https://github.com/amazon-science/RefChecker) ([paper](https://arxiv.org/abs/2405.14486))
has 300 QA/RAG/summarization inputs with seven LLM responses each and human-labelled claim triplets.
It helps fine-grained factuality methodology; group all responses/triplets from an input together.
Code is Apache 2.0; benchmark/constituent-data terms need separate checking. It is distinct from
similarly named bibliography-checking tools.

[ALCE](https://github.com/princeton-nlp/ALCE) ([paper](https://aclanthology.org/2023.emnlp-main.398/))
provides citation correctness/completeness metrics for generated ASQA/QAMPARI/ELI5 answers and
retrieved passages. Code is MIT; constituent data/corpus terms remain separate. Reuse metric ideas
with a declared task adaptation; generated-answer evaluation and automatic NLI judgments are not
scientific-draft error gold.

[CiteCheck (Xu et al., 2025)](https://arxiv.org/abs/2502.10881),
[author repo](https://github.com/xzy-xzy/CiteCheck), concerns Chinese RAG statement/document
faithfulness, with original and changed/deleted-document augmentations. It is not the 2026 physics
bibliography benchmark. Dataset terms were not verified; group questions, evidence and augmentations.
Its immediate language/task fit is lower for RAi.

## CNCV: citation scope, evidence retrieval and severity

[He et al. (2026)](https://arxiv.org/abs/2608.30145) and the
[author dataset repository](https://github.com/IntelligentBibliometrics/CNCV) add a closer follow-up
resource for claim normalization and full-source evidence retrieval. The repository documents
1,154 training, 146 development and 144 test records, with 1,444 linked sentence-segmented cited
documents. It includes original claims, citation markers, human-normalized claims/evidence and
accurate/minor/major-error labels. Gold normalization/evidence belong evaluator-side, not in an
automatic retrieval condition. The paper's Library and Information Science domain limits transfer.
The repository view did not expose a data license; permissions/redistribution remain unresolved.
Only metadata/README and the method paper were inspected: no split/corpus labels or text were
downloaded for this study. It is a future benchmark candidate, not part of the current SciCiteVal
experiment or an independently established RAi result. Keep all claims sharing cited documents in
one source-family split and verify the authors' split design before reuse.

Before inference, freeze canonical paper/source IDs, revisions and mutations, split manifests,
licenses, actual asset hashes, prompts/tools/access, model settings and scoring. Keep gold inaccessible
to agents. Report unavailability, abstentions, annotation ambiguity and incomplete retrieval honestly.
No single resource here validates the complete RAi workflow or supports a quality-superiority claim.

## Later retrieval lead: LCRC

The November 2026 [LCRC paper](https://aclanthology.org/2026.wasp-1.8/) and
[author card](https://huggingface.co/datasets/adsabs/LCRC) describe 14,735 citation contexts from
354 review articles, with linked citation targets. The card declares CC BY 4.0 and one packaged
`train` file. Group citing and cited families; check full-text access and source rights separately.
Every row has a citation, so this tests source recommendation rather than whether a citation is
needed. Masked markers/empty-parenthesis deletion artifacts must not become gap-detection cues.
The default viewer exposed initial wide-binary examples during this reconnaissance; those families
are development material, not untouched validation. No new LCRC benchmark was run here.

Its mixed isolated/contextual query representation with rank fusion motivates a later small
retrieval ablation, without assuming that its dense-retrieval gains transfer to RAi's index/lexical
tools. It does not justify adding a vector service or changing a currently frozen experiment.
