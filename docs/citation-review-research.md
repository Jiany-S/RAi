# Research basis and citation policy

This is a design rationale, not an empirical result for RAi. Error rates from one discipline do
not establish prevalence in another. Citation-presence datasets approximate observed practice;
they are not exhaustive expert judgments of what every manuscript ought to cite.

## Foundation

- [Mogull (2017)](https://doi.org/10.1371/journal.pone.0184727) distinguishes content errors
  (major/minor) and improper indirect citation in a review of medical-literature studies. It
  motivates checking support and attribution separately from reference formatting.
- [Gosangi et al. (2021)](https://aclanthology.org/2021.naacl-main.359/) find paragraph context
  useful for citation-worthiness prediction. Preserve nearby attribution and document-level splits.
- [Cohan et al. (2019)](https://aclanthology.org/N19-1361/) study citation intent. A citation used
  for criticism, method adoption, or comparison should not be assessed as a simple endorsement.
- [Wadden et al. (2020), SciFact](https://aclanthology.org/2020.emnlp-main.609/) separate retrieval,
  support/refutation, and evidence rationales. Abstract verification is not full-manuscript review.
- [Gao et al. (2023), ALCE](https://aclanthology.org/2023.emnlp-main.398/) distinguish citation
  correctness/completeness from fluent answer generation. Adapt metrics explicitly to our task.
- [Slobodkin et al. (2024)](https://aclanthology.org/2024.acl-long.182/) select fine-grained source
  spans before generation. RAi should retrieve passages before proposing a supported correction.
- [Long et al. (2024), CitationR](https://aclanthology.org/2024.lrec-main.1196/) frame reviewer-
  identified missing references as a separate task. Whole-paper literature omissions are not the
  same as recovering a removed citation at a known sentence.
- [Greenberg (2009)](https://doi.org/10.1136/bmj.b2680) analyzes amplification and distortion in
  a particular citation network. Inspect claim-specific evidence chains instead of counting citations.

Related manuscript-verification systems exist, including
[RefVerifier (2026)](https://arxiv.org/abs/2609.07652). Do not claim RAi is the first such system.
Our empirical contribution must name the tested workflow, comparison, dataset, and limitations.

## Operational taxonomy

| Issue                                                  | Detection and evidence                                          | Fix or escalation                                                                  |
| ------------------------------------------------------ | --------------------------------------------------------------- | ---------------------------------------------------------------------------------- |
| Missing/broken key or bibliography metadata            | Deterministic parser and in-text/bibliography linkage           | Exact preview; missing fields remain explicit                                      |
| Wrong work or version                                  | Compare identifiers, title/authors/year and provider provenance | Resolve conflicts before support assessment                                        |
| Source not verified                                    | Record index responses and failures separately                  | Unverified is not fabricated; do not invent a calibrated probability               |
| Unsupported, conflicting, or partially supported claim | Inspect claim-specific text and qualifications                  | Distinguish missing detail from contradiction; narrow claim or seek another source |
| Missing local citation                                 | Borrowed finding with no clear nearby attribution               | Evidence-backed source and placement proposal                                      |
| Missing contribution credit                            | Borrowed method/data/software/figure/quotation                  | Attribute the actual contribution; complex cases need author decision              |
| Indirect attribution                                   | Relevant cited passage reports another work's result            | Find and inspect the original when appropriate; retain a valid synthesis citation  |
| Material literature omission                           | Bounded whole-document comparison with justified candidates     | Reviewer suggestion, not a completeness certificate                                |

Original results normally point to the draft's own results, not a new external paper. Common
knowledge and clear continuing attribution can pass. Ambiguous attribution remains a review item.
Common knowledge depends on the audience and field; avoid a universal keyword rule.

Support comparisons should consider the population/dataset, metric, units, baseline, experimental
conditions, uncertainty, time, and causal versus correlational language. Decompose compound claims.
Do not improve apparent coverage by adding a topically related but unsupported citation.

## Source-chain policy

Follow a claim-specific reference edge when attribution requires it, with a bounded hop budget and
cycle detection. Older is not automatically more appropriate. A review may be the correct source
for a synthesis or meta-analysis. A method/result may require original credit. If the original
cannot be inspected, preserve that limitation and use the selected style's secondary-source rule;
never imply direct reading. See [APA secondary sources](https://apastyle.apa.org/style-grammar-guidelines/citations/secondary-sources).

The host foundation can inspect supplied abstracts/passages. Automatic full-text acquisition,
local reference mapping, and primary-role inference are not assumed implemented by that capability.

## Formatting survey boundary

Keep APA 7, IEEE, and ACM in the survey. Select one confirmed template with the initial evaluation
papers; preserve the supplied LaTeX style. For each implemented source type, document required
fields, author/date/title omissions, version/identifier selection, quotation locators, and linkage
between in-text citation and bibliography. Missing data is not permission to guess.

Authoritative starting points: [APA missing information](https://apastyle.apa.org/style-grammar-guidelines/references/missing-information),
[IEEE reference guide](https://journals.ieeeauthorcenter.ieee.org/wp-content/uploads/sites/7/IEEE_Reference_Guide.pdf),
[ACM template instructions](https://authors.acm.org/binaries/content/assets/publications/taps/acm_master_article_template_instructions.pdf).
This checklist is not a claim that all three formatting systems or all source types are implemented.

## Context and assertion experiment

The [November 30 assertion workflow](citation-review-assertion-workflow.md) links primary work on
claim extraction/decomposition, counterexample-guided refinement, assurance defeaters, database
provenance, metareasoning and metamorphic testing to concrete citation-review failures. These are
conditional engineering adaptations. In particular, decomposition must preserve context and
relations; secondary-source role cannot replace a support judgment; a cluster can jointly support
clauses; unknown evidence must remain separate from positive conflict. The experiment does not
claim formal guarantees, novel research results or improved natural-manuscript accuracy.

The [discovery-first rationale](citation-review-discovery-first.md) additionally applies adaptive
scientific retrieval, context-preserving claim verification and evidence-sufficiency research to
the measured acquisition bottleneck. A short evidence frontier guides ChatGPT; deterministic tools
retain observations, exact inspected windows, budgets and versions. This is a testable adaptation,
not evidence that more elaborate instructions improve the same model.
