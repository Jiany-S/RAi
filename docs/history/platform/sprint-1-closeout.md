# Sprint 1 closeout — 2026-10-18

Status update — 2026-10-21: the coordinator accepted the completed engineering/demo scope and
closed [issue #8](https://github.com/Jiany-S/RAi/issues/8), superseding its administrative wait
for all independent sign-offs. Amir's recorded review remains distinct from Jad's unrecorded
closeout sign-off; no missing approval is implied. The historical evidence and review gaps below
are preserved. See [Sprint 2 initialization](sprint-2.md) for the current audit and handoff.

Review baseline: main `f1ea96a`, including reviewed/merged [PR #17](https://github.com/Jiany-S/RAi/pull/17)
(Radar manifest/deduplication and model-fence handling) and [PR #18](https://github.com/Jiany-S/RAi/pull/18)
(disposable engineering rehearsal). Jiany's closeout branch is `codex/sprint-1-closeout`.
Development checks below ran with uncommitted closeout changes; they are not claimed as clean-main
executions. [Closeout PR #19](https://github.com/Jiany-S/RAi/pull/19) identifies the committed tree.
Its initial commit `84e7fee` also passed the fresh-checkout
[full CI and offline rehearsal](https://github.com/Jiany-S/RAi/actions/runs/39114306369).

## Audit and changes

All production workflow bindings are installed. Projects, EML associations, drafts and internal
review decisions persist in PostgreSQL. No email sending is available. The audit found:

- Project/email demo children still reloaded the combined operator `.env`. All demos now share the
  selected-agent credential launcher: no dotenv reload, review credential, other actor or cloud key.
  A constructor-level regression protects that boundary in addition to the environment-helper test.
- Unbounded test-file concurrency starved a nested offline CLI process on this Windows host. The
  first full run had 362 passing tests and one 10-second child-start failure; that case passed alone.
  Worker concurrency is now capped at four (or available CPUs). Test deadlines were not increased.
- Charter, repository tree, sprint dependencies and failure/evaluation notes still described merged
  components as pending. They now describe the implemented workflows and the actual evidence gaps.
- Docker Desktop again hit its stale inference socket. Its stopped runtime directory was preserved
  as `run.rai-stale-20261018-084742`, recreated, and Desktop restarted. Existing images, volumes,
  user `.env` and user database were preserved; no factory reset was used.

## Executed validation

Host: Windows, Node **24.21.0**, pnpm **10.32.1**, Docker Linux Engine **28.4.0**,
PostgreSQL **17-alpine**. Logical commands used the portable Node/pinned pnpm JS entry point.

| Command                                   | Actual result                                                                                                      |
| ----------------------------------------- | ------------------------------------------------------------------------------------------------------------------ |
| `pnpm install --frozen-lockfile`          | Locked dependencies installed; no lockfile change                                                                  |
| `pnpm verify`                             | Typecheck/lint/format, 364 default tests, 45 real-PG integration tests, four-case synthetic smoke and build passed |
| `pnpm demo:rehearsal`                     | Passed disposable compiled REST TCP/MCP stdio chain and negative checks                                            |
| `pnpm demo:rehearsal --live`              | Passed separately; real anonymous OpenAlex evidence below                                                          |
| `pnpm eval:radar`                         | Passed synthetic ranking/metric plumbing; no research-quality claim                                                |
| `docker build -t rai:sprint-1-closeout .` | Passed locked multi-stage production image build                                                                   |

Total automated tests: **409**. PostgreSQL coverage includes migration replay, ownership, durable
EML deduplication, reconnect persistence, proof/decision races, version/hash/expiry/edit/reissue
invalidation, cancelled locks and rollback. Default provider faults use labeled doubles.
The smoke evaluation's 4/4 integer parity cases measure plumbing, not research quality.

Offline rehearsal completed at 08:57:50 UTC on `1abe1a9` plus closeout changes (16,268 ms).
The separately requested live rehearsal completed at 08:59:42 UTC on the same base (20,667 ms).
Both used disposable data and printed safe evidence only. Missing authentication returned 401;
foreign ownership 404; missing EML authorization attestation 400; unavailable pretrained inference
`PROVIDER_UNAVAILABLE` without template substitution; absent send route 404. Injection content
remained untrusted and pending. A synthetic trusted-human fixture recorded rejection and replay
returned `APPROVAL_REPLAYED`; that fixture is distinct from the actual operator decision below.

### Live OpenAlex evidence

Explicit `live`/`openalex` mode, three recommendations, complete/no warnings, zero retries,
API-reported `costUsd: 0.001`. This is API metadata, not a claimed invoice or model cost.
Only the public synthetic microscopy profile was sent. Paper links:
[W2120650681](https://openalex.org/W2120650681),
[W2140927567](https://openalex.org/W2140927567),
[W2745101843](https://openalex.org/W2745101843).
No Bedrock model was invoked.

### Fixture reproducibility

SHA-256 hashes normalize CRLF to LF; do the same before comparing on Windows.

| Fixture                                  | SHA-256                                                            |
| ---------------------------------------- | ------------------------------------------------------------------ |
| `evals/fixtures/project-profile.json`    | `643ddc07df56c8f4e279d6c79361e15e9afb280ff3bfe413bc8e6412196a0a91` |
| `evals/fixtures/openalex-synthetic.json` | `74f5fefede4d646b56aec1dad36f38260cac561c0fbbd6eb37e14ae9faaaaa84` |
| `evals/fixtures/eml/research.eml`        | `a6819b4e8fc8ab8295cdd6e2cb4490b3a8943faea70ba0953005645dd8473080` |

The rehearsal records its own hash (`1f3ebf075b692d6534e8a6680cd96e918e54d8cd261eaabdb8a4fc27dd96dcdd`
for these runs), commit, runtime and dirty-tree flag. See the versioned
[ranking dataset manifest](../../../evals/datasets/paper-relevance/manifest.json) for label provenance.

## Built application image

`docker build -t rai:sprint-1-closeout .` completed successfully. Image ID:
`sha256:100022fffa1729cc3f62ef31de25f7569749ca216719aa307c475c8fb4c4ce11`.
The unpinned `node:24-bookworm-slim` base resolved to Node **24.22.0** in this build; this differs
from the host's **24.21.0**. Both satisfy the repository's Node 24 requirement.

At **09:08:34 UTC**, an isolated Testcontainers helper launched this image and fresh PostgreSQL 17,
ran `node dist/db/migrate.js` inside the app container (0000–0003), and obtained HTTP 200 from
`/health`, `/ready` and actual offline REST Radar. Runtime UID was **1000**, not root.
The app-image REST plus host compiled MCP chain created a profile, returned fixture Radar evidence,
imported/deduplicated EML and persisted an offline-template pending draft. Both older project/email
demo entry points also passed with the restricted MCP launcher. This was a built-image test,
separate from the earlier host-Node rehearsal with containerized PostgreSQL.

The local helper used generated in-memory auth and disposable database credentials, a loopback
ephemeral app port and `host.docker.internal` for app-to-test-DB connectivity. Docker exec applied
the migration; it did not use the user's Compose DB or `.env`. App and disposable DB containers
were removed afterward. The sanitized local record is `.tools/container-rehearsal-result.json`.
This validates image launch/workflows; it does not imply production auth/TLS or paid model access.

The existing local Compose app was unhealthy because `rai-postgres-1` was stopped. After the isolated
test, `docker start rai-postgres-1` and `docker compose up -d --build --wait` restored the preserved
development stack. `docker compose exec -T app node dist/db/migrate.js` applied the reviewed additive
migrations successfully. Both services were healthy and `/health` and `/ready` returned 200 at
approximately **09:12 UTC**. The PostgreSQL volume and existing `.env` were retained. The local app
was left running on loopback port 3000; this was a development refresh, not production deployment.

## Actual operator decision

The synthetic pending draft was displayed in full, with version/hash/expiry, by the compiled review
CLI in a TTY. Its exact content and hash were also shown in this chat. Jiany explicitly selected
**Reject internally**; the assistant relayed `REJECT` to that waiting CLI. This is an assisted user
choice, not an autonomous decision or an independent expert review. The relayed CLI choice demonstrates the
end-to-end review path and is not evidence that the TTY check resists an automated driver.

- Project: `5b15c221-27fb-4f8d-b6f1-3b3df2c6f0aa`; draft: `2338ecad-0349-47c7-babb-acf491ade267`.
- Content SHA-256: `10eeca8cee690a384a76769cb426654c158f397527d5042d1362cd2691acb3b9`.
- Decision: `b8ebde83-efbc-4683-afa0-9cc9b53307f5`; persisted `rejected`, `delivery: internal_only`,
  independently reread at **09:06:43 UTC**.

The helper read the pending draft and held a disposable DB open; it did not issue a proof. Only the
interactive CLI issued/consumed the proof after the explicit choice. Generated credentials were
owner-restricted and never printed. The application and disposable database were stopped and the
private credential file removed afterward. There was no email transmission or paid inference.

## Reproduce and review

From a clean checkout with Node 24/pnpm 10.32.1 and Docker Linux containers:

```sh
pnpm install --frozen-lockfile
pnpm verify
pnpm eval:radar
pnpm demo:rehearsal
# Separate explicit network run with public synthetic inputs:
pnpm demo:rehearsal --live
```

For a persistent local operator demonstration, follow the README launch/migration commands,
run `pnpm demo:workflows`, then `pnpm drafts:review <project-id> <draft-id>` in the operator's
terminal. Review is deliberately interactive; a clean checkout cannot automate a person's choice.
For the app image, README documents `docker compose up --build -d --wait`, explicit migration and
`docker compose down`; use a new disposable project/database when reproducing closeout evidence.

## Sprint review and limits

Jiany's #2/#3 software work is implemented; reviewed teammate components and #18 supply the
shared rehearsal. The internal operator rejection above completes its human-choice demonstration.
The report, demo plan, rubric, architecture, contracts, threat/failure and evaluation documents form
the sprint engineering review. Teammate authorship is retained. GitHub shows Jiany's submitted
reviews on #17/#18; it does not show a teammate approval on #15. Amir's Codex-assisted closeout
inspection is recorded in the [2026-10-20 review](amir-sprint-1-review.md). Jad's independent closeout
inspection remains pending; no teammate sign-off is fabricated.
Both verified collaborators were requested as reviewers on #19. Issues #6/#7 now record their
completed component acceptance; #2/#3 close with #19. Shared #8 remains open only for the independent
team review/sign-off responsibility; its software, offline/live and actual user-choice evidence is
complete. The coordinator cannot submit a teammate's review for them.

Local bearer auth, an interactive TTY and owner-only bootstrap files assume a trusted workstation.
A TTY is not biometric identity; an agent with filesystem/DB access remains trusted. The combined
bootstrap `.env` is operator-only, not a vault. Scoped DB roles, institutional OAuth/TLS,
retention/deletion, consent governance and deployment approval remain future work.

No research-quality claim is made: Radar's ten-work labels are synthetic and author-written;
expert labels, held-out comparisons, calibrated thresholds, real-model quality and Scout remain
outside completed Sprint 1 evidence. No course-specific disclosure form/poster submission was
provided. Development/review were AI-assisted; the team must apply its course submission rules.
Raw development logs and ephemeral helper outputs remain ignored under `.tools`; no credentials,
real email or private research content are committed.
