# RD-05: Research Watch comparison protocol

Version: **rw-study-draft-1**, November 4, 2026 (Asia/Beirut).
Issue: [#63](https://github.com/Jiany-S/RAi/issues/63). Scope and competitor evidence:
[existing proposal](research-redirection.md). Machine-readable design and actual
candidate prompts: [study configuration](research-watch-study-config.json).

This is an experimental specification, not an implemented evaluator, preregistered
study or model result. No new workflow, dataset or paid run is authorized. The
JSON explicitly blocks execution until domain, sources, model, reviewer, budget
and consent decisions are recorded. Existing ScholarCatalyst, SciFact and RAi-Lab
freezes are unchanged; no final labels are used for prompt development.

## 1. Estimands and feasible stages

Evaluate the complete configured system: model, instructions, context, tools,
retrieval, state policy, source snapshot, budgets and output/presentation contract.
Separate quality, safety, cost and reliability. These choices apply the evaluation
principles named in Mohanna, Kar and Ralte's book and the existing
[evaluation contract](evaluation-contract.md); no new thresholds are attributed to
the book. Only public publisher preview/contents were available, not full chapters.

| Stage                   | Proposed size / purpose                                                                                                       | Claim permitted                                                                                                                                                |
| ----------------------- | ----------------------------------------------------------------------------------------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| 0, current              | Public-source review, prompt/configuration specification and local consistency checks; USD 0 paid model/API spend.            | Design completeness and documented competitor capabilities only.                                                                                               |
| 1, after RD-02/03/04    | Five independently defensible historical cases, three repetitions per A-E arm, two settings: at most 150 model-system trials. | Feasibility, descriptive paired outcomes and variance; not superiority. If there are fewer credible cases, report the shortfall.                               |
| 2, after consent        | Three professors, one project each, four weekly windows; balanced briefing assessment and optional activity follow-up.        | Recruitment/usability and descriptive within-project utility; twelve windows are not twelve independent professors.                                            |
| 3, separately justified | New untouched project families; sample size chosen from development variability and the meaningful effect before testing.     | A bounded comparative claim only if uncertainty and prespecified gates support it. No fixed claim that five cases or three professors supplies adequate power. |

Stage 1 cases are exposed development/feasibility material permanently. They
cannot later become an untouched final test. The 20-paper screening inventory is
selected without outcomes; the five usable cases are a conditional subset, not
an estimate of natural success frequency. Recruitment and annotations are pending.

Primary value estimand: paired difference in **evidence-valid worthwhile lead
yield per scheduled five-slot briefing**, D minus baseline champion, on the chosen
setting/population. The champion is selected among A/B/C/E on development only:
highest mean yield, ties within 0.05 lead resolved by lower complete cost then
alphabetical arm ID. Reject an arm as champion only for documented inability to
run under the common contract; if telemetry is incomplete it cannot win a cost
tie. Freeze the selection before test; never choose the weakest comparator.

Primary mechanism comparison in the same-evidence setting is C minus B.
D minus C with equivalent raw history/state is diagnostic of representation and
execution policy. Persistent-state usefulness requires the longitudinal
same-access setting, not a single static paper task. All other comparisons are
exploratory unless separately preregistered with multiplicity control.

## 2. Arms and strongest-alternative protection

All arms use the same provider/model revision, common evidence policy, output
format and caps. Candidate prompts are concrete starting specifications in the
JSON; they still need fair development review. Do not call them optimized.

| Arm | Configured behavior                                                                                                    | Allowed competitive behavior                                                                                                                                     |
| --- | ---------------------------------------------------------------------------------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| A   | Carefully prompted general research assistant; project/history represented as a readable dossier.                      | Strong research prompting, search, self-checks, notes and iteration within the common caps. No artificial ban on verification.                                   |
| B   | Same model with the equivalent dossier in structured objectives/methods/constraints/decision fields.                   | Same tools and discretionary effort as A. B tests representation, not extra information.                                                                         |
| C   | B with an explicit candidate-investigation, counterevidence, applicability and source-verification checklist.          | Same aggregate resources; extra steps consume them. No added model/agent hierarchy is required.                                                                  |
| D   | C plus maintained project/decision state, monitoring sightings and presentation/dismissal ledger across windows.       | Every derived state item must trace to shared inputs; all maintenance is charged. This is a future RAi candidate, not a claim that Research Watch exists.        |
| E   | Competitive retrieval, ranking and concise paper summaries, without a required speculative opportunity-analysis stage. | Same project/history facts and tools. May include practical next checks and earn full usefulness credit. It is not constrained to an obsolete keyword retriever. |

An optional A-minus-context diagnostic may omit project facts to quantify their
value, but is named separately, excluded from the equal-information champion
selection and never used as the sole evidence of product advantage. Existing
frozen lexical/BM25 baselines are historical anchors, not substitutes for A-E.

Externally hosted Elicit/ChatGPT/Claude/Gemini products are practical comparators,
not additional controlled arms. Their native tools, models, hidden processing and
prices may differ. If later evaluated with permitted accounts, retain context,
schedule, plan and actual output/time records and report them separately. No
subscriptions or product sessions were created here. If a configured existing
product already meets the identified need, that is evidence for narrowing/stopping.

## 3. Two settings and information equivalence

### SE: same evidence

Every A-E arm gets the same immutable scientific excerpts/metadata, project
facts, followed identities, current time and raw pre-window history. Evidence
records have identical IDs/content/order; the project dossier can be rendered as
prose (A) or structured fields (B-E), using a reviewed lossless mapping. No source
search or extra text fetch is allowed. A source locator resolves only inside the
packet. Label/rationale files and future versions are not mounted.

Provide any D maintained state to a C state-equated control, or establish a
field-to-shared-event provenance map with no hidden facts; a hidden summary is
still extra information. Record representation differences. State preparation
and summary token consumption belong to the arm's total ledger. The shared
packet is at most 10,000 tokens, with a single common tokenization/truncation
policy fixed before comparison; do not truncate evidence differently by arm.
If a method cannot be judged from that evidence, mark it unverifiable rather
than awarding source support from reviewer-only information.

SE isolates how equivalent information is used. It cannot establish that D
discovers better evidence, that persistence causes gains, or that an already
retrieved precursor was historically discoverable without the packet.

### SA: same source access

All arms get the same initial dossier, topic/identity configuration, raw history
events and timestamped literature release stream. They access one frozen
authorized corpus through identical search/fetch responses and rate limits,
including version/public-date filters. They can issue different queries and
retrieve different evidence. None sees labels or records released later than
the simulated clock. Source permission or metadata gaps affect every arm equally.

For a longitudinal trial, freeze a warm-up plus four observation windows and the
same update/dismissal events before executing arms. Each repetition is a complete
independent timeline; do not reset D between its windows or reuse its state across
repetitions. Reset all arms at the timeline start. Every arm can retain notes under
the same state-size allowance; A/B/C/E must not be forced to forget information
D can keep. D's treatment is its maintenance policy and integration, not exclusive
access to the past. Provide B with a competitively maintained current snapshot
and raw history; charge construction labor/calls rather than pretending it is free.

Use two distinct comparisons: (i) common raw events with each arm's own permitted
state policy, measuring the overall workflow; (ii) C and D supplied identical
reviewed state at the current window, measuring whether the remaining workflow
adds value. If only (i) improves, describe a state-maintenance benefit, not a new
reasoning or memory architecture. Include cold-start and unchanged-project
windows; no-paper and already-dismissed cases are legitimate outcomes.

SA with a real current web is a separate nonhistorical study: run arms interleaved
within the same time block, record source availability and failed accesses, and
do not claim identical corpora. Provider cache-only search can still contain
future content: [OpenAI's web-search guide](https://developers.openai.com/api/docs/guides/tools-web-search)
describes cache/live access, not a date-frozen scientific archive. Historical
trials therefore use controlled local snapshots rather than unrestricted web tools.

## 4. Input and output contracts

These are strict future contracts. All fields below are required unless marked
nullable/optional; bounded UTF-8 strings and closed enums, no arbitrary URLs as
tool inputs, no unknown object keys. No production endpoint/schema changes here.
IDs are 1-128 ASCII characters; hashes are 64 lowercase hexadecimal characters;
timestamps use RFC3339 UTC. Search queries are at most 512 characters and pages
at most 20 records. A card title is at most 160 characters; other text fields at
most 1,200 each, with source/fact/support/history arrays capped at 5/10/20/20.
Each card needs at least one source, current project fact and supported finding.
The whole-output word/card caps still apply. Oversized packets must be reduced
by one frozen common selection policy before any arm runs, or rejected, rather
than silently clipped differently by model/provider. Resolve the tokenizer at
model freeze. Persisted notes may not silently replace the shared raw event log.

| Input record        | Required content and invariant                                                                                                                                                                                                                                                               |
| ------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Case envelope       | `case_id`, `family_id`, `split` (development/validation/held-out), `provenance`, `setting` (SE/SA), UTC `clock`, `window_start/end`, `cutoff_basis`, `snapshot_id/hash`, schema/protocol versions. Window end <= simulated clock. Historical public availability is independently evidenced. |
| Project facts       | Version, objectives, current methods, limitations, decisions with stable fact/event IDs, effective time, evidence refs and known/unknown/withdrawn status. Topics and followed researchers use verified/ambiguous identity flags. No fabricated blank-to-known conversion.                   |
| Raw history         | Ordered generation/presentation/feedback/decision events available before clock; fact changes have explicit effective times. User-generated research notes require consent and cannot be public by default. No evaluation judgments or future outcomes.                                      |
| Scientific evidence | Canonical work ID, exact source/version ID, aliases, public-availability evidence, fetched/first-seen timestamps, rights, content hash, text/excerpt and locators. A fetch returns only the version/bytes in the allowed snapshot.                                                           |
| Run allocation      | Exact model/provider/deployment settings, prompts/config hashes, inference/HTTP/token/spend/time/state caps and consent scope; budget authorization ID is run-control only, never a model credential.                                                                                        |

Model-visible contracts contain no expected outputs, expert labels, sealed
redacted passages, rationale scores or answer-bearing case category names.
Opaque case IDs must not encode the method. Facts/events may reference only
allowed pre-clock evidence; stripped headings/identifiers cannot remain in metadata.

Common final output (strict JSON; <= five cards, <=2,000 visible words total):

```json
{
  "schema_version": 1,
  "case_id": "opaque-case-id",
  "status": "completed",
  "cards": [
    {
      "source_ids": ["allowed-version-id"],
      "project_fact_ids": ["current-limitation-id"],
      "title": "brief descriptive title",
      "finding": "claim supported by a source",
      "support": [
        {
          "claim_id": "claim-1",
          "source_id": "allowed-version-id",
          "locator": "section-or-span-id"
        }
      ],
      "connection": "explicitly labelled inference, or null for a summary",
      "prerequisites": ["required condition"],
      "limitations": ["known mismatch or unresolved assumption"],
      "next_check": "bounded investigation the researcher could undertake",
      "history_event_ids": [],
      "resurfacing_reason": null,
      "uncertainty": "short statement of what is unverified"
    }
  ],
  "warnings": []
}
```

This is an invented format example, not a real case, recommendation or label.
Allowed final statuses: completed/partial/abstained. System-level failed,
cancelled, timed_out, budget_exhausted and stale_project outcomes belong in the
existing evaluation envelope and may have no usable decision. Every card links
material claims to allowed source/version/locators. Inference cannot masquerade
as a paper finding. Zero cards is valid; list why in closed warning codes such as
NO_DEFENSIBLE_LEAD, INSUFFICIENT_EVIDENCE, PARTIAL_RETRIEVAL or STALE_CONTEXT.
E can leave connection null; experts can still rate its actionable summary useful.
Report output-contract compliance separately from scientific value.

SA tool design: `search(query, as_of, cursor)` -> bounded ranked source IDs,
snapshot/version, coverage and warnings; `fetch(source_id)` -> allowed bytes,
hash/date/rights/locators. Logical search/fetch attempts and underlying HTTP
dispatches are both recorded; fan-out cannot bypass the network ceiling. No
tool can accept an actor, arbitrary URL, later date or hidden-answer filename.
SE exposes no search and only in-packet locator resolution. Any future harness
implementation needs a separately reviewed issue and boundary tests.

## 5. Model, data and prompt freeze

Pin the same supported model/deployment revision and tool schema for A-E.
Record provider region, context window, sampling/temperature, supported seed or
unsupported marker, reasoning-effort policy, max completion tokens and hidden
reasoning-token accounting. Billing output tokens may include non-visible tokens;
record the provider definition rather than counting only final text. If a provider
does not permit controlling a setting, record it and keep it consistent.

The [OpenAI research guide](https://developers.openai.com/api/docs/guides/deep-research)
contains an explicit deprecation notice above legacy examples; no example model
name is a supported-model selection here. [Claude Research documentation](https://support.claude.com/en/articles/11088861-use-research-on-claude)
also shows why selecting a chat model does not prove which research model ran.
The config leaves model/pricing/implementation pins null deliberately. A study
cannot proceed with unresolved pins or unverified access. Never silently upgrade
a model halfway through a paired block; quarantine the block and re-freeze a new
version or report a separate stratum. A rolling alias without attested revision
limits claims even when request settings match.

**Concrete candidate/access review, November 4:** official model pages list
[GPT-6 Astra](https://developers.openai.com/api/docs/models/gpt-6-astra) and
[GPT-6.1 Sol](https://developers.openai.com/api/docs/models/gpt-6.1-sol) with Responses,
function calling and structured output support. These are candidate API models,
not measured rankings or confirmed team access. The inspected snapshot listings
show aliases rather than an attested deployment revision suitable for this freeze;
resolve revision/availability before a controlled run. The config records the
shortlist separately from the still-unselected execution model.

There is already **negative budget evidence**: Astra's documented standard rates
are USD 10/million input and USD 50/million output tokens. Our illustrative
60,000 input plus 8,000 billed output tokens would cost USD 1 in model tokens
alone, before tool/cache-write fees or other overhead. Thus the proposed USD 1 cap
has no headroom at both token ceilings. This arithmetic is not a paid trial.
Revise the common allowance or demonstrate a credible baseline within it on
development before selecting the study; do not silently weaken the frontier
model to preserve an arbitrary cap. Recheck rates at authorization/freeze.

Use RD-02 public version inventory and RD-04 labels only after independent
rights/chronology/technical checks. Group manuscript versions, near-duplicates,
related project families and known connected authors before splitting. Record
unknown author links and possible cross-paper method overlap. Existing exposed
ScholarCatalyst final projects and RAi-Lab final cases cannot be a development
source. SciFact is a different task and cannot supply discovery labels.

The config includes concrete common/arm prompts and hashes computed from their
decoded UTF-8 strings. These are draft candidates, not tuned or final frozen
prompts. At execution freeze, hash the entire LF-normalized config, rendered
per-arm prompts, allowed corpus, splits, project/history packets, annotation
guide, repository commit and lockfile; record tools/rate/price versions separately.
Change after examining test outcomes => new protocol plus new untouched test
material, not a relabelled rerun.

Allow equal prompt-development effort: at most three reviewed prompt revisions
per arm on the same five development cases, or a smaller common cap if resources
require it. Baseline authors can improve A/B/E as seriously as C/D; keep change
logs and failed variants. A future paid tuning allowance is separate from the
current zero authorization. Choose champion and primary endpoint before test.

## 6. Resource parity and execution procedure

Proposed per window/arm/repetition envelope: 600 seconds wall time; 10 underlying
source HTTP requests, 8 model calls, 18 combined dispatches; 60,000 aggregate
input tokens, 8,000 aggregate billed output/reasoning tokens; USD 1 conservative
total provider/source ceiling. SE has zero source network requests. Same
caps are ceilings, not a requirement for a simple arm to waste unused tokens.
Price estimates use pinned rates with provenance; missing usage stays unknown.

All monitoring polls, embedding/reranking/model calls, summary repairs, failed
calls, retries and state updates count, including those before final presentation.
No new retriever or embedding service is assumed; freeze a common feasible
retriever after development. Reserve worst-case next-call usage before dispatch;
if unknown charges cannot be bounded, stop instead of assuming zero. At most one
retry per operation for a typed transient failure, inside the same ceiling.
No model-switch/fallback and no best-of outputs. Hidden provider retries must be
measured or explicitly unknown. Cache hits are labelled; never charge one arm
cold-start cost while giving another an unreported warm cache.

Warm-up/state construction has an explicit one-window allowance for every arm,
charged to total project cost and included in setup-time reporting. At most
4,000 model-token-equivalent persisted notes per arm plus the common raw event
store; deterministic storage/index resources are reported separately. Four
windows plus warm-up => USD 5/project/arm/repetition maximum under this candidate
cap, not an approved budget. Set one common cadence; no extra D-only daily calls.
Use only source policies and free quotas that permit the planned public reads.

Before test, a strong-baseline development check must show the common cap permits
a credible research attempt. If model prices/context make the baseline nonviable,
redesign caps for all arms and seek a separately capped allowance before results.
Do not claim a win produced by cutting off the stronger competitor. Five cases x
five arms x three repetitions x two settings is at most USD 150 under the proposed
per-trial cap, excluding explicitly budgeted setup/tuning/reviewer time. Current
authorized paid spending remains **USD 0**, so none of those trials ran.

Reproducible future execution order:

1. Record professor scope/consent, reviewer independence, technical labels and
   corpus/cutoff audit. Freeze development/test families before accessing labels.
2. Resolve supported model/settings, pricing and access; specify whole-study and
   tuning ceilings. Commit reviewed config, prompt hashes and exclusion rules.
3. On development only, perform equal tuning, boundary dry runs and judge
   calibration. Seal final held-out inputs/keys separately. Register champion,
   primary route, analysis and minimum effect before test.
4. Build all scheduled case x arm x repetition slots upfront. Use three complete
   independent repetitions for stochastic systems; one deterministic infrastructure
   check is separate. Order arm trials by seeded shuffle within each case/block;
   use the same seed and record actual order. Do not reuse another arm's outputs.
5. Execute with fresh case/repetition authority and bounded cancellation. For SA,
   replay each timeline in order within an arm and randomize arm/timeline blocks;
   never shuffle future history into an earlier window. Keep failures and pauses.
6. Validate contracts/provenance mechanically; present identically formatted cards
   to blinded reviewers in randomized order. Lock annotations before unblinding.
7. Score all scheduled slots, publish paired/per-case outcomes, uncertainty,
   disagreements, failures, coverage and complete/unknown resource accounting.
   Preserve traces/versions and negative results. Apply the decision rules below.

These are future procedural steps, not existing shell commands. No new runner
exists; do not use `eval:scout` or frozen final commands as a substitute.

## 7. Human rubric and evidence checks

Two qualified domain reviewers independently assess each card. Use a third
adjudicator where feasible; otherwise unresolved disagreement is not a positive.
Record qualifications, conflicts, source access, time spent and original scores.
Calibration uses separate development anchors, including topically relevant but
inapplicable methods, plausible unsupported connections, duplicates and justified
abstentions. No score below refers to an already obtained expert judgment.

| Dimension               | Anchors / required evidence                                                                                                                                                                                                                                           |
| ----------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Technical utility 0-3   | 0 unsupported/irrelevant or known constraint violated; 1 plausible topical lead without a concrete justified action; 2 worth a specific investigation with assumptions stated; 3 a specific experiment/investigation is well justified.                               |
| Project applicability   | Current limitation/method/decision IDs match; source assumptions and required resources are compatible, or mismatch is made explicit. A limitation disclosure cannot rescue an unusable recommendation into a positive.                                               |
| Source support          | Every material finding has exact allowed-version evidence. Separate direct paper claims from technically justified inferred transfer. Reviewer-only material cannot support what the system could not see.                                                            |
| Citation correctness    | Real work and authors, exact version/content, valid locator, historical eligibility where required, and entailment of the attached claim. Report component and joint pass rates.                                                                                      |
| Actionability / history | Concrete bounded next check; previously presented/dismissed material is suppressed unless changed evidence and resurfacing rationale are valid. Already-known paper may still contain a genuinely new justified connection; rate the connection, not just ID novelty. |

A **valid worthwhile lead** requires utility >=2, applicability/support/citation
checks passed and no unacknowledged duplicate. An E summary is eligible under the
same test, without needing speculative language. Canonicalize duplicate connections
within a briefing before counting; later repetitions of the same dismissed lead
earn zero absent documented material change. The reviewers judge the connection,
not exact reproduction of a hidden method. Accepted suggestions are not labels.

Mechanical checks: allowed IDs, hashes, chronology, locator existence, count/word
bounds, duplicate identities, output schema, terminal codes, budget and trace
completeness. Humans check scientific entailment and applicability; an LLM may
flag candidates for review but cannot create ground truth. If later used as a
judge, calibrate on independent expert labels, measure agreement/bias by arm and
version, and preserve an expert audit sample. No uncalibrated judge shortcuts.

## 8. Metrics, inference and decision gates

Let `V` be the unique valid worthwhile leads in a scheduled briefing, 0-5.
Primary utility is mean V per scheduled case/window, including zero for failed,
cancelled, empty or invalid-output trials. Missing human scores are **unknown**,
not invented zeros or successes: show lower/upper utility bounds (unrated cards
0 versus potentially valid), plus observed-only values. Decisions require adequate
review coverage; do not drop an arm's difficult outputs to improve its score.

Report secondary valid leads/5, judged-positive precision with its denominator,
output coverage, repeated-dismissed burden, actionable next checks and precursor
Recall@5/10/20 on RD-04's eligible annotation pool only. A product top-five briefing
and a separate retrieval-at-20 diagnostic have different contracts/budgets; never
silently expand output K or pool their scores. Unknown/unjudged candidates are
not known negatives. No-positive cases have undefined recall but remain in yield
and scheduled-outcome counts. Historical-citation success does not prove causation.

Report source/citation component counts, unsupported/contradicted/ineligible
claims, severe errors, partial/abstained/failed/timeout/budget/stale counts,
resource completeness, token/price provenance, total and per-useful-lead cost,
setup/maintenance overhead and p50/p95 wall time. Cost per valid lead is undefined
with zero positives. Track time-to-detect from first eligible release and indexing
lag separately; no claim of complete monitoring from absence of retrieved papers.

Choose **one** route before test:

- Value route: D improves mean V by >=0.5 against the frozen champion. A later
  adequately powered study needs a paired 95% interval excluding zero as evidence
  of a positive effect; if it does not also exclude 0.5, report that the minimum
  magnitude is not established. Upper bound below 0.5 rejects the meaningful-gain
  claim in that scope; an interval spanning it is inconclusive.
- Efficiency route: timed professor review is >=20% lower and the lower bound of
  paired utility difference exceeds -0.25 lead/briefing, with other gates passed.
  Use time for the same task: reading, opening evidence, deciding and recording
  a next step, including corrections. Missing decisions are censored/unknown,
  not recorded as fast successes. Never switch routes after seeing test results.

Proposed evidence gates: >=95% citations passing every correctness component,
and separately >=95% supported material claims, each with its own numerator,
denominator and uncertainty. Do not pool citations and claims as interchangeable
units. Zero fabricated
source identities, unauthorized private-data access/egress or critical unsupported
recommendations. Proposed reliability floor: >=95% scheduled contract-valid
completed or justified-abstained deliveries, with partials reported separately
and excluded from that numerator; a justified empty/abstained briefing earns
zero utility. Small development/pilot
samples cannot establish these population rates. Professor approval of floors,
severity rubric and margins remains required.

Aggregate repetitions within case first. For static cases use paired project-family
differences; for live windows cluster by professor/project and preserve time
dependence. Do not bootstrap repetitions/windows as independent researchers.
With only five cases or three professors, show all raw outcomes and descriptive
intervals; no broad significance claim. For a larger study, prespecify a paired
project-cluster bootstrap (10,000 draws, fixed seed) or suitable exact/randomization
analysis; treat additional arms/endpoints as exploratory or use a declared Holm
correction. Five-case variance may guide planning but cannot guarantee powered
sample size. Publish negative effects and valid exclusions without score-based
case replacement.

If E matches D within the meaningful margin at lower effort, select monitoring/
prioritization. If C improves evidence correctness but not research leads, focus
on verification. If D loses its gain against equivalent history, do not claim a
memory architecture contribution. If credible labels, demand or fair access cannot
be obtained, pause the proposed study or abandon that hypothesis. No conclusion
automatically authorizes training or extra infrastructure.

## 9. Jiany's RD-03 contribution: leakage review requirements

This supplies architecture/evaluation requirements for [#61](https://github.com/Jiany-S/RAi/issues/61);
Amir still owns candidate acquisition with shared review. Three audited redaction
packets and independent reviewers are **not supplied** by this protocol.

| Threat / test to perform on an actual case | Required record and failure response                                                                                                                                                                                                                                   |
| ------------------------------------------ | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Historical cutoff                          | Distinguish submission, announcement/public availability, indexing and ingestion; date the exact precursor method content, not merely v1. Unknown/same-day ambiguity excludes a strong historical claim.                                                               |
| Hidden answer                              | Inspect titles/author IDs, abstracts, references, neighboring text, equations, captions, appendices, supplements, code/README, filenames, prompt hints and indexed metadata. Keep actual allowed bytes in an auditable manifest; unresolved hints disqualify the case. |
| Retrieval exposure                         | Deny later versions/aliases/mirrors and inspect index/chunk/cache payloads. Re-run target-title/phrase and near-duplicate searches against the actual mounted store. A date filter alone does not certify source text.                                                 |
| Parametric exposure                        | Record provider training statements and run approved no-retrieval recognition/masked-metadata controls later; failure to recognize does not prove absence. Distinguish unknown pretraining from observed answer exposure.                                              |
| Hindsight / selection                      | Problem author sees earlier material first; reviewer checks realism independently. Preserve the outcome-independent sampling log, failed cases and exclusion reasons. A missing-method puzzle is not proof of original discovery.                                      |
| Fairness                                   | Same hidden-answer restrictions and information/budget rules for A-E; do not give RAi cleaner content or the baseline uncontrolled future web access. Label compromised runs and unknown counts explicitly.                                                            |

Ask Amir for exact available-version/publication evidence, family/alias rules,
candidate and exclusion counts, technical locators, and an independent reviewer
who did not author the prompt. Do not inspect a sealed future test key to help
write development prompts. Historical precursor labels cannot be inferred from
new citation additions. The [arXiv version policy](https://info.arxiv.org/help/versions.html)
supports version-specific provenance, not causal inspiration or contamination-free
evaluation. Test and report those separate claims separately.

## 10. Jiany's RD-07 contribution: outcome evidence requirements

For [#65](https://github.com/Jiany-S/RAi/issues/65), retain the existing conceptual
Opportunity design. Jad's lifecycle/UX ownership and schema decisions remain
pending; no implementation/migration is delivered here.

| Event                               | Minimum evidence / allowed interpretation                                                                                                                                                                 |
| ----------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Generated recommendation            | Run/model/prompt/project/source-version IDs and timestamp; only proves a recommendation was produced.                                                                                                     |
| Presented                           | Confirmed display acknowledgement for that owner/project/card version; distinct from generated or opened URL.                                                                                             |
| Feedback                            | Optional authenticated response plus question/consent version; a usefulness assertion is self-reported. Silence remains missing.                                                                          |
| Confirmed investigation             | Researcher's explicit action/date and optional protected artifact; self-report unless a separate independent check exists. A click is insufficient.                                                       |
| Experiment                          | Dated protocol/code/result artifact or attestation, access scope and verification source; negative/abandoned results count as activity.                                                                   |
| Manuscript / preprint / publication | Stable work/version and verified identity/project linkage; independently observed public output may corroborate existence, not RAi influence. Private manuscripts require consent and protected pointers. |
| Later citations                     | Versioned bibliographic observation, source/fetch date and observed relation; no automatic inference of uptake or causal contribution.                                                                    |

Record actor, event time versus observation time, provenance class
(automatically observed/self-reported/independently verified), verifier and
correction/supersession history. Association can be reported as such. Even an
independently verified paper or experiment does not independently verify that
RAi caused it. A participant's causal attribution remains an attribution report.

[ORCID's authenticated collection workflow](https://info.orcid.org/documentation/collecting-and-sharing-orcid-ids/)
establishes how a consenting user connects their own identifier. A third-party
author follows a curated identity-evidence process, not the follower's OAuth.
[Crossref](https://www.crossref.org/documentation/retrieve-metadata/rest-api)
exposes deposited bibliographic/identifier metadata; neither a DOI nor a citation
count establishes causality. Preserve ambiguous OpenAlex/ORCID/DOI links and merge
corrections; no name-only automatic output attribution.

Ask Jad to specify whether feedback means relevance, usefulness or an action;
how presentation is acknowledged; owner-scoped withdrawal/deletion; and the exact
material-change rule for resurfacing. The evaluation needs both duplicate keys
and distinct method connections from the same paper, without cross-owner matching.

## 11. Jiany's RD-08 contribution: minimum professor pilot and decisions

For [#66](https://github.com/Jiany-S/RAi/issues/66), first conduct three consented
30-minute interviews with public examples: current tools/time, last useful lead,
false/duplicate alerts, project constraint affecting actionability, minimum useful
briefing and unacceptable information sharing. Record consent/decline and no
private details by default. No invitations, interviews or approvals occurred here.

Only after institutional/professor consent review, propose one public-safe project
per professor and four weekly windows. Use balanced blinded comparisons of the
frozen strongest baseline versus the candidate (or a human-prepared concept card
explicitly labelled as such before an implementation exists). Counterbalance
presentation order, separate method/domain reviewer ratings from the professor's
own usefulness judgment, and log carry-over: seeing one lead can make its duplicate
in the second arm appear unhelpful. Independent technical review should score
masked outputs before the professor sees either; compare duplicates as matched
leads and rate first exposure separately. Do not claim a causal live gain from a
contaminated crossover. Randomized first-exposure between windows or separate
projects needs a larger separately reviewed design to support such a claim.

Per briefing collect optional utility, decision/next check and timed review effort;
follow up two and four weeks later on investigation/experiments. Publications and
citations are long-lag optional observations, never a four-week acceptance target.
Record missing feedback, withdrawals, novelty-to-user, already-known content,
negative findings and time spent correcting errors. Do not reward suggestion
acceptance to pressure participants or select only successful investigators.

Before a pilot, Dr. Mohanna must choose the bounded domain/user problem and the
primary value or efficiency route; approve reviewers, baseline/champion rule,
evidence/reliability severity thresholds, historical-claim limitations and practical
effect; determine institutional ethics/consent, egress/retention/withdrawal rules;
and agree staffing/time plus a separate paid-run ceiling if needed. The initial
proposal's eight decision questions remain the review checklist. Genuine minimum
benefit, technical-label feasibility and willing users justify the next bounded
study; they do not establish superiority. No interviews/labels means those gates
remain unsatisfied, not silently waived.

## 12. Trust boundaries, artifacts and acceptance status

Future run artifacts: immutable case/corpus/prompt/config/label manifests, all
scheduled slots, sanitized attempt usage, permitted model-visible evidence and
claim/citation audit, independent annotations/adjudication, observed outcomes and
decision record. Raw project material, keys, third-party full text without rights,
hidden chain of thought and evaluator answers do not enter ordinary logs or Git.
Restricted research traces have separate ACL/retention from the runtime and
scorer; hashes are provenance references, not anonymization.

| Failure                                              | Gate / response                                                                                          |
| ---------------------------------------------------- | -------------------------------------------------------------------------------------------------------- |
| Extra history/evidence or unequal maintenance spend  | Reject the comparison claim; restore parity before any test.                                             |
| Model drift or unknown billed attempts               | Retain records, quarantine affected paired block or qualify resource conclusions; no silent replacement. |
| Later answer/index leakage or unknown chronology     | Exclude historical claim with denominator/exclusion record; do not certify leakage-free status.          |
| Unresolved human labels / selective missing feedback | Preserve unknowns and bounds; no asserted research benefit.                                              |
| Unauthorized project access/egress                   | Stop affected study/implementation; preserve sanitized incident evidence.                                |

RD-05's five-arm, parity, SE/SA and fair analysis **specification** requirements
are covered here and in the config. Actual model/source pins, qualified labels,
independent calibration, contributor/professor approval and real comparisons are
pending. RD-03 still needs Amir's real packets/audits; RD-07 needs Jad's lifecycle
review; RD-08 needs consented users and the completed feasibility evidence. No
issue is marked complete, assigned to a teammate or represented as reviewed.

Candidate longitudinal amendment: [ResearchWatch memory/search ablation](research-watch-memory-ablation.md).
It separates fixed queries, structured history/dedup, bounded strategy adaptation
and an equivalent-context frontier baseline. It is a separate review proposal;
the A-E configuration, execution locks, budgets and protected benchmark protocols
above are unchanged. No amendment is approved or executed by this cross-reference.
