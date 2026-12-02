# Contextual reference finding: development experiment

December 2, 2026, `codex/uncited-draft-workflow`. **All sixteen first reviews
finished. Both arms recovered the original work in their top three on 8/8 contexts.
The tool-availability package used 9.1% more combined tokens and failed the
development floor. No citation-quality advantage is established.**
[Counts and frozen hashes](evidence/citation-contextual-retrieval-development.json).
This tests a small optional retrieval tool and preserves the earlier lean review
candidate. Default hosted profiles and Amir's owned-source integration are unchanged.

## Problem and mechanism

A citation's sentence may omit a method, dataset, comparator or object named in
the surrounding paragraph. The prototype searches the same candidate metadata
with a focused query and a second query selected from the actual paragraph,
then fuses ranks. This is a lexical adaptation motivated by
[local citation recommendation research](https://aclanthology.org/2026.wasp-1.8/),
not a reproduction of that paper's dense/full-text system or its reported gains.
The paper also cautions that simply adding context can hurt retrieval.

`createContextualSearch` reuses the existing BM25 index. It selects at most 32
in-vocabulary paragraph terms by increasing corpus document frequency, with
lexical ties and a 300-character cap. Reciprocal-rank fusion uses k=60 over two
top-50 lists and returns at most five candidates, with per-view ranks, actual
query, query-limit status and actual ranking-pass count. It makes no model or
HTTP call. Empty/unindexed context preserves the focused result. Context can
displace a correct focused candidate; the tool promises no monotonic quality gain.

## Inputs, ordinary baseline and scoring

The fixed selection used only cached CC BY development manuscript sources from
the existing reference-check manifest, excluding the two known semantic-review
families. Four papers yielded two complete single-key citation paragraphs each.
The entire usable bibliography of all four formed a common 305-work library;
38 entries carry an attested embedded/cached abstract. The remainder have metadata
only. Candidate-to-paper membership and original keys are evaluator-only. Opaque
IDs and anonymous markers preserve the paragraph and its scientific qualifiers.
Original TeX/BibTeX spans and all eight sealed inputs were rechecked by a separate source-span/hash verification script; this is not
independent human scientific annotation.
These were new contexts for this experiment, with prior cache/metadata preparation;
they are development, not untouched held-out papers. Pretraining exposure is unknown.

The task is recommending up to three works at a GIVEN citation slot from the
closed library. The original author-used work is an exact recovery target.
Published citation presence is not necessity, support or an exhaustive list of
valid alternative references. A different recommendation is a recovery miss,
not automatically a scientifically incorrect citation. Title/abstract access
cannot establish whole-source support or manuscript completeness.

G and T receive the same competent generic instructions, complete paragraph,
candidate metadata, ordinary BM25 search, complete-file reads and sandboxed
general Node code. Both may use context, multiple queries and the full library.
T additionally gets optional automatic paragraph search plus rank fusion.
The ordinary baseline is intentionally capable; it is not native ChatGPT's product.

The model requests GPT-6.2-Sol/xhigh through isolated native subscription operators.
No shell, connected app, memory, other paper or evaluator file is exposed to the
model. A controller executes allowlisted virtual tools; code runs non-root with
only the two explicitly mounted reviewer files, no network and bounded resources.
The same five-response, ten-logical-operation, 20-minute budgets apply. Context
search reserves two logical operations; actual ranking passes are reported
separately. Independent calls may be batched in either arm. User-prompt counts,
model responses, wrappers, selected tools and underlying operations are distinct.

Primary development metric is grounded original-work Hit@3. Report Hit@1 and
reciprocal rank separately. The advance floor requires two additional top-three
recoveries across two families, no ordinary-correct recovery losses and no increase
in total reported input+output tokens. This is not a human scientific-quality gate.
All sixteen planned slots, failed first attempts and missing enrollment remain
reported. Exact model bytes precede parsing; none can be replaced by repair/retry.
Tokens are CLI-reported fields, not verified cache-adjusted cost or native latency.
Served revision, subscription dollars and hidden provider retries are unknown.

## Before-model diagnostic and engineering

The fixed eight contexts gave focused lexical search 3/8 top-three recoveries
and full-paragraph fusion 2/8. Hit@1 was 3/8 versus 1/8. This negative component
check is not model accuracy. The predeclared early stop applied only if both
retrieved all eight in the top three. The matched model pilot proceeded to test
whether reviewers can formulate queries and use or reject results effectively.
No context was selected or replaced using its ranking outcome.

The first deterministic score command stopped before output because a preparation
seal had not yet been supplied; it made zero model calls. That failure and the
unchanged predictions are retained. A separately written seal then verified the
original inputs. Independent code review found a nested receipt traversal defect
before inference; corrected explicit structured-ID receipts and final-delivery
checks passed the refreshed preflight. Historical preflights remain preserved.

Eight new unit cases plus the existing source-corpus cases passed. Full workspace
format and verification passed 2,393 tests (2,265 non-integration, 100 PostgreSQL,
28 Python), plus offline/build/container/runtime/legacy checks. Seven private
scorer counterexamples and the Docker isolation/preflight passed separately.
These are mechanics evidence, not citation-quality evidence. Preparation used
zero new source HTTP and reused licensed cached files. Primary-method research
and audit browsing are separate from those preparation counts. No project-paid
model API calls are used.

## Model outcomes and adoption

| Eight contexts per arm              | Generic G | Tool package T |
| ----------------------------------- | --------: | -------------: |
| Admitted first reports              |       8/8 |            8/8 |
| Original recovered first            |       7/8 |            6/8 |
| Original in first three             |       8/8 |            8/8 |
| Mean reciprocal rank                |    0.9167 |         0.8542 |
| Model action responses              |        21 |             23 |
| Selected tool calls                 |        26 |             26 |
| Wrapper requests, including batches |        13 |             15 |
| Actual ranking passes               |        19 |             18 |
| General-code calls                  |         7 |              8 |
| Reported input tokens               |   338,202 |        367,453 |
| Reported output tokens              |     8,960 |         11,451 |
| Combined reported tokens            |   347,162 |        378,904 |

Crucially, **T never called the added `search_context` operation**. It used 18
ordinary searches and eight general-code operations. G used 19 searches and seven
code operations. There were no tool errors. This is a negative availability/package
result, not a causal estimate of how contextual fusion affects model answers when
used. Do not force the operation on the same cases and call the retry a fresh win.
The isolated fixed-query diagnostic supplies a separate negative result for fusion.

Both models surpassed fixed lexical recovery by choosing queries and inspecting
metadata. The eight first-eligible contexts often name recognizable methods. A
305-work closed pool at a known citation slot leaves little observed model headroom.
This does not show that all scientific literature search is easy or that the tool
improves natural missing-citation review. LLaMA was not tested.

In the Gaussian-process context, T ranked a modern tutorial above the originally
used Williams/Rasmussen work; G reversed them. Both included both works. In the
XAI context, both ranked alternative relevant works above the original survey and
explicitly left the general trustworthiness claim unverified by metadata. These
ranking differences are not established scientific errors. Exact original recovery
is a bounded metric, and alternative fitness needs source inspection.

All sixteen attempts finished without model replacement, malformed submissions or
missing enrollment. The retained native artifacts verify 44 original first-byte
responses and 44 actual CLI starts; final reported IDs reconcile with evidence
actually delivered in the final request history. All CLI usage fields were present;
this does not reveal cache-adjusted billing, internal provider retries or the exact
served model revision. The slowest first attempt stayed within its original budget.
No native ChatGPT product or genuine researcher acceptance/time pilot was performed.

The predeclared Hit@3 floor failed: zero additional original recoveries and zero
winning families, with higher combined tokens. Hit@1/MRR remain descriptive and
were not alternative gates. Keep the lean candidate unchanged. Leave this helper
unwired to default host tools and do not present it as an improved default.

## Parallel exposed diagnosis

An independent audit found useful evidence missing from the old NHANES inquiry:
Goldstein et al.'s publisher supplement identifies the Saint-Maurice analysis it
reproduces and records ambiguous recoding choices in NHANES preparation. This
grounds one reproducibility example and a precise original-source lead. It does
not establish time savings, frequency across papers, or the whole original claim.
[Goldstein publication](https://pubmed.ncbi.nlm.nih.gov/31809339/) ·
[Publisher supplement](https://cdn-links.lww.com/permalink/ede/b/ede_2019_11_25_goldstein_ede19-0450r3_sdc1.pdf)

Both HIV reviewers also left the exact magnitude/timing of separate regimen
improvements implicit while correctly qualifying the larger claim. Those are
exposed development observations, not fresh test wins. The original reports and
labels remain unchanged. A provenance-bound original-source view is a distinct
future hypothesis, with source permissions and claim roles still required.
