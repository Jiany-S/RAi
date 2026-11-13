# Selected Google Drive adapter

November 13 integration status: the candidate composes protected selection/manual
routes, extraction, owned storage and Google sync. A protected Picker token handoff
is prepared locally pending review; the actual Picker UI still needs integration.
Approved Cloud/account setup and live acceptance are not verified. See
[provider acceptance](provider-acceptance.md).
The original standalone-adapter notes below are not a claim that the whole
candidate remains uncomposed or that these local fixes have been deployed.

This is an optional server-side provider implementation for S3-04 / #43. It performs
real Google protocol operations when configured, but has only been verified with
offline fixtures. It is not mounted in main's API/UI, is not a credential store,
and does not establish production or staging acceptance. Identity, encrypted
connections, owned selections, extraction, document persistence and sync workers
must supply the integration boundaries below. No account, consent configuration,
secret, paid resource or live Google operation was used for this implementation.

## Consent and setup

The operator must first obtain approval for test accounts, data, model egress,
retention, backup deletion and spending. Configure a Google Cloud project with
Drive API and Picker API enabled; configure consent branding, audience and approved
test users. Register a confidential web OAuth client and the exact HTTPS callback
`/v1/connections/callback/google_drive` on the chosen RAi origin. Keep its secret in
the server secret manager. Configure the browser Picker API key with API and exact
origin/referrer restrictions and the same Cloud project number as Picker app ID.
No callback URL, client ID, API key, project number or secret is supplied here.

Request only `https://www.googleapis.com/auth/drive.file`. This scope is per-file,
but permits writes at Google; the consent UI must say that clearly. RAi's adapter
exposes reads only. Google login alone does not grant Drive access. Broader scopes
are rejected, including previously granted broad scopes in a token response. The
authorization request disables incremental scope accumulation, uses state and
S256 PKCE, and requests offline access and explicit consent. Test-mode token
expiration and any verification restrictions must be recorded from the actual
console/account; successful fixture refresh is not evidence of durable access.

`GoogleDriveConnectionAdapter` structurally matches PR #51's `ConnectionAdapter`:
`begin`, `complete`, `refresh`, and `revoke`. Its constructor takes `clientId`,
`clientSecret`, exact `redirectUri`, and optional injected `fetch`. Register its
allowed scopes as `{drive.file}` and its authorization origin as
`https://accounts.google.com`. Drive `about.user.permissionId` provides an opaque
account identifier without requesting an extra email/OIDC scope. The shared
connection service must bind state/verifier to the authenticated session, consume
the callback transaction once, encrypt credentials and serialize refresh with
revision/epoch compare-and-swap. The adapter itself has no durable state.

Picker requires a short-lived access token in browser memory. Deliver it only
through an authenticated, CSRF/Origin-protected, no-store response after checking
the active owned connection and exact scope. Never serialize refresh tokens or
client secrets, put tokens in URLs, use browser storage, or pass tokens to models.
The local `POST /workspace-api/connections/:connectionId/google-picker-token`
accepts only `{expectedEpoch}` and returns only `{accessToken, expiresAt}`. It
requires the source-access flag and normal browser session/Origin/CSRF checks,
limits requests to ten per minute and rejects unknown or excessive token expiry.
Credential refresh is followed by scope, epoch and stable revision/expiry checks;
the reported expiry is the provider's actual value. This is a deliberate narrow
browser exception, not a general credential endpoint or a live Picker acceptance
claim. Jad's Picker consumer must keep the token in memory, configure the approved
app ID/API key and restrictions, and never persist or record the token.
The shared connection service must invalidate local authority immediately on
disconnect before provider revocation. Google revocation can invalidate other
grants under the same Cloud project; explain that effect to the account holder.
Failed remote revocation needs a safe server retry and truthful pending status.

## Selection, reading and extraction boundary

`parseGooglePickerSelection` validates a `picked` callback with one to twenty
candidate IDs, rejects URL/path/option input, and deduplicates IDs. These are
untrusted candidates, never proof of ownership or a persisted selection. The
server must verify the authenticated owner's active connection and Google
app-file access with a metadata GET before persisting the explicit allowlist.
It must not trust browser owner/connection associations. Inventory is the server's
owned selections; this adapter never lists Drive, traverses folders or follows
shortcuts. Each folder child needs an individually authorized selection.

`GoogleDriveCandidateVerifier` provides that metadata-only verification through a
separate `DriveConnectionAuthority` port. Its `authorize` accepts only server actor
owner/connection/expectedEpoch and returns current epoch/accessToken after exact
scope/ownership checks. Call `verifyPickerCandidate({...connectionRequest,
candidateFileId}, {signal,budget})`; it requires Google's `isAppAuthorized`, matching
canonical ID, downloadable supported MIME and current epoch before returning
`verified` metadata. It never returns content or creates a selection. Rejected
folders/shortcuts/other MIME return `unsupported`; trash/denied access fails closed.
Persist the chosen association only after authenticated CSRF-protected user intent
and an atomic connection epoch check. Read operations still use selection IDs.

`GoogleDriveProvider` accepts a server-only `DriveAuthority` port:

```ts
authorize({ ownerId, connectionId, selectionId, expectedEpoch }, signal)
  => Promise<{ fileId, epoch, accessToken }>
```

Implement this port using the trusted actor, composite owned selection lookup,
active Google connection, exact scope check and shared connection service's
`credential` / `assertEpoch`. It must reload current selection and connection
authority on every call, not cache one initial permission check. `ownerId` comes
from the server actor; `fileId` comes exclusively from the server selection. Read
requests do not accept a browser-supplied file ID. Port errors become safe
`permission_denied`; stale epochs become `reconnect_required`.

Call `readSelected(request, {signal, budget, checkpoint?})`. The budget is shared
across metadata, content, consistency check and retries: total bytes up to 20 MB,
at most twenty HTTP requests, deadline at most sixty seconds. Choose lower
application/user limits; allow room for metadata within the byte ceiling. JSON
responses additionally have a 64 KB ceiling. Streams are counted without trusting
Content-Length; cancellation/deadlines also bound noncooperating injected ports.
429/503 and recognized Drive 403 quota reasons retry at most twice with bounded backoff/jitter or Retry-After; a delay
outside the deadline stops with `rate_limited`. No response bodies/exceptions are
included in safe errors. Redirects fail closed and all network hosts/paths are
constructed internally using exact HTTPS Google endpoints.

`ready` returns raw `bytes`, payload `mimeType` and canonical source metadata:
provider ID, Drive file ID, monotonic Drive `version`, source MIME/name, modified
time and observation time. Docs use fixed Drive export to `text/plain`; text and
PDFs use `alt=media`. Google response download/export URLs are ignored. Metadata
is read before and after content; a changed version/type or trash state rejects
the payload as `revision_changed`. Connection and selection authority are checked
before content, after content and before returning. A final transactional epoch
and selection check is still mandatory when committing durable output.

`ready` means payload available, not successful extraction. The shared extractor
must validate UTF-8, PDF magic/MIME, page/byte/time limits, scanned/no-text and
encrypted failures; retain source-linked line/page locators; never execute
content. Treat names/text as untrusted and escape them in the UI. Persist content
hash, extraction version/status, and revision/source provenance only after that
boundary succeeds. No PDF parser or document text is stored by this adapter.

## Sync and unavailable data

The explicit mode is `selected_revision_polling`. Checkpoints contain only a
versioned revision and a hash binding owner, connection, selection, epoch and
canonical file ID. They contain no credentials or document text. They are server
checkpoints, not browser authorization or signed proof, and must only be accepted
from an owned durable record. Malformed, incompatible or foreign checkpoints fail
with `cursor_invalid`; restart the selected scan after current authorization.
There is no Drive changes feed token to expire, no broad inventory cursor, and
no hidden schedule. Parent sync jobs choose opt-in schedules and persist one
document version plus checkpoint atomically; retries/duplicates use canonical
item+revision. A move keeps the same file ID and remains eligible only while
current selection and permissions allow it.

`unchanged` skips content for an equal revision after current permission checks.
Observed `trashed` returns `deleted` without content. Folder, shortcut and other
MIME types return explicit `unsupported` reasons without traversal or payload.
401 reports `reconnect_required`; 403 reports `permission_denied`; 404 reports
`not_found`, since it cannot prove deletion rather than loss of access. This is
separate from transient network/5xx `unavailable` failures so a source that is no
longer accessible can be invalidated without treating an outage as revocation. 410
reports `cursor_invalid`. The parent must mark denied/not-found/deleted sources
unretrievable and invalidate or quarantine derived content under the reviewed
deletion policy. Never preserve retrievability merely because an earlier version
was downloaded. Reconnect changes epoch and invalidates old checkpoints/jobs.

## Requirement and evidence matrix

| #43 requirement                                                | Implementation/evidence                                                                                                        | Remaining acceptance                                                                                    |
| -------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------ | ------------------------------------------------------------------------------------------------------- |
| Authorization code, S256, exact callback/state, refresh/revoke | `oauth.ts`; OAuth fixtures and callback/scope security cases                                                                   | Approved Cloud project, exact origin, console consent; real account flow and denied scope/expiry/revoke |
| Picker explicit allowlist, no broad inventory                  | Candidate parser; server-only selection authority; folder/shortcut/hostile-ID cases                                            | Parent owned selection repository, protected Picker route/UI and real Picker grants                     |
| Docs, UTF-8 text, text PDFs                                    | Fixed export/media; byte/MIME payload boundary; fixtures                                                                       | Parent shared extractor/page/locator checks and real Docs/PDF/text outcomes                             |
| IDs/revisions/provenance, duplicate/update/move                | Canonical metadata; before/after version checks; bound revision checkpoints; unchanged/update fixtures                         | Owned PostgreSQL unique version/association and atomic checkpoint commit; staged move/update            |
| Delete, permission failure, reconnect, stale cursor            | Explicit trash/unavailable/denied/reconnect; malformed/foreign checkpoint tests; authority race checks                         | Shared invalidation/retention and PostgreSQL races; staged delete/revoke with second user               |
| Bytes/time/retry/cancel/SSRF                                   | Shared operation budgets, fixed HTTPS hosts, redirect rejection, streamed accounting; outage/Retry-After/deadline/cancel tests | Chosen staging limits, worker consent/concurrency and operator monitoring                               |
| No writes or secret browser storage                            | Only GET Drive metadata/media/export and POST token/revoke; no storage or UI implementation                                    | Reviewer checks browser binding and safe logs/DTOs; real no-store responses                             |
| Real approved account and two-user isolation                   | Not attempted; all fixtures offline                                                                                            | Mandatory live same-revision acceptance; release incomplete until recorded                              |

Local checks: run repository TypeScript, ESLint/Prettier over owned paths, and
`vitest run tests/unit/google-drive.test.ts tests/security/google-drive.test.ts tests/failures/google-drive.test.ts --maxWorkers 1`.
Record actual results separately from staged evidence. These suites use no live
network, private documents, real tokens, provider account or paid inference.

## Official references checked October 26, 2026

- [Drive scopes and drive.file](https://developers.google.com/workspace/drive/api/guides/api-specific-auth)
- [Web server OAuth, offline refresh and revocation](https://developers.google.com/identity/protocols/oauth2/web-server)
- [Google Picker overview](https://developers.google.com/workspace/drive/picker/guides/overview)
- [Drive download and export](https://developers.google.com/workspace/drive/api/guides/manage-downloads)
- [Files resource: version, metadata and capabilities](https://developers.google.com/workspace/drive/api/reference/rest/v3/files)
- [About and its authorization scopes](https://developers.google.com/workspace/drive/api/reference/rest/v3/about/get)
- [Drive permission/quota errors](https://developers.google.com/workspace/drive/api/guides/handle-errors)

This source review supports the protocol choices, not a claim that an account,
institutional permission, deployed service or integration has been tested.
