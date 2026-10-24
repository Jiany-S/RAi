# Original SciFact development/validation supplement

The coordinator approved this bounded supplement on 2026-10-24 with its documented
origin/target isolation and unavailable person/temporal guarantees. The original
[source audit](paper-development-source.md) remains unchanged. This completes the
development/validation infrastructure alongside the independently frozen ScholarCatalyst
final inspiration-retrieval pilot. They are different tasks and scores must not be pooled.

Original SciFact, _Fact or Fiction: Verifying Scientific Claims_ (Wadden, Lin, Lo,
Wang, van Zuylen, Cohan and Hajishirzi, EMNLP 2020), annotates biomedical claims and
supporting/refuting abstract sentences. Both relations count as **retrieval relevance**;
neither means an arbitrary paper is useful to a researcher. Claims/evidence are
CC-BY-4.0; S2ORC corpus database rights are ODC-By-1.0; upstream code is Apache-2.0.
Keep the original license, attribution and transformation notes. Independent publisher
rights are not cleared by this database license. No upstream text or judgments are
redistributed in Git; acquisition stores the original notice and pinned files locally.

`evals/benchmarks/scifact/manifest.json` pins immutable S3 object versions, original
bytes/member hashes and license hash. Acquisition extracts only train/dev/corpus;
test and cross-validation members are never opened. The separately published citation
metadata is used only for exact NFKC/whitespace-normalized known train/dev claim-text
joins to `s2orc_id` origins. `cited_doc_ids` are targets, not origins. Unmatched
annotation/negation fields are not used. Malformed IDs, duplicate claims/documents,
missing joins and out-of-range sentence indices fail before evaluation.

Connected components link equal normalized claim texts, origin IDs and cited/evidence
targets across all 809 train and 300 dev claims. Quarantine every cross-split component
before excluding unknown/ambiguous origins, including unknown records that bridge
targets. Preserve upstream membership: train → development, dev → validation. The
implemented guard independently reproduces the audited 568 components / 165 crossing
components and retains 356 development / 76 validation claims. Exact claim, origin
and target overlap is eliminated; the fixed public corpus is shared retrieval input.

Before scoring, a frozen salt orders origins by SHA-256, selects eight per split and
selects one claim per origin by a second hash. Selection never uses evidence density,
relevance labels or baseline performance. The committed count/hash-only membership
manifest must match at evaluation. A frozen Git revision covers the adapter, acquisition,
selection, ranking kernels and metrics; changed scientific files block validation.

Both keyword and BM25 (`k1=1.2`, `b=0.75`) reuse the reviewed ranking/metric kernels on
the same 5,183-document corpus, excluding an origin document if its verified ID occurs.
Rankers get only claim terms and corpus text. Judgments, supporting/refuting relation
labels and evidence-sentence indices remain evaluator-only. Both use binary evidence
grades, nDCG/precision/Recall at 5 and 10, zero gain for unjudged retrieval, fixed precision
denominator k and recall denominator of eligible annotated positives. Report unjudged
counts explicitly; they are **not known negatives**. Queries with no annotated evidence
remain in all-query macro averages with zero metrics and are counted separately;
annotated-positive-only averages have their own denominators. No-evidence is not proof
that no relevant abstract exists. Every selected query is reported for both baselines.

Run with Node 24 and pnpm 10.32.1:

```sh
node scripts/acquire-scifact.mjs --acquire
pnpm eval:scifact --prepare
# After committing the reviewed protocol and membership hashes:
pnpm eval:scifact --run-validation --frozen-commit <pre-scoring-commit>
```

`--verify` acquisition performs no network requests. Results remain under ignored
`.tools/scifact/results.json` with per-case metrics, all denominators, provenance,
runtime/commit/manifest/lockfile hashes and elapsed times. Evaluation performs no model
or network calls; measured inference usage is absent because no inference is invoked.
CI runs synthetic grouping/join/metric edge cases and checks the committed source pins;
it does not download restricted sources, open final labels, or run paid AI.

An origin paper is a query-family proxy, not a verified person or research project.
There are no usable author identifiers or publication dates in the inspected corpus,
so person-disjointness, chronology and independent-project generalization remain
unavailable. Semantic query independence is unproven. The coordinator accepted these
limits for this supplement; this does not manufacture a unified three-split inspiration
benchmark or broaden the ScholarCatalyst pilot's sparse annotation claims. Eight origins
per split are a pilot; negative results and missing evidence remain visible. No training,
embedding campaign or final-test retuning is included.
