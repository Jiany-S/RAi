# Evaluation plan

The active plan is the [citation-review evaluation protocol](../../citation-review-evaluation.md) under
#141. The following Radar/Inbox/Scout protocols and results are retained historical evidence and
must not be presented as evaluation of the citation-review plugin.

## Sprint 2 Scout pilot

The frozen twelve-case [RAi-Lab protocol](rai-lab-protocol.md) and
`evals/benchmarks/rai-lab/manifest.json` define eight development and four isolated
held-out synthetic cases. `pnpm eval:scout` compares deterministic, fixed single-pass
and adaptive development replay arms; `pnpm eval:scout --held-out-final --offline`
is an explicit final deterministic run. CI never loads final labels or runs paid AI.
Per-case records retain typed failures, stopping reasons, guarded source/identity/fit
scores, all attempts, token/cost provenance, remaining reservations and version hashes.
Prepared/presented/feedback/verified outcome persistence is separately exercised by
the compiled REST/MCP rehearsal and PostgreSQL tests; fixture judgments are not humans.

Real model comparisons remain unmeasured unless explicitly selected with
`pnpm eval:scout --real-model --model-id <id> --revision <operator-attested-revision>
--pricing <operator-rate-file> --output <report.json>`. Add `--held-out-final` only
after all development choices are frozen. This command can incur paid inference;
it enforces the shared per-run ceilings and schedules three independent repetitions
for each pretrained arm. The existing Bedrock adapter uses temperature 0 and no
supported seed. Model access failures stay in the denominator. No real-model run
was made to complete this infrastructure. See [Scout pricing](scout-platform.md).

`scripts/freeze-rai-lab-replays.ts` is an explicit maintainer-only development
authoring command, never CI. It imports no labels or held-out cases. It captures
scripted decisions, not pretrained output, and pins separate replay hashes. Missing,
changed or unused decisions fail loudly; held-out replay is forbidden. The shared
evaluation contract remains unchanged. Scout's richer usage stream preserves unknown
network dispatch; shared v1 projections omit those uncertain attempts and mark telemetry
incomplete rather than inventing zero network calls. The full Scout stream remains in
the exported report.

## Current evidence

pnpm eval:smoke runs four synthetic integer parity cases (synthetic-parity v1) and requires 4/4.
It checks plumbing, not RAi quality; tokens/cost are zero. Outcomes are deterministic, timings vary.
DecisionStrategy is in src/decisioning/types.ts; shared case/result/metric types are in evals/types.ts.
Zero usage in the current runner is synthetic-only; real strategies must expose measured provider usage.

Sprint 1 platform tests now cover actual PG profile persistence/ownership/concurrency, REST/MCP parity
and a real MCP stdio process. Labeled provider doubles cover deadlines, safe rate-limit/outage errors,
malformed output, stale versions and untrusted abstracts. These are engineering checks, not task-quality
results or evidence of live OpenAlex/model integrations. Runtime logs leave unknown tokens/cost absent.
Amir's EML implementation now has real PostgreSQL duplicate-race/import and synthetic triage/project
matching evidence; its development manifest has no expert/held-out labels. Deterministic ranking,
and atomic approval replay/invalidation now have engineering coverage. Pretrained failures never fall back;
a caller may separately request `offline_template`. See
email-validation.md; these engineering tests do not measure triage macro F1 or urgent recall.

A deterministic Radar keyword baseline (`radar-keyword@1`) exists, with pure `precisionAtK`/`ndcgAtK` metrics.
`pnpm eval:radar` runs it over ten invented works and labels in `evals/fixtures/radar-relevance-synthetic.json`.
That checks ranking plumbing and metric code only: the data is synthetic, tiny and written alongside the
strategy, so the numbers are not evidence of research relevance quality. It is not part of `pnpm verify`.
No embedding, Jev or LLM Radar strategy exists yet.

The integrated REST/MCP workflow, PostgreSQL review transactions and separate live OpenAlex demo
are engineering checks, not labeled task evaluation. Pretrained composition tests use an explicit
synthetic model double; no real-model quality result is claimed. A simulated trusted-human test
fixture proves decision persistence/replay behavior, not actual human review or draft usefulness.
Expert-labeled triage/Radar evaluation and held-out comparisons remain pending.

## Future comparisons

| Task             | Baselines/candidates                                                  | Quality metrics                                                      |
| ---------------- | --------------------------------------------------------------------- | -------------------------------------------------------------------- |
| Paper relevance  | keyword, embedding, Jev/small decision model, LLM, cost-aware cascade | nDCG@k, precision@k, calibration, source support                     |
| Email triage     | rules/keyword, embedding, Jev, LLM, cascade                           | macro F1, urgent recall, project mapping, unsupported drafts         |
| Collaborator fit | static ranking, embedding, bounded agentic Scout, cascade             | identity precision, fit ranking, source/contact accuracy, escalation |

Record latency p50/p95, tokens/cost, retries, invalid output, unsupported facts, tool/agent errors,
degraded/abstained outcomes. All strategies use common cases/contracts; the cascade must earn its routing.

## Protocol

1. Prefer synthetic data; real cases need consent/de-identification.
2. Version hashes/provenance/labels and annotation disagreement rules.
3. Separate development/held-out by project/person/thread to avoid leakage.
4. Tune prompts/routing/thresholds only on development; freeze versions/budgets before held-out testing.
5. Report sample sizes/uncertainty/categories, failures and all-attempt denominators.
6. Save sanitized commit/runtime/lockfile/dataset/strategy manifests and reproducible commands.

Test Scout tool choice, termination, identity uncertainty, source support, budget and human handoff.
Use fixed/replayed tools in CI; no live AI calls. Task thresholds remain unset until development
labels exist. Adversarial cases include source instructions, same-name identities, rate limits,
timeouts, invalid JSON, provider outage, low confidence, duplicate jobs, and replayed approvals.
