# Exploratory prompt and evidence-interface study

This follows the [qualitative audit](citation-review-error-analysis.md), not a claimed improvement.
The original 10/12 generic and 7/12 RAi results, prompts, inputs and first answers stay unchanged.
This study is development/validation, with no independent researcher adjudication or pristine
held-out claim. It investigates support judgments, not whole-manuscript gap detection or the native
hosted plugin. New OpenRouter/AWS calls are not required for the planned ChatGPT UI run.

## Questions and frozen conditions

Can a shorter decision contract reduce incidental flags? Does inspecting evidence before seeing
the claim help? Does lossless claim decomposition make scope and aggregation more consistent?
Does a deterministic evidence interface help with the same available source text?

Six exact instruction bundles are in `evals/prompts/citation-review-study-v1/`:

| ID               | Procedure                                                               | Model turns per chat | Tool assistance      |
| ---------------- | ----------------------------------------------------------------------- | -------------------- | -------------------- |
| generic          | Competent generic reviewer                                              | 1                    | None                 |
| minimal          | Short decisive-proposition decision rule                                | 1                    | None                 |
| evidence_first   | Evidence-only fact inventory, then original claim/passage comparison    | 2                    | None                 |
| normalized       | Claim-only lossless atoms/scope, then original claim/passage comparison | 2                    | None                 |
| generic_tools    | Same generic review with computed passage interface                     | 1                    | Attached tool packet |
| normalized_tools | Same claim-first workflow with computed passage interface at judgment   | 2                    | Attached tool packet |

Every final judgment uses the same four verdict definitions, original texts and schema. No prompt
contains a case answer, gold label or distribution hint. Stages withhold the opposite input field
mechanically, rather than asking a model that saw both to pretend otherwise. Intermediate facts/
atoms are tentative; the final reviewer must check them against the original text. Neither stage
may remove a difficult proposition, convert paper-wide scope to excerpt scope, or turn unknown
support into acceptance. Final prompts preserve material qualifications and ordinary paraphrase.

The staged arms have an intentional extra model turn and larger histories. Their comparison is a
workflow/effort comparison, not an isolated same-budget prompting effect. Generic versus
generic_tools, and normalized versus normalized_tools, are the evidence-interface ablations.

## Data, order and freeze

The pinned SciCiteVal/QASA sources and source-rights boundaries are inherited from the original
[pilot protocol](citation-review-development-pilot.md). Original twelve development cases are
partitioned into complementary six-case packets. Each contains one record per question group,
with sibling contexts separated into different fresh chats; all twelve remain in each condition's
development denominator. This changed batching and the shared output instructions mean the new
generic run, not the historical 10/12, is the study's contemporaneous control.

Validation uses three different ML paper families, chosen by a metadata-only rule: the first
numerically ordered, primary-source-verified unused ML families with at least four exact-joined,
bounded complete groups. These are `paper_10` (1506.06579), `paper_11` (1602.07360), and `paper_12`
(1511.07247). The first four numeric question groups contribute one record each, alternating labels;
the reviewer never receives labels, mutation notes, original answers or unselected siblings. No
case/passage is shortened. Public benchmark familiarity or pretraining contamination is not ruled
out. The preparer can access upstream labels; this is not human-blinded gold adjudication.

Instruction text and the selection/order rule are frozen before the validation reviewer packet is
generated. A metadata-only family inventory was inspected. An earlier broad read encountered the
upstream QASA file's single-line serialization; no untouched upstream-corpus claim is made. New
families remain separate from the cases used to diagnose the original run. No prompt variant will
be revised after any study answer or validation score is seen.

The plan declares eighteen chats (six conditions across development A/B and validation), twenty-seven
model turns, and 144 final case judgments. Orders are fixed by SHA-256 sorting a named study seed;
development B reverses A. Validation order is fixed separately. There is one final answer per cell,
not replication or counterbalanced paper-level inference. Every planned attempt stays in the report,
including missing/failed stages, malformed/missing final answers and abstentions. No result may be
removed because its condition failed. All six validation arms are preplanned; the best-looking one
does not become a confirmatory superiority claim.

Preparation writes packets and evaluator-only files. Actual offline tools then generate companion
packets. The final freeze binds prompt, reviewer/schema/evaluator, source, plan and tool-code/output
bytes by SHA-256 before inference. Only explicit tool references may be added between preparation
and this final freeze; conditions, attempts and instructions cannot change. The verified final
manifest hash is required for capture and scoring. Exact commands/hash are recorded with results.

## Tool-assistance boundary

The development adapter reuses RAi's `createSnapshotSearch` and adds bounded sentence/span ledgers,
exact quote checks and lexical number/negation cues. It executes on reviewer-only data, never gold.
Each case's search is scoped to that case's supplied passage. Complete original text remains
available. A search over one supplied passage is not a demonstrated scholarly retrieval advantage.
Synthetic passage records do not establish real bibliographic identity. Lexical absence is not
contradiction, and a matching quote/number does not establish semantic support.

This is an attached-output/offline tool-assistance experiment. ChatGPT is not connected to these
tools through native MCP; an operator runs the fixed public-data tool policy and uploads its exact
output. It adds structure, not new facts or full-paper access. Every request, result, source hash
and locator is retained. These verbose packets also repeat source text and add input bytes; any
observed benefit can reflect structure, repetition and extra processing. No equal-token efficiency
claim or isolated BM25-retrieval advantage follows. Broader source acquisition is a separate future access factor; the
current adapter cannot resolve a genuine whole-paper absence claim from an excerpt.

## Host, capture and scoring

Use fresh Temporary chats with Unpersonalized selected and the same explicit GPT-6.2 UI choice at
Medium (2/5) effort. No browsing, cross-chat memory, feedback, regenerated answer or paid fallback.
The underlying served model revision, tokens and ChatGPT product cost may not be exposed and remain
unknown. Store settings, actual inputs, chat URL, stage/order and capture times; elapsed wall-clock
times include operator work and are not backend latency. Record any quota/access failures.

Each first completed assistant data body is captured verbatim with a browser-computed SHA-256.
For plain output, capture the full body text. If the UI presents exactly one code block and no
answer prose outside it, capture that exact code content and retain the full rendered body plus
its hash and delivery shape separately. This is a predeclared UI data-export rule, not JSON substring
salvage. Mixed prose/multiple blocks stay unparsed. No fences are removed from stored strings, no
invalid JSON is repaired, and no later answer replaces a first answer. Save intermediate and final
responses separately. A local GUI capture bridge may serialize these strings to ASCII JSON lines;
ingestion must verify original string hashes before writing exclusive raw-response artifacts.

Score original dataset-label agreement, Incorrect detection, Correct-labelled false flags,
unassessed/abstained cases, exact quotes and payload schema separately, overall and by family.
Missing intermediate stages are workflow failures even if a final classification is available.
Delivery shape is reported separately from payload schema. Preserve supported/partial/unsupported/
inconclusive counts: fewer flags obtained by deferral is not an accuracy gain. Rationale correctness,
scope/materiality ambiguity and intended-mutation detection remain separate researcher-review
questions, not automatically approved by quote checks or a second model.

Primary research motivates, not validates, these adaptations:
[AttributionBench](https://aclanthology.org/2024.findings-acl.886/),
[claim normalization for citation verification](https://arxiv.org/abs/2608.30145), and
[Attribute First, then Generate](https://aclanthology.org/2024.acl-long.182/).
