# Amir's Sprint 1 closeout review — 2026-10-20

Review of [PR #19](https://github.com/Jiany-S/RAi/pull/19), head
`91294ac097544fc1a47e9b10cd7f38a327f419a8`, merged as
`0cf471b46a62af08f2005f5aff1faf954446f3cd`. Compared the closeout against `f1ea96a`.
This is a Codex-assisted review performed under Amir's instruction and published through AmzBG.
It records Amir's assigned contribution to [shared issue #8](https://github.com/Jiany-S/RAi/issues/8);
it does not impersonate an independent human/expert review or Jad's sign-off.

## Outcome and scope

No blocking finding in the reviewed closeout scope. No production code correction was needed.

- Reviewed all three demo launchers and the shared credential/transport helper. The older project
  and email demos now use the selected-agent allowlist, without an `--env-file` child argument that
  would reload operator secrets. Review/other-owner/cloud credentials are excluded. Constructor-level
  and environment-level regression checks cover this boundary. Local filesystem/DB access remains
  explicitly trusted; this does not claim isolation from a privileged local agent.
- The worker cap is bounded by available CPUs and four workers, and does not increase test deadlines
  or weaken workflow/database cancellation. It addresses contention from nested CLI/MCP processes.
- Reviewed the architecture, charter, sprint, failure, evaluation, rubric, credential and closeout
  documentation against the installed workflow composition and existing tests. Fixture retrieval,
  real retrieval, simulated review fixtures, reported operator choice and quality evaluation remain
  distinct. The author-written synthetic Radar labels are not represented as expert/held-out data.
- Confirmed the closeout changes do not alter applied migration SQL or the dependency lockfile.
  The implementation still has no email-send capability, new paid-model call or deployment action.

## Independent checks

Fresh local validation used the clean merged tree `0cf471b`, Windows, Node **24.15.0**, pinned pnpm
**10.32.1**, Docker Linux Engine **29.8.2** and disposable PostgreSQL **17-alpine**.

| Check                                   | Result                                                                                              |
| --------------------------------------- | --------------------------------------------------------------------------------------------------- |
| TypeScript / ESLint                     | Passed through the initial `pnpm verify` run                                                        |
| Local `pnpm verify`                     | Stopped at strict LF formatting because Git checked out CRLF text; not claimed as a full local pass |
| `prettier --check . --end-of-line auto` | Passed read-only; no source cleanup or formatting rewrite performed                                 |
| All five Vitest projects                | **409 tests passed in 43 files**, including 45 PostgreSQL cases                                     |
| Synthetic smoke / `eval:radar`          | Passed; plumbing checks only                                                                        |
| `tsc -p tsconfig.build.json`            | Passed                                                                                              |
| `node scripts/rehearse-workflows.mjs`   | Passed with compiled REST TCP and MCP stdio, synthetic data and a disposable database               |
| PR #19 head CI                          | [Passed](https://github.com/Jiany-S/RAi/actions/runs/39114455782); GitGuardian passed               |
| Merged main CI                          | [Passed](https://github.com/Jiany-S/RAi/actions/runs/39114572144), including the offline rehearsal  |

The independent rehearsal completed at **09:52:59 UTC** on 2026-10-20 with `workingTreeDirty: false`.
It returned explicit offline/complete retrieval, deduplicated authorized synthetic EML, persisted a
synthetic-fixture internal rejection, and refused replay. Negative checks returned 401 for absent
authentication, 404 for a foreign owner, 400 for missing EML attestation, `PROVIDER_UNAVAILABLE` for
unconfigured pretrained inference, and 404 for the absent send route. Injected instructions stayed
untrusted and the template draft remained pending; no send/proof-issuance tool was available.

LF-normalized fixture hashes and the rehearsal hash exactly matched the coordinator's closeout:
profile `643ddc07df56c8f4e279d6c79361e15e9afb280ff3bfe413bc8e6412196a0a91`,
papers `74f5fefede4d646b56aec1dad36f38260cac561c0fbbd6eb37e14ae9faaaaa84`,
EML `a6819b4e8fc8ab8295cdd6e2cb4490b3a8943faea70ba0953005645dd8473080`,
runner `1f3ebf075b692d6534e8a6680cd96e918e54d8cd261eaabdb8a4fc27dd96dcdd`.
The sanitized local record remains ignored at `.tools/amir-closeout-review-rehearsal.json`.
The user's `.env`, existing database and source files were preserved.

## Evidence limits and shared handoff

Jiany's built-image validation, separate live OpenAlex execution and explicit operator-selected
rejection are recorded in [the coordinator's closeout](sprint-1-closeout.md). This review inspected
those committed records and their scope; it did not independently rerun that app-image build/live
request or witness/recreate the historical operator choice. The new rehearsal's review fixture is
clearly simulated and is not presented as another actual human approval.

Amir's requested closeout inspection/sign-off is complete for this engineering scope. Jad's
independent closeout inspection remains to be recorded, so shared issue #8 should remain open until
the coordinator confirms the team review is complete. Expert labels, held-out/model quality, scoped
production auth/DB roles, governance/retention and course submission requirements remain the separate
limits already documented by the coordinator. Passing engineering checks does not establish them.
