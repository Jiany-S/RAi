# Paragraph submission experiment

Development follow-up to the [fresh pilot](citation-review-fresh-results.md), under #145/#150.
The pilot did not establish an accuracy advantage. This change tests a narrower hypothesis:
retain the evidence guards while removing model-facing inventory/inquiry/part bookkeeping.
It adds no dependencies, backend inference, public endpoint or researcher approval.

The [model development regression](citation-review-paragraph-results.md) completed both arms
without tool failures and tied on its two targets/controls. RAi still used more total calls;
no accuracy advantage was established.

## Local use

Use Node 24 and pnpm 10.32.1:

```sh
pnpm review:paragraphs --draft=/absolute/draft.json --source-snapshot=/absolute/sources.json
```

Inputs use the existing selected draft and source-snapshot formats. The opt-in
`rai-paragraph-local-mcp@1` profile has four tools:

1. `rai_review_context`: exact paragraph/source pages, compact checkpoint and optional retained
   decision/evidence pages. Read every issued paragraph, including controls.
2. `rai_review_inspect`: bounded read/search before declaring claims. Returns actual retained
   receipt/window IDs and an explicit cache-reuse flag. Metadata is not inspected full text.
3. `rai_review_submit`: submit a paragraph's exact assertions, material parts, semantic support
   and credit judgments together. Backend generates handles and applies existing guards atomically.
   Rejection commits no part of this paragraph. Empty assertions need an explicit reason.
4. `rai_review_citation`: syntax-only command for a selected bibliography key and trusted template.
   Explicitly add `--citation-command=cite` (or citep/parencite/autocite) for a generic command.
   This does not certify a venue style, repair metadata or preview placement.

Use one complete paragraph sweep with targeted evidence follow-ups and explicit reconciliation,
not one pass per error type. Own results need no invented external inspection. Credit grounds
can use exact draft context. Finish useful follow-ups before terminal submission.

## Reuse and trust boundaries

Receipts belong to this in-memory review, exact revision/generation and constructor-selected
catalog. In paragraph mode, an inspected passage can support multiple explicit claim mappings.
Reuse preserves the actual original receipt, not an invented new read. Identical inspection
requests reuse that receipt without a provider call. Foreign/stale IDs, changed quotes and
catalog/work/version/hash/scope drift fail. Check scope before reuse/submission and after async
work. Drift is fatal, not a permission refresh. This local snapshot check is not hosted
revocation or an epoch that detects change-and-restore between observations.
Once drift is observed, this review remains invalid even if the catalog is restored.

Exported zero-call inquiries with `origin: paragraph-submission` are internal bookkeeping,
explicitly not source inspections or hidden semantic questions. Materiality, roles, semantics
and completeness still come from the host. Exact bindings prove provenance, not scientific truth.
Unavailable text is neither fabrication nor conflict. No tool applies edits or creates acceptance.

Strict schemas are advertised through the public SDK. Public low-level call handlers keep
schema errors inside the safe result contract: `invalid-input`, at most eight trusted field
paths and a checkpoint. Rejected values/keys and exception messages are not reflected.
Malformed MCP envelopes remain SDK protocol errors, distinct from nested tool-field rejection.
Checkpoint byte/offset limits apply; selected citation keys have separate bounded pages. Formatting
selection is bound to the original revision/generation and requires refresh after a draft change.
The old six-tool profile remains separately available with assertion-specific receipts.
Both receipt and assessment commits now check the final inquiry-state byte size before retention.

## Evaluator and relay

Opt-in `actionProfile: assertion-batch-actions@1` accepts one call, finish, or up to eight literal
sequential calls. There is no ID interpolation or inferred dependency. Every attempted call
counts against existing budgets. A recoverable error stops the batch tail and retains
attempted/skipped accounting; fatal, stale, budget and cancellation behavior stays explicit.
Use the same batching option for baseline and treatment. The legacy default action schema stays.

`publishAssertionResponse` wraps exact action text using JSON serialization. It requires an
existing matching request, bounds output and publishes exclusively without replacing a first
response. Empty/singleton arrays and literal TeX survive. Invalid first action text is not
repaired or filtered out before controller capture. Subscription usage/cost stay unknown.
Old attempt artifacts and frozen scripts are unchanged.

## Evidence and next gate

Real-SDK scripted comparison on two paragraphs: **8 to 4 tool calls; 2 to 1 actual source reads**,
with identical support/credit/outcome decisions. This is engineering replay, not model inference,
latency measurement or improved citation accuracy. Domain/SDK/controller tests cover atomic
failure, compound unknowns, shared receipts, source drift, edit/revert, delayed replies, budgets,
safe invalid-array recovery, one-backslash formatting, batch tails and exclusive publication.

Before superiority claims: separately freeze a model development regression, then a fresh
paper-family acquisition comparison against competent ordinary search with equivalent allowed
access. Prepared metadata for every condition does not test acquisition advantage. Researcher
labels, natural gaps and actual review time/acceptance remain #112/#145 requirements. Prior
negative results and failed attempts stay in their original denominators.
