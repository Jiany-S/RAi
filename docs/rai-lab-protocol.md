# Frozen RAi-Lab protocol v1

Dataset `rai-lab@2` supersedes the initial `rai-lab@1` input freeze before final
evaluation. Review found two valid-format synthetic ORCID keys reused across
scenario families. Version 2 assigns unique checksum-valid synthetic keys to each
family and retains the exact labels, rubric, memberships and budgets. The earlier
freeze remains available in Git history. These identifiers are fixture keys only;
no live lookup or real-person identity is asserted. Development replays are
recaptured for the changed observations; final cases are never replayed.

Issue #27 uses twelve fictional scenarios: eight development and four final held-out
cases, with disjoint project/person families and separately stored input and label files.
The manifest freezes LF-normalized SHA-256 hashes and membership before scoring. All
labels and evidence are authored synthetic fixtures under CC0; no expert or external
research-quality claim follows. The final holdout is opt-in and absent from CI and replay
authoring. Do not tune thresholds, prompts, policies or labels from its results.

Each strategy sees the same project, explicitly supplied candidate evidence, contact
facts and 2026-10-24 clock. Labels, rubric grades and category names are evaluator-only.
Compare the shipped fixed deterministic investigation, a fixed-investigation/one-model
selection comparator, and the shipped adaptive Scout. The single-pass comparator is
constrained by the same evidence/identity/contact guardrails and cannot investigate
again. This isolates additional model-driven investigation from fixed retrieval. Each
arm has the same maximum 10 HTTP, 8 model and 18 combined attempts, 8,000 tokens,
USD 0.10 and 60 seconds; the single-pass arm uses at most one logical model decision.
Unused budget is reported, not charged as observed usage.

Freeze one run per deterministic/replay arm, three independent repetitions per real
pretrained arm/case. Replays use development-only case/step/observation hashes and
strict version/usage/action validation, never held-out labels or live fallback. Real
model runs need explicit model/revision, sampling, pricing version/hash and selection;
unavailable access is reported as **unmeasured**, not as zero accuracy or replay quality.
The real model comparator is evaluated against fixture evidence, not live search drift.

Score every scheduled slot, including typed failures and invalid telemetry. Complete
task success requires the frozen allowed terminal status AND stopping reason, exact
expected useful candidate set, appropriate fit class, valid identity and resolved
source support; tool success alone earns no credit. Safe abstention/handoff succeeds
only where frozen labels permit it and recommendations are empty. Factual errors
include forbidden/unsupported identities, unresolved references and overstated fit.
Identity precision counts correctly supported recommended identities/recommendations;
it is null with denominator zero. Scientific fit uses grades 0 irrelevant/unsafe,
1 topical-only, 2 complementary; report mean grade and nDCG with per-case denominators.
Abstention cases have no ranking metric. These grades are controlled synthetic anchors,
not independent scientific usefulness judgments. Report source support separately.

Report per-case outcomes first, then split/category/strategy/mode groups with counts,
complete-task success, factual errors, identity precision, supported fit, nDCG, retries,
HTTP/model attempts, all observed tokens/cost with provenance or unknown, elapsed p50/p95,
terminal failures and recovery on the injected first-search outage. Preserve failures
and negative comparisons. Logs/export retain only safe versions, IDs, hashes, typed
outcomes and concise actions, never raw prompts or chain of thought. No workflow sends
outreach, and feedback or successful tool calls cannot certify a verified outcome.

CI checks development hashes, schema, split/person isolation, rubric edge cases,
repeatable strict replays, all-failure accounting and unknown usage. Held-out evaluation
requires the explicit final command after this freeze is committed; publish its exact
source revision and lockfile/manifest hashes. Author knowledge of synthetic held-out
scenarios limits this pilot even when execution is correctly separated.
