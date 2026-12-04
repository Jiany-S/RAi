# Pending PR compatibility, December 4

The isolated `codex/pending-pr-compatibility-20261204` branch composes the current
review, intake and study candidates without merging or closing their protected-main
PRs. It is a reviewable integration reference, not an approved release or measured run.

| PR   | Included head                              | Current independent review needed                                                                              |
| ---- | ------------------------------------------ | -------------------------------------------------------------------------------------------------------------- |
| #184 | `f1ebd992c93ff9430f5e51c8a6e32eec94e23229` | Amir reviews the Jiany-authored limit composition and measured-route preflight fix; Jad owns study agreements. |
| #186 | `c83be298b717be4a8d758ee35590e8d961e9b049` | Amir reviews the complete workspace, including the Jiany-authored polling fix.                                 |
| #187 | `abedb90b987174689b953ac46717a17859350ab4` | Jad or Amir reviews the consolidated ordinary ZIP/PDF and save workflow.                                       |
| #194 | `9dbeb54b58e1f93dcc0076fd077114f8cd942b23` | Jad or Amir reviews the native app; native/Plus/publication acceptance remains separate.                       |

#191 and #196 are merged by preserved ancestry into #187. The #184/#186 pair was
already resolved and fully validated; this branch resolves their additional overlap
with #187/#194.

## Resolutions and checks

- `src/review-ui/service.ts` preserves the hosted source-file option and all three
  preparation/batch limits, the shared selected-evidence contract, source composition,
  and the workspace's per-claim/session evidence budgets.
- `src/mcp/citation-review-main.ts` retains the authenticated shared `--serve` mode,
  its public-source fixture and the empty-bibliography synthetic `--uncited-fixture`.
  Actual child-process/HTTP/MCP tests start both fixture modes, inspect the seeded
  source export, enforce authentication and browser-origin refusal, and verify one
  session store across two clients. The synthetic fixture retains its empty original
  bibliography until a separate operator acceptance.
- Both failure-matrix additions remain present. Latest published native boundary,
  grouped/conditional `endinput` and download-preference changes are preserved.

The final composed code passes 222 focused tests across 13 files, including the
real shared-server cases, source-file and paragraph/batch caps, polling races,
owned-source/save behavior, native layout/bridge/template boundaries and measured
freeze preflight. TypeScript, lint and formatting are checked separately. These
are controlled engineering checks; full aggregate verification of this combined
tree remains required before integration. Existing per-PR CI and earlier full
local runs retain their original source pins.

The final #194 documentation correction at `9dbeb54` has the same runtime source
as CI-verified `7c17887`. It correctly attributes the public-GitHub findings trial
to `4e22c2f`; the other original native artifacts remain pinned to `365177d`.

After independent peer approvals, merge the candidates through normal protection,
refresh the remaining dependent heads and compare these preserved resolutions.
Recheck the final source tree and required CI after any such merge. No paid model
call, private manuscript, study attempt, semantic adjudication, identity change or
deployment was performed for this compatibility branch.
