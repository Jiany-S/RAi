# Microsoft 365 selected-read feasibility — S3-06 / #45

Research rechecked **2026-11-13** against Microsoft primary documentation. Owner:
**Amir / @AmzBG**; connection, credential and worker integration: **Jiany / @Jiany-S**.
The original P1 investigation used main `963e7c1`; this refresh adds an operator
handoff, not live-provider acceptance.

**Decision: externally blocked; Microsoft authorization, selection, ingestion and sync
remain disabled.** The user confirmed that account and consent setup is still needed.
No tenant, app registration, approved resource, administrator grant, token exchange or
actual Graph read has been verified. No adapter or capability schema is added: a schema
could describe the proposal but cannot establish account eligibility. P0 work takes
precedence; Outlook remains deferred, with no mail scopes.

**Blocker owner: Amir; integration coordinator: Jiany; external dependency: the
approved resource tenant's administrator and resource owner.** There is no observed
IT rejection: tenant setup and Graph access have not been attempted or verified.
Administrative approval is a prerequisite, not evidence that IT refused access or
that Selected reads are universally unsupported. Keep #45 open and blocked until
the applicable acceptance gates below pass.

## Minimal administrator handoff and acceptance checklist

Use this checklist with Jiany and the approved organizational tenant's administrator.
All boxes are currently unchecked. This handoff authorizes no account creation,
permission changes, token acquisition, purchases or ingestion by itself.

- [ ] **Amir + Jiany:** identify an already approved work/school test account,
      resource tenant and OneDrive for Business/SharePoint Online file owner. Confirm
      that the test account can read the file and that existing provisioning/license
      eligibility permits the test. Agree on one non-sensitive test file and one
      unassigned control file that the same user can read, without a parent grant to
      RAi. Keep actual tenant/resource identifiers in approved restricted records.
- [ ] **Jiany + tenant administrator:** approve the application registration and
      exact HTTPS Web callback, account audience and tenant authority. Record only
      sanitized configuration and policy outcome. An administrator with sufficient
      consent authority must grant delegated
      `https://graph.microsoft.com/Files.SelectedOperations.Selected`; separately
      approve `offline_access` if refresh is tested. No broad read, write or mail
      scopes, no `Files.Read.All` fallback, and never `Mail.Send`.
      [Permission entry](https://learn.microsoft.com/en-us/graph/permissions-reference#filesselectedoperationsselected).
- [ ] **Resource owner/administrator through separate approved tooling:** explicitly
      assign the RAi application ID `read` on the one test file, outside RAi's read
      connection. Retain the permission ID for cleanup. A file owner needs suitable
      provisioning-client authority as well as user rights; ownership alone is not
      a Graph scope. The documented management choices include `Sites.FullControl.All`,
      `Sites.Selected` plus parent `Owner`/`FullControl`, or
      `Lists.SelectedOperations.Selected` plus parent `Owner`/`FullControl`.
      RAi must acquire none of these provisioning privileges. Use the v1.0
      [file assignment endpoint](https://learn.microsoft.com/en-us/graph/api/driveitem-post-permissions?view=graph-rest-1.0)
      and [management requirements](https://learn.microsoft.com/en-us/graph/permissions-selected-overview#what-permissions-do-i-need-to-manage-permissions).
- [ ] **Amir + Jiany, only after setup approval:** capture a redacted authorization
      result and effective scope list through the trusted credential boundary; never
      paste a token or code. With only the approved scope/assignment, test Graph
      **v1.0** `GET /drives/{drive-id}/items/{item-id}` and the same item's `/content`.
      Record metadata `200`, conditional `304`, and content `302` plus bounded
      download outcome separately; do not assume all content responses are `200`.
      Prove both endpoints deny the unassigned control file even though the user can
      read it, and prove a second RAi user cannot select/read the first user's source.
      See the endpoint-specific uncertainty and redirect requirements below.
- [ ] **Amir + Jiany:** update only the approved test file; demonstrate a new revision,
      bounded extraction, owned persistence and idempotent replay. Test one serialized
      refresh if approved, plus invalid-refresh/reconnect and stale-job exclusion.
      Record fixture outcomes separately from real tenant outcomes; do not manufacture
      throttling or a provider incident to obtain live failure evidence.
- [ ] **Resource administrator + Amir:** remove the direct application assignment
      using its recorded permission ID, check for inherited access and run an approved
      narrow denial probe. Record observed status/error code and timing; do not claim
      instant provider revocation from logout or local disconnect. Separately verify
      local disconnect prevents reads/commits. Consent removal, if approved, is a
      tenant-administrator action; restore nothing without authorization.
- [ ] **Jiany release gate + Amir evidence owner:** record tested code revision,
      environment/date, account type, approved scope/role, endpoint version and
      sanitized pass/fail results. Enable only after the scoped read, isolation,
      update, refresh policy, redirect protection and revoke/disconnect gates pass.
      Otherwise retain **disabled / externally blocked** and name the missing step.

An IT response, if obtained, should be recorded as approved, denied or pending with
date, responsible role and sanitized reason. As of **2026-11-13**, that response and
all live evidence are **not supplied / unverified**. Personal Microsoft account
Selected support remains **unknown**, not an alternative approval path.

## Permissions and account matrix

The following permission values and admin-consent flags come from the
[Graph permissions reference](https://learn.microsoft.com/en-us/graph/permissions-reference).
`Yes` means the permission requires administrator consent; `No` does not override
a tenant's consent policy. Application permissions are excluded from RAi's proposal.

| Permission                              | Delegated admin consent                            | Application mode            | RAi decision                                                     |
| --------------------------------------- | -------------------------------------------------- | --------------------------- | ---------------------------------------------------------------- |
| `Files.SelectedOperations.Selected`     | **Yes**; ID `ef2779dc-ef1b-4211-8310-8a0ac2450081` | Yes; admin consent required | Candidate only, with per-file `read` assignment                  |
| `ListItems.SelectedOperations.Selected` | Yes                                                | Yes; admin consent required | Excluded: non-file list items unnecessary                        |
| `Lists.SelectedOperations.Selected`     | Yes                                                | Yes; admin consent required | Excluded: list-wide access unnecessary                           |
| `Sites.Selected`                        | No                                                 | Yes; admin consent required | Excluded: site-wide access unnecessary                           |
| `Files.Read.Selected`                   | No; work/school Office 365 file handlers v1.0 only | None                        | Invalid for direct Graph calls; never request                    |
| `Files.Read`                            | No; personal consent supported                     | None                        | Reads user files; exceeds selected-file boundary; never fallback |
| `Files.Read.All`                        | No; personal consent supported                     | Yes; admin consent required | Excluded, as are write/sharing/send permissions                  |

Selected consent is insufficient: a resource assignment and a valid scoped token are
also required. For delegated requests, application access intersects with the signed-in
user's permissions. The `read` resource role permits metadata and content reads.
Assignments below site level break inheritance, so the administrator must consider
unique-permission limits. [Selected permissions overview](https://learn.microsoft.com/en-us/graph/permissions-selected-overview).

| Account/resource                                                   | Identity sign-in possibility                             | Selected-read evidence and disposition                                                                                     |
| ------------------------------------------------------------------ | -------------------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------- |
| Entra work/school, OneDrive for Business or SharePoint Online file | Single-tenant or organizational multitenant registration | Documented Selected model; real tenant grant/read still unverified                                                         |
| Guest in a resource tenant                                         | Resource-tenant authority required                       | Guest access, policy and effective file permissions unverified; disabled                                                   |
| Personal Microsoft account / consumer OneDrive                     | Registration can permit personal accounts                | **Selected support unknown**: no positive personal-account Selected evidence established in the reviewed sources; disabled |
| Sovereign cloud or SharePoint Embedded                             | Separate configuration/product model                     | Outside this spike; disabled                                                                                               |

Registration audience controls sign-in eligibility, not Graph resource access. Candidate
staging configuration is a single approved organizational tenant, not a promise of
multitenant or personal support. Tenant policy may prevent registration or consent.
[Account types](https://learn.microsoft.com/en-us/security/zero-trust/develop/identity-supported-account-types).

## Authorization and explicit grant flow

Proposed connection flow uses authorization code with S256 PKCE, one-time state bound
to the authenticated RAi session, and an exact registered HTTPS **Web** callback.
The server redeems the code; credentials never reach browser storage. Use the approved
resource tenant authority; guest flow must target that tenant. Request only delegated
`https://graph.microsoft.com/Files.SelectedOperations.Selected`, plus `offline_access`
if separately approved for refresh. OIDC identity scopes belong to the managed identity
flow and are not permission to read files. Validate any ID token through that identity
boundary; do not decode an opaque Graph access token as identity proof. Microsoft
documents code/PKCE, exact redirect matching and `offline_access` refresh behavior.
[Authorization code flow](https://learn.microsoft.com/en-us/entra/identity-platform/v2-oauth2-auth-code-flow).

1. **Amir + Jiany:** identify the approved tenant/account, resource owner, app registration,
   exact callback and consent text. Keep secrets in the protected credential setup,
   never chat, issues, logs or Git. Do not begin a consent flow before these gates.
2. **Tenant administrator:** consent to the delegated Selected scope. Record a sanitized
   scope/audience/tenant evidence record; consent success alone must show no selected access.
3. **Resource owner/administrator, outside RAi's read connection:** select one approved
   file and assign RAi's application ID the `read` role. The v1.0 endpoint is
   `POST /drives/{drive-id}/items/{item-id}/permissions`; its input uses
   `grantedToV2.application.id` and `roles: ["read"]`. This creates an application resource
   assignment, not an app-only token grant. The endpoint documents work/school application
   assignments, whereas its personal-account row does not establish Selected support.
   [Create driveItem permission](https://learn.microsoft.com/en-us/graph/api/driveitem-post-permissions?view=graph-rest-1.0).
4. **Authority boundary:** RAi cannot mint that assignment with its read role. File
   permission management requires stronger authority, including documented parent
   `Sites.Selected`/`Lists.SelectedOperations.Selected` owner/full-control alternatives;
   delegated callers also need sufficient user rights. The separate administrator uses
   existing approved tooling. RAi acquires none of those provisioning permissions.
   [Permission-management requirements](https://learn.microsoft.com/en-us/graph/permissions-selected-overview#what-permissions-do-i-need-to-manage-permissions).
5. **Amir:** obtain trusted drive/item IDs from that assignment record, resolve metadata
   by ID, and show the approved file for explicit owned project selection. No drive-wide
   listing, URL crawling, sharing-link redemption, folder recursion or shortcut expansion.
   The app's local allowlist may further restrict the resource grant. A browser picker is
   not assumed to create a Selected assignment.

## Read and change-detection limits

The Selected overview describes file authorization independent of Graph path. However,
the current v1.0 [metadata](https://learn.microsoft.com/en-us/graph/api/driveitem-get?view=graph-rest-1.0)
and [content](https://learn.microsoft.com/en-us/graph/api/driveitem-get-content?view=graph-rest-1.0)
permission tables list `Files.Read`, not Selected. This is an endpoint-specific
verification gap, not proof that Selected reads fail. Actual metadata/content access
with only the candidate scope plus read assignment must pass before enabling it.
Both APIs document `If-None-Match` and `304` handling.

The [delta API](https://learn.microsoft.com/en-us/graph/api/driveitem-delta?view=graph-rest-1.0)
documents drive-root hierarchy enumeration and `Files.Read` as its least delegated
permission; it does not establish selected-file delta support. RAi therefore leaves
delta disabled. Neither a saved delta token nor `token=latest` makes a root request
selected-file-only. Do not request broader permissions to enable it. A future delta
design needs separately demonstrated scope isolation, bounded paging and checkpoint
recovery; a `410` cannot trigger an unbounded root rescan.

**Proposed alternative, not implemented:** bounded polling of the current local selection
snapshot through fixed `https://graph.microsoft.com/v1.0/drives/{drive-id}/items/{item-id}`
and the same identity's `/content`. IDs are encoded path segments, never caller-supplied
endpoints. Start with single files; reject folders, remote items and unsupported formats.
Store canonical `(tenant, driveId, itemId)`, opaque eTag/revision, source modification and
observation time, content hash and shared extraction version. Paths/names are display data.

The content endpoint returns a `302` to a short-lived preauthenticated URL; that URL needs
no bearer token. [Download response](https://learn.microsoft.com/en-us/graph/api/driveitem-get-content?view=graph-rest-1.0#response).
A future implementation must disable automatic redirects, validate an administrator-approved
tenant download-host policy and resolved public addresses, prohibit credentials/userinfo,
HTTP, private/link-local/loopback destinations and unsafe further redirects, and never
forward the Graph Authorization header. No universal host allowlist is invented here.
Never persist or log preauthenticated URLs; they grant temporary access. Download bytes,
content type and total time remain capped even when `Content-Length` is absent or false.
Missing verified host policy keeps content reads disabled.

The following are proposed RAi safety ceilings, not Microsoft quotas: at most 25 selected
files per connection, 5 items and 20 HTTP attempts per job (including refresh, redirects
and revalidation), 10 MiB per file, 20 MiB downloaded per job, one job per connection,
30 seconds total and 10 seconds per request within that deadline. Start with manual sync;
an explicit opt-in schedule is no more frequent than 15 minutes. Jiany must reconcile
these with shared worker limits; a tighter shared ceiling wins.

- Check owned account/connection, scope, selection, consent and revocation epoch before
  fetch, after refresh and before commit. A resumed job reloads the allowlist.
- Use `If-None-Match`; `304` still requires current authority checks. Read metadata again
  after download; changed revision discards bytes and leaves the checkpoint unchanged.
  Shared extraction stays bounded and never executes document code.
- Commit one owned version plus checkpoint atomically through shared persistence.
  A cursor contains selection generation, next selected-item position and committed
  per-item revision, never a provider URL or credentials. Restart replay is idempotent.
- `401` permits one serialized shared refresh within budget; invalid grant or another
  `401` requires reconnect. `403` or `404` makes the source unavailable and excludes
  derived material under shared deletion policy. A `404` alone cannot prove deletion
  rather than loss of access. Never follow it with broader discovery.
- `429` honors `Retry-After`; if the delay exceeds the deadline, pause and retain the
  checkpoint. Missing delay uses bounded backoff/jitter. `503`, cancellation and budget
  exhaustion preserve uncommitted state. Microsoft discourages frequent polling and
  documents these throttling controls. [Throttling guidance](https://learn.microsoft.com/en-us/graph/throttling).
- Full rescan means rechecking only the bounded current selection. Adding/removing a
  selection changes its generation; removal immediately prevents new reads and commits.

## Refresh, disconnect and provider revocation

Reuse the shared encrypted credential reference, serialized refresh/CAS and revocation
epoch design from S3-02; no new credential store or connector framework. Microsoft returns
replacement refresh tokens but does not automatically invalidate the previous token on
refresh. Destroy old material after successful replacement; treat refresh failure as
reconnect-required. [Refresh token behavior](https://learn.microsoft.com/en-us/entra/identity-platform/refresh-tokens).

Disconnect must immediately disable sync, bump local authority epoch, cancel jobs,
destroy local credentials and block stale commits. Provider revocation is a separate
administrator action; do not claim logout or deleting a local token revokes provider consent.
The administrator can remove Selected consent or the assignment. Record inherited grants
too: deleting a direct assignment is insufficient if another authorized parent still grants
access. [Selected controls](https://learn.microsoft.com/en-us/graph/permissions-selected-overview).
The v1.0 [delete permission API](https://learn.microsoft.com/en-us/graph/api/permission-delete?view=graph-rest-1.0)
uses `DELETE /drives/{drive-id}/items/{item-id}/permissions/{permission-id}` and only removes
non-inherited permissions; its permission table requires write authority. RAi's read
connection must therefore report provider revocation as **manual required**, owned by
the resource administrator, until a supported separate revocation path is demonstrated.
Never request write scopes to automate cleanup. Test provider denial after removal with
an approved controlled probe; distinguish that result from immediate local disconnect.

## Requirement and evidence register

All live rows below are **unverified / externally blocked**. Public-document research
does not satisfy the sprint's real-tenant acceptance. No runtime tests are claimed for
this documentation-only change.

| #45 requirement / gate                                 | Evidence now                                                         | Owner and next action                                                                                                                            |
| ------------------------------------------------------ | -------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------ |
| Code/PKCE; personal versus work/school; tenant consent | Primary-source matrix and proposed flow above                        | Amir + Jiany: register approved organizational app/callback; administrator confirms policy; keep personal support unknown                        |
| Tenant/resource/subscription eligibility               | No account setup or live resource evidence supplied                  | Amir + resource administrator: confirm provisioned approved OneDrive/SharePoint file, tenant policy and eligibility without purchasing anything  |
| Narrow Selected read and explicit selection            | Documented candidate, admin consent required; no resource assignment | Administrator: assign one file `read`; Amir: demonstrate permitted file and denial of unassigned sibling with no broad scope                     |
| Identity/version/extraction/owned persistence          | Design only; depends on shared document APIs                         | Amir + Jiany: implement against agreed S3-04 contracts after feasibility; prove owner isolation and durable idempotency                          |
| Update/delete/checkpoint/full-rescan                   | Bounded polling proposal; delta disabled                             | Amir: fixture update, lost access, deletion ambiguity, reconnect and cursor replay tests; then actual approved-file update                       |
| Refresh, invalid token, tenant/consent denial, quota   | No provider fixtures or acceptance yet                               | Amir + Jiany: test denial, wrong tenant, missing scope/grant, invalid refresh, 429/503, deadlines and byte caps before enabling                  |
| Disconnect/revoke and races                            | Proposed local epoch and manual provider action                      | Jiany: prove stale fetch/commit exclusion; administrator + Amir: revoke actual grant/consent and capture safe denial                             |
| Preauthenticated content download                      | Official redirect behavior; tenant host policy absent                | Amir + administrator: establish allowed download hosts and test SSRF, redirect, credential-leak and size protections                             |
| Real selection → ingestion → update → revoke           | Not attempted; feature disabled                                      | Amir: record approved staging revision, date, environment, account type, exact scopes/roles, outcomes and redacted evidence; Jiany gates release |
| Outlook stretch / external edits/sharing/send          | Deferred; no scopes or capability                                    | Revisit only after P0 and verified OneDrive; separate approval and consent, never `Mail.Send`                                                    |

Acceptance evidence must separate offline fixtures from actual tenant observations and
include a second user's denial. Tokens, authorization codes, document bodies, private
URLs and preauthenticated download URLs must never enter the evidence register. Manual
upload is a separate workflow and cannot be called a verified Microsoft integration.
