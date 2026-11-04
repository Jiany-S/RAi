# Research redirection: discovery and feasibility proposal

Status: **proposed, planning only; no research contribution or implementation approved**.
Prepared November 2; substantively reviewed November 4, 2026 (Asia/Beirut).
Scope issue: [RD-01 #59](https://github.com/Jiany-S/RAi/issues/59).
Milestone: [Research Redirection — Discovery & Feasibility](https://github.com/Jiany-S/RAi/milestone/4).

## 1. Decision context and evidence boundary

Following the meeting with Dr. Ammar Mohanna, investigate whether RAi can help a
professor notice a useful development or transferable method for active research,
with less effort or better evidence than a strong alternative. Training,
fine-tuning, GraphRAG, multi-agent orchestration and a new memory architecture
are not assumed solutions. Added complexity must earn its cost in an ablation.

The ongoing objective remains a deployable, secure, usable hosted platform with
real accounts, owned projects, authorized source access and ChatGPT-compatible
MCP. This proposal does not replace Sprint 3. Its implementation, acceptance,
owners and reviews remain untouched. See the separate
[repository and Sprint 3 audit](research-redirection-audit.md).

| Evidence class                     | What we can say now                                                                                                                                                                                                        |
| ---------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Established repository evidence    | Main is `b39bd55c6d5080f15acc8ad7d2035d984e2828d5`; #51–#58 and #40–#49 are open at audit. Existing frozen retrieval experiments and execution accounting are present. Their limited results are not frontier comparisons. |
| Established public-source evidence | Versioned arXiv records, academic alerts, citation-backed research assistants, ScholarCatalyst and related redacted-problem benchmarks already exist; sources below document their advertised scope.                       |
| Hypotheses                         | Project constraints, maintained history and explicit verification may improve worthwhile leads, evidence quality or review effort. None has comparative RAi evidence.                                                      |
| Unresolved                         | Real professor demand, eligible historical-case yield, defensible labels, residual leakage, model pretraining exposure, deployment costs and benefit over a strong baseline.                                               |

The November 4 contribution critically reviews this proposal, verifies competitor
documentation and supplies the [RD-05 experimental protocol](research-watch-evaluation-protocol.md)
and [versioned prompt/configuration artifact](research-watch-study-config.json).
No expert annotations, professor interviews, hidden-section audits, model
comparisons or historical method-difference experiments have been performed.
Public metadata reconnaissance below is not a benchmark result.

## 2. Researcher problem, workflow and minimum useful capability

A professor follows topics and people across papers, alerts and occasional
research-agent sessions. Relevance depends on a project's objective, available
data, current methods, failed approaches and constraints. Reading many topical
alerts to find one technically applicable connection takes effort; generic
summaries may omit the assumption that makes a method unusable. The frequency,
severity and willingness to adopt a new workflow require interviews.

Intended user: a professor or supervised researcher managing one active project,
initially in one agreed technical area. They review their public-safe project
profile, choose topics and verified author identities, enable monitoring, inspect
a short evidence briefing, and optionally dismiss, investigate or correct a lead.
They retain responsibility for technical and scientific decisions.

The smallest useful capability is a weekly, deduplicated list of at most five
new or materially updated papers with a grounded reason for relevance, a versioned
source link, applicability limits and one next check. A useful monitored update
is sufficient product value even if research-opportunity generation fails.
The first specification uses public-safe context and public literature only.

Candidate opportunity card: target project limitation; candidate method and
version; evidence locator; why it might transfer; required data/assumptions;
known mismatch; what a researcher should verify next; uncertainty. An inferred
connection is visibly distinct from a claim explicitly supported by a paper.
There may be no worthwhile lead in a monitoring period.

## 3. Existing alternatives and hypotheses

The November 4 review uses official sources below. Verified means that the
vendor documents a capability or limitation, not that we tested its accuracy.
No paid competitor trial was run. Features and access can change; absence from
documentation is unknown capability, not proof that a competitor lacks it.

| Alternative / primary source                                                                                                                                                                            | Verified documented provision                                                                                   | Limitation or unresolved comparison                                                                                                                                                  |
| ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | --------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| [Google Scholar help](https://scholar.google.co.uk/intl/en/scholar/help.html)                                                                                                                           | Query/author/citation alerts and literature search.                                                             | Coverage can lapse; bulk access is unavailable. Compare the professor's actual workflow without scraping.                                                                            |
| [Semantic Scholar FAQ](https://webflow.semanticscholar.org/faq)                                                                                                                                         | Daily feeds use saved-paper/not-relevant feedback; author, paper and topic alerts exist.                        | Feeds recommend recent corpus papers; authorship corrections are documented. Feedback personalization is already available; method-transfer quality is unmeasured here.              |
| [OpenAlex alerts](https://help.openalex.org/api/alerts/)                                                                                                                                                | API-managed daily/weekly/monthly new-work alerts and author-collection filters.                                 | Semantic-search alerts are explicitly unsupported. Indexed additions do not guarantee every manuscript revision is detected.                                                         |
| [Elicit Research Agent](https://support.elicit.com/en/articles/14756886-elicit-s-research-agent) and [Systematic Reviews](https://support.elicit.com/en/articles/14759154-systematic-reviews-in-elicit) | Iterative source-based investigation, screening/extraction and user-supplied research context.                  | Plan/usage constraints apply. Vendor groundedness assertions are not independent accuracy results.                                                                                   |
| [Elicit Routines](https://support.elicit.com/en/articles/17220392-routines-in-elicit)                                                                                                                   | Scheduled research, artifact updates, source-linked sessions and run history on eligible plans.                 | A direct alternative to recurring briefings; assess configuring it before custom implementation.                                                                                     |
| [Elicit limitations](https://support.elicit.com/en/articles/14757928-elicit-s-limitations)                                                                                                              | Acknowledges missed nuance, difficulties judging study trustworthiness and a stronger empirical-research focus. | A possible RAi advantage on technical method transfer is a hypothesis; no competitor failure rate is established.                                                                    |
| [OpenAI research](https://developers.openai.com/api/docs/guides/deep-research) and [web-search guides](https://developers.openai.com/api/docs/guides/tools-web-search)                                  | Source-backed research tools and citation output are documented.                                                | The research page retains examples for models its notice says were shut down. Freeze a supported model/revision, not an old example. Cache-only search is not a historical snapshot. |
| [Claude Research](https://support.claude.com/en/articles/11088861-use-research-on-claude) and [Projects](https://support.claude.com/en/articles/9519177-how-can-i-create-and-manage-projects)           | Web/connected-tool investigation, project knowledge and project memory.                                         | Research can select/fall back between models irrespective of chat selection; product comparisons cannot assume model equivalence. Memory already exists.                             |
| [Gemini Apps Deep Research](https://support.google.com/gemini/answer/15719111?hl=en)                                                                                                                    | Search, uploaded files and other permitted sources can inform research.                                         | Relevant practical comparator, but equal model/evidence/spend is unverified. API documentation redirected unsuccessfully, so API-specific limits remain unverified here.             |

Related benchmark scope remains [ScholarCatalyst](https://ohmyksh.github.io/project/ScholarCatalyst/)
for author-annotated inspiration retrieval and [INSPIRE](https://arxiv.org/abs/2609.33233)
for solution-redacted problems. Neither establishes RAi's live usefulness;
similar task construction is insufficient novelty.

**Negative evidence:** the first proposal omitted Elicit and understated
competitors' feedback, memory and scheduled investigation. Alerts plus persistent
context are not a defensible novelty claim. The remaining proposition must earn
value through technical applicability, verification, review effort or reliable
integration with the owned project workflow.

### Precise proposition and falsifiers

Working scope assumption, **not professor approval**: one technical CS project,
public-safe objectives/constraints, followed topics/researchers, and weekly
literature decisions. Domain and categories remain undecided. An opportunity
connects a versioned scientific method to a current project limitation, identifies
prerequisites/mismatches, and suggests a concrete next investigation.

**P1, primary value hypothesis:** with the same model, source access and total
resource ceiling, maintained project decisions plus evidence verification improve
expert-validated worthwhile leads by at least **0.5 per five-slot scheduled
briefing**, against the strongest eligible A/B/C/E comparator chosen on development
cases. Empty/failed slots earn zero. A worthwhile lead requires usefulness >=2/3,
correct supporting evidence and no unacknowledged duplicate or violated known
constraint. This fixes the old variable-output denominator; the threshold remains
proposed rather than experimentally established.

**P2, mechanism hypothesis:** verification improves identical-evidence performance
(C versus B), and maintained state/monitoring helps over time when all baselines
receive the same raw project/history events. A gain disappearing with equivalent
history indicates an information advantage, not a special memory architecture.
A no-context arm is diagnostic and cannot be the sole comparator.

**P3, efficiency alternative:** if selected before test, at least 20% less professor
review time with a quality-loss margin no greater than 0.25 worthwhile leads per
briefing (5 percentage points across five slots), without evidence/safety regression.
Do not switch to this route after P1 fails. It requires timed human assessment;
model latency does not measure researcher effort.

The [detailed protocol](research-watch-evaluation-protocol.md) fixes endpoints,
contracts, prompts, history controls and analysis. A sufficiently precise result
below the chosen meaningful gain falsifies that claim within the tested scope;
a wide interval is inconclusive. If simple summaries match, narrow to monitoring;
if only source checking helps, narrow to verification. If interviews reveal no
recurring pain or configured existing tools already satisfy it, stop custom
discovery work. Invalid historical labels invalidate that benchmark separately.

**Assumptions:** maintainable public-safe profiles, eligible literature, qualified
reviewers and feasible access/budgets. **Unknowns:** demand, eligible-case yield,
comparative accuracy, pretraining exposure and real resource requirements.
No positive research result follows from this documentation review.

Three candidate research questions:

1. **Precursor discovery:** with only a pre-cutoff problem and eligible literature,
   can the configured workflow retrieve and correctly explain useful method
   precursors beyond strong frontier prompting and retrieval baselines?
2. **Persistent project awareness:** under controlled evidence/access and model
   budgets, does maintained constraints/feedback/history improve worthwhile leads
   or reduce repeated irrelevant work beyond current structured project context?
3. **Real researcher usefulness:** do professors confirm worthwhile investigations
   or save meaningful review effort, without reduced source faithfulness or an
   unacceptable cost, latency or false-lead burden?

## 4. Retrospective benchmark proposal

### Experiment A: versioned manuscript reconstruction

The [arXiv version policy](https://info.arxiv.org/help/versions.html) preserves
public versions and distinguishes submission stamps from becoming public. Use
explicit version suffixes; an unversioned URL can resolve to later content.
The [API manual](https://info.arxiv.org/help/api/user-manual.html) documents
version-specific retrieval. Availability does not establish substantive changes.

An earlier submitted manuscript already contains completed research. This task
therefore asks about a useful **subsequent improvement to that version**, not
rediscovery of its existing contribution or a faithful reconstruction of the
project's original pre-results question. Reviewers must identify an unresolved
limitation visible at that time; an improvement evident only after reading the
later version is not a valid historical problem.

**Sampling before inspecting outcomes:** agree two arXiv categories and one
historical time window; freeze a public-ID inventory, selection salt and ordering.
Screen 20 distinct manuscripts, ten per category, without selecting by citation
growth, famous successes, observed method changes or model performance. Choose
v1 as the earlier version and the first later version at least 30 days later
within twelve months, if available; otherwise retain a recorded ineligible case.
Do not silently replace failures to reach a desired yield. This is a feasibility
sample, not a representative scientific test set. A later independent sample is
required for held-out evaluation.

For each sampled manuscript:

1. Record ID, exact versions, submission stamps, defensible public availability
   times, licenses, URLs, acquisition time and raw-byte SHA-256. Prefer supported
   source/HTML; record PDF/extraction failures and never execute manuscript TeX.
2. Align sections, equations, methods, experiments and references. Classify
   substantive method changes, experimental additions, newly used techniques,
   background/citation-only changes and editorial changes separately. New
   references generate candidates rather than automatic positives.
3. A problem author sees only the earlier version and writes a realistic research
   problem plus current limitations. A second reviewer later seeing the later
   version checks hindsight-induced hints. If the earlier problem cannot be
   reconstructed independently of its answer, exclude the historical claim.
4. Reviewers identify which added references support a changed method or
   experiment, with locators in both manuscript versions and precursor text.
   Also consider useful non-cited precursors: later references are incomplete and
   may have been known earlier. Record topically related/background/unknown cases.
   Mark whether a precursor or its relevant method was already in the earlier
   manuscript/references; report these separately from newly surfaced connections.
   Absence from a bibliography does not prove it was unknown to the researchers.
5. Set cutoff to the evidenced public availability of the earlier version. A
   precursor's **specific used version and method content** must be public strictly
   before cutoff, not merely its title or initial record. If announcement time is
   unavailable, require an unambiguous earlier public calendar day and exclude
   same-day/unknown chronology. Journal issue dates and Crossref deposit times
   alone do not establish availability. Keep date evidence and uncertainty.
6. Construct an annotation-free earlier-problem packet and a time-filtered corpus
   with reproducible snapshots. Keep later versions, rationales and answer keys
   outside model-visible files, search indices, tool responses and caches.
7. Score retrieved eligible precursor IDs and technically valid method
   explanations. Later improvement is observed manuscript change, not evidence
   that a citation caused improvement or that RAi would have discovered it then.

**Actual limited reconnaissance:** version-history pages were inspected for
[1706.03762v1](https://arxiv.org/abs/1706.03762v1) (v1 June 12, 2017; v7 August 2,
2023), [2106.09685v1](https://arxiv.org/abs/2106.09685v1) (v1 June 17, 2021; v2
October 16, 2021), and [2005.11401v1](https://arxiv.org/abs/2005.11401v1) (v1 May
22, 2020; v4 April 12, 2021). These are convenience examples of retrievable version
records, likely familiar to models, not outcome-independent samples. No full-text
diff, precursor eligibility or substantive-change label is asserted. Exclude them
from any future untouched test set because of this inspection. The screened yield
and usable-case count remain **unmeasured**, not 3/3.

### Experiment B: hidden methodological discovery

Start with three controlled cases independently justified as containing a
substantive method/finding. Remove the method or section and all residual answer
channels. Preserve enough problem, constraints and pre-cutoff observations for
an expert to explain why investigating the problem is realistic. Ask for useful
supporting literature or a defensible method connection, not the original wording.
Exact reconstruction, semantic similarity to hidden prose and matching a famous
method name are not sufficient scientific-discovery evidence.

Separate three artifacts: allowed problem/evidence packet, sealed hidden material
and technical rubric, and leakage audit. An independent reviewer receives the
redacted packet first, checks solvability without knowing the answer, then audits
against the sealed material. Document every removal and the rights to store it.

| Leakage channel                           | Required attempted check and disposition                                                                                                                                                                          |
| ----------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Title, authors, IDs, abstract, keywords   | Search identifiers and distinctive phrases; use a controlled de-identified variant and recognition question. Remove revealing metadata or disqualify the case.                                                    |
| References and citation neighborhoods     | Inspect retained references, citation text, bibliography order, linked supplements/code and later citing pages; use an allowed-reference list. Retain legitimate earlier evidence without giving away the target. |
| Adjacent passages, figures and appendices | Search captions, equations, result tables, section headings, conclusion and ablation text for explicit or implied answers. Have reviewers attempt to recover the method without search.                           |
| Retrieval index, chunks and caches        | Scan exact/near duplicates and semantic matches, inspect indexed metadata and every candidate version; deny answer/later-version IDs and mirrors. Validate the actual model-visible index, not just the prompt.   |
| Prompt wording                            | Have a blinded reviewer reconstruct the problem independently; check whether the requested method family or constraints were inferred from the later solution.                                                    |
| Model knowledge                           | Later, under separately approved resources, use closed-book/no-retrieval recognition and masked/unmasked sensitivity controls. A failure to recognize is not proof of no memorization.                            |

Historical restricted-corpus evaluation cannot use uncontrolled web search that
can reach the target or future versions. A separate current-web exploratory track
may be useful but cannot make the same historical-discovery claim. Log attempted
blocked accesses and exclude affected trials. If leakage cannot be bounded or
redaction makes the task artificial, abandon this benchmark independently of
the product direction.

### Contamination and ground-truth threat model

| Threat                                   | Control and remaining limitation                                                                                                                                                                                                                               |
| ---------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Train/development/test overlap           | Group all versions, near duplicates, project families and known connected authors before splitting; inspect overlap with existing exposed benchmark projects. Unknown links remain a stated limit. Never tune on frozen ScholarCatalyst final cases.           |
| Future publication leakage               | Gate on evidenced public content availability strictly before cutoff; freeze corpus and query snapshots. Today's metadata/citation counts can reveal the future even for an old paper.                                                                         |
| Later paper versions                     | Version-specific bytes, hash checks and blocked target/mirror aliases. A v1 date attached to v4 text is ineligible.                                                                                                                                            |
| Answer in context                        | Audit titles, references, neighbors, prompt, tool responses and the actual index; separate scorer credentials/storage from the runtime. The shared input/expected types cannot detect semantic leakage.                                                        |
| Frontier-model pretraining contamination | Retrieval exclusion does not remove parametric knowledge. Record provider statements and recognition probes; label exposure unknown, stratify recent/older cases, and qualify all historical claims. Even a claimed training cutoff is not proof of exclusion. |
| Hindsight question construction          | Problem author blinded to later solution; independent problem-realism review and explicit ambiguous-case exclusion. Authors' recollection can still be biased.                                                                                                 |
| Selecting known successes                | Freeze outcome-independent inventory and report every exclusion, cosmetic change, no-precursor case and failure. Do not estimate natural discovery frequency from curated successful tasks.                                                                    |
| Citation-based pseudo-truth              | Two qualified reviewers must verify technical applicability and chronology; citation addition is observational. Uncited valid methods may be equally useful; unjudged documents are unknown.                                                                   |

Cases without credible chronology/labels go into a separately named exploratory
set with explicit limitations, or are excluded. They cannot contribute to a
historical eligibility metric. Publish an exclusion flow and both screened and
usable denominators so filtering cannot manufacture a good benchmark.

## 5. Evaluation methodology

Reference: Ammar Mohanna, Indrajit Kar and Zonunfeli Ralte,
[_Practical LLM Evaluation for Production Systems_](https://www.packtpub.com/en-us/product/practical-llm-evaluation-for-production-systems-9781807423896)
(Packt, 2026), especially Chapters 1–3. The publisher's public preview/table of
contents supports this paraphrase: evaluate the configured application across
quality, safety, cost and reliability; use provenance and contamination checks;
version prompts, outputs and traces; calibrate evaluators; and connect thresholds
to engineering actions. Chapter 2's training-time framing is not a requirement
to train RAi. Full chapters were not accessed; chapter-specific interpretation
needs review by someone with lawful access. No book PDF or text is redistributed.
The protocol details and proposed thresholds below are this project's design,
not quotations or thresholds attributed to the book.

### Complementary tracks

| Track                       | Task, metrics and valid inference                                                                                                                                                                                                         | Boundary                                                                                                                                                                                                                      |
| --------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| A — external retrieval      | ScholarCatalyst inspirational-paper retrieval; preserve its frozen keyword/BM25 pilot, original splits, corpus, metrics, sparse-label caveats and licensing. Future frontier work needs a separately approved, untouched protocol/source. | Existing final labels cannot become development data for this redirection. Scores do not establish live discovery or usefulness. SciFact remains a separate biomedical evidence-retrieval supplement, unchanged and unpooled. |
| B — retrospective discovery | Eligible annotated precursor Recall@5/10/20, validated method connections and source/citation checks on independently annotated versioned cases.                                                                                          | Measures performance relative to incomplete defensible annotations, not every useful method or causal historical discovery. Report A and B experiments separately.                                                            |
| C — live usefulness         | Consented professor worthwhile-lead judgments, confirmed investigations, experiments, review effort and eventually independently verified outputs.                                                                                        | Optional behavior/feedback is selective and delayed; research outcomes are observational unless a separately justified causal study exists.                                                                                   |

### Metrics, labels and decisions

- **Precursor Recall@K:** unique retrieved eligible annotated precursor works in
  top K divided by all independently validated eligible annotated precursors in
  the frozen case corpus. Canonicalize work/version aliases first; preserve the
  used version. Report raw counts, excluded positives, coverage and macro paired
  differences. Zero-label cases have undefined recall and are reported separately,
  never discarded from screened-case yield or scheduled-outcome accounting.
- **Worthwhile leads:** experts rate a lead 0 (unsupported/irrelevant), 1
  (plausible but low priority), 2 (worth a concrete investigation), or 3 (a
  specific investigation/experiment is justified). Rate applicability and evidence
  separately. Report proportion rated >=2, leads per briefing and reviewing minutes;
  show missing/declined judgments and per-professor distributions. Also report
  worthwhile leads per scheduled case/briefing and output coverage, so abstaining
  or returning a single safe card cannot inflate apparent utility. This rubric
  is proposed, not an existing annotated truth.
- **Source faithfulness:** supported material claims / all material claims,
  with unsupported, contradicted and unverifiable counts. Inspect the exact
  source version/locator. Qualified humans judge scientific entailment; objective
  checks validate hashes, links, IDs, dates, deduplication and output contracts.
- **Citation correctness:** independently check existence, exact paper/version,
  author/work identity, locator and whether it supports the attached claim.
  Report each component and their joint pass count. URL validity alone is insufficient.
- **Reliability and safety:** every scheduled trial retains success, partial,
  abstention, invalid output, timeout, budget exhaustion, stale context and failure.
  Report completeness and denominator separately from relevance; a justified
  abstention can be safe without counting as precursor retrieval success.
  Any unauthorized cross-owner access, unapproved private-data egress or answer-key
  exposure is a hard stop for the affected evaluation/implementation.
- **Resources:** wall latency p50/p95, actual requests/tokens/cost including failures,
  retries, monitoring and context-maintenance overhead; distinguish unknown from
  measured zero and report setup/indexing costs separately. Cost per worthwhile
  lead is undefined when no worthwhile leads are observed.

Two independent domain-qualified reviewers annotate change type, precursor work
and version, public-date evidence, source locators, technical role/prerequisites,
applicability, limitations and confidence. Preserve both original judgments,
disagreement rate and an adjudicator's reason; unresolved cases stay unknown.
Blinded arm identities and randomized presentation reduce preferences. LLMs may
assist clerical review only; any judge must first be calibrated against independent
expert labels and report disagreement. It never establishes ground truth alone.

### Fair frontier comparisons and ablations

Use one frozen frontier model/revision where possible, selected when the actual
study is approved. Do not declare a specific currently best model or pay for runs
in this planning task. If product research modes hide the model, tools or spend,
report them as supplementary product comparisons, not controlled causal ablations.

| Arm | Configuration and question                                                                                                                                                                                 |
| --- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| F1  | Frontier LLM with a development-reviewed research prompt, allowed search and a realistic problem. This is a strong baseline, not a bare prompt.                                                            |
| F2  | F1 plus the same current structured objectives, methods and constraints used by RAi. Does a context snapshot suffice?                                                                                      |
| F3  | F2 plus specialized investigate/verify steps, with the same model and resource cap. Does workflow structure earn its cost?                                                                                 |
| F4  | Full RAi configuration with maintained project context, monitoring and feedback history. Does persistence add anything beyond F3?                                                                          |
| S   | Simple retrieval-and-summary with the same model/current context and a competitive retriever; keep the existing deterministic lexical/BM25 results as separate anchors. Is opportunity analysis necessary? |

The [RD-05 protocol](research-watch-evaluation-protocol.md) is the detailed
specification for these new experiments; F1/F2/F3/F4/S map to A/B/C/D/E. Existing
frozen benchmark protocols retain their own unchanged authority.

**Same-evidence reasoning:** every primary arm gets the identical scientific
evidence, project facts and raw history. Representation and verification steps
may differ, but no fact is withheld to weaken the baseline. A separate optional
no-context A diagnostic is explicitly outside the equal-information comparison.
The original text allowed that ablation inside this comparison; that confound
is corrected here. Maintenance and retrieval effects require longitudinal study.

**Same-access end-to-end:** identical dated corpus, tools, raw project/history
events and total caps; evidence selection can differ. Every arm can maintain
notes within the same allocation. Compare D with the development-selected
strongest baseline and an explicit C history/state-equated control. Charge
initialization, monitoring, context construction and final briefing; do not give
D free background calls. Current-web products are supplementary and never pooled
with historical snapshot trials. The protocol specifies carry-over controls.

Tune baseline prompts/retrieval as seriously as RAi on development cases only;
freeze all arms before held-out evaluation. Record exact model deployment/revision,
provider, tool versions, availability/denials, prompt hashes, sampling/seed support,
context allocation, source snapshots, run order, evidence and observed usage.
If an access/budget difference cannot be controlled, disclose it and limit the claim.

**Proposed resource envelope for a future study, pending approval:** one case/arm
has at most 10 minutes, 10 source HTTP requests and 8 model invocations, 60,000
input tokens and 8,000 output tokens in total across calls, and a conservative
USD 1 total spend ceiling; whichever limit binds first stops it. Three independent
repetitions per nondeterministic case/arm, one for deterministic checks; no best-of
selection. Five cases x five arms x three runs implies at most USD 75 inference
plus a separately declared setup/monitoring cap, not an approved spend. Exact
prices may require lower ceilings or a different feasible protocol, frozen before
running. Strong-baseline development must show these caps do not suppress its
ordinary capability; otherwise redesign the comparison before test results.
The present planning/checkpoint authorization is **USD 0 paid inference/API spend**.

### Statistics, versions and reproducibility

Five reviewed cases assess feasibility, not population superiority. Repetitions
measure model variability, not new independent research cases. Pair arms within
cases, report each result and disagreement, and cluster uncertainty by project
(and professor for Track C). A later adequately sized study can use a preregistered
paired bootstrap/permutation analysis and confidence intervals; choose sample
size from development variance and the meaningful effect, without peeking at test.
Designate one primary comparison/metric before testing; other arms/metrics are
exploratory or require a prespecified multiple-comparison correction. Small,
selected samples and incomplete relevance labels limit every inference.

Future case manifest fields: schema/protocol/selection versions; ID, group/split
and exclusion status; public rights; earlier/later/precursor immutable IDs, hashes
and availability evidence; redaction and allowed-corpus hashes; annotation versions,
reviewer qualifications and disagreements; protected answer-key reference; model,
prompt, tool, configuration, repository commit and lockfile hashes; resource caps;
execution/repetition order and all terminal outcomes. Never fill missing chronology
with an invented date or change a label after observing held-out output.

Reuse the existing [evaluation contract](evaluation-contract.md) and sanitized
attempt accounting where suitable, through a separately reviewed future adapter;
this proposal changes no harness. Keep ordinary logs free of prompts, raw provider
errors, private context and answers. Store allowed public evidence snapshots and
research audit traces in a separate access-controlled artifact area under source
rights, containing visible prompts/tool calls/final claims but no hidden chain of
thought. Publish manifests/hashes and reproduction instructions where permitted,
not copyrighted manuscript/book text or private research. Preserve each execution
and label version; retries are charged and never overwrite failures.

## 6. Research Watch minimal functional specification

This is a design proposal, not code or a release commitment. Reuse PostgreSQL,
Fastify, TypeScript, Project Profiles, Research Radar, pg-boss and authenticated
workspace/MCP boundaries after normal Sprint 3 review and acceptance. No new graph
database or orchestration framework is justified.

| Capability            | Minimal behavior and acceptance boundary                                                                                                                                                                                                           |
| --------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Configuration         | Owner chooses one project, public-safe topics/query terms, followed researcher IDs, weekly schedule/timezone and optional daily cadence. Show what leaves RAi; schedules default off.                                                              |
| Identity              | Show ORCID/OpenAlex IDs and a verification basis, source/date and ambiguity status. Owner must confirm the intended third-party author before monitoring; name-only matches cannot be called verified.                                             |
| Project context       | Reuse current versioned objectives, methods, limitations and accepted facts. Show stale/missing context and require review rather than silently inferring private project changes.                                                                 |
| Collection            | Official OpenAlex metadata and arXiv API/version access, bounded page/time/byte limits, provider-specific rate limits, caching and resumable checkpoints. Track publication/public availability, indexed/first-seen and fetched times separately.  |
| New/updated detection | Normalize DOI/arXiv/work aliases; distinguish first seen from newly published and a new version from metadata correction. Use overlapping polling windows for delayed indexing; commit cursors only with durable results. Report partial coverage. |
| Opportunity analysis  | Optional bounded relevance/connection extraction, verify cited claims and applicability, flag uncertainty or abstain. Monitoring-and-summary remains usable without discovery analysis.                                                            |
| Briefing              | At most five cards with why now, project link, exact sources/versions/locators, method prerequisites and next check. Display empty, partial, failed, paused and stale states plus last success. No automatic external sending.                     |
| Feedback              | Optional useful/not relevant/already known/investigate/dismiss with a reason or no reason; distinguish presentation from a click or actual investigation. Consent-aware history is project-scoped and deletable under policy.                      |
| Operations            | Recheck owner/project/consent/current version before job fetch and commit; epoch invalidation, idempotency, bounded retries and cancellation on disable/delete. A provider outage must not become a successful empty briefing.                     |

The [arXiv API terms](https://info.arxiv.org/help/api/tou.html) currently require
legacy API calls across controlled machines to be serialized at no more than one
every three seconds. Recheck official policy before implementation. OpenAlex's
[API](https://help.openalex.org/api/) and
[authentication documentation](https://help.openalex.org/api/authentication/)
describe metered budgets, rate limits and status reporting; do not assume old
unlimited/free request counts. Configure no paid fallback, server-side credentials
and a hard free-usage cap; stop with visible partial state if eligibility is unknown.
No subscriptions, paid quotas, alert-email subscriptions or provider accounts
were created in this pass. Public metadata access does not confer full-text reuse rights.

## 7. Persistent Research Opportunity and outcome tracking proposal

Conceptual entity, **not a migration**:

| Record                    | Proposed contents                                                                                                                                                                                                         |
| ------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Opportunity               | Stable ID, owner ID, project ID/version, target limitation/method connection, active/dismissed/superseded status, source-work aliases, canonical connection identity, created/updated time.                               |
| Evidence revision         | Exact source paper/version/hash/locator; generation run, prompt/model/workflow versions; supported claim versus inference; confidence, limitations, verification status and reviewer/source.                              |
| Presentation/feedback     | Generation and actual presentation are separate events; optional feedback, actor, timestamp, consent version and dismissal/snooze scope. Missing feedback remains missing.                                                |
| Research activity         | Confirmed investigation and experimental activity with date, actor, reported action, optional artifact and verification status. Reading/clicking is not confirmation.                                                     |
| Output link               | Optional manuscript/preprint/publication ID or authorized internal pointer, output version, identity matches, linking assertion and independent evidence/reviewer/date. Never upload unpublished content without consent. |
| Bibliographic observation | DOI/OpenAlex/ORCID identifiers, later references/citation observations, source snapshot, fetched/observed time and correction history; distinguish publication date from observation date.                                |

Keep an append-only event history with correction/supersession and policy-governed
retention, rather than pretending every opportunity follows a linear funnel.
Investigation may end negatively or without an output; publication can occur
without a recorded investigation. Each event states **automatically observed**,
**self-reported**, or **independently verified**, with verifier and provenance.
Observed citation metadata verifies a bibliographic relation only; a user-reported
RAi contribution remains a self-report. Clicks, accepted suggestions, outputs and
citations do not establish causal impact or deserve automatic credit.

Identity-linkage study: for participating users, collect authenticated ORCID iDs
through the official [OAuth workflow](https://info.orcid.org/documentation/collecting-and-sharing-orcid-ids/)
if justified and consented; do not label typed IDs authenticated. A followed
third-party researcher cannot be OAuth-verified by the follower: cross-check public
ORCID/profile/work evidence with owner confirmation and record it as curated identity
verification. OpenAlex author/work IDs support retrieval; its merges/splits need
correction history. [Crossref metadata](https://www.crossref.org/documentation/retrieve-metadata/rest-api)
can supply DOI, author ORCID and bibliographic relations, but missing ORCIDs and
incorrect/incomplete deposits remain unresolved. A DOI match verifies a work,
not personal identity or RAi's contribution. Name similarity cannot silently
attach outputs to a person/project.

**Repeat suppression:** compare within owner/project using canonical source-work
families plus the target limitation and normalized method connection. Enforce
atomic uniqueness for a reviewed canonical key and store run-specific sightings
separately; treat a text hash as an aid, not semantic identity. Ambiguous near
duplicates need conservative grouping/review. A new source version updates the
existing opportunity; it does not automatically send another recommendation.
Dismissal stays in force across retries/runs unless the owner allows resurfacing
or a verified material evidence change passes a documented rule. Log the change
and explain resurfacing. Permit distinct connections from the same paper and
separate opportunities for different projects; never leak cross-owner history.

Feedback and output linking are optional. Specify consent for research evaluation
separately from normal product use, least-privilege access, a withdrawal/deletion
path, retention/backup handling and researcher visibility before a real pilot.
No private professor data is ingested for this proposal. The institution/professor
must decide whether formal ethics review is required before recruitment or study.

## 8. Roadmap and first feasibility checkpoint

All owners are **proposed pending contributor agreement**; new issues are
intentionally unassigned. No equivalent RD tasks were found in the audited
repository issue inventory. Dependencies below are research gates, not changes
to Sprint 3 assignments or its November 15 target.

| Order | Task and link                                                                         | Proposed owner            | Priority | Dependency                                   |
| ----- | ------------------------------------------------------------------------------------- | ------------------------- | -------- | -------------------------------------------- |
| 1     | [RD-01: scope and alternatives #59](https://github.com/Jiany-S/RAi/issues/59)         | Jiany                     | P0       | None; this proposal is its review artifact   |
| 2a    | [RD-02: version dataset #60](https://github.com/Jiany-S/RAi/issues/60)                | Amir                      | P0       | Scope draft                                  |
| 2b    | [RD-05: frontier/ablation design #63](https://github.com/Jiany-S/RAi/issues/63)       | Jiany                     | P0       | Scope; finalize with RD-03/04                |
| 2c    | [RD-06: Watch/briefing UX #64](https://github.com/Jiany-S/RAi/issues/64)              | Jad                       | P1       | Scope and interviews                         |
| 2d    | [RD-08: interviews/consent preparation #66](https://github.com/Jiany-S/RAi/issues/66) | Team                      | P0       | Scope; final decision waits for all findings |
| 3a    | [RD-03: hidden-task leakage #61](https://github.com/Jiany-S/RAi/issues/61)            | Amir and Jiany            | P0       | RD-02 candidates                             |
| 3b    | [RD-07: opportunity lifecycle #65](https://github.com/Jiany-S/RAi/issues/65)          | Jad and Jiany             | P1       | RD-06 draft; align provenance with RD-04     |
| 4     | [RD-04: annotation/protocol #62](https://github.com/Jiany-S/RAi/issues/62)            | Amir                      | P0       | RD-02/03; co-freeze with RD-05               |
| 5     | [RD-08: scientific decision #66](https://github.com/Jiany-S/RAi/issues/66)            | Team and professor review | P0       | RD-01–07 findings                            |

Proposed first checkpoint: **ten working days after professor scope/reviewer
agreement**, subject to Sprint 3 availability, with no paid model/API spending.
This is an effort box for public-source inspection and protocol design, not an
implementation sprint or a promise to interview people without consent.

| Deliverable            | Measurable checkpoint evidence                                                                                                                                                                                                                            | Status now                                  |
| ---------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------- |
| Sampling/yield         | 20 preselected manuscripts; exact version/date/rights/hash manifest; all exclusions; counts with substantive method changes, linked candidate precursors and eligible content before cutoff. Report n/20 at every stage.                                  | Not performed; three metadata examples only |
| Label feasibility      | At least five candidate cases independently reviewed by two qualified reviewers, with all disagreements and adjudication/unknown records; each usable case has at least one technically defensible eligible precursor. Report reviewer minutes and yield. | Not performed                               |
| Hidden-task protection | Three complete packets, independent channel audit and problem-realism review; record every leak and exclusion. No obvious unresolved answer channel in a retained packet; pretraining risk remains unknown.                                               | Not performed                               |
| Strong baseline        | Frozen five-arm prompts/configurations, access/evidence modes, history control, caps, failure accounting and later analysis plan; a public/synthetic dry run of the packet boundaries may be inspected without model calls.                               | Designed here; not executed                 |
| Researcher demand      | Three consented professor interviews; existing tools, monitoring effort, missed/irrelevant alerts, useful briefing examples, rejection reasons and one agreed minimum demonstrable benefit. Do not record private research without consent.               | Not performed                               |
| Decision record        | Explicit proceed/narrow/verify/abandon for product hypothesis and each benchmark; negative evidence, unknowns, owners and next resource request.                                                                                                          | Pending Dr. Mohanna/team                    |

Interview guide: ask for the current monitoring workflow and public examples;
time spent in a typical week; last useful lead and last irrelevant alert; which
project constraint determines usefulness; acceptable briefing frequency/false
leads; whether a concrete evidence card would change a next action; what should
never leave the workspace. Participants can decline every answer/recording.

**Proposed go/no-go criteria to agree before gathering outcome data:**

- Dataset feasibility passes provisionally if >=5/20 sampled cases survive
  independent substantive-change, technical-label and chronology review. Lower
  yield triggers narrowing the dataset or abandoning that benchmark, with the
  original yield retained. No benchmark is rescued by hiding failures.
- Hidden tasks proceed only if three audited, meaningful packets have no obvious
  unresolved leakage; any unresolved channel removes that case from historical
  claims. Failure need not stop monitoring research.
- A product pilot is justified only if at least 2/3 interviewed professors identify
  the same recurring pain and agree to a concrete minimum benefit and consent
  terms. This is recruitment evidence, not a population demand estimate.
- Proposed later primary practical gain: >=0.5 additional evidence-valid worthwhile
  leads per fixed five-slot briefing over the strongest development-selected
  baseline; alternatively >=20% lower professor review time with a 0.25-lead
  quality-loss margin, chosen before testing. Fixed slots prevent selective
  abstention inflating the proportion. Recall gains alone cannot satisfy usefulness.
  A later adequately sized held-out study must quantify uncertainty; five cases
  cannot establish this claim. Detailed decision rules are in the RD-05 protocol.
- Proposed evidence gate for a later pilot: >=95% jointly correct citations and
  supported material claims, with **zero fabricated source identities or critical
  unsupported recommendations**, zero unauthorized access/egress and no material
  reliability regression. Report exact counts/intervals; a tiny apparent 95% is
  not a high-confidence assurance. A rate gate never excuses a critical failure.
- If S matches F4 within the agreed practical margin at less effort/cost, select
  monitoring/prioritization. If verification helps but speculative connections
  do not, focus on evidence verification. If no recurring pain, credible labels,
  fair baseline or worthwhile benefit remains, stop the hypothesis. Do not infer
  that training would rescue it without a separately evidenced failure and proposal.

## 9. Exact decisions requested from Dr. Mohanna

1. Is the primary research claim precursor discovery, maintained project awareness
   or demonstrated professor usefulness? Which one bounded domain/project type
   and two arXiv categories/time window should the first sample represent?
2. Is observational retrospective retrieval with explicitly unknown pretraining
   exposure acceptable, or must historical-discovery claims be removed? Are
   solution-redacted tasks scientifically useful given existing related work?
3. Who are two qualified independent reviewers and the adjudicator, and what
   counts as a useful precursor/technically meaningful connection? Approve or
   revise the five-case/20-paper feasibility rule before inspection.
4. Which frontier model/product and strongest comparator should be frozen later,
   and are both same-evidence and same-access protocols with history-equated
   controls acceptable? No model/version is chosen by this document.
5. Choose the primary practical gain, acceptable quality/false-lead margin,
   reliability floor and resource ceiling; approve or revise the proposed
   0.5-lead gain, 20% time saving, 0.25-lead loss margin and 95% evidence gates
   before results are observed.
6. May the team recruit three professor interviewees, and what institutional ethics,
   consent, model-egress, retention, withdrawal and optional outcome-linkage rules
   apply? Initial materials should be public-safe. This proposal is not consent.
7. Can the contributors agree to the proposed RD ownership/time box without
   displacing Sprint 3? Authorize any future paid run with a separate capped budget;
   the current allowance remains zero.
8. At the checkpoint, select discovery, narrower monitoring/prioritization,
   evidence verification or abandonment from the actual findings, separately
   deciding whether each proposed benchmark is usable.

## 10. Planning trust boundaries and failure matrix

| Planning failure                                       | Required response                                                        | Evidence required before implementation                           |
| ------------------------------------------------------ | ------------------------------------------------------------------------ | ----------------------------------------------------------------- |
| Later-version/answer leakage or unresolved chronology  | Exclude/quarantine historical claim; retain exclusion count.             | Independent leakage/date audit with immutable sources.            |
| Unresolved technical ground truth                      | Preserve disagreement/unknown; never fabricate a label.                  | Qualified annotation/adjudication and applicable source locators. |
| Weak/unequal frontier baseline                         | Redesign evidence/access/caps before held-out execution.                 | Reviewed five-arm protocol and baseline development record.       |
| Missing demand or duplicate alert capability           | Narrow to demonstrated benefit or abandon.                               | Consented interviews and explicit minimum benefit.                |
| Private research, source-rights or consent uncertainty | Do not ingest/redistribute; use public-safe examples.                    | Approved purpose, ACL/egress/retention and rights record.         |
| Sprint 3 scope/ownership collision                     | Keep this milestone/branch separate; no automatic reassignment or merge. | Existing normal contributor and code-owner reviews.               |

This Codex-assisted planning artifact is authored through the authenticated
Jiany-S account with the existing Git identity. It supplies no teammate approval,
course disclosure waiver, research outcome or release acceptance. Existing review
and release rules apply to its planning PR. No experiment files, runtime code,
schemas, frozen labels, benchmark outputs or Sprint 3 work are changed.

## 11. November 4 acceptance review and remaining responsibilities

The initial proposal covered the product boundary, candidate experiments,
contamination categories, complementary evaluation tracks and roadmap. Its main
gaps were omitted competitors, unmeasured assumptions about differentiation,
ambiguous same-evidence context parity, variable output denominators and the
absence of concrete prompts/contracts/execution details. This revision addresses
those document gaps, not the unperformed research trials or human reviews.

| Issue / exact acceptance area                                            | Artifact or evidence now supplied                                                                                                                                         | Remaining gap / owner boundary                                                                                                         |
| ------------------------------------------------------------------------ | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------- |
| RD-01 #59: audit main/all open PRs/Sprint 3/evaluation boundaries        | [Audit refresh](research-redirection-audit.md), including #68; checked unchanged main, issue states, PR checks, protections and frozen protocols.                         | Snapshot is time-dependent; no Sprint 3 acceptance or review is performed.                                                             |
| RD-01 #59: evidence/hypotheses/unknowns, professor decisions, checkpoint | Sections 1-4 and 8-9; precise P1-P3 falsifiers and negative competitive evidence.                                                                                         | Professor scope/threshold choices, demand interviews and feasibility results remain pending.                                           |
| RD-01 #59: official monitoring/research-agent capability review          | Section 3 now includes Elicit Agent/Routines/limitations, daily feedback-based Semantic Scholar feeds, Scholar/OpenAlex limits and frontier product/API controls.         | Documentation review is complete for these stated claims; comparative product quality and availability for team accounts are untested. |
| RD-05 #63: five arms and actual prompt/configuration versioning          | [Protocol sections 2/5](research-watch-evaluation-protocol.md) and [configuration](research-watch-study-config.json), with decoded-string SHA-256 for common/arm prompts. | Model, supported settings, data/tools/pricing, future implementation and approval pins intentionally unresolved.                       |
| RD-05 #63: resource/source parity and all-attempt records                | Protocol sections 3/4/6: common raw events, caps, charged initialization/maintenance, telemetry and input/output contracts.                                               | No run has demonstrated access, budget sufficiency or telemetry; no evaluator is implemented.                                          |
| RD-05 #63: SE/SA and history-content/persistence separation              | Protocol sections 2/3: equivalent information in SE, same released sources/history in SA, C/D state-equated control and optional no-context diagnostic.                   | Actual controlled timelines/case packets depend on RD-02/03/04.                                                                        |
| RD-05 #63: fair tuning, blinded paired review, failures, minimum benefit | Protocol sections 5-8: equal development effort, development-selected champion, rubric, missingness, fixed-slot utility and statistical/decision rules.                   | Independent reviewer calibration, untouched test selection and agreed primary route/margins remain pending; no comparative evidence.   |
| Shared RD-03 #61                                                         | Protocol section 9 supplies Jiany's cutoff/exposure/pretraining/fairness threat requirements and required audit evidence.                                                 | Amir/shared reviewers still need real candidate packets, three independent audits and chronology/technical labels.                     |
| Shared RD-07 #65                                                         | Protocol section 10 gives event-by-event outcome evidence and causality/identity limits, complementing section 7 here.                                                    | Jad's lifecycle/feedback/consent/deduplication UX review and joint schema decision remain open.                                        |
| Shared RD-08 #66                                                         | Protocol section 11 specifies the minimum interviews, four-window pilot, carry-over control, follow-up and decision gates.                                                | No recruitment/consent, interviews, labels, pilot, funded runs or professor decision yet.                                              |

The RD-01 documentation acceptance areas and RD-05 design requirements are
addressed in the submitted artifacts, **pending required contributor review**.
Their evidence-to-implementation gates remain unmet. Issues stay open and
unassigned; this does not claim teammate agreement, scientific acceptance or
completion of Amir's/Jad's deliverables. The project charter and accepted ADRs
retain their current authority; a research proposition is not a silent change
of the existing primary Scout workflow or release scope.

Questions to record for **Amir**, without changing his ownership: which two
categories/time window and exact versions permit credible public-cutoff evidence;
which case families overlap existing exposed projects; who can independently
validate technical connections; and can the actual index/redaction audit retain
three meaningful tasks without residual answers? Request candidate/exclusion and
rights/date evidence, not a presumed positive label.

Questions to record for **Jad**: what does each feedback action assert; how is
actual presentation acknowledged; what material change permits resurfacing; how
can a five-card comparison capture review effort without duplicate-exposure bias;
and what withdrawal/deletion expectations should be agreed with pilot users?
No teammate messages were sent, assignments changed or approval inferred.

**Exact next issue for Jiany:** [RD-03 #61](https://github.com/Jiany-S/RAi/issues/61),
applying the supplied threat model to Amir's first RD-02 candidate packet in a
joint review. Without a packet, the dependent action is to resolve the existing
RD-02/#60 scope/reviewer questions; do not fabricate labels or start implementation.
RD-05 then returns for a real model/source/budget freeze after RD-04 annotations
and Dr. Mohanna's decisions. The three-person team need not implement all five
arms before the feasibility/demand checkpoint succeeds.

Continuation artifacts for RD-03 and joint watch review:
[observed leakage probe/intake gates](rd03-leakage-audit.md),
[four-layer ResearchWatch contract](research-watch-interface.md),
[memory technology decision review](research-watch-memory-review.md), and
[bounded memory/search ablation](research-watch-memory-ablation.md). The probe
is partial and not a benchmark label; the interface and ablation need Jad/Amir
review. No main-system implementation or experimental authorization is added.
