# Proposed development source for issue #26

**Decision recorded, 2026-10-24:** the coordinator explicitly requested completion
of the SciFact adapter with the documented split limitations. See the [decision
record](https://github.com/Jiany-S/RAi/issues/26#issuecomment-6383004531) and
[implemented supplement protocol](scifact-supplement.md). The proposal below and
its audit remain historical evidence; no person-level or temporal guarantee is added.

**Decision requested, 2026-10-23:** approve a bounded, separately reported
**original SciFact train/dev supplement**, subject to the grouping exclusions
below, or retain #26's development/validation gap while requiring another source.
This document proposes a source and implementation boundary; it does not record
approval, waive person/project requirements, implement an adapter or close #26.
The merged ScholarCatalyst pilot, frozen parameters and final results stay intact.

## Why this candidate fits a narrow supplement

[Original SciFact](https://github.com/allenai/scifact/tree/68b98a56d93e0f9da0d2aab4e6c3294699a0f72e)
provides genuine upstream `claims_train.jsonl` and `claims_dev.jsonl`, plus a
5,183-abstract corpus. Map train to **development** and dev to **validation**;
retain those memberships after exclusions. Neither is manufactured from final
test. The [authors' task definition](https://arxiv.org/html/2004.14974v6#S4)
concerns retrieving scientific papers containing evidence supporting **or
refuting** a claim. Both relations would count as retrieval relevance. It is
biomedical evidence retrieval, rather than inspiration retrieval, general
topical relevance, truth adjudication or researcher fit. Scores must remain
separate from ScholarCatalyst; a new supplemental source does not create a
single comparable three-split inspiration benchmark.

The authors describe claims written from citation contexts and independently
verified claim–abstract pairs. Some claims are deliberately negated by an expert.
These are real human annotations, but evidence is annotated around cited papers;
an unjudged corpus paper is not established irrelevant. No new ranking or model
quality experiment was run for this proposal.

## Actual access, licenses and pins

The original release was downloaded locally: **3,115,079 compressed bytes**,
with **4,053,606 bytes** of separately released citation-origin metadata.
Both S3 objects expose immutable version IDs; the exact URLs, hashes and inspected
member hashes are in [scifact-source-audit.json](../../../evals/benchmarks/paper-relevance/scifact-source-audit.json).
`latest` alone is not a version pin. Raw data remains ignored under
`.tools/scifact-audit/`; no claims, abstracts, evidence IDs or rationales are
committed here. Only train/dev/corpus archive members were opened. The test and
cross-validation members were not extracted or opened.

The [original license](https://github.com/allenai/scifact/blob/68b98a56d93e0f9da0d2aab4e6c3294699a0f72e/LICENSE.md)
distinguishes **CC-BY-4.0 claims/evidence**, **ODC-By-1.0 corpus abstracts from
S2ORC**, and **Apache-2.0 code**. Its SHA-256 is
`56ee69bc639cbab8f0b2e4b67091ec5e9390aa99a1d65f0a35e4274686c9a806`.
This differs from the BEIR mirror's CC-BY-SA-4.0 card; use original-release
provenance rather than assuming mirror licensing applies. Credit David Wadden,
Shanchuan Lin, Kyle Lo, Lucy Lu Wang, Madeleine van Zuylen, Arman Cohan and
Hannaneh Hajishirzi, _Fact or Fiction: Verifying Scientific Claims_ (EMNLP 2020),
and retain the original license/source notices. A future adapter should retain
separate claim and corpus licenses and mark its transformations. The
[ODC license](https://opendatacommons.org/licenses/by/1-0/) covers database rights,
not every independent right in individual contents; this audit does not clear
publisher rights or propose redistributing abstracts under repository MIT.

## Actual splits and origin-versus-target audit

Claim records contain `id`, `claim`, `evidence` and `cited_doc_ids`; corpus records
contain `doc_id`, `title`, sentence-array `abstract` and `structured`.
`evidence` keys and `cited_doc_ids` join corpus IDs without missing joins.
**`cited_doc_ids` identify cited TARGET papers, not the originating project.**
The [separate citation metadata](https://github.com/allenai/scifact/blob/68b98a56d93e0f9da0d2aab4e6c3294699a0f72e/doc/claims-with-citances.md)
has `s2orc_id` for the ORIGIN paper containing the citation sentence. Actual
claim subfields are `text`, `subject`, `is_negation`, whereas that document calls
the first two `claim_text`, `claim_subject`: an adapter must use verified files.

Origin joins used exact case-sensitive claim text after NFKC normalization and
whitespace collapse, never fuzzy or semantic matching. Only known train/dev
claim-text matches contributed origin IDs. Negation flags and annotations for
unmatched citation claims were not used. Missing origin mappings remain unknown.

| Actual quantity                       | Train / proposed development | Dev / proposed validation |
| ------------------------------------- | ---------------------------: | ------------------------: |
| Claim records / distinct IDs          |                    809 / 809 |                 300 / 300 |
| Distinct normalized claim texts       |                          807 |                       300 |
| Texts mapped to exactly one origin    |                          529 |                       207 |
| Unmapped texts                        |                          278 |                        93 |
| Distinct mapped origin papers         |                          348 |                       173 |
| Cited target papers / evidence papers |                    565 / 365 |                 283 / 182 |
| Claims with no annotated evidence     |                          304 |                       112 |

The full upstream train/dev sets overlap in **105 mapped origin papers**,
**181 target papers**, **110 evidence papers** and **two identical normalized
claim texts**, despite disjoint claim IDs. Shared origins affect 146 train and
119 dev records. Thus upstream membership alone cannot establish project-family
disjointness. Origin paper is a query-family proxy, not a verified research
project or person ID. No author/person identifiers or publication dates are
provided by the inspected corpus schema; no person-disjoint or temporal guarantee
is available. Exact normalized long-title and title-plus-abstract duplicate
checks found zero duplicate groups among the 5,183 unique corpus IDs; renamed
versions or semantic query similarities are not ruled out by those checks.

## Conservative guard and bounded implementation proposal

A metadata-only feasibility check built connected components across **all**
train/dev records, linking equal normalized claim texts, verified origin IDs or
shared cited target IDs. It quarantined every component spanning both upstream
splits, then excluded unmapped or ambiguous-origin records. This keeps upstream
memberships, groups related claim variants and avoids target-label overlap;
it does not repartition difficult queries or select by ranking score.

Of 568 components, 165 spanned both splits. The resulting candidate subset has
**356 train records / 226 origins** and **76 dev records / 58 origins**, with
**zero shared origins, target IDs or exact normalized claim texts**. These include
209/45 claims with annotated evidence and 147/31 without it. These are feasibility
counts, not approved benchmark membership or usefulness scores. The fixed public
corpus may still be shared as retrieval input; that differs from sharing query
families or labeled query–document pairs across tuning and validation.

If approved, add one small versioned acquisition/adapter and grouping guard,
retaining the pinned original files locally and a count/hash-only manifest in Git.
Cap the pilot at eight origins per retained split, selected by a frozen hash salt,
one deterministic claim per origin. Reuse the existing keyword/BM25 and metric
helpers on the same candidate corpus. Rankers receive only claim text and corpus
text; citation/evidence IDs, relation labels and rationale sentence indices stay
in a separate scorer. Report unjudged and no-evidence cases explicitly rather
than treating missing evidence as exhaustive negative annotation. Implement the
guard and its tests before validation scoring; do not tune on validation or
re-open either dataset's final labels. No pretrained models, training, embeddings
or new evaluation framework are needed.

**Coordinator decision:** approve this original source, distinct evidence-retrieval
task mapping, conservative exclusions, and origin-paper proxy for a supplemental
development/validation component; or decline it and specify the remaining
project/person/date evidence required. Approval of the supplement must not be
recorded as acceptance of person-disjoint or temporal guarantees it cannot supply.
If #26 still requires those guarantees, they remain open acceptance items even
after a supplemental adapter lands. No new source approval or limitation waiver
has been inferred from the earlier pilot merge.
