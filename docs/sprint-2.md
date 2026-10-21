# Sprint 2 — Agentic Research Intelligence

[Milestone](https://github.com/Jiany-S/RAi/milestone/2). Initialization audit: **2026-10-21**,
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
- Jad's [PR #21](https://github.com/Jiany-S/RAi/pull/21), head `4f124b5`, is **open/unmerged**:
  review-secret isolation and related documentation/rehearsal hardening. It is an outstanding
  security handoff, not part of audited main and not merged by this initialization. Jiany should
  review it before changing review/auth composition; #25/#28 must recheck the accepted behavior.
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

| Issue                                                                                              | Accountable contributor   | Priority | Completion dependencies                                                     |
| -------------------------------------------------------------------------------------------------- | ------------------------- | -------- | --------------------------------------------------------------------------- |
| [S2-01 / #22: persistent execution and learning records](https://github.com/Jiany-S/RAi/issues/22) | Jiany — @Jiany-S          | P0       | Contract review                                                             |
| [S2-02 / #23: researcher discovery](https://github.com/Jiany-S/RAi/issues/23)                      | Amir — @AmzBG             | P0       | Contract review                                                             |
| [S2-03 / #24: bounded Scout and deterministic baseline](https://github.com/Jiany-S/RAi/issues/24)  | Jad — @Jadjnm             | P0       | #23; #22 for final persisted execution                                      |
| [S2-04 / #25: REST/MCP Scout integration](https://github.com/Jiany-S/RAi/issues/25)                | Jiany — @Jiany-S          | P1       | #22, #24                                                                    |
| [S2-05 / #26: paper-relevance evaluation foundations](https://github.com/Jiany-S/RAi/issues/26)    | Amir — @AmzBG             | P1       | Dataset access/annotation/license verification; shared manifest conventions |
| [S2-06 / #27: RAi-Lab end-to-end evaluation](https://github.com/Jiany-S/RAi/issues/27)             | Jad — @Jadjnm             | P1       | Design early; #24 for runner, #22 for durable exports                       |
| [S2-07 / #28: integrated demo and regression evidence](https://github.com/Jiany-S/RAi/issues/28)   | Shared; Jiany coordinates | P1       | #22–#25 for demo; #26/#27 for final sprint acceptance                       |

P0 means critical-path foundation; P1 is still required for sprint completion.
Critical path: **review contracts → #23 → #24 → #25 → #28**, with **#22 → #25** as a
parallel prerequisite. Dataset inspection (#26) and case/rubric design (#27) start early;
Amir completes #26 after #23, Jad completes #27 after #24. Use fixtures while live access is
pending. Dataset access must not block the fixture workflow, but a missing real annotated
benchmark remains an explicit unmet #26 acceptance item. No dates or effort claims are invented.

## Shared contract for implementation review

This is the technical lead's proposed minimal v1 contract. The initialization PR is the review
gate before parallel implementation. Jiany coordinates changes; Amir reviews researcher/evidence
fields and Jad reviews actions/budgets/rubrics. Record actual decisions on that PR; no teammate
agreement or approval is claimed in advance. Contributors turn this contract into strict Zod/TS
schemas in their assigned issues, rather than adding speculative runtime scaffolding here.

### DTOs and provenance

- Reuse `Project`, `SourceReference`, `paperSchema`, `untrustedTextSchema`, retrieval warnings
  and optional measured usage in the existing contracts. Keep external text untrusted. Bound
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
Each receives cancellation and validated limits; providers own bounded retries within the
shared deadline. Same interfaces serve offline fixtures and explicitly selected live retrieval.
No arbitrary URL fetcher, email sender, external editor or scheduler is a Scout tool.

Extend existing `WorkflowBindings` with `scout(context, project, input)` and strict output.
Input: `projectId`, `expectedProjectVersion`, discovery `mode: offline|live`,
`strategy: deterministic|pretrained`, recommendation limit and optional tighter budgets.
Actor comes from `RequestContext`, never request/model fields. Prior-contact constraints come
only from authorized project-associated evidence or explicit user facts, not guessed history.

Reuse `DecisionStrategy` semantics with one injected Scout model adapter returning a strictly
validated discriminated next action: `search_authors`, `inspect_author`, `inspect_works`,
`finish`, `abstain` or `escalate`. Actions cite the need/evidence gap; model output cannot expand
the tool allowlist, actor, budget or policy. Keep concise observable decision reasons, not hidden
chain of thought. Reuse the existing pretrained transport where practical without coupling core
logic to a provider SDK or stretching the drafting-only `DraftModel` interface.

The deterministic strategy uses fixed investigation/ranking and stable ties; it shares task
inputs and evidence with Scout. A fixed single-pass model comparator uses the same candidate
evidence and a documented budget. Store strategy ID/version, model/provider revision, prompt
template version/hash, tool/fixture versions and sanitized configuration. Offline model replays
are labeled replays; they do not demonstrate a real pretrained model's quality.

Output: `runId`, project/version, mode, strategy/version, terminal state
(`completed`, `partial`, `abstained`, `escalated`), stopping reason, ranked recommendations,
retrieval/evidence warnings and measured/unknown usage. Existing typed errors cover invalid
input/output, auth/ownership, stale project, cancellation, timeout and provider failure; add only
necessary reviewed codes for budget exhaustion or durable storage failure. Failed/cancelled runs
persist terminal status separately and must never become successful recommendations.

Initial server ceilings: 6 model decisions, 8 total external tool attempts including retries,
20 discovered authors, 5 works inspected per author, 5 final recommendations, 8,000 total model
tokens and USD 0.10 estimated model/provider spend per run. Enforce the smaller of the requested,
server and remaining platform deadline (currently default 10 s, configured maximum 30 s).
Bound per-call time within remaining time. Check reserved worst-case next-call usage before
dispatch and actual usage after; if cost cannot be bounded from a configured versioned rate,
refuse budgeted live inference. These are initial engineering limits, not calibrated quality
thresholds. Any change belongs in the implementing PR and benchmark manifest. Stop on repeated
no-new-evidence, adequate support, ambiguity, invalid output, cancellation or exhausted budget.
Abstention/partial output must not present unsupported identity/fit as verified.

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
