# Selected-source ingestion boundary

November 13 status: [provider acceptance and team handoff](provider-acceptance.md)
is the current code/access/owner checklist. The integration candidate composes
protected Google/manual routes, owned memory authority and opt-in Google sync
behind the source-access flag. The protected Picker token route is prepared locally
pending review; actual Picker UI and Overleaf token/Git/document/worker composition
remain incomplete. Microsoft stays disabled. No live provider acceptance is claimed.

October 30 integration update: generated migrations 0008–0010, the live runtime
adapter and opt-in worker are described in [delivery integration](s3-delivery-integration.md).
The independent-slice/proposal notes below record the original boundary; deployment
and real provider acceptance remain unverified. The detailed slice/proposal notes
below describe the earlier standalone PR; use the current handoff and delivery
integration document for composed capabilities.

This is the server-side implementation and integration proposal for Amir's
Sprint 3 work: #43, #44, the #45 investigation, and provider contributions to
#48/#49. It is not installed in the production application. The approved test
accounts and consent setup are still needed, as confirmed by Amir on October 26.
No live provider acceptance, hosted browser journey, or quality evaluation is
claimed by these tests. Fixtures must never be registered as live providers.

## Implemented boundary

`src/documents/service.ts` composes the Google candidate verifier/selected reader,
bounded extractor and owned repository. Its actor comes from trusted authentication.
Strict request schemas reject submitted owner fields. Server configuration must
explicitly choose `googleMode: 'live' | 'fixture'`; credentials remain in the
server-only connection service. Google reads use only `drive.file` and selected
canonical IDs; there is no whole-drive inventory or implicit folder traversal.

The service inventories selections, verifies and selects a Google candidate,
synchronizes one selected file, imports a manual project ZIP, reads a current
owned document and removes a selection. Every operation requires a cancellation
signal and absolute deadline, capped at sixty seconds. Google dispatches have
tighter byte/request/time budgets; stale checkpoint recovery restarts only that
authorized file once, within the operation deadline. Durable checkpoints advance
only with a successful document commit.

The local follow-up hides an older stored Drive revision when a confirmed newer
download cannot be extracted. History and last-successful checkpoints are retained;
enabled association revisions advance to fence already-dispatched old commits.
A delayed failure cannot hide a concurrently committed equal/newer revision.
The worker reports extraction failure as partial, retains opt-in consent and
allows fresh scheduled recovery within daily budgets. Token-expired metadata
lookups may reach credential refresh; ordinary content reads and commits still
require an unexpired, active owned grant. These changes are local pending review.

Google Docs export to UTF-8 text; PDF bytes go through the shared extractor. The
extractor validates UTF-8, bounds input to 10 MiB, output to 128 KiB and PDF pages
to fifty, and records content/raw hashes, extractor version and half-open UTF-16
text offsets. PDF locators name physical pages. Encrypted PDFs and scanned/empty
documents have explicit failures; truncated text/pages carry `partial` status
and warnings. Consumers must preserve those warnings. Text remains untrusted,
including instructions or markup it contains. No model or OCR is invoked.

PDF parsing uses pinned PDF.js inside a disposable worker thread with a fixed
trusted program. Deadline/cancellation terminates the worker. Network, document
scripts, rendering, external fonts, XFA and WASM are disabled. JavaScript heap
limits are 128 MiB old generation / 16 MiB young generation / 4 MiB stack;
these are **not** a hard limit on process RSS or all native allocations. Hosting
must enforce process memory/concurrency limits before accepting untrusted live
uploads at scale.

The Overleaf Git reader validates an exact Cloud project URL and uses an explicit
`IsolatedGitHost` port. Its required disk/process/network isolation has no
production binding yet. An unrestricted local Git subprocess is not a valid
implementation. Manual ZIP parsing is available independently and remains
`manual_zip` / `mode: manual`, with archive SHA-256 revision and individual path
provenance. It neither creates an Overleaf connection nor proves Git eligibility.
All files are validated/extracted before persistence begins. Each file's version
and checkpoint commit is atomic; a later failure reports a partial batch with
completed documents and a safe failure code rather than claiming all-or-nothing
batch success.

## Owned persistence and shared review contract

`src/documents/postgres.ts` is exercised against real disposable PostgreSQL.
`docs/proposals/selected-documents-storage.sql` is a proposal, not an applied
migration. It depends on #51's owned users/connections. Jiany remains the sole
migration integrator; this change does not generate or edit applied migrations,
snapshots or the migration journal.

- Canonical documents are unique by owner, provider, connection and provider item.
  An explicit owned project selection refers to a stable document UUID. Immutable
  versions preserve remote revision, hashes, original/provider MIME, normalized
  MIME, optional path, extraction status and observation/modified times.
- Reads reload active account, owned project/selection, active connection and its
  current epoch. Unselected, unavailable, expired, revoked and old-epoch content
  cannot be read through this repository. Confirmed permission loss or a Google
  404 hides cached content and clears associated checkpoints; temporary outages
  are not reported as deletion. Physical retention/purge and backup policy remain
  an explicit release decision.
- Version persistence and checkpoint advancement share one transaction. Duplicate
  immutable revisions cannot change their content hashes. No provider request or
  extraction is performed while database locks are held.
- Global lock order is project, user, optional connection, selection, document.
  `lockCurrentInTransaction(client, actor, {projectId, selectionId, documentId},
signal)` provides #52's source-authority bridge in the caller's already active
  transaction. It never opens a second transaction or commits the review. The
  caller must set statement/lock deadlines and own rollback/commit. Use the same
  transaction for source validation and human fact acceptance.
- **Contract decision for Jad:** a manual upload has `connectionId: null`, provider
  `manual_zip`, epoch zero. #52 currently requires a connection UUID. Review that
  DTO before installing the bridge; do not invent an Overleaf connection for a
  manual upload. Preserve provider kind, extraction status/warnings and provenance
  in the UI/retrieval adapter, and reject unavailable or stale source authority.

Raw SQL access to historical versions is not a public retrieval interface. The
runtime role should have SELECT/INSERT, never UPDATE/DELETE, on immutable version
records. Jiany must install and validate the migration/privileges on fresh and
upgraded databases before production registration. These tests do not claim RLS.

## Integration order and remaining release gates

1. Review #50/#51 shared contracts and fix confirmed connection lifecycle findings.
   Merge the identity/connection boundary before wiring dependent live adapters.
   Register Google's structural `begin`/`complete`/`refresh`/`revoke` adapter only
   with exact allowed scope and authorization origin from `docs/google-drive.md`.
2. Jiany integrates the reviewed document schema and runtime privileges. Jad and
   Amir agree on the nullable manual-source DTO and same-transaction review bridge.
3. Add authenticated same-origin request adapters and UI through the shared
   workspace. Enforce session, account status, CSRF/Origin, strict input/byte limits
   and safe errors. The Picker token response must be authenticated, `no-store`,
   short lived and memory only. No refresh token/client secret reaches the browser.
   There is currently no source route, ephemeral-token route or browser Picker
   installed by this change; no UI footage can establish that missing journey.
4. Overleaf needs an explicit protected token-link contract. #51's OAuth callback
   shape must not masquerade as Overleaf OAuth. The form stores the token only via
   the credential service, independently persists the selected project allowlist,
   and uses a reviewed isolated Git host. Real project credentials must not be
   submitted in GitHub/chat. See `docs/overleaf-ingestion.md` for host requirements.
5. #48 consumes reference-only jobs and these provider checkpoints after explicit
   sync opt-in. Reload selection/account/connection epoch before fetch and commit;
   expose paused/partial/failed/reconnect states truthfully. This service starts
   no worker, recurring job or implicit sync schedule.
6. Obtain approved staging accounts and consent/data/retention/egress decisions.
   Run the real Google Docs/PDF/text, update/move/delete, revoke/reconnect and
   second-user isolation matrix. Test an eligible Overleaf Git project and changed
   commit, then the manual alternative. Record sanitized revision, time, scope,
   environment and observed outcome; capture browser footage once the real UI is
   connected. Never publish provider content, credentials or callback codes.
7. Microsoft 365 remains disabled pending the Selected-permissions endpoint and
   tenant evidence in `docs/microsoft365-permissions.md`. No broad-scope
   fallback or Outlook implementation is installed.

## Reproducible engineering evidence

Run with Node 24 and the pinned pnpm lockfile. Targeted suites cover real synthetic
archives/PDF parsing, malicious paths/URLs/config, scope and authority races,
timeouts/cancellation, real PostgreSQL ownership/version/checkpoint transactions,
and orchestration with explicit provider fixtures. On Windows the PostgreSQL
helper may create a fresh loopback-only native PostgreSQL 18 cluster; elsewhere
it creates a disposable PostgreSQL 17 test container. Neither reads `.env` nor
connects to an existing user database. No account credentials or live inference
are needed. Exact run results belong in the PR validation evidence.

All three provider documents contain provider-specific requirement/evidence
matrices. These engineering checks establish the tested behavior only; #43/#44
live acceptance and the joint #49 release journey remain open.
