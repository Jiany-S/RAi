# Provider acceptance and team handoff

Updated November 13, 2026. Amir owns providers/extraction (#43–#45) and provider
evidence for #48/#49; Jiany coordinates connections, migrations, deployment and
workers; Jad coordinates browser UX. No live provider acceptance was performed
for this update. Local fixes are not yet published or deployed.

## Code, integration and external dependencies

| Area                | Implemented in the integration candidate                                                                                                                                                                                                    | Remaining work / owner                                                                                                                                                                                                                                                                            |
| ------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Google Drive / #43  | OAuth, exact `drive.file`, metadata-verified candidate IDs, bounded Docs/text/PDF reads, extraction, owned storage, protected source routes and Google sync composition. Protected Picker token handoff is prepared locally pending review. | Jad/Jiany: review token handoff and integrate actual Picker UI. Jiany/operator: approved Cloud project, app/Picker configuration, consent/test users and data policy. Amir: real same-revision acceptance. A manually entered candidate ID is not a Picker demonstration.                         |
| Overleaf / #44      | Isolated-host reader and bounded manual ZIP import. Local follow-up supports fixed remote `HEAD` for both current `main` and legacy `master`.                                                                                               | Amir/Jiany: protected token linking and owned Git/document/sync composition. Deployment/security owner: hard-bounded Git host. Account owner: approved eligible project. These include **code gaps**, not only external account restrictions.                                                     |
| Microsoft 365 / #45 | Feasibility investigation; runtime remains disabled.                                                                                                                                                                                        | Jiany coordinates tenant/app/account, administrator consent and a resource owner's separate app `read` assignment; Amir verifies exact endpoint and negative controls. No observed IT refusal or personal-account compatibility is claimed. See [Microsoft handoff](microsoft365-permissions.md). |
| Sync / #48          | Explicit opt-in Google jobs, ID-only payloads, owned epoch/selection checks, atomic checkpoints and visible states.                                                                                                                         | Jiany: reviewed worker revision, roles/initialization and deployment; Amir: update/revoke/restart evidence. Jad's #70 addresses database/application clock skew and is an explicit local verification dependency with his commit preserved. Neither PR is merged on GitHub.                       |
| Release / #49       | Offline engineering checks; earlier hosting record establishes one-account browser login and an authenticated empty MCP read.                                                                                                               | Same-deployment two-user/provider lifecycle checks, governance/retention/backup decisions and actual teammate release review remain pending.                                                                                                                                                      |

The November 1 hosting record names deployed image `9ce9940`; reviewed candidate
`e36dd20` is separate. Neither proves these local follow-ups are deployed. Verify
the actual revision before testing. Keep source access off and workers undeployed
until the applicable gates are met; do not create accounts, permissions or paid
resources merely to turn a pending row green.

The published `e36dd20` head passes `validate` but still fails GitGuardian's
security check. Its existing Generic Password incident links to
`src/cli/provision-staging.ts:58` in commit `21cafa8`; that location references a
supplied password variable rather than a literal credential. This inspection
does not resolve the incident. Jiany must inspect the actual dashboard evidence
and record the appropriate disposition before merge; do not infer either a
confirmed leak or security approval from this local validation.

## Preflight before live acceptance

1. Jiany records the approved commit/image, HTTPS environment, migration/runtime
   roles and worker revision. Preserve normal review/merge protections; runtime
   must not use the migration owner's database connection.
2. The owners approve two RAi test users, disposable synthetic provider documents,
   minimum permissions, purpose, egress, retention, deletion and backups. Google/
   Microsoft **sign-in** is not Drive/Graph consent.
3. Resolve the provider's code/setup gates above. Enter secrets only through
   protected configuration. Never publish tokens, cookies, CSRF values, client
   secrets or credentials in issues/chat/Git, screenshots or model context.
4. Enable only the approved provider/test scope, with sync initially off and no
   paid model configuration. Missing capability means blocked, not a fixture
   fallback, broader scope or unrestricted Git subprocess.

## Google live cases — all NOT RUN in this update

- Authorize exact `drive.file`; explain it is write-capable at Google while RAi
  exposes reads only. Deny/cancel consent and verify no source content is created.
- Use the real Picker to select a Docs document, UTF-8 file and text PDF. Verify
  exact versions, observation/modified times, hashes, locators and partial status.
  Do not substitute the candidate-ID form for Picker acceptance.
- Try unselected files, folder/shortcut children and another user's connection,
  selection/document/project IDs. No private content or token may be returned;
  an app-level grant covering more files cannot expand the project's allowlist.
- Repeat unchanged sync, update and move a file: deduplicate unchanged data,
  write one new version, reject old in-flight commits, advance checkpoints only
  with durable content. A checkpoint hit still needs current owned authority.
- Change a selected source to invalid UTF-8 or encrypted/scanned PDF content.
  After confirming the new revision, old text and accepted facts must stop being
  current. Keep history and the old successful checkpoint. Restore a valid later
  version, sync and explicitly re-review before using its facts in workflows.
- Exercise expired-token refresh, refresh failure, permission loss, trash/delete,
  disconnect/reconnect and account disable. Temporary outage is neither deletion
  nor a successful empty result.
- Capture selected/denied/loading/partial/reconnect UX with approved synthetic
  content. Redact account/file identities; do not publish raw HAR or token dumps.

## Overleaf and manual ZIP — live Git NOT RUN

- First supply a reviewed protected token form and explicit project allowlist.
  Tokens may cover other projects; keep them inaccessible. Do not invent OAuth
  or account-wide discovery. See [reader requirements](overleaf-ingestion.md).
- Prove hard disk/inode, memory/CPU/process, output/transfer, network, deadline
  and process-tree cleanup bounds with native hostile probes. Mock host tests or
  periodic directory-size checks do not demonstrate OS enforcement.
- Read an actual eligible project at a pinned commit. Repeat without duplicates;
  change a permitted source and observe the new commit once. Verify remote `HEAD`
  compatibility without adding user-supplied refs or arbitrary Git options.
- Exercise wrong project/user, revoked token, reconnect and cancellation/commit
  races. No hooks/builds/scripts/symlinks/submodule/LFS expansion or external write
  may execute.
- Separately test manual ZIP and malicious archive failures with explicit manual
  hash/path provenance. Upload success is not proof of Git eligibility.

## Shared sync and release

- Keep schedules off before opt-in. Check ID/epoch-only jobs, duplicate delivery,
  restart/outbox behavior and owner/provider limits. No hidden paid-model schedule.
- Confirm unextractable new content yields visible `partial / EXTRACTION_FAILED`,
  preserves opt-in consent, and allows a fresh attempt **within remaining daily
  budgets**. Do not replay the invalidated selection snapshot and accidentally
  disable consent. Cancellation, authority loss and outage remain distinct.
- Pause/disconnect/delete during queued/running jobs: no late writes or false
  last-success update. Verify quota pauses, bounded retry and manual recovery.
  Review #70's clock-skew fix separately.
- Check source-backed review/workflow freshness for both users and the actual
  browser/MCP journey on one deployed revision. An empty project-list read is not
  a populated-project, write-scope or isolation test.
- Preserve incomplete rows. Only actual authorized observations close mandatory
  acceptance; CI, this checklist and local fixtures cannot.

## Sanitized evidence record

Record issue/test ID, UTC time, exact web/worker revision, environment, provider,
`live`/`manual`/`fixture` provenance, granted-scope category, expected/observed
outcome, pass/fail/blocked/not-run, safe error/status and reviewer. Retain counts,
failures/skips and a private evidence reference where required. Use synthetic
aliases and redacted screenshots. Unknown stays unknown; no fabricated approval
or expert usefulness judgment belongs in this record.
