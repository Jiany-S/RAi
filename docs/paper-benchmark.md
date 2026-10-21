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
pilot. Incomplete judgments make precision/nDCG conservative proxies rather
than exhaustive relevance estimates. No trainable strategy or human usefulness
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

The final scoring result and exact pre-scoring commit will be recorded here
after the frozen run. No quality result is claimed by this preparatory text.
