# RAi project direction

RAi is a citation-review plugin for researchers writing papers. The current direction is recorded
in #141, `docs/project-charter.md`, and `docs/citation-review-architecture.md`. Presentation is
December 5, 2026. Older Radar/Inbox/Scout and opportunity-discovery plans are historical/reusable
infrastructure, not the current product backlog. Missing-citation review is central.

The canonical delivery board is #141 and `docs/delivery-plan.md`. One RAi identity serves the thin
hub and ChatGPT. Authorized uploads may create owned projects; this is not manuscript approval.
Jiany owns #150 (host/interface/release), Amir #144 (owned evidence/source integration) and #112
(annotation/pilot), and Jad #145 (measured comparison/report). #146 retains bounded PDF guidance;
the first complete source-ZIP journey precedes connector breadth. PDF extraction is implemented;
bounded PDF text/page citation review is implemented; hands-off full-paper native acceptance
remains unpassed. See `docs/submission-readiness-20261205.md` for current evidence.
Use `docs/repo-consolidation.md` for retained commits and superseded/deferred PRs. Work from the
canonical release candidate/main after merge, not a closed historical feature stack. Keep the
existing eight-tool evaluator, thirteen-tool local source profile and hosted owned-review profile
explicitly distinct until a versioned integration and its checks actually connect them.

## Product boundaries

- ChatGPT reasons; RAi prepares bounded draft context, retrieves evidence, validates provenance,
  tracks coverage, and previews edits. Do not add implicit backend model calls to the host path.
- Keep identity, access scope, semantic support, and researcher acceptance separate. Non-discovery
  is not fabrication; unavailable text is not contradiction. Quote checks do not prove semantics.
- Assess every issued paragraph explicitly. Coverage is not issue resolution or literature
  completeness. Changed drafts invalidate old batches/evidence/previews/decisions.
- Model tools cannot create human approval. The operator panel is a separate local channel, not
  proof of physical human presence. Never disguise fixture decisions as real user feedback.
- Local stdio/loopback development is not an authenticated hosted ChatGPT plugin. Do not expose
  the anonymous local panel publicly or claim remote ownership/durability before wiring/tests.
- Initial editable input is selected LaTeX/BibTeX. PDF reference extraction does not establish
  whole-paper review or full-text support. Respect source versions and actual inspected text.

## Engineering and validation

Read `CONTRIBUTING.md` and the relevant issue before changing code. Keep domain code independent
of transports/providers; inject interfaces, use strict TypeScript and static safe error codes.
Use isolated `codex/` branches, preserve teammate work/history, and keep PR dependencies explicit.
User authorization to merge does not waive main's required checks or approving code-owner review.
Never manufacture approvals or route your own changes through another author's PR to bypass review.

Use Node 24+ and pnpm 10.32.1 (`packageManager` is pinned); system defaults may be older/newer.
Default dev/start launch the citation-project host; the local citation MCP uses mcp:dev/mcp:start.
Historical platform commands use the legacy: prefix and are not the current product backlog.
Run `pnpm format` and `pnpm verify`; the full check needs Docker/Linux containers. Run focused
behavior/failure tests during development and report exact skipped/failed checks. The offline
walkthrough is `pnpm demo:review`; `pnpm review:mcp` starts stdio plus a loopback panel.
`--live --citation-command=cite` explicitly enables public metadata and a generic LaTeX template;
it does not run a model or certify a venue style. See `docs/citation-review-plugin.md`.

## Research, cost, and handoff

Read `docs/citation-review-research.md` and `docs/citation-review-evaluation.md` for error taxonomy,
baselines, controls, and evidence levels. Keep development/validation/held-out paper families
separate. Freeze prompts/tools/model/provider/data/budgets before held-out runs. Do not claim
superiority from synthetic tests, cached replay, removed-citation recovery alone, or an API smoke.

Total shared project spending must remain below USD 100 including previous costs. The current
supplied OpenRouter allocation is USD 11, not a spending target. No paid inference in CI or the
default plugin path. A paid run requires explicit model/pricing, a shared persistent ledger with
verified prior spend, bounded steps, and actual/unknown cost accounting. Never reset unknown costs
to zero or silently change providers. Secrets and private drafts stay outside Git and logs.

Use `docs/repo-consolidation.md` and `docs/delivery-plan.md` for current PR/issue decisions.
The earlier `docs/citation-review-pr-disposition.md` remains historical reuse analysis.
Update contracts, failure matrix, threat model, and rubric evidence
with behavior changes. Keep this project focused on a defensible researcher workflow.
