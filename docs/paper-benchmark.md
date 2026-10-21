# Real paper benchmark: ScholarCatalyst pilot

Issue #26 now has a separate real-data pipeline alongside the existing synthetic
Radar plumbing check. The selected task is **author-annotated inspiration
retrieval**, not generic topical relevance, author suitability or scientific
usefulness. This is a small, untuned final-test pilot. Upstream provides no
development/validation split or person identifiers: those requested partitions
remain unavailable, and full split acceptance needs a coordinator decision or a
separate approved development source. The synthetic unit examples validate code
only and are never presented as real annotations.

## Release audit and selection

Audit date: 2026-10-22 (Asia/Beirut). Files were actually downloaded locally and
their original-byte and LF-normalized SHA-256 values verified, rather than
inferring availability from a dataset viewer. The machine-readable pins and
protocol are in `evals/benchmarks/paper-relevance/manifest.json`.

| Release               | Evidence inspected                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                 | Decision                                                                                                                                                                                                                                                                                                                                                                                                                          |
| --------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| ScholarCatalyst       | [Pinned Hugging Face release](https://huggingface.co/datasets/ScholarCatalyst/ScholarCatalyst/tree/a5a73467500ada90db4e7641e0697a9591e41a4e), all five manifest files (about 279 MB), actual JSONL schemas and corpus/query metadata, [authors' pinned license](https://github.com/stanford-iris-lab/ScholarCatalyst/blob/56eafcf878d12fd1036a5578d9630e665329221e/LICENSE) and [task documentation](https://github.com/stanford-iris-lab/ScholarCatalyst/blob/56eafcf878d12fd1036a5578d9630e665329221e/README.md) | Selected for local noncommercial academic evaluation. Dataset card and author repository both state CC-BY-NC-4.0.                                                                                                                                                                                                                                                                                                                 |
| Original iSearch v1.0 | [Pinned inventory](https://github.com/irgroup/datasets/blob/a855c19b05292df62cdcbb78afb35ba635c7df77/iSearch/README.md) and [actual Git tree](https://api.github.com/repos/irgroup/datasets/git/trees/a855c19b05292df62cdcbb78afb35ba635c7df77?recursive=1)                                                                                                                                                                                                                                                        | Deferred. Inventory describes 65 work-task topics, graded assessments and archive names; the actual tracked directory contains only `.gitignore` and README. The inventory says its signed agreement is unavailable and distribution rights uncertain. No corpus/judgment archives or reusable license were verified; sample schemas/joins cannot honestly be certified.                                                          |
| iSearch++             | [Zenodo record 20143498 API](https://zenodo.org/api/records/20143498), revision 4, DOI [10.5281/zenodo.20143498](https://doi.org/10.5281/zenodo.20143498), modified 2026-05-21                                                                                                                                                                                                                                                                                                                                     | Deferred. HTML returned 429, but the actual JSON API succeeded: `access_right: restricted`, `files: []`, no license field. The files endpoint returned 403. Description proposes improved text extraction and LLM reassessment; that does not establish released annotation provenance. No access request was submitted and no inaccessible samples, joins or rights are claimed. It is a distinct release from original iSearch. |

ScholarCatalyst attribution: Sohyeon Kim et al. (2026), _ScholarCatalyst: A
Benchmark for Retrieving Papers that Inspire New Research_,
[arXiv:2610.02202](https://arxiv.org/abs/2610.02202), and the researchers credited
in the upstream README and `contributors.txt`. The authors report 184 researchers
leading 207 projects, 894 questions reconstructed before key findings and
verified by the project researchers. Those researchers identified papers that
did or could have inspired their work, with rationales. Hard negatives are
topically related papers marked as not inspiring. These are firsthand author
judgments, not independently verified universal relevance labels or a clinical
ground truth; this audit does not establish inter-rater reliability.

The [license text](https://creativecommons.org/licenses/by-nc/4.0/legalcode.en)
permits noncommercial reproduction/adaptation subject to its terms, including
attribution, source/license links and indicating changes when sharing material.
This repository does not redistribute the corpus, questions, positive/negative
IDs or rationales, and does not relicense them under MIT. Third-party paper
rights are not independently cleared. Downloads stay under ignored `.tools/`;
no user project, email, credential or private document is uploaded. No models,
paid services, training or embeddings are used.

## Actual schemas, joins and boundaries

Every JSONL record is parsed against a strict bounded schema; duplicate IDs and
unexpected fields fail. Stable joins use IDs, never title guesses for judgments.

| File                        | Count                       | Actual fields and join                                                                                                                                                                                                                                                                                                 |
| --------------------------- | --------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `corpus.jsonl`              | 190,896                     | `id`, `title`, `text`, `primary_category`, `categories[]`, `published`. `id` is unique. The card describes title-plus-abstract text, but the first actual record's text begins with its abstract. The adapter keeps `title` and `text` separate and removes a title prefix only when explicitly followed by a newline. |
| `queries.jsonl`             | 894: 207 core, 687 subfield | `id`, `paper_id`, `question`, `type`, `paper_published`, `paper_domain`. `paper_id` groups project/query variants. Unlike the card's description, many source-paper IDs are absent from the corpus; absence is recorded rather than mistaken for an annotation-join failure.                                           |
| `rels/core_query.jsonl`     | 207                         | `query_id` joins `queries.id`; `positive_docs[]` contains `{id, author_rationale}`; `hard_negatives[]` contains document IDs.                                                                                                                                                                                          |
| `rels/subfield_query.jsonl` | 687                         | Same query/document ID joins; `positive_docs[]` and `hard_negatives[]` are document IDs; a single `author_rationale` belongs to the record. These queries are audited but not scored in this core-only pilot.                                                                                                          |

The selected source IDs missing from the corpus receive independently fetched
[arXiv API metadata](https://export.arxiv.org/api/query?id_list=2503.06623,2505.09131,2602.24014,2503.08564,2603.06957,2511.03725,2502.02770,2512.20757&max_results=8).
The committed `source-metadata.json` contains eight bibliographic ID/title/date/
versioned-URL records only. Metadata is CC0 under [arXiv's pinned first-party
terms](https://github.com/arXiv/arxiv-docs/blob/a178aa13259fe14543206ae148957654be7e3b49/source/help/api/tou.md).
The snapshot records the raw response hash and transformation. Source titles are
used only to exclude the query paper and its title aliases, never to score
candidates. The independent first-version publication day must agree with the
query date. Evaluation uses this frozen snapshot without network calls.

All four upstream configurations are named `test`. No test record is relabeled
development or validation. The pilot selects eight core project groups by
ascending SHA-256 of the fixed salt plus `paper_id`, after conservatively
excluding the first ten core groups potentially visible in a viewer audit. This
precaution does not prove absence of prior exposure. One core query is selected
per project; its subfield variants remain unselected test records. Exact
normalized question overlaps across different projects and duplicate selected
source aliases fail. Person IDs and semantic project-family links are absent,
so person-disjoint or independent-person generalization is not established.

Both rankers use the **same entire eligible corpus**, not different provider
results or an annotation-constructed pool. Normalized titles of at least four
words define alias groups; shorter/generic titles use normalized full-content
hashes. The earliest known valid publication day, then ID, determines the
representative; judgments are canonicalized through the same ID map. This can
merge distinct papers with identical long titles and miss renamed versions;
the report exposes duplicate counts. Only complete valid publication days
strictly before `paper_published` are eligible. Incomplete years/months are
unknown and excluded; no synthetic dates are supplied. Source ID/title aliases
are excluded even if another record has an earlier date. Publication fields
remain upstream claims, not independently verified chronology.

Corpus preprocessing only receives questions and corpus text. Positive IDs,
negative IDs and rationales are opened by a separate scoring step **after both
rankings are complete**. Rationales are validated structurally, discarded and
never returned by the scorer, used in a prompt, supplied to a ranker or retained
in a replay. Final annotations and model decisions are absent from ordinary CI.

## Frozen comparison and metrics

Commit the manifest, source metadata, adapters and runner before first scoring.
`--run-final --frozen-commit <commit>` checks that scientific source/config files
still match that commit. This is an auditable freeze, not a claim that an
operator cannot deliberately create a later commit. Scientific changes after
observing final results require a new untouched evaluation source/split.

- **Keyword:** production `scorePaper` and `buildProfileTerms` from
  `radar-keyword@1`, with the whole research question mapped to keyword facts.
  Keyword weight 3, title multiplier 2 and abstract multiplier 1 are preserved.
  The scorer is applied once to the union of query terms, then its exact
  weighted contributions are projected to each query; a unit test checks
  equality with direct production scoring. This maps an upstream question to
  a project-profile keyword field and does not evaluate project extraction.
- **BM25:** standard Okapi saturation/length normalization, fixed `k1=1.2`,
  `b=0.75`, positive IDF `ln(1+(N-df+0.5)/(df+0.5))`. Same Radar normalization
  and stopword rules, with repeated tokens retained for term frequency;
  title plus abstract, no stemming/expansion/tuning. Corpus statistics use the
  same query-specific eligible pool. Unique query terms have equal weight.
- Both drop zero-score documents and break score ties by ID. One deterministic
  run per query/strategy, keyword first then BM25, in fixed selected-query order.
  Acquisition/index time is separate from per-attempt ranking duration. The
  shared evaluation envelope explicitly attests zero HTTP/model attempts and
  measured zero model usage during local ranking. It does not fabricate model
  measurements. Harness `passed` means execution completed, not useful science.

Report precision@5/10, nDCG@5/10 and Recall@5/10. Gains are binary positive=1 and
otherwise=0 (`2^grade-1` in the existing nDCG helper); fixed precision denominator
is k, including missing slots. The ideal ranking and Recall denominator use
all canonical positives eligible in that same pool; total/excluded positives
are also reported, so filtering cannot silently inflate recall. Hard negatives
are judged zero. Unjudged documents receive zero only for metric computation,
with unjudged top-k counts and judged-pool coverage exposed: zero is not proof
of irrelevance. Missing judged-document joins and conflicting/duplicate original
judgments fail; an alias positive takes precedence over an aliased hard negative.
Zero eligible positives invalidate that query and contribute zero in the full
eight-attempt macro denominator. Failed rankings receive empty lists and zero
metrics, never disappear from the denominator.

The report provides per-query numerators/denominators, macro means and descriptive
min/max, plus paired BM25-minus-keyword differences. Eight hashed project groups
are not a representative random population sample; no confident usefulness or
population superiority claim or pooled dev/final estimate follows from this
pilot. Incomplete judgments make precision/nDCG dependent on judged coverage,
rather than exhaustive relevance estimates. No trainable strategy or human usefulness
study is evaluated here.

## Reproduction and CI

From the repository root, with Node 24 and the repository's pnpm 10.32.1:

```sh
node scripts/acquire-paper-benchmark.mjs --noncommercial
node scripts/acquire-paper-benchmark.mjs --noncommercial --verify
pnpm exec tsx evals/runners/paper-benchmark.ts --prepare
# Commit the frozen protocol/implementation before first final scoring.
pnpm exec tsx evals/runners/paper-benchmark.ts --run-final --frozen-commit <full-pre-scoring-commit-sha>
pnpm exec vitest run --project unit tests/unit/paper-benchmark.test.ts
```

Acquisition pins every download URL to the release revision, caps received
bytes, verifies both hashes before installation and rechecks existing files.
`--verify` never downloads missing data. Preparation validates corpus/query
metadata without opening judgments. Scientific evaluation also never downloads;
missing local files fail clearly rather than substituting synthetic labels.
Downloads, preparation and `final-report.json` stay ignored in
`.tools/paper-benchmark/`. Full report output contains metrics/accounting and
query IDs, not questions, expected documents, rationales or ranked document IDs.

Ordinary CI needs no network or upstream data: it checks manifest/source pins,
selection rules, strict annotation-free input schemas, production-score parity,
BM25 arithmetic, dates/aliases and metric denominators using explicitly invented
unit records. The only committed upstream-derived sample is eight CC0 source
metadata records with no judgments. Real acquisition and the separately invoked
final pilot are required for a scientific run; passing CI alone is not evidence
of retrieval quality.

## Execution evidence

Executed locally on Node **24.19.0** with repository dependencies and shared
evaluation contract **269ddc29568fc1cf1d1ff5750fb5ffecaa8c2d1e**. Scientific
implementation/protocol was committed at
**cf41f7d662f222de686cc8cf2236e8f00c43fd56 before the first scoring run**.
No scientific code, selection, baseline parameter or policy changed after that
run. Only this execution report was added afterwards. The exact invocation was:

```sh
pnpm exec tsx evals/runners/paper-benchmark.ts --run-final --frozen-commit cf41f7d662f222de686cc8cf2236e8f00c43fd56
```

The run validated all **894** judgment rows and their document joins. All
**16/16 attempts completed**, **zero failed/abstained attempts**, **zero HTTP or
model calls during evaluation**, and measured zero model tokens/cost. Dataset
acquisition was a separate public download. Original/canonical corpus counts
were both **190,896**: no aliases merged in this release. **25** incomplete
publication dates were excluded. **181/207** source-paper IDs were absent from
the corpus, including **6/8** selected groups, resolved for exclusion using the
pinned independent metadata. No text record had the explicit title-newline
prefix removed by the adapter.

All eight core queries appear below in frozen execution order. Query IDs are
`q_<source-id>_core_query_0`. The positive-count column is the Recall denominator
after filtering versus all annotated positives. One positive for `2502.02770`
was outside the fixed publication window; no positive was missing its corpus ID.

| Source ID  | Eligible pool | Judged in pool | Eligible/all positives | Keyword hits @5/@10 | BM25 hits @5/@10 | Keyword nDCG@10 | BM25 nDCG@10 |
| ---------- | ------------: | -------------: | ---------------------: | ------------------: | ---------------: | --------------: | -----------: |
| 2503.06623 |       188,944 |             13 |                    2/2 |                 0/0 |              1/1 |               0 |     0.237198 |
| 2505.09131 |       189,526 |             13 |                    3/3 |                 0/0 |              0/0 |               0 |            0 |
| 2602.24014 |       190,809 |             11 |                    3/3 |                 0/0 |              0/0 |               0 |            0 |
| 2503.08564 |       188,974 |             14 |                    3/3 |                 0/0 |              0/0 |               0 |            0 |
| 2603.06957 |       190,819 |             12 |                    3/3 |                 2/2 |              1/2 |        0.703918 |     0.617320 |
| 2511.03725 |       190,560 |             12 |                    2/2 |                 0/0 |              0/0 |               0 |            0 |
| 2502.02770 |       188,539 |             13 |                    3/4 |                 0/0 |              0/1 |               0 |     0.135652 |
| 2512.20757 |       190,669 |             14 |                    3/3 |                 0/0 |              0/0 |               0 |            0 |

Every macro mean uses **all eight attempted queries**, including all zero-hit
queries. Precision numerators are the hit counts above, divided by fixed k;
Recall uses each row's eligible-positive count. This is macro Recall, not a
pooled count of hits divided by all positives.

| Baseline |   k | Mean precision | Mean Recall | Mean nDCG | Per-query nDCG range | Attempts |
| -------- | --: | -------------: | ----------: | --------: | -------------------- | -------: |
| Keyword  |   5 |       0.050000 |    0.083333 |  0.087990 | 0–0.703918           |      8/8 |
| Keyword  |  10 |       0.025000 |    0.083333 |  0.087990 | 0–0.703918           |      8/8 |
| BM25     |   5 |       0.050000 |    0.104167 |  0.088310 | 0–0.469279           |      8/8 |
| BM25     |  10 |       0.050000 |    0.187500 |  0.123771 | 0–0.617320           |      8/8 |

At 10, paired BM25-minus-keyword nDCG differences were **+0.237198** for
`2503.06623`, **−0.086598** for `2603.06957`, **+0.135652** for `2502.02770`
and **0** for the other five queries (mean **+0.035781**, range
**−0.086598 to +0.237198**). At 5, the mean difference was only **+0.000320**;
the two nonzero differences were +0.237198 and −0.234639. These descriptive
differences retain BM25's negative result and do not establish superiority.

Keyword had zero annotated hits@10 on **7/8** queries; BM25 on **5/8**. Of the
80 returned top-10 slots, **75/80** keyword and **66/80** BM25 documents were
unjudged. Only **11–14** documents are judged in each roughly 189,000-document
pool. Sparse labels and eight project groups substantially limit interpretation.
Both baselines remain weak on these known inspirations; there is no broad
usefulness claim.

Shared preprocessing took **29.487 s**. Per-attempt ranking durations were
55.998–108.697 ms for keyword and 2,589.054–6,028.506 ms for BM25. Keyword
contributions are precomputed during the shared index pass, so these durations
**cannot compare end-to-end baseline speed** or production latency.

The ignored local `final-report.json` has SHA-256
`b9680d880792bfc34bc49a95aab2e9cfc14d435b9ae5a5f5bc4bd1cb0f3ab1c4`;
the manifest's normalized configuration SHA-256 is
`d78ac38e427685111f300471ecd650c2027c0e8cd9d408b9aafe3076468e6bf3`.
Report timings/run IDs vary on reproduction; deterministic metric values and
candidate-pool hashes should match. The report contains no questions, positive
document IDs, rationales or ranked document IDs.

Validation: **10/10 benchmark unit tests**, **74/74 benchmark/shared-contract
tests**, repository typecheck, lint/strict formatting of owned files, build,
unchanged **4/4 synthetic parity smoke**, and `git diff --check` passed. The
first BM25 arithmetic test failed because a too-broad title-prefix rule removed
a legitimate short abstract prefix; it was corrected and tested **before
freeze/scoring**. The first metadata preparation rejected missing query-source
IDs under the card's stated join assumption; independent metadata resolved that
actual release discrepancy **before freeze/scoring**. No final score was
inspected to choose either correction.
