# ChatGPT-native citation review prototype

## Problem and intended result

A researcher should attach a manuscript PDF or LaTeX project ZIP, or provide a GitHub manuscript
repository, and review the results in ChatGPT. The ordinary path must not require a dashboard,
project IDs, offsets, JSON, developer source preparation, or copied review prompts.

This prototype starts from `fb6c8ceb75e0f2563f8cf63f51a035e50fc21593`, the existing normal-Overleaf
candidate. Main's protected merge/review requirements remain separate. Existing worktrees and
private research artifacts are preserved. Other user chats are not contacted.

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
