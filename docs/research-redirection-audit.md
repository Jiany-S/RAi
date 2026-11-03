# Research redirection: repository and Sprint 3 audit

Initial snapshot: November 2, 2026 (Asia/Beirut), before creating the planning issues/PR.
Latest read-only refresh: November 4, 2026; see the final section for current states.
Read-only audit of repository state; CI/review results can change after this snapshot.
The redirection proposal is in [research-redirection.md](research-redirection.md).

## Main, worktree and review rules

- Repository: [Jiany-S/RAi](https://github.com/Jiany-S/RAi), private; default branch main.
- Fetched main: `b39bd55c6d5080f15acc8ad7d2035d984e2828d5`, merge of Sprint 3
  initialization [#50](https://github.com/Jiany-S/RAi/pull/50). Consolidated Sprint 3
  runtime is not on main. Main already includes frozen ScholarCatalyst and SciFact work.
- User checkout was clean on `codex/s3-delivery-integration`, head
  `e36dd2076f9da0109a8f5469ac771dddc846be0b`. Planning uses a separate worktree/branch
  `codex/research-redirection` based on main; no Sprint 3 commits are carried into it.
- Connected GitHub and local CLI authenticate as Jiany-S; existing Git author maps
  to Jiany-S on GitHub. Preserve that identity. The inspected delivery commit is
  unsigned; do not call it cryptographically verified. Email-verification lookup
  returned HTTP 404 for the current token scope; no scope expansion was requested.
- Main protection read directly from GitHub: strict `validate`, one approval,
  required code-owner review, stale review dismissal, conversation resolution and
  administrator enforcement. Main's CODEOWNERS file is still commented; active
  owner entries are proposed in #58. Thus configured code-owner enforcement and
  actual resolvable owners must be distinguished. No protection changes here.
- Follow CONTRIBUTING and the PR template: scoped issue, acceptance evidence,
  trust boundaries, failure matrix, Node 24/pinned pnpm format/verify and AI-assistance
  disclosure. No reviewer approval is inferred from bot checks or prior slice review.

## Every open PR at audit

`validate` is successful on all eight heads. Review states below are GitHub's
current aggregate, not an independent endorsement. No open PR was merged,
retargeted, edited or closed by this task.

| PR                                                                  | Head (short) / base                        | State       | Review            | Other check observation                 |
| ------------------------------------------------------------------- | ------------------------------------------ | ----------- | ----------------- | --------------------------------------- |
| [#51 identity/connections](https://github.com/Jiany-S/RAi/pull/51)  | `7dffab2` / main                           | Open        | Review required   | GitGuardian success                     |
| [#52 project memory](https://github.com/Jiany-S/RAi/pull/52)        | `735c78b` / main                           | Open, draft | Changes requested | GitGuardian success                     |
| [#53 workspace](https://github.com/Jiany-S/RAi/pull/53)             | `75c2e1a` / feat/project-memory            | Open, draft | Changes requested | GitGuardian success                     |
| [#54 Google provider](https://github.com/Jiany-S/RAi/pull/54)       | `fb5891b` / main                           | Open        | Approved          | GitGuardian success                     |
| [#55 Microsoft feasibility](https://github.com/Jiany-S/RAi/pull/55) | `572df3e` / main                           | Open        | Approved          | GitGuardian success                     |
| [#56 document boundary](https://github.com/Jiany-S/RAi/pull/56)     | `d61c7b6` / feat/google-drive-documents    | Open        | Approved          | GitGuardian success                     |
| [#57 hosting/MCP](https://github.com/Jiany-S/RAi/pull/57)           | `a75d2b0` / codex/identity-and-connections | Open        | Approved          | GitGuardian success                     |
| [#58 consolidated delivery](https://github.com/Jiany-S/RAi/pull/58) | `e36dd20` / main                           | Open        | Review required   | GitGuardian failure; CodeRabbit neutral |

#58's description and its
[merge audit](https://github.com/Jiany-S/RAi/blob/e36dd2076f9da0109a8f5469ac771dddc846be0b/docs/s3-pr-merge-audit.md)
report complete #51–#57 source histories, integration fixes for requested changes
and passing validation. Direct `git merge-base --is-ancestor` checks independently
confirmed all seven listed source heads are ancestors of `e36dd20`. A scoped
main-to-delivery diff found no changes under `evals/` or to the frozen paper,
SciFact and shared evaluation-contract documents. Prior slice approvals do not approve the combined head;
#52/#53's original heads still have their recorded findings. The current
GitGuardian failure is described there as historical interpolation-placeholder
incident 39321356 requiring normal triage. This planning pass did not independently
resolve the scanner incident and does not call the scan clean.

## Sprint 3 issues #40–#49

All ten remain **OPEN** in
[Sprint 3 milestone #3](https://github.com/Jiany-S/RAi/milestone/3), due November
15, 2026. These are existing GitHub assignments, not proposed RD ownership.

| Issue                                           | Current assignee(s)    | Scope / remaining acceptance boundary                                                                          |
| ----------------------------------------------- | ---------------------- | -------------------------------------------------------------------------------------------------------------- |
| [#40](https://github.com/Jiany-S/RAi/issues/40) | Jiany-S                | Managed identity/account/session lifecycle; actual staged account acceptance remains distinct from code/tests. |
| [#41](https://github.com/Jiany-S/RAi/issues/41) | Jiany-S                | Encrypted owned connected accounts, authority and revocation; approved provider lifecycle evidence required.   |
| [#42](https://github.com/Jiany-S/RAi/issues/42) | Jiany-S                | Hosted authenticated ChatGPT MCP; broader two-user/write/lifecycle acceptance remains open.                    |
| [#43](https://github.com/Jiany-S/RAi/issues/43) | AmzBG                  | Explicitly selected Google documents; approved live source journey required.                                   |
| [#44](https://github.com/Jiany-S/RAi/issues/44) | AmzBG                  | Eligible Overleaf linking/ingestion; subscription/account/resource-host gates explicit.                        |
| [#45](https://github.com/Jiany-S/RAi/issues/45) | AmzBG                  | Microsoft Selected-permission P1 investigation; tenant/permission support unverified, no broad-scope fallback. |
| [#46](https://github.com/Jiany-S/RAi/issues/46) | Jadjnm                 | Browser onboarding/review/workflows; actual staged integrated journey required.                                |
| [#47](https://github.com/Jiany-S/RAi/issues/47) | Jiany-S                | Core reviewed memory/integration; Amir sources/extraction and Jad frontend/testing are described roles.        |
| [#48](https://github.com/Jiany-S/RAi/issues/48) | Jiany-S, AmzBG, Jadjnm | Opt-in pg-boss synchronization, races/recovery/revocation and actual enabled worker evidence.                  |
| [#49](https://github.com/Jiany-S/RAi/issues/49) | Jiany-S, AmzBG, Jadjnm | End-to-end/security/governance/feature-freeze acceptance, independent sign-off.                                |

The #58 record reports a one-account browser login and an actual authenticated
ChatGPT project-list call at an older staging revision `9ce9940`; its newer fixes
are not reported deployed. That is recorded evidence, not a fresh live test here.
Populated project/write/two-user/revocation journeys, actual approved Drive and
eligible Overleaf, governance/retention and final sign-off remain outstanding.
Source access remains off and sync undeployed according to that record. Nothing
in the new research plan authorizes ingestion, deployment or acceptance closure.

## Existing evaluation architecture and protected experiments

Inspected shared types, runners, protocols, manifests and committed reports, not
private source datasets or held-out answer files.

| Existing component                                                                                | Established scope and planning implication                                                                                                                                                                                                                                                            |
| ------------------------------------------------------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `evals/types.ts`, `evals/runners/evaluate.ts`, `docs/evaluation-contract.md`                      | Input/expected separation, provenance/splits, fixed repetitions, strategy/configuration versions, typed terminal outcomes and sanitized all-attempt accounting. Semantic leakage still needs independent review.                                                                                      |
| `evals/metrics/ranking.ts`, Radar                                                                 | Pure ranking metrics and deterministic keyword baseline; ten invented Radar records are plumbing evidence only.                                                                                                                                                                                       |
| `docs/paper-benchmark.md`, `evals/benchmarks/paper-relevance/manifest.json`                       | Frozen ScholarCatalyst eight-core-project final pilot, keyword and BM25, pinned source/data licenses, eligible corpus dates and label isolation. Sparse judgments and no upstream development split limit inference. Existing final scores were already observed; they cannot become a tuning source. |
| `docs/scifact-supplement.md`, `docs/scifact-results.md`, `evals/benchmarks/scifact/manifest.json` | Separate original SciFact biomedical evidence retrieval, eight development/eight validation origins, train/dev component quarantine, unavailable person/temporal guarantees. Supporting/refuting evidence is not inspiration usefulness.                                                              |
| `docs/rai-lab-protocol.md`, Scout runners/replays                                                 | Frozen synthetic collaborator-fit task and explicit live/replay boundaries; model quality and genuine human usefulness remain separate from simulated traces.                                                                                                                                         |
| `docs/evaluation-plan.md`                                                                         | Grounded labels, versioning, failure denominators, cost/latency and human review principles already exist; future redirection adapter should extend rather than replace them.                                                                                                                         |

No protected experiment was rerun, relabeled, tuned or modified. Existing report
numbers are historical repository evidence and are not combined across tasks.
No paid frontier comparison is established by this audit. This documentation-only
branch changes no evaluation implementation, fixtures, labels, manifests or results.

## Audit reproducibility

Read-only sources: fetched `origin/main`; GitHub repository metadata; open PR
metadata/check rollups and all issue inventory (26 issues before RD additions,
with no equivalent RD tasks found); direct main-protection and milestone APIs;
CONTRIBUTING, CODEOWNERS, PR template, architecture/ADR/profile/Radar/evaluation
documentation and runner/type sources. Issue bodies #40–#49 and the integrated
delivery audit were reviewed. Main documents can lag unmerged implementation;
the table names which branch's evidence it uses.

Useful audit commands (recheck live state; output is time-dependent):

```sh
git fetch origin
git rev-parse origin/main
gh pr list --repo Jiany-S/RAi --state open --limit 100
gh issue list --repo Jiany-S/RAi --state all --limit 100
gh api repos/Jiany-S/RAi/branches/main/protection
gh api 'repos/Jiany-S/RAi/milestones?state=all'
```

The new milestone #4 and RD-01–08 (#59–#66) are planning-only and intentionally
unassigned pending contributor agreement. They do not reuse unfinished Sprint 3.

## November 4 refresh for RD-01 and RD-05

The initial snapshot above is preserved as history. Fresh fetch/API reads show:

- Main remains `b39bd55c6d5080f15acc8ad7d2035d984e2828d5`. Existing #51–#58 heads,
  draft/review states and check conclusions remain as recorded above. #58 is open,
  review required, `validate` success and GitGuardian failure. No new merge occurred.
- There are ten open PRs: the eight delivery slices above,
  [#67](https://github.com/Jiany-S/RAi/pull/67) and
  [#68](https://github.com/Jiany-S/RAi/pull/68). The research branch was clean at
  `f61d7ef540a327937c8ece370729159fd5059b70`, matching origin; it can be reused
  without overwriting newer teammate commits. This revision adds research only.
- #67 is still draft/review-required, with no human reviews. Its original
  [CI 41460815274](https://github.com/Jiany-S/RAi/actions/runs/41460815274) and
  GitGuardian checks completed successfully. The earlier local Docker/startup
  failures remain historical local evidence, not a failed remote CI result.
  CodeRabbit's draft-skip comment supplies no scientific or contributor review.
- #68 is Jad's workspace UI/browser-coverage contribution, head `88ede2f`, based
  on `codex/s3-delivery-integration` (#58), open and non-draft. Its `validate`
  and GitGuardian checks passed; no aggregate review decision is recorded.
  Its body reports broader browser testing and remaining UX/clock-skew limits.
  These are contributor-reported observations, not newly reproduced here; no
  UI/test fixture or frozen result displayed there was edited by this task.
- Every Sprint 3 issue #40–#49 is still open in milestone #3 with its existing
  assignments. No reassignment, acceptance closure or PR mutation is authorized
  by the research task. Milestone #4 has eight open RD issues and zero closed.
- Complete issue bodies #59–#66 were read. Primary #59/#63 and shared #61/#65/#66
  remain open/unassigned, proposed owners pending agreement. Dependencies and
  acceptance gaps are recorded in proposal section 11 and the RD-05 protocol.
- Current GitHub identity remains Jiany-S and the local author configuration is
  unchanged. Main protection still requires strict validate, one approval,
  code-owner review, resolved conversations and administrator enforcement;
  main's CODEOWNERS remains the commented placeholder. No rule is bypassed.

Read main's charter, evaluation plan/contract, ScholarCatalyst, SciFact and RAi-Lab
protocols and accepted ADRs 0001/0002/0004/0005/0007/0008. Main describes earlier
platform boundaries; unmerged delivery claims stay attributed to the PRs. This
task does not amend the charter, ADR decisions, existing evaluation runner,
frozen cases/labels/manifests or benchmark results. A proposed discovery study
does not supersede the accepted Scout workflow or authorize training.
