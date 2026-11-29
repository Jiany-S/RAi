# Whole-draft retrieval and source-scope study

Status: proposed method, November 29, 2026. No new manuscript packet, mutation, target label or
model response has been produced for this study. Commit this selection/method before preparing
those artifacts. Freeze the final inputs, instructions and executable tools before inference.
This follows the [passage-study protocol](https://github.com/Jiany-S/RAi/blob/0507b3039acea1db40eb3d76143dbab6ac4affeb/docs/citation-review-prompt-study.md), its
[results/review on #170](https://github.com/Jiany-S/RAi/pull/170), and the
[evaluation contract](citation-review-evaluation.md); it does not reuse their cases as fresh tests.

## Question and conditions

Can a reviewer examine a complete supported draft, find evidence in a closed scholarly corpus,
and distinguish a material citation problem from insufficient access? Use one development paper
and two different validation paper families. Each receives all three conditions: nine planned
runs, at most ninety model turns. Validation is exploratory, not pristine held-out evaluation.

| Arm                  | Reasoning and access                                                                                                        | Interpretation                                                                                       |
| -------------------- | --------------------------------------------------------------------------------------------------------------------------- | ---------------------------------------------------------------------------------------------------- |
| A: practical generic | Competent generic review of the raw draft and the same frozen source-corpus files, attached to ChatGPT; no RAi tool results | Practical file-based baseline. ChatGPT file processing and evidence presentation differ from B.      |
| B: generic MCP       | Competent generic reviewer requests the actual local RAi MCP tools; operator relays the requests/results                    | Compare A/B as a workflow and access-presentation comparison, not an isolated tool-algorithm effect. |
| C: RAi MCP           | Same tools, corpus, limits and UI settings as B, with the versioned RAi skill and explicit scope policy                     | B/C isolates guidance as closely as this operator-mediated UI design permits.                        |

The generic brief must cover missing citations, wrong work/version, unsupported or inflated claims,
nearby/continuing attribution, own results and valid synthesis. It asks for evidence-based proposals
and explicit uncertainty. It must not be a deliberately weak one-shot summary. All arms receive
the same task, supported paragraph inventory, output fields and source-access restrictions. C adds
the packaged skill/policy, without a second model critic or backend inference.

This is actual ChatGPT reasoning with **operator-mediated local MCP execution**, not a native
hosted ChatGPT plugin. Local stdio/loopback is not remote authentication, project ownership or
researcher acceptance. No OpenRouter, Bedrock or other paid API inference is part of this plan.

## Metadata pool, exclusions and proposed candidates

Reuse the existing public [reference-check catalog](../evals/benchmarks/reference-check/corpus.json)
as a metadata pool, preserving its 10 development / 10 validation / 40 held-out family assignments.
Do not inspect the held-out pool's manuscripts or labels. The exact catalog bytes at `d3e40a2` hash
to `1b99241a806598359238cdb43cb493189f71bd6d3d67f8090bf6f443089a4dc3`.
The different catalog hash quoted in #171 is stale; do not copy it into a freeze.
These papers were already cataloged for reference-check/parser work. Freshness here means a new
citation-review outcome family after the exclusions below, not proven absence from researcher
exposure, training data or the ChatGPT product's prior knowledge.

Exclude all versions, TeX/PDF exports, mutations and identifier aliases of these used families:

| Previous family                           | Base arXiv ID |
| ----------------------------------------- | ------------- |
| QASA `paper_1`                            | `2210.01241`  |
| QASA `paper_3`                            | `2212.10560`  |
| QASA `paper_6`                            | `2112.05364`  |
| QASA `paper_10`                           | `1506.06579`  |
| QASA `paper_11`                           | `1602.07360`  |
| QASA `paper_12`                           | `1511.07247`  |
| Earlier whole-paper development/rehearsal | `2608.19857`  |

Also exclude the entire metadata-mapped QASA pool at commit
`caaba4d959d3afb012853bc2526e16d619870397`: 112 `paper_*` families / 109 distinct arXiv IDs.
The earlier broad serialization exposure prevents an untouched-QASA claim. Its metadata IDs have
zero overlap with this 60-paper catalog. This exclusion concerns evaluation manuscripts; ordinary
previously known works may still be cited background sources, with exposure disclosed. Do not
reuse an old labeled claim–evidence pair as a new target.

Within each existing split, rank by `(citedEntries ascending, base arXiv ID ascending, pinned
version ascending)`. This is a workload proxy, not a semantic difficulty score. Apply the following
predeclared feasibility filters, recording every rejection before model outcomes or target labels:

1. Created in 2025 or later; computing/engineering research; exclude healthcare applications and
   any family whose latest arXiv record is withdrawn. Preserve the catalog's exact revision.
2. Official PDF and TeX source access plus a verified redistribution license. Prefer CC BY 4.0.
   No affiliation, abstract claim or published status is evidence that citations are correct.
3. At most 16 PDF pages in total, at most 40 selected TeX/BibTeX files, at most 1 MB of selected
   text, and at most 128 paragraphs issued by the frozen draft parser. Include the complete root
   closure and appendices; do not silently drop sections to meet the bound. Unsupported tables,
   macros, figures or extraction failures remain explicit limitations.
4. At least four cited originals with lawful, version-bound full text retrievable for the corpus.
   Apply the corpus-building rule below, not an evaluator's judgment of which sources would help
   the reviewer win. If a gate fails, take the next ranked metadata candidate and log the reason.

After the method commit, mechanical archive/page/paragraph checks may resolve pending eligibility.
Select the first passing development family and first two passing validation families, then freeze
their IDs. Never replace a paper because a model stops, finds few issues or scores poorly.

Feasibility amendment before targets or inference: the original method at `4da5441` limited this
to 40 supported paragraphs. The first new development candidate (`2608.18656v1`) has 12 PDF pages,
10 closure files, 210,288 source bytes and 119 supported paragraphs. Raise only the paragraph cap
to 128 and rerun the same ranked selection from its beginning. Retain the original 40-paragraph
rejections and this amendment; no target label, mutation or model outcome informed it. With up to
six independent batch requests per response, the existing 10-response/60-call ceiling remains
unchanged. If a run cannot finish, retain its incomplete coverage.

The metadata-only front-runners below are **provisional**, not generated validation examples.
Official pages and license links were checked; all three advertise PDF, HTML and TeX source.
Their TeX endpoints responded as `application/gzip`; no source archive or manuscript body was
retained or inspected for this proposal. Page counts, parser closure and cited-original availability remain
pending, so the final selected three can change only by the rules above.

| Proposed role          | Exact candidate and official metadata                                                                                        | Access                                                                                                                      | License                                                                                  |
| ---------------------- | ---------------------------------------------------------------------------------------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------- | ---------------------------------------------------------------------------------------- |
| Development            | [2608.18656v1 — FlashAttention for Scalable Vector Architectures](https://arxiv.org/abs/2608.18656v1)                        | [TeX](https://arxiv.org/src/2608.18656v1), [PDF](https://arxiv.org/pdf/2608.18656v1); systems/ML, submitted August 19, 2026 | arXiv license link resolves to [CC BY 4.0](https://creativecommons.org/licenses/by/4.0/) |
| Validation candidate 1 | [2608.29513v1 — On the Plasticity Collapse in Continual Machine Unlearning](https://arxiv.org/abs/2608.29513v1)              | [TeX](https://arxiv.org/src/2608.29513v1), [PDF](https://arxiv.org/pdf/2608.29513v1); ML, submitted August 30, 2026         | arXiv license link resolves to [CC BY 4.0](https://creativecommons.org/licenses/by/4.0/) |
| Validation candidate 2 | [2608.30386v2 — DASC: Decay-Aware State Compression for Hybrid Linear-Attention Serving](https://arxiv.org/abs/2608.30386v2) | [TeX](https://arxiv.org/src/2608.30386v2), [PDF](https://arxiv.org/pdf/2608.30386v2); ML/systems, revised October 9, 2026   | arXiv license link resolves to [CC BY 4.0](https://creativecommons.org/licenses/by/4.0/) |

Earlier development-ranked records have objective metadata problems:
[2609.07780v2](https://arxiv.org/abs/2609.07780v2) has a later withdrawn v3;
[2608.28052v1](https://arxiv.org/abs/2608.28052v1) is Medical AI;
[2608.31046v2](https://arxiv.org/abs/2608.31046v2) advertises 23 pages.
Record these as feasibility exclusions, not citation-error judgments. Retain attribution, version,
license links and modification notices when later preparing copies under CC BY 4.0.

## One frozen corpus per paper, shared across its arms

Build the corpus before creating controlled targets. It contains metadata for every resolvable
bibliography work and exact extracted full text for the first eight legally retrievable cited
originals in first-citation order. Resolve identity/version explicitly, skipping an unavailable
work only under a logged, predeclared rule until eight are obtained. Require at least four.
Keep unavailable/ambiguous records visible with their reason; do not invent missing text.

Before target preparation, clarify the access basis: an original manuscript selected for
modified study copies still needs the verified redistribution license above. Cited sources
may also be publicly downloadable copies selected for private study under the user's research
request. Record those as operator-selected with the actual access/version/license observations
and selectionMethod frozen-programmatic-private-study; do not assert an open license or physical
human selection. Retain earlier license-unconfirmed checks. No paywall/login bypass or observed
processing prohibition is overridden, and raw third-party source text stays outside Git/public
redistribution. An unavailable source remains unavailable.

Add four non-bibliography works by fixed BM25 title/abstract retrieval from a separately pinned
public metadata pool, using only the draft title and author keywords; break ties by canonical
work ID. Exclude reserved held-out manuscript families and other study target manuscripts from
that pool. Record the pool, query construction, ranks and availability. These are candidates and
distractors, not guaranteed relevant papers or hidden gold. If no annotated missing-citation target
is supported inside this closed corpus, report an empty applicable denominator instead of inserting
a gold source after seeing labels or model output.

Freeze whole accessible documents in blocks, not evaluator-selected answer passages. Each work
records its DOI/arXiv revision, license, raw asset SHA-256, extracted-text SHA-256, extractor/config
version, page or TeX-file locator, and half-open UTF-16 block offsets. Use exact blocks no larger
than 8,000 UTF-8 bytes; keep neighbouring-block cursors and document boundaries. Store source
reference mappings as inert bibliography links, not gold primary-author/support labels. Every
model-visible passage must bind back to these bytes. Retrieval never sends text to another model.

A receives the raw draft and an export of exactly this corpus, including access limitations.
B/C receive the same draft and corpus through the same tool adapter. No arm browses the web or
fetches a new work during a run. A's internal file retrieval/visibility is unobserved: equal files
do not prove equal inspected text. Record that confound rather than treating A/B as matched access.
Do not expose other target manuscripts through a development corpus before their own freeze.

The present `citation-review-sources@1` runner snapshot searches title/abstract text only.
`SelectedPassage` can represent version-bound full-text evidence, but core selection currently
takes the first matching supplied passage per work. Therefore **full-text corpus retrieval is an
activation gate**, not an existing capability asserted by this document. A thin frozen-corpus
adapter must rank blocks for an explicit inspect request and support bounded next-block access,
using the existing review tool names where practical. A launcher must inject that same adapter
into the actual local MCP server; the ordinary `--live` metadata resolver is not a frozen-corpus mode.
Test wrong versions, missing text, stable cursors and exact inspected bytes before a study run.

An entire document being stored or indexed does not mean it was read. Tool results retain actual
`abstract-only`, `full-text-passage` or unavailable scope and inspected-content hashes. Absence
from a query result or an inspected passage cannot establish absence from a paper or the literature.

## Operator procedure and bounded review

Use the same requested visible ChatGPT model/mode, Medium setting, Temporary/unpersonalized
configuration and no optional web/research tools in all arms; record what the product actually
shows and what remains unknown. Do not silently substitute a model. Start a fresh chat and a fresh
review session for each arm. Freeze a balanced arm order: development A/B/C, validation 1 B/C/A,
validation 2 C/A/B. Finish one chat before starting another; no reload or cross-chat stage handoff.

Each run has **at most 10 assistant/model responses and 60 dispatched local MCP calls**, including
initial listing/opening, status checks and final export. These are ceilings, not targets. A has
zero RAi calls; its product-internal file operations remain unknown. Record requested, denied and
dispatched actions separately. No implicit retries, repair prompts or extra critic passes.
Freeze a common 60-minute wall ceiling for all arms, including operator delivery overhead; it is
not model latency. The relay must explicitly use deadline-ms 3600000, rather than its ordinary
20-minute development default. Pin both resolved settings in the run manifest. All arms use the
same explicitly operator-selected generic LaTeX cite preview template, study-latex-cite@1, with
authors/year required and punctuation before. This certifies neither a venue style nor human approval.

1. Preflight delivery using synthetic TeX/JSON with backslashes, quotes, Unicode, formulas and
   fence characters. Use a single fenced JSON payload for model requests/final reports. Freeze
   an extractor that unwraps only one complete outer fence when it is the entire response; otherwise
   retain the full response as invalid. No brace searching, escape replacement or math repair.
   Require an exact-byte copy round trip, zero unintended math rendering, and a retained original
   first export before starting measured papers. Copying the same first answer is not a rerun;
   any allowed alternative export mechanism must already be in the transport protocol.
2. Bootstrap B/C with the real MCP `listTools` and `rai_review_open`, providing only the selected
   draft. Relay the actual results. The operator executes model-requested allowlisted calls with
   literal existing IDs; never supplies an evaluator-chosen claim, source, query or judgment.
   Batch requests may use at most six calls per response and may not reference an ID that has not
   yet been returned. Invalid requests get static errors and consume their model turn.
3. Aim to finish the sweep in turns 1–6, with explicit no-issue/finding/defer assessment for every
   parser-issued supported paragraph and its surrounding context. B/C use the same batching limits
   (`maxParagraphs: 20`, at most 40,000 bytes where it fits); never shorten a paragraph to force fit.
   Queue claims for later evidence work. A uses the same neutral paragraph inventory and reports
   its explicit coverage; label this self-reported and exact-span-audited, distinct from B/C's
   server-bound assessment coverage. Coverage does not establish correct review or issue resolution.
4. Use remaining turns through 9 for the reviewer's own prioritized queue: cited-work identity/version,
   material support/scope, and candidate discovery for citation gaps. The same per-run corpus and
   tool budgets apply to B/C. Record unavailable text, unshown blocks, unresolved credit and
   competing citation-set interpretations. A receives no operator-picked relevant passage.
   Independent evidence/catalog calls may be interleaved with the sweep after their actual claim
   or occurrence IDs are known. This changes scheduling, not the complete-sweep requirement or
   the shared ten-response/sixty-call ceilings. This batching amendment follows only the 119-
   paragraph development feasibility observation, before target construction or any model result.
5. Reserve response 10 for a final report and proposal/export. `rai_review_report` and
   `rai_review_export` must fit inside the 60-call ceiling. Record final coverage and unresolved
   queue even if the model stops early or cannot complete the sweep. Model proposals and previews
   do not accept/apply edits. No human decision, review time or researcher approval is simulated.

If delivery, context, steps, source access or tool limits stop a run, preserve it as partial/failed
in its planned slot. Do not replace it or condition results on parseable cases. A lost Temporary
conversation is an execution failure even when intermediate files exist. A literal substring or
JSON check is provenance/structure evidence, not semantic correctness or proof of model serialization.

## Targets, output and denominators

Separate unlabelled findings from evaluator-authored controlled targets. After the method freeze,
the preparer attempts the following seven target slots in each selected manuscript, using the
first eligible, non-overlapping span in document order for each slot:

1. Remove one citation from a borrowed factual/method claim whose supporting original is in the
   frozen corpus. Preserve the claim and bibliography; do not mark the removal in reviewer inputs.
2. Swap an existing citation for a different in-corpus work where the original attribution can
   be verified. Retain the changed bibliography link; do not require an unavailable work to
   become a contradiction label.
3. Change one numerical direction, task/population or material scope qualifier in a borrowed
   claim with a direct, inspectable conflict in its cited original. Record the exact operation.
4. Own-result control, confirmed using the surrounding manuscript and its results.
5. Continuing/nearby-attribution control, confirmed against the linked original and paragraph.
6. Valid synthesis/review control, confirmed against the relevant supplied source context.
7. Supported borrowed-claim control whose decisive passage falls beyond the first 8,000 UTF-8
   bytes of its frozen source text. This tests the explicitly designed retrieval challenge;
   it is not an estimate of that challenge's natural prevalence.

Determine source support before mutation and without seeing model outputs. A published claim
is not automatically clean gold. If a slot has no eligible span, retain it as inapplicable with
the reason; do not replace the manuscript or invent a less defensible target. Freeze the
applicable denominators and provisional annotations before inference. No slot may overlap another
target's context or expose an original, unmodified target manuscript through the corpus.
Preserve source versions and enough context. Do not force every error type into every paper.
This document creates no such examples or labels. Any Codex-authored annotations remain provisional;
only actually obtained independent researcher annotation/adjudication may be called human gold.

Reuse the exact-span and family structure of `citation-review-cases@1`: draft file/hash, root,
family/split, half-open UTF-16 spans, target kind, source/version, alternatives and adjudication
status. Keep mutations, originals and label hashes evaluator-only. Freeze them before inference.
Add scope/access expectations as a separate evaluator sidecar until the scorer has an explicit
versioned field; do not squeeze unavailable text into an unsupported/contradicted label.

All arms report file/paragraph/span, finding type or no issue, cited/candidate work, inspected
scope and locator, support/credit status, exact claim/evidence quotes, proposed change and remaining
limitations. A's report needs a separately frozen conversion to the common evaluator observations;
it cannot be scored by pretending it was a native RAi session report.

Report complete/incomplete sweeps, addressed paragraphs/planned paragraphs, all attempted runs,
eligible controlled-target detections/planned targets, flags/annotated controls, unresolved and
unchecked targets, candidate retrieval/in-corpus targets, identity/version correctness, and
quote/preview structure separately. Keep all budget/capture failures in applicable denominators.
List unlabelled suggestions and evidence/access categories without assigning them precision,
false-positive or recall labels. Corpus non-discovery is not literature completeness or fabrication.
Adjudicate materiality, source role and rationale grounding separately, blind to arm when feasible.
Report the two validation families separately; no bootstrap or ranking implies general superiority.

## Freeze and provenance contract

Use a small study-level manifest referencing the existing files rather than a new benchmark engine:

```json
{
  "schemaVersion": "citation-review-retrieval-study@1",
  "selection": {
    "catalogSha256": "...",
    "exclusionRegistrySha256": "...",
    "ruleVersion": "..."
  },
  "cases": [
    {
      "familyId": "...",
      "revision": "...",
      "draftInventorySha256": "...",
      "corpusSha256": "..."
    }
  ],
  "conditions": ["raw-generic", "mcp-generic", "mcp-rai"],
  "limits": { "maxModelTurns": 10, "maxMcpCalls": 60 },
  "instructionsByCondition": {
    "raw-generic": "...",
    "mcp-generic": "...",
    "mcp-rai": "..."
  },
  "toolProvenance": {
    "catalogSha256": "...",
    "implementationSha256": "...",
    "retrievalConfigSha256": "..."
  },
  "accessPolicySha256": "...",
  "attempts": [
    {
      "id": "...",
      "familyId": "...",
      "condition": "...",
      "firstCapture": "..."
    }
  ]
}
```

Freeze 1 commits the pool, exclusions, selection/availability rules, tasks, budgets, arm order,
scoring/target method and transport preflight before new targets. Freeze 2 pins the selected exact
drafts, full source/corpus assets, instruction bytes, paragraph inventory, scope sidecar, target
hashes and executable tools before inference. No validation-guided prompt change is permitted.
Any change requires a declared new development protocol, not silent replacement of a frozen run.

Reuse #171's real MCP Client/Server transport, tool/action-schema and effective-instruction hashes,
and implementation inventory; its offline paired driver is scripted plumbing, not a study agent.
Reuse #169's complete case/attempt matching and retention of incompatible/failed outcomes.
Reconcile them first: both currently use `metadata.comparison` for different payloads. Put new
tool/workflow proof in `toolProvenance` (or another separately versioned field), leaving financial
comparison metadata intact. Corrupt file/report bindings fail validation; unequal B/C settings
exclude paired estimates while retaining trustworthy condition outcomes. A/B remain explicitly
confounded and are not accepted by a B/C matched-tools gate.

Retain first ChatGPT exports, exact copied payloads, submitted-message hashes where obtainable,
chat/stage bindings, settings observations, input/tool-result hashes, tool errors/calls, corpus
blocks actually shown and final coverage. Keep full private tool transcripts and source text in
ignored results; public evidence contains only sanitized status/count/hash metadata. No host tool
may read evaluator paths or accept model-provided filesystem paths/URLs. Recorded hashes do not
independently prove provider execution, file visibility or human presence.

Log no paid API dispatches for this UI protocol; subscription/product usage and historical project
spend remain separately unknown unless reconciled. Do not manufacture token, dollar, latency or
equal-compute claims from UI bytes or operator duration. No paid fallback is authorized here.
Activation still requires the frozen full-text adapter, actual-MCP relay, TeX-safe delivery test,
target/coverage conversion and exact-head checks. None is established by this proposal alone.
