# Rubric map and submission evidence index

For the current submission, read the [December 5 checklist](submission-readiness-20261205.md)
and [final application report](final-technical-report.md). This index preserves the December 4
pinned reproduction and earlier per-change engineering log; its older pending statements do not
override the newer dated evidence. The professor handoff gate remains unpassed.

## Pinned commit, inputs and commands

- **Commit:** main `af6e3afe25d24ac3ae1fbb625a27e8dddec4aa30` (merge of #204), with
  [main CI run 47421430616](https://github.com/Jiany-S/RAi/actions/runs/47421430616) passing.
  The checks below were rerun on December 4, 2026 from a clean worktree on Windows 11, Node
  24.22.2, pnpm 10.32.1 and Docker 29.2.0. Receipt:
  [submission-reproduction-af6e3af.json](evidence/submission-reproduction-af6e3af.json).
- **Inputs:** the public offline fixture in `src/review-ui/demo.ts` (public abstract of
  arXiv 1706.03762, scripted assessments), the synthetic papers in `evals/fixtures/`, and the
  public [sample repository](https://github.com/Jiany-S/rai-public-samples) at `b3da478` for
  native runs. No command here needs a private draft, label or credential.

| Command (after `pnpm install --frozen-lockfile`)                                            | Expected result                                                                               | Observed on `af6e3af`            |
| ------------------------------------------------------------------------------------------- | --------------------------------------------------------------------------------------------- | -------------------------------- |
| `pnpm demo:review --fixture`                                                                | Panel at the printed URL; 3/3 paragraphs, 2 findings; [README route](../README.md#start-here) | As expected                      |
| `pnpm exec vitest run --project integration tests/integration/owned-review-journey.test.ts` | 1 file and 1 test passed, exit 0 (needs Docker)                                               | Passed on the first try, 41 s    |
| `pnpm eval:review:offline-pair`                                                             | Exit 0; 6 synthetic calls per arm; 0 network calls; 1 compatible paired family                | As expected, 11 s                |
| `pnpm eval:review:capacity`                                                                 | Exit 0; 24 KB profile stops at `context-limit`; 40 KB profile finishes; 0 paid calls          | As expected, 7 s (table below)   |
| `pnpm publication:prepare`                                                                  | Exit 0; 8-file package; readiness `prepared-awaiting-external-evidence`                       | Package SHA-256 `d5bac08a…306be` |
| `pnpm publication:prepare --for-submission`                                                 | Exit 2 while any release gate lacks a receipt                                                 | Exit 2, 11 blocked gates         |

Both publication runs produced the same package hash. The `pnpm verify` result for this branch
is recorded in its pull request.

## Main success case and realistic failure

**Success (rerunnable).** Follow the fixture walkthrough: accept finding 1, reject finding 2,
then choose **Download edited sources**. The ZIP holds only `main.tex`. Its single change adds
` \cite{vaswani2017attention}` before the period of the accepted sentence. `refs.bib` already
holds that key and is not included. The observed ZIP was 702 bytes with SHA-256
`b8d09deb7ddeac1fd3dc653bd26ce8c9bc66df479e32b63645d1778e64a78712`; compare the file content if
your hash differs. The report shows accepted 1, rejected 1, unresolved 1. It was not compiled
here (no TeX installation), and the fixture has no `\bibliographystyle`, so it is not a compile test.

**Native success (team-operated; a grader needs an account to repeat it).** On a Plus account
and staging image `4e22c2f`, an automated browser run imported the public sample, assessed 4/4
units, accepted one `\cite` supported by an uploaded copy of the cited paper, left the
unsupported universal claim unresolved, saw both decisions after reopening in a fresh chat, and
downloaded an accepted-only ZIP. Its first `xelatex`, `bibtex`, `xelatex`, `xelatex` commands
exited 0. The failed first lookup, one save retry and a direct-download fallback are retained.
See [plus-supported-export-20261204.json](publication/plus-supported-export-20261204.json) and
[plus-engineering-20261204.json](publication/plus-engineering-20261204.json). That image is
older than `af6e3af`, so this run does not accept the current release.

**Current release on staging (ChatGPT Pro, team-operated).** On December 4 a Pro account ran the
review on staging deployment `b51581c6-8543-44d0-bfe7-17f00f82cd5c`, built from `af6e3af`
(image `sha256:bccdc85769c80a9cd9006b2908c5cae863ded218f47b63b71e8812eec526a7b3`, Docker context
archive SHA-256 `0b4e00b2…5918`). It assessed 4/4 target passages and saved one accepted and one
unresolved decision. The accepted-only ZIP (SHA-256 `4c604688…cb2eb`) contained only the accepted
edit, kept the bibliography and the unresolved claim byte for byte, and its first `xelatex`,
`bibtex`, `xelatex`, `xelatex` commands exited 0. Source:
[the release owner's sanitized receipt](https://github.com/Jiany-S/RAi/pull/208#discussion_r4806864288).
The deployment ID and digest were not checked independently here, and the receipt leaves the
publication package hash unverified for this deployment. This is not the fresh Plus acceptance
in [plus-acceptance.md](publication/plus-acceptance.md).

**Realistic failure (rerunnable).** The same integration test exercises the refusals. A source
download racing a draft replacement returns 409 `OWNED_REVIEW_STALE`. Afterwards, an old decision
for the replaced draft returns 404 `OWNED_REVIEW_NOT_FOUND` and the old download returns 404.
Another owner's download returns 404, and a download during sign-out returns 401. Any failed
assertion makes the command exit non-zero.

## The 13 Application criteria

| #   | Criterion                     | Strongest evidence now                                                                                                                                                                                                                                                                                                                                                                                                                                          | Missing or limited                                                                                                             |
| --- | ----------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------ |
| 1   | User and workflow             | [Charter](project-charter.md), [hosted journey](citation-review-hosted-journey.md), README route                                                                                                                                                                                                                                                                                                                                                                | No enrolled researcher yet                                                                                                     |
| 2   | Success and user value        | Pro staging run on `af6e3af`; Plus accepted-only export on `4e22c2f`; fixture success case                                                                                                                                                                                                                                                                                                                                                                      | [Researcher pilot](researcher-section-pilot/README.md) not run (#112)                                                          |
| 3   | Agentic design                | [Architecture](citation-review-architecture.md), [ADR-0015](adr/ADR-0015-host-driven-citation-review.md), [ADR-0018](adr/ADR-0018-chatgpt-native-review.md)                                                                                                                                                                                                                                                                                                     | —                                                                                                                              |
| 4   | Baseline and test design      | [Three-arm protocol](citation-review-retrieval-study.md); earlier matched results: [passage pilot](citation-review-development-results.md), [prompt study](citation-review-prompt-study-results.md), [acquisition v8](citation-review-acquisition-v8-results.md)                                                                                                                                                                                                | All nine three-arm slots NOT RUN ([report draft](retrieval-study/REPORT-DRAFT.md))                                             |
| 5   | Task completion               | Accepted-only ZIP built on `af6e3af` staging (Pro) and `4e22c2f` (Plus); integration journey; fixture export. Earlier-build development comparison ([native whole-project results](citation-review-whole-project-native-results.md), December 2): across six planned target slots per arm, plain ChatGPT made 4 grounded corrections and RAi made 0; both connected RAi attempts finished partial; neither arm made a false correction on the selected controls | Coverage is intermediate; no researcher-judged completion; the December 2 judges were two masked model evaluators, not experts |
| 6   | Tools, state, and interface   | [API contracts](api-contracts.md), [plugin guide](citation-review-plugin.md), [UI handoff](chatgpt-ui-team-handoff.md)                                                                                                                                                                                                                                                                                                                                          | Eight-tool, thirteen-tool and hosted profiles remain separate                                                                  |
| 7   | Traces and diagnosis          | [Native engineering trace](evidence/chatgpt-native-engineering-365177d.json), [Plus checkpoint with the first failed lookup](publication/plus-engineering-20261204.json)                                                                                                                                                                                                                                                                                        | Native token use and latency are not exposed                                                                                   |
| 8   | Operating constraint and cost | Capacity rerun below; [capacity method](citation-review-capacity.md)                                                                                                                                                                                                                                                                                                                                                                                            | No billed task; native usage and cost unknown                                                                                  |
| 9   | Failure handling              | [Failure matrix](failure-matrix.md); stale, foreign and revoked refusals in the integration test                                                                                                                                                                                                                                                                                                                                                                | —                                                                                                                              |
| 10  | Security and human control    | [Threat model](threat-model.md); decisions only through the authenticated panel; model tools cannot approve                                                                                                                                                                                                                                                                                                                                                     | Fresh separate-identity isolation not yet proven live                                                                          |
| 11  | Error analysis and regression | [Error analysis](citation-review-error-analysis.md); failed retrieval, then the #194 repair, then the supported export                                                                                                                                                                                                                                                                                                                                          | Repair not yet accepted on a newer deployed image                                                                              |
| 12  | Engineering quality           | [CONTRIBUTING](../CONTRIBUTING.md); `pnpm verify`; protected main with code-owner review; [main CI](https://github.com/Jiany-S/RAi/actions/runs/47421430616)                                                                                                                                                                                                                                                                                                    | —                                                                                                                              |
| 13  | Reproducibility and report    | This index, the README route, [report draft](retrieval-study/REPORT-DRAFT.md), deterministic package hash                                                                                                                                                                                                                                                                                                                                                       | The report has no measured three-arm results                                                                                   |

For the engineering bonus, these practices have a recorded effect: the capacity measurement
led to the explicit 40 KB profile proposed for the development smoke run; the retained native lookup failure led
to the #194 identifier repair and its regression tests; and the deterministic publication build
reproduces the same package hash. Tool installation or PR count is not offered as evidence.

## Operating constraint: context capacity

`pnpm eval:review:capacity` drives the real MCP server and views with a scripted model on two
synthetic papers. Results on `af6e3af` (`citation-review-views@2`, software evidence only):

| Profile (context / body) | Paper      | Mode    | Outcome       | Coverage | Steps | Max request | Total sent |
| ------------------------ | ---------- | ------- | ------------- | -------- | ----- | ----------- | ---------- |
| default (24 KB / 32 KB)  | conference | generic | context-limit | 2/49     | 5     | 12,905 B    | 59.9 KB    |
| default (24 KB / 32 KB)  | conference | RAi     | context-limit | 2/49     | 5     | 23,550 B    | 113.1 KB   |
| default (24 KB / 32 KB)  | journal    | generic | context-limit | 3/111    | 5     | 13,064 B    | 57.4 KB    |
| default (24 KB / 32 KB)  | journal    | RAi     | context-limit | 3/111    | 5     | 23,709 B    | 110.6 KB   |
| whole-paper-40k (40/48)  | conference | generic | finished      | 49/49    | 48    | 28,433 B    | 1.13 MB    |
| whole-paper-40k (40/48)  | conference | RAi     | finished      | 49/49    | 48    | 39,078 B    | 1.64 MB    |
| whole-paper-40k (40/48)  | journal    | generic | finished      | 111/111  | 83    | 28,426 B    | 1.96 MB    |
| whole-paper-40k (40/48)  | journal    | RAi     | finished      | 111/111  | 83    | 39,071 B    | 2.85 MB    |

Recommendation: on these two synthetic fixtures the 24 KB profile stopped after 2–3 paragraphs,
while the explicit 40 KB profile finished both. Use the 40 KB profile for the development smoke
run tested here. The observed RAi-to-generic ratio of total request bytes was about 1.45. These
scripted runs made 0 paid calls and cost USD 0, so a live API budget still needs measured usage.
They show capacity, not quality.

## Evidence still missing

- **Unsupervised professor tryout.** The [professor handoff gate](professor-handoff-gate.md)
  is **not passed**. An uncoached full-paper ChatGPT review, source verification and valid
  export without manual Continue, Retry or output repair remain unverified.
- **Current release on staging.** The Pro run above covers `af6e3af`. Still pending: the fresh
  Plus acceptance, second-account isolation, mobile, and binding the publication package hash to
  this deployment with `pnpm publication:prepare --for-submission --evidence=<private receipt>`.
  Owner: Jiany (#150). The dated [reproduction receipt](evidence/submission-reproduction-af6e3af.json)
  records that no handoff was available when it was written.
- **Fresh comparison and researcher pilot.** No authorized section, consent or evaluator reference
  judgments exist yet. The pilot record stays `run-not-performed` (#112, #145).
- **Cost per successful task.** No billed API task was run or authorized for this submission.

## Earlier engineering log

The deterministic HTML report has controlled content-preservation, repeated-render, hostile-text,
source-link, scope, escaped repository provenance, source-only edit and 200-finding controls, plus actual service/MCP download
authority regressions. Browser inspection checks the generated artifact at narrow and wide
widths. This verifies engineering presentation and export boundaries, not semantic review quality
or the uncoached professor handoff gate.

The hosted assessment regression covers recovery from HTTP 413 with long multibyte reasons.
It uses the same saved handle and a new one-unit batch ID, then checks that coverage advances
only after the smaller save.

Native review grouping/navigation checks exercise the actual DOM controller: real versus
blocked/no-op proposals, notes without edits, save confirmation and recovery, manual navigation
races, view boundaries, final-item behavior, Undo and keyboard focus. These are synthetic
engineering regressions; they do not establish live ChatGPT acceptance, semantic correctness
of concerns, or researcher approval.

Native save-outcome regressions compose the actual service, in-memory checkpoint store, MCP SDK,
host bridge and controller. They store an accepted decision, fail its final read/version/identity
confirmation, and require an authoritative refresh without replaying the write. Existing exact-key
retry and unconfirmed/auth/stale controls remain. This is controlled engineering evidence, not a
PostgreSQL connection-loss experiment, native-host acceptance or human semantic approval.

The publication candidate adds a portable native-review package, public support/policy pages,
explicit domain proof, eight review cases and public test fixtures. Its packaging/HTTP tests
establish engineering behavior only. Plus-account installation, native completion, mobile,
reviewer access, publisher verification, video, policy approval and OpenAI directory approval
remain external evidence; local readiness does not substitute for them.

Controlled publication-package checks retain the input-ancestor, ignored-dotenv and ignored-log
failures, exercise intermediate junction refusal and an authorized root alias, and require
HEAD-tracked public inputs while keeping private evidence separate. Small synthetic Git
histories preserve truthful HEAD membership in copied-source fixtures. Existing LF/CRLF
byte-equality and Windows drive/case containment controls remain. These checks establish
local packaging boundaries, not deployed native behavior or researcher acceptance.

Publication regressions retain the original staging-OAuth inheritance and private gate-evidence
leak. Controls reject each missing release setting, inspect the explicitly configured ZIP,
preserve the canonical staging default and keep synthetic private markers out of generated
artifacts. These are packaging checks; live listing-route readback remains separate.

Host-state bootstrap regressions reproduce a prehydrated ChatGPT card with no replayed MCP
result, late/split globals and standard precedence. Entry-module checks compose with the real
bridge/controller's successful, invalid-capability and mismatched-handle server-read paths.
This establishes offline lifecycle behavior, not deployed repair, saved live findings, researcher
approval or model-quality evidence.

Review-driven bootstrap controls use the server's nested render/generic refs and conflicting
simultaneous private metadata forms, replacing the earlier flattened public-summary fixture.
Known explicit error-state controls also retain successful metadata-only hydration when public
output is absent; stale metadata cannot override an explicit public/envelope failure.

Retained legacy startup diagnostics have focused checks for early exit/spawn failure, the
unchanged readiness deadline, successful readiness, transport classification and bounded secret
suppression. This is engineering observability, not a replacement for complete validation or
evidence of hosted researcher acceptance.

Native exact-source retrieval has offline regressions for DOI/arXiv ID dispatch, strict
identity/version matching, bounded abstract scope, durable source records, cache isolation
and arbitrary-URL refusal. Controlled provider and service/cache regressions also cover conflicting
record/identifier/URL version markers and consistent or absent-marker legacy compatibility.
This repairs a reproduced Plus workflow blocker; it is not yet
deployed/native acceptance, researcher semantic approval or measured citation-quality evidence.

Native public webpage evidence has a controlled service regression covering configured-host
retrieval, table extraction, stable receipts, a pending LaTeX preview and canonical mismatch.
This is engineering evidence. Hosted acceptance and citation accuracy require separate checks.

Native versioned arXiv retrieval extends those checks with a synthetic PDF covering partial
availability, version mismatch refusal, cached abstract recovery, equivalent legacy identifiers,
physical-page receipts and a pending version-pinned LaTeX preview.

Grouped-endinput regressions retain the initial false `citep` availability and cover current-line
LF/CRLF/CR handling, parent resumption, masked/inactive examples, safe fresh `cite` selection and
refusal of incompatible saved acceptance. These are controlled engineering checks, not a native or
human quality result; actual compilation of the original failing control is retained separately.

Selected-source layout checks reproduce `main.tex` + `references(1).bib`, literal flattened
include/Bib paths, competing declarations, masked/dynamic source, case/Unicode/path collisions,
cycles, missing counts and deterministic bytes. A controlled SDK intake exposes the honest binding
receipt; owned review acceptance/export retains linked original Bib and asset bytes. This is
engineering evidence, distinct from deployment, native retry, permanent panel display or human acceptance.

Native regional-file boundary checks cover the default-denied and explicitly enabled observed
Azure family and exact observed Codex ZIP/PDF hosts, exact account/suffix/length limits, hostile raw
URLs, private/mixed DNS, redirects, bytes and cancellation. Controlled SDK PDF handoff checks retain
original bytes and prepared PDF text units. Separate GitHub/PMLR fetchers retain exact-host policy. These are controlled
engineering checks; matching a storage-account prefix proves neither OpenAI ownership nor source
authenticity, and does not establish successful native transfer or researcher acceptance.

The [ChatGPT-native prototype](adr/ADR-0018-chatgpt-native-review.md) adds a focused review panel,
durable PDF/LaTeX state, explicit coverage, receipt-bound evidence and app-only researcher
decisions. Its course-grounded controller separates semantic proposals from deterministic
validation, storage and accepted-only exports. Controlled PostgreSQL/HTTP/client checks and an
unrepaired ordinary-project compilation are engineering evidence. Native-host acceptance, real
researcher satisfaction and a matched vanilla-GPT comparison must be reported separately; these
changes do not establish a score increase or scientific accuracy improvement.

The local source-snapshot HTTP regression exercises the complete 13-tool profile:
read a source, inspect it in another request, and retain the inspected occurrence
and claim/source binding in the report. Cross-review and draft-generation guards
remain separate from transport lifetime. This is synthetic engineering evidence,
with no remote ownership, durable storage or researcher semantic acceptance claim.

The supporting-paper PostgreSQL regression checks deletion of both active and retired
private PDF projections/identities and rejects a late upload after project deletion.

The [researcher section slice](citation-review-researcher-section.md) demonstrates one bounded
section in the authenticated fixture. Its real ZIP endpoint returns only accepted changed TeX
and BibTeX copies. The trace covers an existential citation, a preserved original-work control,
a material unresolved clause, a rejected suggestion, partial saved guidance and stale/foreign
denials. The distinct [native pilot kit](researcher-section-pilot/README.md) contains preregistered
task criteria and blank human outcome fields. Local fixture actions do not establish native,
scientific or author acceptance.

The hosted large-draft follow-up raises paragraph preparation from 500 to 1,000, distinguishes
report pagination from remaining traversal, and checkpoints every accepted batch. Actual SDK
exhaustion, PostgreSQL delayed-write/owner controls, and deterministic checkpoint-budget tests
exercise coverage and progress preservation. These are reliability checks, not citation accuracy,
automatic review completion, or active-engine restoration after restart.

The [paragraph experiment](citation-review-paragraph-workflow.md) reduces scripted SDK bookkeeping
(8 to 4 calls; 2 to 1 actual reads) with identical proposals and structural decisions. Tests cover
atomicity, actual evidence reuse, safe schema recovery, final byte budgets, literal formatting,
batching and first-response publication. No inference service, dependencies or approval are added.
This is engineering evidence; fresh acquisition accuracy and researcher benefit are unestablished.

The [owned hosted journey](citation-review-hosted-journey.md) adds an authenticated review UI,
evidence/preview tools and PostgreSQL checkpoints. Its SQL/SDK/browser-session fixture exercises
upload through decision/export, restart, stale draft and foreign-owner failures. DOM tests execute
the actual script with hostile content; they are not a visual browser or actual-account acceptance
test. The native ChatGPT pilot, genuine researcher feedback and semantic comparison remain open.
Warning-heavy checkpoint/download tests retain complete extraction scope after restart and mark
legacy reports with missing scope explicitly. A restarted fixture downloads identical accepted
source bytes from a current saved checkpoint and rejects stale or altered decisions and previews.
A supplied-source HTTP fixture confirms that source-only replacement during final authorization
blocks active and saved review JSON. A DOM fixture checks the independent-verification caveat
shown with uploaded metadata. These are reliability checks.
The experimental branch now checkpoints its first assessed batch without another model action.
Unit failure checks cover storage limits/outages, a stalled journal, late acknowledgment, changed
draft and cancellation; the PostgreSQL restart check reads the exact partial guidance with no
active engine. These are engineering checks for #150, not an accuracy or native-deployment gain.
The owned section journey now exercises a supported generic missing-credit preview through
authenticated acceptance and ZIP download, and a rejected missing-credit preview stays unresolved.
Multi-lookup long-source regressions page all evidence without hiding its finding. The transport
boundary test retains private-call MIME, origin, body-size and browser-parser restrictions.

The actual-account native development retry now records four assessed parser units, one proposed
gap, five evidence candidates and a durable unresolved export. It exposed and retained a false
metadata-conflict failure, so no supported citation preview or quality gain is inferred from it.
The follow-up identifier/manifestation regression and bounded OAuth repair are engineering work;
native-file acceptance and genuine researcher feedback remain separate gates in #150/#112.

The canonical release candidate is #174; [current delivery ownership](delivery-plan.md) replaces
the historical issue stacks. CI includes the citation offline pair, Python study tests, the
default citation-project container build and explicit legacy regressions. All remain engineering
evidence until actual-host and researcher evaluation gates are met.

## Owned source-review operational slice (#150)

`owned-review` unit/real-PostgreSQL tests and `owned-review-mcp` real SDK tests exercise owner/current
snapshot admission, raw/derived/source representation binding, exact UTF-8/root fidelity beyond a
truncated excerpt, explicit paragraph assessments, report paging, restart/expiry, capacity reservations
and invalidation during asynchronous work, including delayed old-head preflights leaving newer runs
intact. The hosted five-tool surface is separate from the frozen
eight-tool evaluator. No model, human acceptance, durable report, PDF conversion or anonymous panel is
added. Sources, host judgments and login ports are declared fixtures; these checks establish software
engineering/security behavior, not semantic quality, actual ChatGPT acceptance or researcher feedback.
The warning-heavy accepted-ZIP regression and actual SDK checks cover bounded `@2` summaries,
complete warning pagination, origin/count/hash preservation, zero-finding exports and nonadvancing
page refusal. This is reliability evidence; compact metadata does not erase parser omissions or
establish source support, researcher acceptance or evaluation quality.

## First passage-support development observation

The [recorded ChatGPT pilot](citation-review-development-results.md) reports generic 10/12 versus
RAi-guidance 7/12 agreement with dataset labels, including every expected case. Both detected six
controlled errors; RAi flagged more Correct-labelled cases. This is negative component-development
evidence, with researcher adjudication pending, not full-plugin or held-out superiority. Thirteen
synthetic Python checks cover the scorer, including a disclosed post-inference strict-JSON correction;
the original and corrected aggregates retain identical condition metrics. Exact quotes do not prove
semantic rationales, and these tests are not discovered by `pnpm verify`.

## Current citation-review submission

The [exploratory prompt/interface protocol](citation-review-prompt-study.md) separates six frozen
conditions, source-first/claim-first stages, same-content tool assistance, new paper families and
all planned failures. Hash/capture/denominator and case-local tool tests establish reproducibility
controls only. Its actual model outcomes must be recorded separately before any performance claim;
neither the earlier negative pilot nor a best-looking small validation arm establishes superiority.

The original six-page course guide was reread November 28. Path A is the selected fit. The live
presentation is December 5 per the team, not the older November 30 reference-checker schedule.
The earlier percentage-weight table that stood here has been replaced by the 13 Application
criteria at the top of this page; Git history keeps the old table.

Jiany's [account/project plan](citation-review-product-plan.md) adds two real-host acceptance journeys:
selected source -> owned project -> ChatGPT review, and selected ChatGPT PDF -> created project ->
page-linked guidance. The [first owned-intake slice](citation-project-intake.md) now implements
authenticated account mapping, durable uploads/snapshots/receipts, exact deduplication/target choice,
and bounded partial extraction. Track this engineering evidence separately from Jad's semantic
comparison. Actual ChatGPT OAuth/file handoff, full evidence/researcher-decision wiring and the
remaining #148/#149/#146/#150/#147 scope are not completed rubric proof.

Application teams must maintain a failure matrix. All projects need meaningful failure analysis,
appropriate threat analysis, public/authorized/synthetic data, and cost per successful task where
applicable. Students remain responsible for understanding, testing, and maintaining AI-assisted code.

Intake evidence includes 22 domain checks, 46 interface/download checks, 27 real PostgreSQL tests,
and one real PG/HTTP/JWT/portal/worker test, with identity (35), document extraction (45), and processor
(4) checks reported separately. These are focused development results, not a total full-suite count.
The host integration uses synthetic login/provider and download ports, not actual ChatGPT OAuth.
The integration owner records final `pnpm verify` evidence. Persistence, race/rollback/deletion and
lease tests support engineering/QA claims; parser extraction and synthetic inputs do not demonstrate
missing-citation usefulness, superior quality, a fair held-out comparison, or a completed live demo.

Eleven stored-text tests cover exact bounded slices, Unicode/cursor progress and owned service/SDK
access. Four restricted-login PostgreSQL regressions cover runtime grants, real intake operations
and refusal when one privilege is missing. These checks add engineering evidence only.

Issue #159 adds offline admission/progress evidence: complete encoded requests at 64,000 bytes are
accepted and 64,001 bytes are rejected before ledger reservation/transport; escaped Unicode and
the 120 KB probe are covered. Exact oversized findings stop the real controller in both modes,
while views preserve server text and report deferred lists explicitly (`citation-review-views@2`).
These regressions support reliability and reproducibility, not model quality or live billing claims.

PR #164's matched-run follow-up records validated pricing/per-case ceilings and excludes families
with unequal recorded settings or case/attempt inventories from paired estimates. Offline actual
runner tests reproduce the 6,000/5,000 observation-budget mismatch while retaining all condition
denominators; matched controls still pair. Missing historical pins remain explicitly unpaired.
This supports fair-comparison plumbing and failure analysis; it is not a semantic quality result.

Multi-citation proposal regressions cover empty/existing bibliographies, deterministic append order,
identical-key deduplication, conflicting-key/overlap rejection, and apply/re-review invalidation in
`tests/unit/citation-review-appends.test.ts`. These are synthetic engineering checks, not citation-quality evidence.

## Earlier platform evidence

Interfaces are not evidence of production security, agent quality, or earned bonus credit.

| Grading area                       | Repository evidence now                                                   | Later evidence                                                      |
| ---------------------------------- | ------------------------------------------------------------------------- | ------------------------------------------------------------------- |
| Idea/problem/agentic justification | charter, architecture, ADR-0008                                           | PI scenarios, adaptive Scout benefit                                |
| Agent performance/evaluation       | strategy/evaluation contracts, synthetic smoke, evaluation plan           | Held-out keyword/embedding/Jev/LLM/cascade comparisons, uncertainty |
| AgentOps/observability             | IDs, Pino privacy, telemetry contracts                                    | Traces, latency/tokens/cost/retries, tool/agent errors, handoff     |
| Reliability/QA/security            | unit/integration/e2e/failure/security tests, failure matrix, threat model | Provider fault/injection/ambiguity/replay and fallback tests        |
| Software engineering               | strict TS, DI, Drizzle, official MCP, ADRs, lint/format, CI               | Reviewed contracts/features and regression evidence                 |
| Demo/poster                        | demo plan                                                                 | Source-backed agentic run, approval, quality/cost metrics           |
| Documentation/reproducibility      | README/CONTRIBUTING/SECURITY, data/API docs, lockfile, Docker             | Dataset manifests and clean-machine experiment reproduction         |
| Possible engineering bonus         | job/strategy/adapter foundation                                           | Measured durable idempotency, useful MCP, cost-aware cascade        |

CI runs locked install/typecheck/lint/format/all test categories/smoke/build.
pnpm verify reproduces checks; future results must name versions and include failures.

Sprint 1 platform evidence adds owned source-backed profile persistence, REST/MCP parity and
real stdio process checks, PostgreSQL restart/concurrency tests, bounded workflow dispatch,
malformed-output/ownership/privacy tests and safe operation metadata. README provides a synthetic
project-only demo plus the joint workflow demo. Provider retry/failure tests, concurrent EML deduplication
and transactional approval replay/invalidation now have engineering evidence. The joint compiled
REST/MCP run separates synthetic data, fixture review and live OpenAlex; see [demo plan](history/platform/demo-plan.md).
See [latest closeout](history/platform/sprint-1-closeout.md) for operator-review state and built-image validation.
Real-model/expert-labeled task quality remains pending and distinct from engineering evidence.
No research quality, performance improvement or bonus credit is claimed by platform checks.

The [source retrieval extension](citation-review-source-retrieval.md) adds real-SDK synthetic
evidence for whole-supplied-text retrieval, separate cited/gap coverage, exact version/quote
provenance, scope refusals, generation/revocation fencing and complete bounded warning exports.
It reuses the deterministic ranker and existing verification queue, adding no model/vector
service. The [fresh-paper method](citation-review-retrieval-study.md) is separately frozen before
targets and inference. Engineering checks, delegated source selection and Codex annotations are
not researcher acceptance, human gold, native hosted ChatGPT execution or task-quality gains.

Review regressions additionally cover metadata deduplication before candidate limits, explicit
retrieval selection and paged two-hop source lineage (binding, parent evidence, exact quote/marker
and hop). These preserve auditability; they do not establish semantic accuracy.

The [assertion experiment](citation-review-assertion-workflow.md) adds context-bound inventories,
independent support/credit proposals, bounded source receipts and declared-state reconciliation.
Domain/real-SDK regressions and native evaluator preflight are software evidence. Shared-tool
subscription-proxy development comparisons remain distinct from hosted ChatGPT execution,
independent human labels and researcher benefit; neither layer alone proves superiority.

The version-2 assertion checkpoint and injected report collector reduce model bookkeeping.
An offline paired real-SDK fixture checks identical proposals, receipts, decisions and all seven
report sections: manual export uses 13 tool calls/14 scripted model steps, automatic export
6/7. This establishes seven avoided report turns, not latency, token-cost savings or scientific
accuracy. Checkpoint/error/stale-generation/export-failure tests preserve the existing evidence
and approval boundaries. No new inference service or dependencies are required.

The [fresh manuscript pilot](citation-review-fresh-results.md) adds nine actual subscription-proxy
model attempts on three short article families, matched prepared sources, frozen model prelabels,
condition-masked judging and immutable first-response auditing. Completed reviews tied on five
targeted issues; one guided report failed serialization and state-management calls dominated RAi
overhead. This is provisional development evidence, not human gold, natural-gap recall, native
ChatGPT performance or a superiority claim. It motivates a simpler model-facing interface.

The [discovery-first work](citation-review-discovery-first.md) ties the observed acquisition failure
to typed topical search, readable observations before selected verification, bounded source memory
and optional versioned PDF text. Focused ambiguity/quota/stale/coverage/cancellation tests provide
engineering evidence. Matched ordinary/guided capabilities, frozen family eligibility, retained
failures and source-grounded judgments are required before claiming usefulness or advantage.
Neither course-inspired prompts nor additional inspected text alone establish citation accuracy.

The December 1 integration retains all ten PR histories in one candidate, archives obsolete
platform documentation, and adds regressions for asynchronous revision fencing, selected text
provenance and PostgreSQL report reclamation. Its full validation and normal merge gate are
recorded on #174. This is integration/reproducibility evidence, not a new model comparison or
researcher pilot. Frozen results, failed attempts and uncompleted acceptance gates remain visible.

The [selected-source follow-up comparison](citation-review-selected-source-results.md) audits
historical shared misses, retains the failed six-review literal-lookup result, and rejects a
section map after four new pairs tied under both judges with no action savings and more source
calls. Exact first-byte/span and representation audits establish engineering/methodology evidence;
neither tests nor these failed retention gates establish citation superiority, researcher acceptance
or an instructor grade.

The uncited-draft development branch adds an empty-bibliography walkthrough and exercises the
existing owned upload/MCP/evidence/operator/export/reimport path with multiple new citations.
Repeated use of one work shares a bibliography entry while evidence remains claim-bound. These
synthetic checks establish mechanics and failure behavior. The charter and hosted source
integration gates remain unchanged; model-quality results and researcher feedback stay separate.

The hosted discovery transport regression sends actual HTTP requests through Fastify and the MCP
SDK. It checks octet-stream discovery, catalog parity, credential and origin guards, the size cap,
and private-call refusal. A native client refresh still needs direct verification.

The portal regressions exercise preserved evidence expansion during a real polling callback, current
decision controls, stale response rejection and the expired-session login callback to an owned review
link. Hosted browser verification of these UX changes is recorded separately.

The same branch supports plain clause citation positions and canonical generic identifier fields.
Regression tests preserve partial-support refusal and the frozen Fairmeta profile. The exact
owned-fixture export compiled through LaTeX/BibTeX with three placements and two entries; this
is file usability evidence using synthetic decisions, not a researcher pilot or semantic result.

The [cue-routing development comparison](citation-review-cue-routing-results.md)
retains four malformed first reports, failed retention gates and separate
scientific judging. The compact-coverage helper adds 17 regression cases for
exact request/revision-bound mapping and demonstrates recording feasibility in
two exposed final-state replays. These support failure handling, reproducibility
and evaluation engineering. They do not establish native GPT superiority,
whole-paper scientific completeness, researcher approval or an instructor grade.

The [supporting-PDF self-service slice](citation-review-supporting-pdfs.md) adds ordinary owned PDF intake, inspectable page text, supplied identity, heading/paragraph selection and persistent source-revision fencing while preserving manuscript bytes. Unit and PostgreSQL checks establish these mechanics; independent visible-UI and deployment receipts are separate. No human semantic acceptance, native connection success or scientific quality improvement is inferred from these checks.

The ordinary-source preparation follow-up covers a bounded reachable manuscript with archived
fragments, strict include ambiguity, exact BOM/CRLF preservation, unchanged private input hashes,
and legacy representation recovery. Engineering tests and compilation of actual fixture overlays
remain separate from human semantic acceptance or measured citation quality.

The bounded review-clarity follow-up separates completed available text from unresolved evidence
and researcher decisions, prevents no-op continuation, and emphasizes exact added/removed text
without interpreting manuscript markup. Focused component controls cover these states, legacy
unknown coverage, literal unsafe-looking input and unchanged no-op/decision behavior. Their run
status belongs in the pinned validation receipt; their presence alone is not a pass or native,
human, accessibility or scientific-quality acceptance claim.

The continuation reference follow-up preserves the first detached-control failure and adds
same-handle/new-version and different-handle controls plus late success/auth-error and overlapping
request cases. A request and its feedback stay bound to the displayed handle/version and the
specific pending UI attempt. These are controlled engineering checks, not a native host or human
acceptance result; exact results and the retained red baseline belong to the pinned receipt.

## Native full-review continuation control

The controlled 99-unit SDK scenario follows the server-issued next record action
without repeated work calls, checks exact coverage after each save, and replays one
packet to check idempotency. Legacy packets and omitted assessments have separate
controls. This engineering coverage does not establish model compliance, real-paper
source verification or professor acceptance; the native handoff gate remains separate.
