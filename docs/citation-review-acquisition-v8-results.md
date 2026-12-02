# Discovery-first acquisition: matched workflow study

**The source-acquisition repair works; the additional four-step guidance did not meet its
predeclared improvement threshold.** On five new inquiry families it won one evidence-utility
comparison, tied four and lost none under both masked model judges. It required 30 model action
responses versus 24, while reducing HTTP requests from 49 to 47. Keep the tested acquisition
capability and use the simpler common instructions as the starting point.

The implementation is in [PR #182](https://github.com/Jiany-S/RAi/pull/182), stacked on #180.
These are opt-in domain/application APIs and an experimental tool catalog, not a newly deployed
hosted feature. Neither this study nor its provisional model judgments establishes superiority
over native ChatGPT or natural citation-error detection accuracy.

## Question and method

Can the short RAi evidence-frontier workflow obtain more useful grounded evidence, or obtain
equally useful evidence with fewer requests, than a competent ordinary reviewer given the same
tools? This isolates the incremental guidance. Both arms use the new acquisition ledger, topical
Crossref/arXiv search, exact IDs, actual abstract previews/continuations and selected versioned
arXiv PDF text. It does not isolate the entire effect of adding RAi tools to native ChatGPT.

The [design rationale](citation-review-discovery-first.md) follows the earlier
[negative acquisition result](citation-review-acquisition-results.md). Relevance selection now
precedes optional identity checks. Exact source/draft spans, actual versions, partial extraction,
cached inspection and bounded resource accounting remain explicit. No implicit backend inference.

Each attempt permits at most 12 actual HTTP dispatches including retries/PDFs, eight published action responses,
16 wrapper calls, a 750 KB context ceiling, 196 KB tool-result ceiling, requested 7,000 output tokens
and 20-minute deadline. Attempts run serially in a counterbalanced order with fresh operators and
no shared source cache. Source-policy equality is not equality of live result corpora.

The requested model is `gpt-6.1-sol`/high through an explicit Codex subscription operator. Its
published action responses are captured exactly; exact served revision, total internal inference,
tokens, dollar cost and native product latency are unknown. No OpenRouter/AWS project inference
was invoked. Unknown cost is not zero total project cost.

Two independent condition-masked `gpt-6.1-sol`/max judges assess actual delivered windows against
target-derived obligations frozen before source acquisition. Utility 0 means no useful grounded
answer/failure; 1 establishes a predeclared useful narrower part; 2 resolves the core inquiry at
its actual scope. Exact spans/hashes are audited separately and do not prove semantic truth.
Unsupported mandatory author tasks and serious unsupported recommendations are separate outcomes.

## Exposed development

| Condition                | Utility, both judges | Action responses | Wrapper calls | HTTP | Exact quotes |
| ------------------------ | -------------------- | ---------------- | ------------- | ---- | ------------ |
| Ordinary, new tools      | 1                    | 4                | 7             | 5    | 5/5          |
| RAi guidance, same tools | 1                    | 4                | 6             | 4    | 3/3          |

Both accounted for all six Gala units and grounded useful efficient-tool/reusable-integration
examples while leaving field-wide prevalence unresolved. Neither judge found a serious unsupported
recommendation or unsupported mandatory task. All 21 assertion spans and eight delivered quotations
matched. RAi used one fewer request, an observed 20% reduction on this exposed case; this is not a
validated efficiency advantage, a dollar/time saving or new citation-error recall.

## Fresh inputs and frozen criteria

Eligibility, chronological first-eligible selection, six strata and a 40-candidate examination cap per stratum
were fixed before enrollment. Selected inputs preserve complete target manuscript/reference context
and issue only the inquiry paragraph plus immediate neighbors. No citations were removed or changed
as planted errors. No acquired source answers were supplied initially. Selection inspected 56
candidates; five enrolled and one stratum remained missing. Common target preparation used 93 HTTP
requests, separately from per-arm acquisition budgets.

| Stratum                         | Selected fixed target                                                                   | Issued units |
| ------------------------------- | --------------------------------------------------------------------------------------- | ------------ |
| Method                          | [Hybrid Hamiltonian regression framework, arXiv v1](https://arxiv.org/abs/2401.00744v1) | 3            |
| Software/data                   | [xeofs, publisher version](https://joss.theoj.org/papers/10.21105/joss.06060)           | 2            |
| Empirical astronomy             | [IRAS 19035+0641 A, arXiv v1](https://arxiv.org/abs/2401.03049v1)                       | 3            |
| Empirical vision                | [GPS trajectory rasterization, arXiv v1](https://arxiv.org/abs/2401.01676v1)            | 3            |
| Statistical synthesis           | No eligible candidate within frozen cap                                                 | 0            |
| Biological background synthesis | [NHANES-GCP, arXiv v1](https://arxiv.org/abs/2401.06967v1)                              | 3            |

The biological title matched “survey” through the name of the NHANES dataset. Its task is a
background-synthesis claim in an original framework paper, not a literature-review article. The
vision task is an existential acceleration claim, not a universal or exact-number guarantee. A
2024 first arXiv submission can reproduce an earlier publisher version. Neither paper-family
selection nor model judging establishes absence from pretraining, human citation-necessity labels
or general manuscript representativeness.

Code/prompts, complete operator setup, access, budgets, questions, obligations, inputs, run order
and judging were sealed before fresh inference. The candidate was unchanged after development.
Both arms already receive scope-aware neutral inquiries, making the baseline deliberately strong.

Retain the guidance only if **each judge independently** finds either at least two net utility
points/two wins/at most one loss with no serious violation or added unsupported mandatory burden,
or equal utility/safety on every family with at least two useful families and at least 25% fewer
HTTP dispatches without more action responses/wrapper calls. Include the missing stratum and failed
attempts in all-six reporting, and also show the five enrolled pairs. If neither gate passes,
stop fresh-family tuning for this session and retain the engineering repairs separately.

## Frozen validation results

Both judges independently agreed on every utility score below. Scores concern the bounded
evidence inquiry, not citation-error accuracy or whole-paper completeness.

| Inquiry                     | Ordinary utility | Guided utility | Ordinary HTTP | Guided HTTP | Action responses, ordinary to guided |
| --------------------------- | ---------------- | -------------- | ------------- | ----------- | ------------------------------------ |
| Hamiltonian modelling       | 1                | 1              | 12            | 11          | 5 to 5                               |
| xarray/Dask capabilities    | 2                | 2              | 10            | 6           | 5 to 5                               |
| Stellar formation times     | 1                | 1              | 10            | 10          | 5 to 7                               |
| Prior GIS acceleration      | 2                | 2              | 8             | 10          | 4 to 7                               |
| NHANES preparation          | 0                | 1              | 9             | 10          | 5 to 6                               |
| Missing statistical stratum | 0                | 0              | 0             | 0           | No attempts                          |
| Total                       | 6                | 7              | 49            | 47          | 24 to 30                             |

The five enrolled pairs give one guided win/four ties/zero losses; the missing stratum adds an
explicit zero/zero to all-six reporting. The totals are out of 10 possible enrolled utility points
or 12 planned points, with missing enrollment affecting both. These are descriptive ordinal sums,
not accuracy percentages. Both judges found zero serious unsupported recommendations and zero
unsupported mandatory author tasks in either arm. This is model assessment, not a measured human
false-alarm or acceptance rate.

The utility gate failed: net gain was one point and one win, below the required two each. The
efficiency gate also failed: HTTP fell only 4.1%, with **25% more published action responses** and
wrapper calls increasing from 58 to 59. HTTP calls are not model cost or user review time. No new
fresh-family tuning followed this failed gate.

All 10 attempts finished with explicitly bounded/partial reviews. All **78/78 assertion spans**,
**57/57 quotes in actual delivered windows** and **54 first published responses** passed audit.
HTTP capture verified 93 complete body hashes and three explicitly incomplete prefixes. Every
issued unit was accounted for. All 96 HTTP responses were 200; three
PDF bodies exceeded the frozen cap (two ordinary, one guided). Access failure is separate from
semantic error. A post-acquisition literal identifier/title search found no quoted-source hit in
the inspected earlier evaluation artifacts; that bounded check is not proof of training novelty.

## What the individual cases teach

- **Methods:** the 1/1 tier hides greater ordinary-review attribution detail across several neural
  approaches. The guided review also left a useful already-delivered larger-system example unused.
  Fewer requests did not demonstrate equal detail or better resolution of the broad DFT claim.
- **Software:** both resolved the resource-capability/own-performance distinction. Guided review
  used six requests instead of ten with the same five responses, and supplied concrete multicore
  conditions. This is a genuine case-level resource reduction under the provisional judging;
  neither review verified the target package's own efficient cluster scaling.
- **Astronomy:** guidance acquired a more direct conditional numerical comparison. Ordinary review
  supplied broader formation-stage context. Neither established the full typical-population claim;
  the guided detail cost two extra responses with the same request count.
- **GIS:** one applicable prior comparison already satisfied the existential claim. Guidance added
  quantitative supplementary evidence after that obligation could be met, costing three extra
  responses and two HTTP requests. More detailed evidence did not change the core decision.
- **NHANES:** guidance found a concrete, correctly limited preparation/automation example that
  ordinary review failed to ground. The differently titled candidate was not silently equated to
  the printed reference. The example did not establish frequency, time burden or a reproducibility
  barrier, so the core and original-source identity stayed unresolved.

Tied coarse scores can conceal different useful scope. More retrieved evidence can remain unused,
and more examples need not answer the decisive missing clause. A policy that always seeks more
detail can spend extra model turns after the actual citation question is settled.

## Implementation decision and next bottlenecks

Retain typed topical discovery, immediate readable observations, selected-primary verification,
cached continuation and versioned PDF provenance. Keep the historical path reproducible. Prefer
the competent common reviewer instructions over imposing the extra four-step frontier workflow;
this is a starting configuration, not a new quality-superiority claim.

The next useful work is narrow:

1. **Increase usable selected-source text.** Reuse the existing permitted-PDF/source-snapshot path
   and explicit version/scope bindings. Preserve actionable access limits and avoid treating missing
   abstracts or unavailable originals as semantic findings. Do not silently raise a frozen budget.
2. **Test reconciliation of already delivered evidence.** On separate development material, check
   whether a bounded final reconciliation recovers useful attribution/detail without more HTTP,
   redundant prose, overclaims or unnecessary model turns. It remains an untested hypothesis.
3. **Obtain independent error/usefulness labels.** Continue #112/#145 with genuine citation gaps,
   existing-citation errors and valid controls, then a researcher review-time/decision pilot. A
   source-acquisition win alone does not establish a correct citation correction.

These decisions keep interface work paused while the source/evaluation bottlenecks are addressed.
The [machine summary](evidence/citation-acquisition-v8.json) preserves the same denominators,
individual judge scores, resource counts and failed gates.

## Software evidence and limits

Commit `1c91392870fd0c9c3ada054e101754af36ab0843`: `pnpm format` and full `pnpm verify` passed on
Node 24.22.3/pnpm 10.32.1, including 2,097 main tests, 99 integration tests, 22 Python tests, offline
evaluations, Docker build/startup and legacy rehearsal. Exact-head [Linux CI](https://github.com/Jiany-S/RAi/actions/runs/46530852772)
passed. Independent audits fixed ambiguous identities, quota-prefix retention, embedded version
lineage, inconsistent PDF coverage and abandoned response bodies. Injected/cached replay is
engineering evidence, separately from actual model attempts.

Private `.tools/performance-next/v8` artifacts retain input eligibility/rejections, originals,
licenses, fixed-version PDF/source extraction, pre-inference seals, complete code snapshots,
published first bytes, bounded HTTP captures, partial runs, delivery audits and masked judgments.
Captured adapter windows count as delivered evidence only when present in a subsequent actual
model-dispatch request. `finished` alone does not certify claim coverage or semantic correctness.
Natural-gap recall, human acceptance/time saved, full-paper source verification and native ChatGPT
superiority remain outside this acquisition study.
