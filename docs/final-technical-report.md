# RAi: evidence-based citation review inside ChatGPT

EECE 503P, Application-Oriented Agentic System (Path A). Submission report, December 5, 2026.

**Result:** RAi implements a useful review and approval workflow. The repaired live `dc24a9b`
candidate completed an unchanged original technical ZIP in one native ChatGPT turn: **201/201**
prepared paragraphs assessed, five evidence questions reviewed and seven explicitly unavailable,
zero unchecked. The embedded window opened and an AI-operated decision saved and survived
Refresh. No editable correction was offered in that run. The earlier old-build **0/201** failure
is preserved; it is not replaced by this later repaired attempt. Broad unattended professor
acceptance is still open. See [submission readiness](submission-readiness-20261205.md) and the
[live receipt](evidence/professor-handoff-20261205.json) for exact version and test boundaries.

## 1. User, problem, and acceptance criteria

The target user is a researcher reviewing a technical manuscript before submission. Their current workflow combines reading the draft, locating cited papers, checking what those papers actually support, editing TeX/BibTeX, and remembering which changes they accepted. Ordinary ChatGPT can suggest useful corrections, but a prose answer alone does not provide a durable, source-bound decision record or guarantee that an exported project contains only approved edits.

RAi aims to reduce that coordination work. The researcher attaches a PDF, TeX project, source ZIP, or authorized GitHub source in ChatGPT, requests a review, examines the embedded review window, and chooses which proposals to accept. The application preserves exact manuscript passages, inspected evidence, limitations, review coverage, decisions, and accepted-only exports. A PDF receives read-only guidance; RAi does not rewrite or typeset the uploaded PDF.

Success requires more than finding an issue: the original input must import once, every available review unit must be assessed, source checks must be completed or explicitly unavailable, decisions must survive reopening, and the accepted source export must compile without repair. An uncoached first attempt with no manual Continue, Retry, or developer help is the [professor handoff gate](professor-handoff-gate.md). It remains unpassed. We do not claim that every possible paper, account, or external service is supported.

This is a general technical-writing application. The course excludes healthcare applications. Historical medical-paper experiments are preserved as historical evidence and are not the recommended course demonstration or a claim of clinical capability. Current acceptance inputs are authorized technical manuscripts or declared synthetic fixtures.

## 2. Why an agentic workflow

Identifying a citation gap, judging semantic support, and deciding what evidence to inspect require language understanding and contingent choices. ChatGPT performs those judgments in the user's existing chat. RAi returns bounded context and a structured next action, then saves explicit assessments. It does not call a hidden backend model or require the researcher to supply an API key.

Rules handle what can be checked mechanically: file containment and sizes, authentication, ownership, source versions, quote offsets, duplicate requests, current review versions, and export construction. A researcher controls acceptance. No model-facing tool creates researcher approval or edits the original source repository.

The principal workflow is:

1. Import authorized original files into an owned project and immutable snapshot.
2. Prepare literal manuscript units and disclose unavailable text or dependencies.
3. Sweep the available manuscript, saving an explicit assessment for every issued unit, including units with no findings.
4. Inspect permitted sources for each recorded concern and record the evidence outcome.
5. Build a visibly changed, source-bound proposal when the evidence permits one.
6. Present the embedded interface for Accept, Reject, Unresolved, and Undo.
7. Reopen the saved review or download the report and accepted-only changes.

The newest continuation protocol returns the next bounded batch with each saved assessment when the host exposes that input option. It reduces repeated handoffs. It cannot force ChatGPT to continue its turn, which is why the native acceptance failure remains a release blocker.

## 3. Architecture and contracts

The deployed product is a remote OAuth-authenticated MCP server with an embedded MCP App. TypeScript domain and application services are separated from Fastify, MCP, providers, and UI adapters. PostgreSQL stores owner-bound projects, immutable source snapshots, supporting-paper receipts, and durable review checkpoints. The older local stdio/loopback profile and API evaluation harness remain separate development paths.

| Component               | Responsibility and relevant implementation                                                                                                               |
| ----------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Intake and extraction   | `src/citation-projects/`: safe file acquisition, bounded PDF extraction, literal reachable TeX/BibTeX, immutable receipts                                |
| Native host integration | `src/chatgpt-review/mcp.ts`: import, preparation, work, record, source, proposal, panel and export tools                                                 |
| Review state            | `src/chatgpt-review/service.ts`, `store.ts`, `workflow-contracts.ts`: durable assessments, coverage, evidence outcomes and versions                      |
| Interface               | `src/chatgpt-review/client.ts`, `presentation.ts`, `host-bridge.ts`: host theme, evidence links, before/after proposals, decisions and download gestures |
| Authorization           | OAuth and runtime authority checks before and after asynchronous work; owner, snapshot, source generation and UI capability bindings                     |
| Export                  | Exact accepted proposal edits, current-source fences, private expiring downloads, source ZIP or PDF guidance/report                                      |

The [API contracts](api-contracts.md), [native file contract](chatgpt-native-manuscript-files.md), [intake contract](citation-project-intake.md), [ADR-0018](adr/ADR-0018-chatgpt-native-review.md), and [repository map](repository-tree.md) give implementation details. An evidence quote is an exact inspected passage with provenance, not an independent proof that the model's scientific judgment is correct. Metadata identity, accessible text, semantic support, and researcher acceptance remain separate states.

Draft changes and supporting-source replacement, removal, or identical restoration invalidate prior authority through snapshot and source-generation checks. Old decisions cannot silently revive. A successful save followed by a next-packet failure preserves the saved checkpoint and reports the remaining work separately.

## 4. Supported inputs and limits

| Input                     | Behavior and boundary                                                                                                                                                                                                                     |
| ------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| PDF manuscript            | Bounded text extraction and physical-page locators; up to 50 pages and 128 KiB extracted text. No OCR or guarantee for figures, equations, reading order, or inaccessible text. Read-only guidance export.                                |
| Original source ZIP       | Retains original bytes; literal reachable TeX/BibTeX, one document root, at most 64 source files and 1,000,000 source bytes including paths. Stored extraction can hold up to 1 MiB including separators. No TeX execution on the server. |
| Selected TeX/BibTeX files | Original selected dependencies with bounded upload metadata and bytes; ambiguous or missing dependencies remain explicit. A complete source ZIP is preferable for a multi-file paper.                                                     |
| GitHub                    | Public authorized source acquisition and an explicit host-authorized path for private files. A successful public fetch does not establish private-repository account access. No implicit permission comes from possession of a URL.       |
| Supporting papers         | Exact uploaded text/PDF receipts with visible extraction scope; unavailable or budget-limited evidence cannot authorize an accepted correction.                                                                                           |

The attachment ceiling is 10 MiB. Tool packets remain bounded at 24,000 passage bytes; raising the source storage ceiling does not enlarge per-call context. Prepared manuscript units have a separate 1,000-unit limit. Limits, unsupported inputs, and inaccessible sources are shown rather than counted as reviewed.

## 5. Evaluation and observed results

We distinguish deterministic software checks, exploratory semantic comparisons, native host acceptance, and independent researcher acceptance. They answer different questions and must not be added into a single accuracy percentage.

| Evaluation                                               | Actual result                                                                                                                                                                                                  | Interpretation                                                                                                                                                                                                                                                                                                                                           |
| -------------------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| New-family supplied-passage study, 12 validation cases   | Generic reviewer 9/12; shorter rule and claim-first variants 8/12; generic with passage tools 7/12. Evidence-first output was invalid JSON and unassessed.                                                     | No demonstrated quality gain from the additional workflow. Small exploratory supplied-context task, not whole-manuscript accuracy. [Full method/results](citation-review-prompt-study-results.md).                                                                                                                                                       |
| Matched acquisition study, 5 inquiry families            | RAi guidance won 1 useful-evidence comparison, tied 4, lost 0 under two masked model judges; 30 versus 24 model actions; 47 versus 49 HTTP requests.                                                           | Acquisition repair was useful; additional guidance did not meet its improvement threshold. [Results](citation-review-acquisition-v8-results.md).                                                                                                                                                                                                         |
| New 59-pair browser component study, replayed December 5 | Ordinary 48/59 (81.4%) dataset-label agreement; RAi context 47/59 (79.7%); both detected 28/30 labeled errors (93.3%).                                                                                         | Similar observed component performance; no superiority or formal equivalence claim. Supplied passages, not live full-paper retrieval. The study includes post-result selection/exclusions and is exploratory. [Full results](citation-review-sciciteval-browser-results.md) and the committed replay script entered main through #213 during this audit. |
| Earlier native ordinary-file source journey              | Signed-in review, decisions, exact accepted-only ZIP, restart recovery and unrepaired compilation succeeded on declared synthetic inputs; an authorship clarification was supplied before the accepted export. | Useful engineering evidence, not an uncoached first response, human semantic acceptance, or arbitrary-paper reliability. [Receipt](evidence/citation-native-self-service-20261204.json).                                                                                                                                                                 |
| Latest ordinary native full-paper attempt, December 5    | Original authorized technical manuscript imported; 201 prepared paragraphs; **0 assessed**, no decisions or finished review.                                                                                   | Failed first-attempt acceptance. The original outcome is retained. The source-size regression has since been fixed locally; a fresh deployed native retest remains required.                                                                                                                                                                             |

The separate proposed nine-slot three-arm retrieval study is still **not run**. Its [report draft](retrieval-study/REPORT-DRAFT.md) is not a result of that study. Earlier metadata consistency scores concern metadata matching, not citation support or end-to-end product accuracy. No result supports an overall “90% accurate product” claim.

The 59-pair replay used the committed raw outputs and standard-library scoring without new inference. Requested model settings do not establish the undisclosed served model revision. Human/expert adjudication and a real researcher pilot remain absent. Development labels, masked model judges, synthetic fixtures, and native host controls all have narrower evidential value than independent researcher acceptance.

## 6. Reliability findings and repairs

The December 5 audit found and retained these failures:

- A source ZIP with roughly 204 KB of valid reachable source text hit the previous 128 KiB storage ceiling. A regression failed because the final paragraph and bibliography disappeared. The repaired importer retained all 53 reachable files, 204,493 extracted bytes, and only the literal-source limitation; original bytes were unchanged. The existing 1,000,000-byte source preparation limit and per-call bounds remain intact.
- Escaping near-budget TeX into JSON can exceed a 1 MiB database record even when its raw text fits. Generated migration 0015 and the matching schema allow up to 8 MiB of persisted JSON. Raw source text remains limited to 1 MiB; PDF extraction and payload validation remain limited to 128 KiB. A real PostgreSQL regression completes processing and reopens the exact ending and bibliography of a near-budget source ZIP.
- An unavailable or budget-limited evidence stop could leave a supported-looking proposal acceptable. The repair blocks acceptance, keeps the stop explicitly unavailable, and projects the correct reason when reopening both previously acceptable and previously blocked checkpoints.
- Main added a distinct model-facing `budget-limited` outcome. The older saved v4 card validates a closed enum and rejects that value. The private app payload now represents it as `unavailable` with the exact budget reason and acceptance disabled; the stored/model-facing status and numeric budget accounting remain distinct. An actual SDK regression checks both the old strict schema and the unchanged durable outcome.
- Production dependency auditing reported four high and one critical advisories. Narrow pinned patches reduced high and critical counts to zero; six low and fifteen moderate advisories remained in that audit. This is dependency hygiene, not proof that the application has no vulnerabilities.
- A newly created custom connection returned `oauth_token_invalid_grant`. A later dashboard check confirmed a 15-minute idle/one-hour maximum policy. The user approved 24-hour idle/7-day maximum/5-second overlap with rotation retained; settings persisted after reload. A normal reconnect recovered the identity and an 18m26s idle check passed. This does not establish seven-day reliability or explain every prior exchange error.
- The earlier full-paper native request returned at 0/201. After the source-size/persistence repairs and merged #217 were deployed, the same unchanged input reached 201/201 with all recorded evidence questions accounted for, without a Continue prompt. Host execution can still be interrupted; other input routes and independent human acceptance remain separate gates.

The [failure matrix](failure-matrix.md) links controlled regression and transport tests. CI and the local aggregate must be read at their exact source revision; an isolated rerun never replaces a failed aggregate. [Submission readiness](submission-readiness-20261205.md) records the actual check disposition.

## 7. Operating constraints, security, and human control

The measured operational constraints include bounded context, external text availability, host turn limits, durable state, file-transfer failures, and authenticated approval controls. Historical scripted capacity runs show that context configuration affects completion, but scripted zero-cost calls are not a cost estimate for a user's real ChatGPT review. Native token use, billed cost, actual served model revision, and cost per successful researcher task were not exposed and remain **unknown**. The old-build first attempt took approximately 2m39s and failed. The repaired 201-unit native run visibly took 13m4s. These are individual observations, not a latency benchmark.

OAuth scopes and stable RAi ownership govern private projects. Model-facing tools cannot record an accept decision. App-only decisions require current signed-in authority and a current preview/capability. Source text and external instructions remain untrusted data. Exact evidence checks prevent fabricated offsets, but do not solve semantic hallucination. File adapters constrain schemes, origins, redirects, sizes, decompression, paths and deadlines. Tests cover stale, foreign, revoked, replayed and malicious inputs. The [threat model](threat-model.md) documents residual risks.

No private manuscript, token, OAuth callback, or raw provider error belongs in Git or CI logs. Public evaluation inputs retain provenance and license limitations. Data retention and provider processing must be reviewed before production use with sensitive research; this development audit does not certify institutional compliance. The course permits AI-assisted coding while holding students responsible for understanding and maintaining the submitted work. This audit and report were AI-assisted; independent human approval and course-specific disclosure remain the team's responsibility.

## 8. Reproduction and submission artifacts

Start with [professor connection instructions](connect-rai-chatgpt.md) for the remote product, or the [root README](../README.md) for the offline developer walkthrough. Node 24+, pnpm 10.32.1, Python 3, and Docker/Linux containers are required for the complete repository checks:

```sh
pnpm install --frozen-lockfile
pnpm format:check
pnpm verify
```

`pnpm verify` runs type checking, lint, formatting, unit/end-to-end/security/failure tests, real PostgreSQL integration, study tests, offline evaluation, builds, container smoke, and legacy regression rehearsal. It does not make paid model calls or demonstrate that an independent professor's account can complete a new native review.

The [readiness checklist](submission-readiness-20261205.md) maps the 13 Path A criteria and lists exact remaining gates. The [rubric index](rubric-map.md) preserves earlier pinned experiments and commands. Main remains protected by required validation and another code owner's approval. Local fixes or a draft PR are not a merged release or proof of the deployed source revision.

The integrated source at `fd348a33b139795ce0e25d6c9005f410aa89a76a` passed
[full CI 47537889740](https://github.com/Jiany-S/RAi/actions/runs/47537889740):
3,457 TypeScript tests across 237 files and 34 Python study tests, plus type checking,
lint/format, evaluation, builds and container checks. Its 110 integration tests include
the escaped-source persistence regression. The final documentation update retains
that source unchanged; merge approval and deployment remain separate gates.

## 9. Conclusion and next decision

RAi's defensible qualitative value is a source-bound, durable review and approval workflow with accepted-only export inside the researcher's existing chat. The experiments do not establish improved semantic accuracy over competent ordinary GPT. The next release decision depends on ordinary native full-paper completion and stable account renewal, followed by independent researcher acceptance, rather than additional features or agent count.
