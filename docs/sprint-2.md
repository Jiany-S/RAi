# Sprint 2 — Agentic Research Intelligence

## Completion — 2026-10-24

Implementation issues #22–#28 are closed, and researcher discovery, bounded Scout,
durable records, owned REST/MCP, frozen evaluation infrastructure and the integrated
rehearsal are merged at `963e7c1`. [Milestone 2](https://github.com/Jiany-S/RAi/milestone/2)
remains open only for documentation follow-up [#38](https://github.com/Jiany-S/RAi/issues/38).
The [closeout](sprint-2-closeout.md) maps each issue to its merged PRs and evidence;
the [presenter walkthrough](sprint-2-demo.md) demonstrates the shipped workflow.
[Exact-main CI](https://github.com/Jiany-S/RAi/actions/runs/40100164437) on `963e7c1`
passed 857 default and 58 PostgreSQL tests and the compiled REST/MCP rehearsal. The
development comparison is recorded in [RAi-Lab results](rai-lab-results.md).
Real-model comparisons and expert usefulness remain unmeasured. Current work is in the
[Sprint 3 plan](sprint-3.md).

## Historical initialization and contract

The remainder records the original allocation, proposed contract and initialization
checks. Statements below about missing Scout features, pending PRs, future deliverables
and earlier test totals describe that audit, not current implementation status.

Initialization audit: **2026-10-21**,
clean `main` **5b5d6a1** (fast-forward pull confirmed current). This is a planning pass;
Scout and the records/evaluations below are deliverables, not implemented features.
Sprint 3 integrates, hardens and feature-freezes; Sprint 4 onward prioritizes scientific
benchmarking and model optimization. Three students should finish one bounded core workflow.

## Audit and Sprint 1 closeout

- The modular TypeScript monolith, PostgreSQL/Drizzle, shared platform and local MCP remain.
  `src/composition.ts` installs Radar, authorized EML import, drafting and internal review.
  Owned Project Profiles have source claims, optimistic versions and transactional writes.
- PRs [#9](https://github.com/Jiany-S/RAi/pull/9), [#10](https://github.com/Jiany-S/RAi/pull/10),
  [#11](https://github.com/Jiany-S/RAi/pull/11), [#12](https://github.com/Jiany-S/RAi/pull/12),
  [#13](https://github.com/Jiany-S/RAi/pull/13), [#14](https://github.com/Jiany-S/RAi/pull/14),
  [#15](https://github.com/Jiany-S/RAi/pull/15), [#16](https://github.com/Jiany-S/RAi/pull/16),
  [#17](https://github.com/Jiany-S/RAi/pull/17), [#18](https://github.com/Jiany-S/RAi/pull/18),
  [#19](https://github.com/Jiany-S/RAi/pull/19) and [#20](https://github.com/Jiany-S/RAi/pull/20)
  are merged. Issues #1–#7 are closed. The [closeout](sprint-1-closeout.md) records 409
  engineering tests, offline and separate live retrieval, image validation and an explicitly
  assisted operator rejection. [Amir's review](amir-sprint-1-review.md) independently records
  409 tests and the compiled offline rehearsal. These are historical results, not new executions.
- Issue [#8](https://github.com/Jiany-S/RAi/issues/8) is administratively closed under the
  coordinator's current instruction accepting completed engineering/demo evidence. Its old
  requirement to wait for all independent sign-offs is superseded for this closeout. GitHub
  records Amir's `COMMENTED` review on #19, not an approval; Jad's independent closeout sign-off
  is not recorded. Closing #8 does not invent that review or establish scientific quality.
- At the initial `5b5d6a1` audit, Jad's [PR #21](https://github.com/Jiany-S/RAi/pull/21)
  was unmerged. The coordinator-authorized follow-up reviewed its credential boundaries and
  fixed Amir's native-dotenv parsing finding in personal commit `1c7543f`, preserving Jad's
  original history. It is now merged as `ea6c5d6` after exact-head CI passed all 439 tests.
  The planning branch incorporates that main. Review secrets live in `.env.review`; legacy
  setups need the documented operator migration, not a server fallback. #25/#28 must preserve
  this accepted behavior. No actual operator credential file was migrated by this follow-up.
- `PaperProvider` currently searches works, not author identities. `MetricsRecorder` emits
  sanitized Pino metadata; there is no durable run/recommendation/exposure/feedback store.
  `DecisionStrategy` is injectable; `DraftModel` is drafting-specific, not a Scout decision loop.
- Applied migrations are 0000 foundation, 0001 projects, 0002 authorized EML, 0003 draft/review.
  No Scout schema exists. The [failure matrix](failure-matrix.md) already identifies ambiguous
  identities, low confidence, provider faults and injection; Scout-specific evidence is pending.
- [Evaluation](evaluation-plan.md) has parity smoke and ten author-labeled synthetic Radar works,
  plus ranking metrics and a synthetic-only development manifest. Neither is a research-quality
  benchmark. `evals/types.ts` requires numeric usage today; real evaluations must allow unknown
  usage rather than copying synthetic zeros. No Scout, embedding/cascade or trained model exists.

## Work allocation and execution order

| Issue                                                                                              | Accountable contributor   | Priority | Completion dependencies                                                                  |
| -------------------------------------------------------------------------------------------------- | ------------------------- | -------- | ---------------------------------------------------------------------------------------- |
| [S2-01 / #22: persistent execution and learning records](https://github.com/Jiany-S/RAi/issues/22) | Jiany — @Jiany-S          | P0       | Contract review                                                                          |
| [S2-02 / #23: researcher discovery](https://github.com/Jiany-S/RAi/issues/23)                      | Amir — @AmzBG             | P0       | Contract review                                                                          |
| [S2-03 / #24: bounded Scout and deterministic baseline](https://github.com/Jiany-S/RAi/issues/24)  | Jad — @Jadjnm             | P0       | #23; #22 for final persisted execution                                                   |
| [S2-04 / #25: REST/MCP Scout integration](https://github.com/Jiany-S/RAi/issues/25)                | Jiany — @Jiany-S          | P1       | #22, #24                                                                                 |
| [S2-05 / #26: paper-relevance evaluation foundations](https://github.com/Jiany-S/RAi/issues/26)    | Amir — @AmzBG             | P1       | Dataset access/annotation/license verification; shared manifest conventions              |
| [S2-06 / #27: RAi-Lab end-to-end evaluation](https://github.com/Jiany-S/RAi/issues/27)             | Jad — @Jadjnm             | P1       | Design early; #24 for runner, #22 for durable exports; shared evaluation contract in #26 |
| [S2-07 / #28: integrated demo and regression evidence](https://github.com/Jiany-S/RAi/issues/28)   | Shared; Jiany coordinates | P1       | #22–#25 for demo; #26/#27 for final sprint acceptance                                    |

P0 means critical-path foundation; P1 is still required for sprint completion.
Critical path: **review contracts → #23 → #24 → #25 → #28**, with **#22 → #25** as a
parallel prerequisite. Dataset inspection (#26) and case/rubric design (#27) start early;
Amir completes #26 after #23, Jad completes #27 after #24. Use fixtures while live access is
pending. Dataset access must not block the fixture workflow, but a missing real annotated
benchmark remains an explicit unmet #26 acceptance item. No dates or effort claims are invented.
The shared evaluation-contract change in #26 is independent of dataset acquisition; land it
before #27's runner so a dataset access delay cannot block fixture Scout evaluation.

## Shared contract for implementation review

This is the technical lead's proposed minimal v1 contract. The initialization PR is the review
gate before parallel implementation. Jiany coordinates changes; Amir reviews researcher/evidence
fields and Jad reviews actions/budgets/rubrics. Record actual decisions on that PR; no teammate
agreement or approval is claimed in advance. Contributors turn this contract into strict Zod/TS
schemas in their assigned issues, rather than adding speculative runtime scaffolding here.

### DTOs and provenance

- Reuse `Project`, `SourceReference`, `paperSchema`, `untrustedTextSchema`, retrieval warnings
  and the existing optional measured per-call usage fields. Scout needs the aggregate usage
  extension below; the single-provider `usageSchema` is not a multi-provider run record. Keep external text untrusted. Bound
  collections/strings; strict inputs reject unknown keys. Do not add a second publication DTO.
- `Researcher`: canonical provider author ID, untrusted display name, optional ORCID, source
  references, identity status (`unverified`, `supported`, `ambiguous`, `conflicting`), candidate
  identity IDs/reasons when ambiguous, dated affiliations and evidence-linked expertise signals.
  An author ID/name alone does not verify the person. Unknown affiliations/contact/history stay
  unknown; affiliation claims carry observation date and source, not assumed current employment.
- `AuthorWorks`: existing `Paper[]` plus author/work ID relationships, exact publication-date
  metadata as already used by `PaperSearchResult`, explicit offline/live mode, retrieval
  complete/partial status, warnings and request/page/retry/usage counters. Preserve stable IDs
  and deduplicate IDs/DOIs; never merge different people merely because their names match.
- `Evidence`: a bounded reference ID resolving to a fetched `SourceReference`, author/work IDs,
  observation time, optional source date/locator and content hash. Distinguish retrieved claim,
  identity assessment and inferred fit. Contradictions and staleness remain visible. A model
  explanation is not a source; source claims are not independent verification.
- `Recommendation`: immutable run-local ID, researcher ID, rank/score, fit and complementary
  capability assessments, bounded untrusted explanation, supporting evidence IDs and uncertainty.
  Candidate rankings include considered/rejected candidates with safe reasons, separate from
  the final returned subset. No invented contact details, publications or correspondence.

### Workflow, tools and strategies

`ResearcherProvider` supports `searchAuthors(context, query/limit)`,
`getAuthor(context, authorId)` and `listAuthorWorks(context, authorId/since/limit)`.
Each receives cancellation, the remaining request-attempt allowance and validated limits;
providers reserve an attempt through the shared budget before every outbound HTTP request,
including pagination and retries, and report consumed attempts even on failure. SDK retries
must be disabled or exposed to that same gate. Same interfaces serve offline fixtures and
explicitly selected live retrieval. A provider method invocation is not necessarily one request.
No arbitrary URL fetcher, email sender, external editor or scheduler is a Scout tool.

Extend existing `WorkflowBindings` with `scout(context, project, input)` and strict output.
Input: `projectId`, `expectedProjectVersion`, discovery `mode: offline|live`,
`strategy: deterministic|pretrained`, recommendation limit and optional tighter budgets.
Actor comes from `RequestContext`, never request/model fields. A candidate's prior-contact
constraint is `contacted`, `excluded_by_user` or `unknown`, with authorized source references
for the first two. Explicit user exclusion wins; excluded candidates cannot be recommended.
Contacted candidates require a visible prior-contact warning/handoff before any optional draft.
Existing EML imports do not retain structured sender/recipient fields: neither an imported email
nor absence of a matching email establishes correspondence with an OpenAlex person. Only an
explicit user fact or verified project/person association can change `unknown`.

Reuse `DecisionStrategy` semantics with one injected Scout model adapter returning a strictly
validated discriminated next action: `search_authors`, `inspect_author`, `inspect_works`,
`finish`, `abstain` or `escalate`. Actions cite the need/evidence gap; model output cannot expand
the tool allowlist, actor, budget or policy. Keep concise observable decision reasons, not hidden
chain of thought. Reuse the existing pretrained transport where practical without coupling core
logic to a provider SDK or stretching the drafting-only `DraftModel` interface.

| Action           | Validated arguments and operation                                                                                                                                                   |
| ---------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `search_authors` | Keyword/method fact indexes from the owned profile and `limit: 1..10`; core builds the public query and calls `searchAuthors`. No model-authored query string.                      |
| `inspect_author` | `authorId` must occur in this run's prior discovery results; calls `getAuthor`. At most three distinct candidates can be investigated.                                              |
| `inspect_works`  | Previously discovered and inspected `authorId`, `limit: 1..5`, `since` as an ISO date between the run's configured lower bound and its frozen `asOf` date; calls `listAuthorWorks`. |
| `finish`         | References validated inspected candidates/evidence; cannot bypass identity/fit checks or return uninspected candidates.                                                             |
| `abstain`        | Closed reason: `NO_CANDIDATES`, `INSUFFICIENT_EVIDENCE` or `NO_SUPPORTED_FIT`.                                                                                                      |
| `escalate`       | Closed reason: `AMBIGUOUS_IDENTITY`, `CONFLICTING_EVIDENCE`, `STALE_EVIDENCE` or `CONTACT_CONSTRAINT`.                                                                              |

The works window defaults to the five years ending on frozen `asOf` (UTC run start, or fixture
date), bounded to at most ten years. No future date, arbitrary URL or author ID from model text
is accepted. Provider pagination stays within the same request allowance; default inspection
requests one page with at most five works. Missing dates stay unknown and cannot prove recency.

Public-query privacy is enforced in code, as in `buildRadarQuery`: normalize terms from only
the selected project keywords/methods, bound the query to 200 characters, and reject empty or
out-of-scope selections. Do not expose a free-text query field to the model. Project title,
aims, context, emails, prior-contact evidence and model-generated strings cannot enter a public
query. #23/#24 add a privacy regression with distinct private-field sentinels and assert exact
transport query bytes, including an injected model attempt to submit an arbitrary query.

The deterministic strategy uses fixed investigation/ranking and stable ties; it shares task
inputs and evidence with Scout. A fixed single-pass model comparator uses the same candidate
evidence and a documented budget. Store strategy ID/version, model/provider revision, prompt
template version/hash, tool/fixture versions and sanitized configuration. Offline model replays
are labeled replays; they do not demonstrate a real pretrained model's quality.

Output: `runId`, project/version, mode, strategy/version, terminal state
(`completed`, `partial`, `abstained`, `escalated`), closed stopping reason, ranked recommendations,
retrieval/evidence warnings and aggregate usage below. Persist these four terminal states plus
`failed`, `cancelled`, `timed_out`, `budget_exhausted` and `stale_project`, following an initial
`running` state. No transition can overwrite a terminal run. Budget exhaustion is a terminal
failure with a typed `BUDGET_EXHAUSTED` error, not successful partial completion. Keep any
investigated candidates for audit but do not return them as a fresh successful result.
Ordinary partial output is allowed only when independently supported recommendations remain
after incomplete retrieval; uncertainty and source warnings must remain visible.

Existing typed errors cover invalid input/output, auth/ownership, stale project, cancellation,
timeout and provider failure; #22/#25 add reviewed budget/storage codes where needed. Check the
project version atomically when committing final records and again before response dispatch.
A change before commit produces `stale_project` with no successful recommendations. A later
profile edit does not rewrite history: an owned historical run retains its generating version,
but reads expose `stale: true`, no fresh recommendations/exposure/feedback can be attributed to
the new version, and the user must rerun Scout for a current recommendation. In-flight response
checks still reject `STALE_PROJECT`; they cannot retract an already committed historical run.

### Deadlines, attempts and usage

The current global default 10 s / maximum 30 s is unsuitable for a full live Scout loop.
In #25, add a per-workflow timeout override to `createPlatform` and a validated
`SCOUT_TIMEOUT_MS` (default 60,000, maximum 120,000). Existing operations keep their existing
timeouts. Use synchronous REST/local MCP in Sprint 2; no background start/poll service is needed.
Configure Scout transport/client deadlines to at least the effective run deadline plus 5 s,
and propagate cancellation to every provider and persistence wait. Do not start Scout under
the old global deadline. The 60 s default is a best-effort bound, not an expectation that all
live pretrained runs complete: slow providers may exhaust it, and 120 s may be selected within
the server cap. Report those timeouts as failures in comparisons rather than successful tasks.

| Budget            | Initial server ceiling and accounting                                                                                                                  |
| ----------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------ |
| Discovery         | 10 returned authors; inspect at most 3 distinct candidates; at most 5 works per candidate; default/max 3 final recommendations, possibly fewer or none |
| HTTP              | 10 outbound request attempts across all researcher tools, pages and retries                                                                            |
| Model             | 8 invocation attempts including retries; each successful decision selects one action                                                                   |
| Combined attempts | 18 total: one outbound HTTP request or one model invocation is one attempt, counted once in its category and the combined total                        |
| Tokens            | 8,000 input plus output tokens summed across all model invocations, including repeated context and retries                                             |
| Spend             | USD 0.10 per run across model and metered provider requests; reserve a conservative next-call upper bound before dispatch                              |

One search plus author/works inspection of three candidates requires seven one-page HTTP
requests. Seven action decisions plus a final `finish` fit eight model invocations. The three
remaining HTTP attempts permit limited pagination/retries; model retries consume the model
ceiling and may prevent full inspection. Ten discoveries are a shortlist, not ten fully
investigated people. Ceilings are maxima, not a promise to consume every allowance or return
three candidates. The deterministic comparator uses the same discovery/inspection limits.
Offline tools/replays consume equivalent logical budget units while recording zero real
network requests; neither replay latency nor synthetic usage is reported as live inference.

Enforce the smallest requested/server/remaining bound before each attempt. Bound each HTTP
request to at most 5 s and each model invocation to at most 15 s, always clipped to remaining
run time; provider-wide retries cannot restart these clocks. A slow worst-case sequence may
hit the run deadline before other ceilings. Clip prompt context and reserve input plus maximum
output tokens for each invocation. Failed attempts with unknown billed usage retain their
conservative token/cost reservation; unknown must not free the budget for another paid call.
If reliable token/cost bounds cannot be established, refuse that live invocation. Stop on
repeated no-new-evidence, adequate support, ambiguity, invalid output, cancellation or budget
exhaustion. These are engineering limits; changes require a versioned contract/benchmark update.

#22 owns a strict `ScoutUsageV1` extension in the shared workflow contracts, reviewed with #23/
#24/#25. Preserve existing single-provider workflow outputs. Add `offline_replay` to the provider
vocabulary so model replays cannot be mislabeled `pretrained`. Each attempt record has kind,
provider/model ID where applicable, outcome, duration, retry ordinal, observed optional token/
cost fields and provenance (`measured`, `estimated`, `unknown`, `synthetic`). A run exposes an
array of provider/model aggregates plus totals for HTTP/model attempts and retries, known input/
output tokens, known spend, unknown-observation counts and conservative reserved budget. Total
retries are nonnegative and bounded by the run ceilings, not the existing per-call cap of five.
Mixed-provider usage must never be reduced to a fictional single provider. Aggregate cost/tokens
remain unknown when any required component is unknown; known subtotals are labeled as such.
Keep provider-reported cost distinct from estimates and avoid double-counting the same charge.

In #22/#24, load an operator-supplied JSON pricing manifest through `SCOUT_PRICING_FILE`, outside
Git when deployment-specific. Its strict shape is `schemaVersion: 1`, `version`, `recordedAt`,
`currency: USD`, and `rates[]`. Every rate identifies `provider`, `sourceUrl`, `effectiveAt` and
`verifiedAt`; a pretrained rate also requires exact `modelId`, `inputUsdPerMillionTokens` and
`outputUsdPerMillionTokens`, while a metered HTTP provider requires `requestUsdUpperBound`.
Rates must be finite/nonnegative, unique by provider/model, applicable to the selected service
and explicitly verified by the operator; absent, ambiguous or inapplicable rates disable paid
live calls. Preserve manifest version/hash with every estimate and run. Bedrock's token counts
are measured usage, not measured USD; derive the estimate from the pinned rates, and reserve
worst-case tokens before each invocation. Actual source prices are not invented in this plan.

Internal outreach drafts are optional and may be omitted to protect scope. Existing
`reply_drafts` requires a real authorized project/email association; do not create fake emails
to reuse it. A new Scout draft, if added later in #24, needs a separately reviewed binding to
the candidate/evidence/version and internal human-review lifecycle. It cannot authorize sending.

### Persistent records and learning semantics

Use a small owned PostgreSQL schema with versioned bounded JSONB payloads where useful, not an
event platform. All private records carry server-derived owner/project IDs; foreign keys and
repository predicates bind run/step/recommendation/exposure/feedback to the same owner/project.

| Record           | Minimum v1 payload                                                                                                                                                                                                                                          |
| ---------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Run              | ID/correlation, owner/project/version, schema version, modes, strategy/model/prompt/tool versions, start/end, status/stopping reason, requested/effective budgets, latency, retries/errors, optional tokens/cost with measured/estimated/unknown provenance |
| Step             | Run/step/parent IDs, sequence, action/tool/model version, safe argument/evidence references or hashes, concise decision reason, timestamps/duration, attempts, outcome/error, usage and genuinely known selection propensity/policy or null                 |
| Recommendation   | Run-local ID, researcher/evidence IDs, candidate rank/score, fit/complementarity and uncertainty, generated final-subset membership and immutable content hash                                                                                              |
| Response event   | Run, transport, exact returned recommendation IDs/order/hash and response-attempt status/time; transport delivery does not establish human display                                                                                                          |
| Exposure         | Explicit acknowledgement of exact displayed recommendation IDs/order/hash, channel, actor, time and provenance (`human_acknowledged` or `synthetic_fixture`); never inferred from MCP/API success                                                           |
| Feedback         | Idempotent event ID, run/recommendation/exposure references, actor/time/provenance, rating/correction/rejection or pairwise preference, rubric/version; missing feedback remains missing                                                                    |
| Verified outcome | Task definition/version, result, evidence references, verifier/type/time and verification status; never derived automatically from click, acceptance, model opinion or missing feedback                                                                     |

Instrument through `OperationRecord`/`MetricsRecorder`/`runOperation`; Pino remains sanitized and
best effort. Add the small async owned-record repository required for durable lifecycle writes,
not a replacement logging framework. Existing synchronous `record(): void` cannot promise awaited
durability: #22 must distinguish those guarantees, flush/close bounded buffers if used, and expose
storage failures. Scout may report durable success only after its required records commit.
Use idempotent event IDs, atomic owner/version predicates and a documented reconciliation policy
for cancellation after a commit. Retries cannot multiply recommendations or feedback.

Store public evidence IDs and template/config hashes; exclude raw prompts, chain of thought,
secrets, private project/email bodies and unsanitized provider exceptions. Bound/validate optional
correction text. Ratings are observations, not truth; verified outcomes remain a separate source.
Confidence and token likelihood are not action propensities. Unknown usage is absent/null, never
a fabricated zero. Estimated spend identifies the rate source/version. Hashes are references,
not anonymization. #22 defines owner-scoped export, retention/deletion and access tests; synthetic
development is the default until the [data-governance](data-governance.md) requirements are met.

### Migration ownership

Jiany owns **0004** for the #22 execution/recommendation/feedback tables and coordinates all SQL,
Drizzle snapshots and journal entries. #23 and #24 need no separate migration for public researcher
data or offline fixtures. If #25 needs additional persistence, reserve **0005** with Jiany only
after 0004 is reviewed/merged; no parallel generators on the same base. Do not edit applied
0000–0003 or create empty placeholder migrations in this initialization. Composite owned keys,
reconnect persistence and migration replay require real PostgreSQL integration evidence.

## Evaluation and dataset gate

Initialization inspected public metadata/sample views only on 2026-10-21:

- [ScholarCatalyst's released viewer](https://huggingface.co/datasets/ScholarCatalyst/ScholarCatalyst)
  shows query IDs, positive documents with author rationales, hard negatives and a split named
  `test`; its card labels the release CC-BY-NC-4.0. The [authors' task description](https://ohmyksh.github.io/project/ScholarCatalyst/)
  concerns papers inspiring research, which differs from generic topical relevance. #26 must
  inspect pinned files, joins, license scope and annotation provenance before selecting it.
  Do not expose author rationales/test judgments as model input or silently repartition final test.
- The [iSearch research group's inventory](https://github.com/irgroup/datasets/blob/master/iSearch/README.md)
  describes physics work tasks and graded assessments, but says the original license agreement
  is unavailable and redistribution uncertain. The [iSearch++ record](https://zenodo.org/records/20143498)
  returned HTTP 429 during inspection; its files, annotations and rights were not verified here.
  Do not equate releases or assume a license from an open hosting page. #26 must verify access,
  sample fields, judgments and permitted use; choose one defensible accessible benchmark.

No dataset was integrated, downloaded as a corpus or evaluated in this pass. No nonexistent
fields or quality scores are asserted. Acquisition/license blockers are recorded with evidence;
an alternative needs a documented task/annotation/license decision, not invented synthetic labels.

Paper relevance: reuse `precisionAtK`/`ndcgAtK`, add Recall@k where supported, explicit relevance
gains and unjudged-document policy, same-corpus keyword and BM25 comparisons, and sample counts/
uncertainty. Strong baseline comparison must remain small enough for the sprint. Keep official
final test separate; group project/query/person variants and duplicates, respect temporal cutoffs,
and freeze versions/budgets before testing. Manifests contain source/revision/license, annotation
origin, sample counts, LF-normalized hashes, split membership, commands and known limitations.

RAi-Lab: target 12 synthetic scenarios, 8 development and 4 separately frozen final holdout,
with one split per related project/person family. Cover wrong/ambiguous identities, complementary
versus similar expertise, stale/contradictory/missing evidence, prior-contact restrictions,
irrelevant highly cited people, safe abstention/stopping and recovery. Define anchored rubrics
before candidate results. Evaluate complete-task success and safe refusal, identity precision,
scientific fit/complementarity, source support/factual error, tool calls, latency, token/cost
provenance and recovery. Factual validity and research usefulness are separate scores; intermediate
tool success is not task success. Include deterministic, fixed single-pass model and adaptive
comparators with comparable evidence/budgets. Real-model evidence is separate from replayed CI.
Report all attempts, failures, negative results and small-sample limits. Synthetic author-written
labels do not establish research-quality usefulness. No held-out label/rationale in prompts,
tuning, strategy fixtures or ordinary CI; changes after inspection invalidate that final test.

For this twelve-case pilot, lead with per-case outcomes and counts by split/category (for example,
supported tasks out of four holdout cases), plus factual-error and fit-rubric counts. Do not
promote tiny-sample percentages to evidence of quality or pool development and final-test scores.
If identity precision or ranking metrics are included, show their numerator/denominator and
all failed/abstained attempts beside them. Freeze exactly **three independent runs per case**
for each non-deterministic pretrained strategy before inspecting results, and one run per case
for the deterministic baseline/replay checks. Record every run, model sampling configuration,
seed if supported and fixed execution order; report per-case variability rather than choosing
the best run. Missing paid-model access leaves those comparisons unmeasured, not replaced by
replays. Extra runs or protocol changes after final-test inspection require a new evaluation
version and a new untouched final split.

CI model replays use versioned JSON Lines for **development cases only**. Each line contains
`schemaVersion`, `caseId`, `step` (zero-based), `observationSha256`, strategy/model/prompt
versions, the strict next-action `decision` and explicitly synthetic usage. Key by the unique
tuple `(caseId, step, observationSha256)`; reject duplicate keys, unknown fields, missing steps,
unused trailing decisions and version mismatches. Hash the complete model-visible observation
with recursively sorted JSON keys, UTF-8 encoding and LF-normalized fixture strings; never
include expected answers/rubric labels in that observation. A changed observation or missing
key fails loudly with `OUTPUT_INVALID`; no closest-match replay or live-model fallback.
Replay records use provider `offline_replay`, cannot claim live quality, and consume the same
logical model/tool budgets while exposing real network requests as zero. Final-test decisions/
labels are not committed as ordinary CI replays or provided to strategy development.

### Shared evaluation-interface ownership

Before either dataset or Scout runner changes shared code, Amir (#26) proposes the small common
change to `evals/types.ts` and `evals/runners/evaluate.ts`, Jad (#27) reviews it for Scout and
Jiany checks compatibility. Land that focused contract change first; Amir owns those shared
edits, Jad consumes them rather than editing a conflicting copy. Remove the real-strategy
assumption of numeric zero usage: carry optional observed usage/provenance and unknown counts,
typed failure codes, terminal state and attempt accounting. Synthetic parity may retain
explicitly synthetic zero usage and its existing 4/4 behavior. Preserve sanitized typed
`ApplicationError` codes; map genuinely unknown exceptions to a safe generic code without
leaking messages. Both runners share the agreed contract and all-attempt denominator; dataset
annotations never become model inputs. This is planned work in #26/#27, not implemented here.

## Sprint definition of done

- Reproducible fixture Scout completes Project Profile → discovery → adaptive investigation →
  ranked, evidence-backed recommendations → persisted runs/steps/candidates → explicit presentation
  acknowledgement → feedback reread after reconnect; optional outreach remains internal only.
- Separate optional live discovery returns real verifiable authors/works. A configurable pretrained
  Scout strategy and deterministic comparator exist; adaptive tool/stop decisions are demonstrated.
  Missing model access is recorded as unmeasured, not represented as a successful live model run.
- REST and local MCP share core authorization/validation/limits/cancellation and equivalent outcomes.
  Foreign/stale state, model outage, malformed evidence/output, injection, identity ambiguity,
  retries and budget exhaustion have executable safe failure/abstention evidence.
- Versioned execution metrics and explicit human feedback persist with ownership and minimization;
  returned, displayed, rated and verified outcomes remain distinguishable for later preference/LTR work.
- #26 supplies a defensible real annotated paper benchmark with ranking baselines/splits; #27
  supplies frozen small Scout task cases/rubrics/comparators. Report component correctness separately
  from final success and factual accuracy separately from usefulness. No synthetic quality inflation.
- Full existing verification, new Scout checks/evaluation and disposable compiled REST/MCP rehearsal
  pass. All Sprint 1 project/Radar/EML/draft/review/no-send behavior is preserved. Update failure
  matrix, contracts, architecture and reproducible commands as implementations land.
- Contributors use their own accounts/feature branches and reviewed PRs. No fabricated review,
  impersonation, history rewrite or automatic teammate merge. Apply current university AI-assisted
  development rules; no course-specific policy/form is supplied in this repository.

Automatic sending, Microsoft/Gmail OAuth, a new dashboard, graph DB, microservices, an unnecessary
multi-agent framework, remote ChatGPT/MCP deployment and production multi-tenant hosting are out.
Training, LoRA/SFT, DPO, RL and Jev cascade optimization are later work. Scheduled Radar and
additional connectors belong to Sprint 3 unless this scope finishes early. Large benchmark
campaigns cannot displace core implementation.

## Initialization validation

Executed on Windows with Node **24.21.0**, pinned pnpm **10.32.1**, Docker Linux Engine **28.4.0**
and disposable PostgreSQL **17-alpine**, against `5b5d6a1` plus this documentation-only change.
The portable Node/pnpm entry points under ignored `.tools` supplied the repository's required
versions; the shell defaults were Node 22/pnpm 11. No feature code, lockfile or migration changed.

| Command                          | Actual result                                                                                                                                                                                            |
| -------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `git pull --ff-only origin main` | Already current at `5b5d6a1`                                                                                                                                                                             |
| `pnpm format`                    | Passed; normalized existing CRLF files to LF, with no unrelated Git content diff                                                                                                                         |
| `pnpm verify` (final run)        | Passed: typecheck, lint, strict formatting, 364 default tests, 45 PostgreSQL integration tests, 4/4 synthetic smoke cases and build                                                                      |
| `pnpm eval:radar`                | Passed the existing synthetic ranking/metric plumbing check; no relevance-quality claim                                                                                                                  |
| `pnpm demo:rehearsal`            | Passed the compiled REST TCP/MCP stdio offline chain, fixture Radar, authorized EML/deduplication, persisted synthetic internal rejection and replay/auth/ownership/attestation/injection/no-send checks |
| `git diff --check`               | Passed                                                                                                                                                                                                   |

Initial failures are retained as evidence: the first `pnpm verify` stopped at 33 existing
CRLF-sensitive formatting files (the read-only end-of-line-auto check passed). Docker initially
failed at its stale `dockerInference` runtime socket; the first integration attempt could not
find a runtime and skipped 45 cases. Its stopped runtime directory was preserved as
`run.rai-stale-20261021-sprint2` under the local Docker directory, then Desktop restarted;
images, volumes, settings, project `.env` and database contents were not reset. A startup-load
attempt then had 41 passing cases and four timeout/connection failures. After startup settled
and formatting completed, the unmodified full verification passed all 409 tests. No test
deadline or application behavior was relaxed. Raw sanitized development logs remain ignored
under `.tools/sprint-2-*`.

The rehearsal used synthetic project/email data and an explicitly simulated trusted-human review
fixture, not a new actual operator decision. It returned 401 for missing auth, 404 for a foreign
owner/absent send route, 400 for missing EML attestation, `PROVIDER_UNAVAILABLE` without model
fallback, and `APPROVAL_REPLAYED` for the consumed internal decision. No email was sent or paid
model invoked; the draft remained pending when source text attempted injection.

The existing [main CI](https://github.com/Jiany-S/RAi/actions/runs/39418330043) was also confirmed
green. PR CI supplies a fresh-checkout check of the initialization commit. Live retrieval,
paid pretrained inference and a new app-image build were not rerun for this documentation pass;
the separate historical Sprint 1 evidence remains explicitly historical. No course-specific
submission policy was supplied. Development/planning was AI-assisted. The feature issues above
define future acceptance; this initialization does not claim Scout or research-quality results.

Review revision — 2026-10-21: addressed Jad's requested contract changes with a separate Scout
deadline, compatible candidate/request/model ceilings, explicit action/contact/status semantics,
multi-provider usage and pricing, code-built public queries, fixed pilot repetitions/counts and
strict development-only replays. #22–#28 now link those implementation requirements. Shared
evaluation edits have one owner and review order. These changes specify future implementation;
they do not introduce Scout runtime code or assert an unrecorded reviewer approval.

Credential review follow-up — 2026-10-21: [PR #21's exact-head CI](https://github.com/Jiany-S/RAi/actions/runs/39619447335)
passed locked installation, static/format checks, **439 tests** (254 unit, 8 e2e, 40 security,
91 failures, 46 PostgreSQL), smoke, build and offline rehearsal. This includes twelve new CLI
regressions for native dotenv credential detection/migration; local-auth coverage is 19 cases.
Local typecheck/lint/strict formatting passed. The initial targeted Windows run had 17/19
passes and two child-start timeouts; the standard full default run had 391/393 passes and two
existing server-startup child timeouts. A subsequent `pnpm test --maxWorkers 1` passed all 393
default cases with unchanged deadlines, and `pnpm test:integration` passed all 46 PostgreSQL
cases. Smoke, synthetic Radar, build and the compiled offline rehearsal also passed locally.
This is not represented as a clean full local `pnpm verify` pass. CI used its normal concurrency.
Sanitized local evidence is ignored under `.tools/pr21-*`; actual credentials, database contents
and paid providers were not used for the fix. The final planning head is checked by fresh CI
after incorporating `ea6c5d6`; no Scout implementation is included.
