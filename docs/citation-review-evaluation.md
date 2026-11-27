# Citation-review evaluation protocol

Status: development protocol. No held-out quality result or superiority claim is established by
the foundation tests. Presentation is December 5, 2026. Protocol changes need explicit versions
and development evidence before any held-out run. Never run paid models in PR CI.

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

Unit/contract/security tests establish software behavior. A scripted synthetic demonstration
establishes workflow plumbing. A live API smoke establishes that particular integration. Held-out
expert-adjudicated experiments establish measured task quality. An authorized researcher pilot
establishes evidence about usefulness and time. Keep these levels distinct in reports and slides.

The course's required failure matrix, threat model, traces, architecture/API contracts, reproducibility
instructions, report, poster, and live failure demonstration are part of delivery, not optional extras.
