# ChatGPT-native citation review prototype

## Problem and intended result

A researcher should attach a manuscript PDF or LaTeX project ZIP, or provide a GitHub manuscript
repository, and review the results in ChatGPT. The ordinary path must not require a dashboard,
project IDs, offsets, JSON, developer source preparation, or copied review prompts.

This prototype starts from `fb6c8ceb75e0f2563f8cf63f51a035e50fc21593`, the existing normal-Overleaf
candidate. Main's protected merge/review requirements remain separate. Existing worktrees and
private research artifacts are preserved. Other user chats are not contacted.

## Overnight completion priorities, December 4

The researcher journey takes precedence over additional features. Finish ordinary attachment
handoff, saved-review recovery, exact evidence and actual downloads before calling the prototype
usable. Work continues toward 10:00 a.m. Asia/Beirut; a green build alone does not end acceptance.

- Accept one PDF or ZIP, a standalone TeX manuscript, selected original source dependencies, or a
  permitted commit-pinned GitHub manuscript. Preserve originals and locate missing dependencies.
- Open the in-chat panel with the imported manuscript already selected. Keep temporary file
  references private; never turn a bare file identifier into a guessed URL.
- Read current saved decisions after reopening. A conversation's original tool payload is a
  snapshot, and must not be presented as newly synchronized state. Expired UI authority has a
  clear authenticated reopen action; write and version checks remain strict.
- Deliver an actual report and accepted-only source archive. Verify the downloaded bytes and
  compile a normal LaTeX project without repairs. Keep unavailable/unsupported evidence unresolved.
- Match host light/dark themes, preserve focus and input through recoverable errors, and keep
  narrow layouts readable. Controlled visual previews are distinct from native acceptance.
- Recover the original publication when a bibliography gives an exact supported publisher URL;
  do not substitute a related abstract or invent a DOI for an existing no-DOI reference.

The existing-account native prototype and public distribution are separate milestones. A
development app, cached OAuth session or local preview does not establish installation by an
unrelated researcher. Prepare current packaging and review material without inventing publisher
identity, public policies, human acceptance or directory approval.

Keep the frozen eight-tool evaluator's `skills/review-citations` bundle byte-exact. Native
packaging uses the separate `skills/review-native-citations` instructions with the native tool
profile. The first combined check caught a context-budget regression when those bundles were
conflated; the repair restores the legacy baseline rather than increasing its budget.

## Ordered implementation

1. Prove the actual ChatGPT host: a versioned MCP Apps resource, a dedicated render tool, native
   selected-file input and a working export interaction. Local rendering is not native acceptance.
2. Introduce one typed panel and an authenticated app action boundary. Model-visible tools propose
   findings; app-only decisions require a server-issued capability absent from model-visible data.
3. Prepare exact manuscript units from PDF physical pages or reachable original TeX. Persist
   coverage, findings, evidence, proposals and decisions against owned source hashes/generation.
4. Add bounded commit-pinned GitHub intake. Public URLs use a narrow provider adapter. Private
   repositories require user-authorized access; a connected GitHub account does not automatically
   lend its credentials to RAi. No developer credentials, Git hooks or arbitrary URL fetching.
5. Present exact manuscript passage, evidence and proposed correction, with Accept, Reject,
   Unresolved and Undo. Do not announce a saved decision before storage confirms it.
6. Export a readable PDF-mode review/accepted-change report, and a preserved LaTeX project with
   only accepted replacements. Never describe text recommendations as a rewritten original PDF.
7. Independently verify the composed revision in the actual ChatGPT interface and retain failures.

The initial native UI spike is read-only and needs no schema migration. A durable review-store
migration, if required, is reserved as `0014`; inspect and review it before applying. Existing
staging resources and OAuth identity are preferred; no public anonymous private-draft endpoint.

## Agent workflow

Use one ChatGPT controller: establish scope and citation questions; read exact manuscript units;
choose the smallest permitted evidence action; assess support and attribution; challenge proposed
wording against the original context and evidence; revise once when useful or leave unresolved;
reconcile coverage and save for the researcher's decisions. Stop on unavailable access, repeated
no-new evidence, settled questions or the declared budget. Store concise questions, receipts,
outcomes and stop reasons, not hidden reasoning transcripts. The backend does deterministic
preparation, authorization, validation and storage; it does not silently invoke a paid model.

This follows the locally inspected course material: C3 pp54/61-62 (feedback, decomposition and
reflection), C4 pp56-57 (ReAct), C5 pp13/16/38/43 (small typed tools and role separation), C6
pp40/125/131-132 (structured current checkpoints), and C9 pp11/16 (trajectories, recovery and
efficiency). Extra personas are not an objective. Improvement over ordinary GPT is a hypothesis.

## Implementation ownership

- Root: this plan/shared panel contract, GitHub intake, composed review, release and native checks.
- UI sub-agent: self-contained responsive component, bridge interaction and client behavior tests.
- Workflow sub-agent: trusted document preparation, durable PDF/LaTeX review state, model-work
  contracts, exact evidence/proposal validation, researcher decision persistence and exports.
- Integration sub-agent: MCP Apps resources/transport, app-only authority, native file wrapper,
  build packaging, host capability spike and application composition.

Each owner edits its assigned files. Sub-agents use internal collaboration, not other Codex chats.

## Acceptance evidence

Test ordinary PDF, unchanged Overleaf ZIP (including archived TeX), and an ordinary GitHub repo.
Verify real in-chat rendering, usable error/partial states, exact evidence, persisted clicks,
reopening/restart, current-source invalidation and actual downloaded output. Compile the resulting
LaTeX project without repairs. Test ownership, revoked/missing UI capability, idempotent replay,
stale generations, extraction failures, malicious repository/archive input and unauthorized private
repositories. UI must work by keyboard and on narrow layouts; raw IDs stay internal.

Keep native engineering acceptance, controlled fixtures, real researcher acceptance and comparative
quality results separate. A matched later comparison uses the same manuscript, permitted sources,
visible model/settings and budgets against competent vanilla GPT; a separate same-tools comparison
isolates the proposed agent workflow. Report harmful edits, supported suggestions, completion,
researcher effort, latency and failures. Do not infer a win from an attractive panel or unit tests.

The actual ced1 native GitHub attempt imported five selected original files, retrieved the original
PMLR paper, saved three paragraph assessments and real app decisions. Its native download returned
`isError` and explicit standard-link delivery appended a return query rejected by the exact-ticket
route. Preserve that first failure. The v3 component uses ChatGPT's documented no-redirect extension
for direct artifact links; actual downloaded bytes and unrepaired compilation remain acceptance
gates, not conclusions from this compatibility fix.

## Initial download method

Later root-run ChatGPT trials of a GitHub project ZIP, PDF report, supplied-source ZIP and public
GitHub report again returned `isError` through advertised `App.downloadFile`. Explicit
`openExternal({href, redirectUrl:false})` then delivered the actual files, verified on disk. Those
first host errors remain evidence; `isError` alone does not identify cancellation, refusal or the
cause of failure. These are engineering observations, not researcher acceptance.

The trusted `ReviewHost` adapter now has optional `preferredDownloadDelivery()`. The ChatGPT
entry selects `direct` only when its documented `openExternal` helper is present; other MCP hosts
keep negotiated native-first delivery. The bridge applies this preference only after its existing
receipt and current-review validation, and only if direct-link delivery is available. Tool data,
model output and previous delivery failures cannot set or change the preference.

Each click still requests a fresh server receipt and attempts exactly one method. Direct delivery
keeps the exact issued URL with `redirectUrl:false`. A failed or refused request never triggers
another method automatically; existing explicit retry/direct recovery remains. Private receipt
metadata, URL checks, owner/version/source-generation fences and server single-use validation
are unchanged. The new initial selection needs root's actual native retest; controlled bridge
checks do not establish host delivery or downloaded-byte correctness for this candidate.
