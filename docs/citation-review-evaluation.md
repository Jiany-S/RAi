# Citation-review evaluation protocol

The December 5 [59-pair recorded ChatGPT passage comparison](citation-review-sciciteval-browser-results.md)
has an offline, hash-verified replay: native dataset-label agreement 48/59 versus RAi policy/plugin
context 47/59. Read its sequential selection, post-result pair/batch exclusions and supplied-passage
scope before using the figures; it does not establish whole-manuscript accuracy or equivalence.

The December 1 [selected-source follow-up comparison](citation-review-selected-source-results.md)
repaired an exposed acquisition miss in both arms, then rejected two candidates. Literal-query
preparation lost useful decisions despite fewer actions. A section map passed exposed development
but produced four ties on four new families, equal published actions and more local source calls.
Both independent retention gates failed. Keep its conditional follow-up scope separate from
native GPT, whole-manuscript accuracy, natural-gap recall and researcher acceptance.

Status: development protocol. No held-out quality result or superiority claim is established by
the foundation tests. Presentation is December 5, 2026. Protocol changes need explicit versions
and development evidence before any held-out run. Never run paid models in PR CI.

The December 1 [delivered-evidence reuse test](citation-review-evidence-reuse-results.md) is
exposed final-review development, not live acquisition or native ChatGPT evaluation. Both masked
judges found three ties; the shelf failed its retention gate and stays outside the default path.

## Questions and comparisons

Primary application question: does RAi help a researcher catch and resolve citation problems with
fewer false alarms/unsupported suggestions and less review time than their usual LLM workflow?

Use a strong, competent generic reviewer rather than a deliberately weak baseline. Separate:

1. A practical baseline with documented manuscript/source access and a sensible review prompt.
2. The same API model with RAi tools and generic review instructions.
3. The same API model/tools with the versioned RAi skill and evidence rubric.

Comparison 2 versus 3 isolates workflow guidance. Comparisons with different tools/access also
measure those differences and must say so. Match source corpus, model/provider, budgets, and
stopping rules wherever the comparison requires equality. A deterministic metadata baseline is
an engineering diagnostic, not an equivalent semantic reviewer.

The artifact scorer's `citation-review-pairing@1` gate requires complete identical case/attempt
inventories and matching recorded model/provider, effective limits, source/discovery, template,
code/lock/runtime/view, pricing and spending ceilings before pairing a paper family. It preserves
every per-condition outcome when pins differ or historical metadata is missing. Read
`pairedCompatibility` exclusions alongside paired estimates; shared paper IDs alone do not make
runs matched. See [scoring contracts](citation-review-capacity.md#scoring-runs) for the exact fields
and the limitation that no independent tool-catalog/provider-checkpoint hash is recorded.

Conduct a separate paired actual ChatGPT pilot with/without the plugin. Log visible model/settings
and unavailable information honestly. OpenRouter model results are not ChatGPT product results.

## Data and annotation

- Controlled errors: unmarked citation removals, wrong identities/metadata, swapped citations,
  unsupported or inflated claims, and ambiguous attribution.
- Natural errors: reviewer-confirmed gaps and support problems from authorized drafts.
- Controls: own results, common knowledge in context, nearby attribution, criticism, valid synthesis
  citations, and correctly supported claims. Untouched published references are not automatically clean.
- Failure fixtures: unavailable text/index, rate limit, malformed response, prompt injection,
  stale revision, unauthorized session, and interrupted/partial review.

Version provenance, licenses/authorization, canonical paper family, split, mutations, and labels.
Split by paper/project family, not sentence or repeated occurrence. Development prompts and error
analysis must never consume held-out labels. Source/gold files must be inaccessible to the agent.
Adjudicate ambiguous cases with researchers, retain disagreement, and blind output identity where
feasible. Controlled removals cannot establish recall over all naturally missing literature.

Reuse PR135/140 scorer contracts when compatible. Their removed-reference track needs additional
human labels/metrics for broader omissions, contribution credit, support, and user decisions.
Avoid importing the entire fabrication-generation stack just to run a plugin smoke test.

## Metrics and denominators

Report gap precision/recall/F1 by type and paper; support-label accuracy/agreement; supported-
suggestion precision; retrieval Recall@k where complete labels exist; exact original recovery and
acceptable alternatives separately; bibliography/placement/patch correctness; coverage and
unresolved/abstained cases; review time; accepted/edited/rejected suggestions; latency, retries,
tool failures, tokens, and actual/reserved/unknown cost. Include failures in the appropriate denominator.

Bootstrap at paper level, and report sample size/uncertainty. Repeated citation occurrences are
not independent papers. Cached transport replay tests reproducibility; it is not a fresh model run.
No single aggregate score should hide harmful additions or systematic failure on poorly indexed work.

## Freeze and run manifest

Before held-out evaluation pin repository commit, lockfile/runtime, dataset/split hashes, prompt/
skill hash, model/provider revision when available, tools, access conditions, pricing snapshot,
per-case/project ceilings, retries/hop limits, thresholds, seeds/settings, scoring version, and
annotation decisions. Tune on development/validation only. Keep all planned attempts and failures.

Start with a tiny development smoke to validate access/usage/response schemas. Estimate experiment
volume from actual measured cost. Current authorized allocation is USD 11; total project spending
must stay below USD 100 including previous costs. A prior-cost ledger must be established before
claiming that remaining project funds equal either ceiling. Retain uncertain dispatch reservations;
unknown usage/cost is not zero. Provider/model fallback must be explicit and separately budgeted.

## Evidence levels

Account/project onboarding in the [product plan](citation-review-product-plan.md) has its own
acceptance track. Initially keep lifecycle tools outside the eight-tool semantic evaluator;
provide frozen owner-authorized document snapshots to both generic and RAi conditions. PDF/TeX,
exports and revisions of the same paper share one family split. Mutated cases must not leak the
unmodified paper through another upload, connected source or refresh. Count ingestion/extraction
failures separately and in end-to-end denominators. Actual ChatGPT onboarding is not an API score.

The reusable API controller is `evals/agents/citation-review.ts`:
`runCitationReviewAgent({draft, model, tools, instruction, limits, signal})`.
It opens one session, uses the actual MCP tool list, permits only the bounded review tool surface,
and reads server coverage before returning. `reason: finished` describes model termination, not
complete coverage or successful resolution. Generic and RAi modes share model/tools; the caller
supplies the versioned RAi instruction text. Include the entrypoint plus the relevant policy/tool
references in that effective instruction bundle and record its hash. No manual paid CLI is implied
by this function: credentials, source access, prices, ledger, manifests, and artifact redaction must
be deliberately composed by the experiment runner. Context/step/deadline limits are explicit.

`evals/agents/citation-review-instruction.ts` provides `composeCitationReviewInstruction({skill,
policy,tools})`: pass its exact `text` and `version` in RAi mode and record its effective SHA-256
plus raw-source hashes. It removes only Markdown table presentation and normalizes line endings;
this canonical API text is distinct from literal host Markdown loading. The controller shows typed,
paginated views of server results and a server-derived active claim; it never shortens a claim,
paragraph or inspected passage, and refuses to record an assessment of evidence whose complete text
was not shown. Generic and RAi modes get the same observation budget, so they see the same views.
Under the default 24 KB cap realistic paragraphs stop with an explicit `context-limit`; an explicit
larger profile reviewed whole synthetic papers offline. See
[whole-paper context capacity](citation-review-capacity.md) and `pnpm eval:review:capacity`.

The offline `pnpm eval:review:smoke` exercises the legacy injected-model strategy using scripted
responses, not real inference. Host/MCP controls are covered separately by the review-core,
interface, and workflow tests. Neither establishes model citation-review quality.

OpenRouter composition is in `src/models/openrouter.ts` and `src/models/project-spend.ts`.
Select an explicit model/provider and verified price ceilings; automatic routing/fallback, request
fees, BYOK, and paid plugins are excluded. Supply the ledger's absolute shared path, total cap,
and verified prior costs. The allocation ceiling and project lifetime ceiling are different; keep
both. Single-flight admission prevents dispatch while an earlier charge is unsettled. Known costs
settle; uncertain dispatch blocks until investigated/reconciled. Charges exceeding reservations are
recorded before further spending is blocked. Never delete/reset the ledger to hide earlier costs.

The adapter requests `data_collection: deny` and `zdr: true`; these request settings alone are not
proof of an account/provider's retention policy. Check current provider/account guardrails before
using private manuscripts. No live provider/billing compatibility is claimed from fake-transport
tests. Keys are read only by the explicit API composition, never committed or placed in model/tool
context. The default ChatGPT host workflow does not require a backend model key.

Unit/contract/security tests establish software behavior. A scripted synthetic demonstration
establishes workflow plumbing. A live API smoke establishes that particular integration. Held-out
expert-adjudicated experiments establish measured task quality. An authorized researcher pilot
establishes evidence about usefulness and time. Keep these levels distinct in reports and slides.

The course's required failure matrix, threat model, traces, architecture/API contracts, reproducibility
instructions, report, poster, and live failure demonstration are part of delivery, not optional extras.
