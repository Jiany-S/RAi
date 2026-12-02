# Current repository consolidation

December 1, 2026. [PR #174](https://github.com/Jiany-S/RAi/pull/174) is the single
integration candidate targeting main. The earlier [November 29 audit](history/repo-consolidation-2026-11-29.md)
preserves the disposition of the original 54 PRs and 70 issues.

## Canonical branch

Use `main` after #174's normal protected merge. Until then use
`codex/dec5-release-consolidation`, the head of #174. Do not continue the superseded stack
or treat a local integration branch as an already merged release. Required checks,
an approving code-owner review and resolved conversations still apply.

The December 1 integration preserves every commit from these ten PR heads through
ordinary merges. Superseded PRs close only after the combined candidate passes CI.
Closing them records containment, not product acceptance or approval of old claims.

| PR   | Retained head                              | Work retained                                                                              |
| ---- | ------------------------------------------ | ------------------------------------------------------------------------------------------ |
| #174 | `d33b3d9a2182282b1f63bea989ea37f07c0a54bf` | Prior foundation, owned projects, source review, evaluator and cleanup                     |
| #175 | `c27d41cd0a7e5b059ef87dc2c6a5777f58efa304` | Authenticated review journey, warnings, independent evidence paging and saved reports      |
| #176 | `98097561aadbb574e81fb399e25470ce391125d7` | Jad's retrieval-study capture, provenance checks, scoring and offline rehearsal            |
| #177 | `b9cb030f5ea37e12450f3dafa5403af9361a579f` | Assertion review and experimental comparison controller                                    |
| #178 | `dd82f5f6527887154a2e5448f47294dffad7079f` | Controller checkpoints and full report export                                              |
| #179 | `17a53f9b811bb70a9233c7530640660d06e09908` | Fresh-paper comparison records, including failed attempts                                  |
| #180 | `2155b916e6786a8cf588e50db0cc0558d48b27ce` | Lean source reads, evidence receipts and paragraph review                                  |
| #181 | `bcc5a24894bdb0ec3b0ecc125e7ed54c63722c59` | Selected evidence preparation, immutable artifact provenance and owned HTTP journey checks |
| #182 | `8b9673b56e922c309aba6f21bb07bd39b62bda07` | Typed discovery, bounded acquisition/PDF adapters and frozen v8 results                    |
| #183 | `199e87b161ce4d960c45735361f0ce972bca0020` | Missing study replies remain in planned attempts on supported Node 24 versions             |

The original main checkpoint was `e8b759fb7ade06942848a02051d199e6e1ec9625`.
The integration keeps that ancestry, collaborator attribution and the original branches.
No force push, rewritten study history, altered branch protection or generated approval is part
of this cleanup.

## What was cleaned

- Moved 27 Radar/Inbox/Scout planning and validation documents into
  [the historical platform archive](history/platform/README.md), updating local links.
- Removed 21 empty `.gitkeep` placeholders, including unimplemented feature skeletons and
  placeholders in directories that already contain real code. No implementation was deleted.
- Replaced the obsolete Sprint 1 repository map with [the current map](repository-tree.md),
  repaired the legacy environment instructions, and made the release branch and owner board explicit.
- Retained all evaluation code, first outputs and negative results. Private `.tools` evidence,
  secrets and other worktrees are outside this cleanup. Frozen measured-run pins remain historical;
  a new execution must pin the integrated code again.

The integration also repairs reviewed correctness defects: stale drafts at asynchronous
controller dispatch/publication boundaries, retired acquisition diagnostics serving text,
inaccessible old-draft checkpoints exhausting current report storage, and selected lookup text
remaining hidden after it was already fetched. Source/config line-ending rules make future
execution hashes consistent across Windows and Linux. The original v5 lockfile hash is retained
and labeled as raw Windows CRLF bytes, alongside its canonical Git-blob hash.

## Remaining product work

The six active issues remain [#141](https://github.com/Jiany-S/RAi/issues/141),
[#150](https://github.com/Jiany-S/RAi/issues/150), [#144](https://github.com/Jiany-S/RAi/issues/144),
[#145](https://github.com/Jiany-S/RAi/issues/145), [#112](https://github.com/Jiany-S/RAi/issues/112)
and [#146](https://github.com/Jiany-S/RAi/issues/146). Their acceptance work is not closed by integration.

The eight-tool evaluator, thirteen-tool local source profile, experimental acquisition ledger
and hosted owned-review profile retain distinct contracts. The acquisition ledger is not an
authenticated source grant and is not silently registered as a hosted tool. Selected-source
wiring, actual-account acceptance, whole-draft PDF review and researcher adjudication remain
explicit work. See [the delivery plan](delivery-plan.md).

The [v8 acquisition result](citation-review-acquisition-v8-results.md) failed its predefined
quality and efficiency gates. Keep the retrieval repairs and simpler competent-reviewer guidance;
this consolidation supplies no new evidence of superiority over GPT.

## Validation and merge record

Use Node 24+ and pnpm 10.32.1. `pnpm format` and `pnpm verify` are the release checks;
the latter includes PostgreSQL integration, Python study tests, offline evaluation, build and
Docker rehearsals. The combined-head result and exact pushed-head CI are recorded on #174.
Local checks do not replace its required approving review. Main becomes current only when
GitHub records that protected merge. Normal auto-merge is enabled; it still waits for the
required approving review and checks. The preliminary `9ad60e9` candidate passed full local
`pnpm verify` (2,203 non-integration, 100 PostgreSQL and 22 Python tests, plus offline/build/container
checks) and exact-head Linux CI. The final #183 integration receives focused study/rehearsal
checks and a fresh full Linux CI run; #174 records those exact-head receipts.
