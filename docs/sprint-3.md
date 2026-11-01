# Sprint 3 — Platform Completion & Connected Research Workspace

Target: **October 26–November 15, 2026**, Asia/Beirut. [Milestone 3](https://github.com/Jiany-S/RAi/milestone/3).
Initialization audit: **October 25, 2026**, main `963e7c1faf14e5f78ebedd04ca7c95f50612aff5`.
This is a three-week student sprint and the final major platform-development sprint before
scientific evaluation, optimization and training. This document specifies future work;
initialization deploys no service and verifies no live integration.

November 1 delivery ownership update, following Jad's review on #50: Jiany owns
S3-08 core persistence, review/retrieval contracts and integration, with Amir owning
the source/extraction boundary. Jad owns the frontend, visuals, browser/end-to-end
tests and the UX portions of S3-09/S3-10. Existing commit authorship is preserved.
Current implementation and staging evidence are in
[the delivery runbook](s3-delivery-integration.md); the audit below records the
initialization snapshot rather than current release acceptance.

## Audit and Sprint 2 reconciliation

- All repository issues and open PRs were enumerated through GitHub. Planned Sprint 1
  issues #1–#8 and Sprint 2 issues #22–#28 are closed; accepted implementation PRs are
  merged. The only open PR at audit was [#39](https://github.com/Jiany-S/RAi/pull/39),
  by Jad, for [documentation follow-up #38](https://github.com/Jiany-S/RAi/issues/38).
- Reviewed #39's complete eight-file documentation diff, including the closeout and demo.
  It accurately distinguishes engineering/replay evidence from real-model usefulness.
  No runtime, schema, dependency, dataset or scoring change was found. Its head
  `e0ab4d4c2d5d78d40b6acbf31ae43d9af93c7991` passed
  [CI 40110263193](https://github.com/Jiany-S/RAi/actions/runs/40110263193): 665 unit,
  12 e2e, 61 security, 119 failure and 58 PostgreSQL tests (915 total), static/format
  checks, 4/4 synthetic smoke, build and compiled REST/MCP rehearsal.
- #39 has **no recorded PR reviews or approval**. Green CI and a CodeRabbit summary do
  not supply teammate approval. It remains unmerged under the coordinator's conditional
  merge instruction. #38 and #39 belong to Sprint 2; the milestone stays open for this
  documentation closeout. Close #38 and milestone 2 only after an authorized, approved
  merge and a final check for other remaining work. This does not reopen #22–#28.
- Sprint 1's implementation issues are complete and its milestone was administratively
  closed. REST enumeration and GraphQL both show no open issues/PRs in that milestone,
  despite its stale REST `open_issues: 1` counter. No missing historical independent
  review is invented; the counter is not treated as evidence of unfinished implementation.
- Authenticated GitHub identity is **Jiany Samara / @Jiany-S**; configured local Git
  identity is `Jiany-S <jianysamara@gmail.com>`. GitHub collaborator permissions verify
  @Jiany-S (admin), @AmzBG and @Jadjnm (push). Assignments below are accountable owners,
  not claims of their agreement or review. The initialization PR is the contract review
  point; do not describe migration/provider proposals as team-approved until recorded.
- [Main CI 40100164437](https://github.com/Jiany-S/RAi/actions/runs/40100164437) is green
  at `963e7c1`. Existing TypeScript/Node 24, Fastify, PostgreSQL/Drizzle and shared MCP
  business logic remain. Projects have UUID ownership, source facts and atomic versions.
  Scout persists owned runs, steps, rankings, response/presentation/feedback records via
  migration 0004. Radar and authorized manual EML/Inbox drafting/internal review are installed.
- HTTP still uses configured development bearer mappings; stdio MCP fixes an actor at
  process launch. There is no browser workspace, hosted identity, provider credential
  store, connected-source importer or remote MCP transport. `src/jobs/queue.ts` is an
  explicit pg-boss factory; it starts no workers or schedules. `/ready` checks the DB,
  not applied schema or provider readiness. The Docker image is a backend starting point.
- Newly relevant gates: `main` is unprotected (GitHub protection endpoint returned 404);
  CODEOWNERS is a commented placeholder. Runtime/migration/review DB privilege separation
  is unfinished. The review CLI secret must remain unavailable to web/MCP/worker processes.
  Existing retention policy explicitly blocks real-data collection until approved.
  No hosted security or provider approval can be inferred from the passing local suites.

## Product scope, priority and UX journey

**P0** is the mandatory connected-platform journey: owned account/session, secure connection
storage, real selected Google Drive access, eligible Overleaf linking, reviewed project memory,
browser execution/results/feedback, visible opt-in sync, HTTPS staging and authenticated ChatGPT MCP.
**P1** is Microsoft 365 OneDrive, dependent on consent and remaining capacity; Outlook read-only
is stretch. **Blocked** is a separately recorded state for verification, tenant access,
subscription, billing or account/workspace restrictions; blocking a P0 gate means incomplete
acceptance, not a silent downgrade. **Deferred**: public SaaS launch, analytics dashboard,
mailbox sending, external edits/sharing, full GraphRAG/new graph DB, multi-agent rewrite,
SFT/DPO/RL, model training and baseline changes.

A professor lands on a clear sign-up/login screen, signs in with Google/Microsoft or the
managed email option, and sees an empty personal workspace. A short setup flow explains
each service's permissions, connects it, shows real status and lets the professor select
documents/projects. They create a Project Profile, review source-linked fact suggestions,
resolve conflicts and explicitly accept updates. A project page launches Research Radar,
Academic Inbox and Collaborator Scout, shows evidence/uncertainty, drafts and results, and
collects explicit feedback. Connection settings show enabled sync, last success, failures,
reconnect and disconnect controls. A concise ChatGPT setup page guides authenticated linking
and reports the actually tested account/workspace restrictions. Empty/error/loading/denied
states are usable on mobile and keyboard. Avoid an oversized analytics dashboard.

Inbox's P0 source remains authorized manual EML; connecting Drive or Overleaf does not grant
mailbox access. Demonstrate Inbox against that EML plus the approved project context. Drafts
remain internal. The browser can display drafts and feedback without acquiring the CLI's
human-review issuance authority. A future browser approval design needs separate explicit
review; this sprint must never expose a reusable review secret or let an MCP tool mint proof.

## Proposed managed identity and hosting decisions

Select **Auth0 Universal Login** as the proposed managed identity provider, subject to the
S3-01/S3-03 staging compatibility spike. It offers managed account lifecycle and social
connections with a standards-based authorization server. Propose Google and Microsoft sign-in,
plus provider-managed verified email/password and recovery; RAi never handles passwords.
Email OTP is an alternative only after tenant/email-delivery support is demonstrated.

| Candidate | Initialization assessment                                                                                                                    | Decision gate                                                                                                                                              |
| --------- | -------------------------------------------------------------------------------------------------------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Auth0     | Preferred for its managed login/account lifecycle and explicit MCP integration guidance; avoids building credential security in RAi.         | Tenant feature availability, resource/audience compatibility, actual ChatGPT client flow, email delivery and affordable student capacity must be verified. |
| Cognito   | Viable managed alternative, especially given the existing AWS model integration. AWS documents authorization-code PKCE and resource binding. | Verify Microsoft/Google federation, recovery UX and actual ChatGPT client provisioning; do not assume OIDC alone proves MCP interoperability.              |

The Auth0 preference is an engineering proposal based on documented capabilities, not a
benchmark or deployed comparison. Recheck both against demonstrated social/email UX, recovery,
PKCE/resource/client-registration support, tenant availability and cost in the S3-01 spike.
AWS references: [PKCE authorization endpoint](https://docs.aws.amazon.com/cognito/latest/developerguide/authorization-endpoint.html)
and [resource binding](https://docs.aws.amazon.com/cognito/latest/developerguide/cognito-user-pools-define-resource-servers.html).
Do not spend the sprint implementing credential security.

Auth0-specific MCP support has tenant/feature gates; its official
[Auth for MCP announcement](https://auth0.com/changelog?version=v202447) describes Early Access.
The official [resource/audience compatibility guidance](https://support.auth0.com/center/s/article/mcp-audience-error-with-auth0)
requires checking the Resource Parameter Compatibility Profile. Verify actual tenant capability,
not a generic OIDC claim. First try a securely provisioned static ChatGPT OAuth client where
supported; use CIMD or DCR only when the provider and client support them. If the spike fails,
record evidence and revise the provider decision before parallel code depends on it; do not
build a home-grown authorization server or imply a feature is generally available.

Propose **Render staging**: one long-lived Docker web service serving the browser and Fastify
API on the same origin, plus `/mcp`; managed PostgreSQL in the same region/private network;
one separately started worker from the same codebase using **pg-boss in PostgreSQL**. There
is no new queue/database service. The same-origin browser boundary simplifies cookies/CSRF.
Render supports [Docker web services](https://render.com/docs/web-services) and
[continuous background workers](https://render.com/docs/background-workers); this is a fit
assessment, not deployment evidence. Prefer this small container topology over introducing
short-lived request handlers for MCP streams and queue polling. Confirm streaming timeouts,
no proxy buffering, cancellation, DB TLS/pooling, always-on capacity and backup retention in staging.

Jiany must confirm region, institutional data permission, spending cap and hosting accounts
before provisioning. Paid compute/DB/worker and backup requirements need an explicit budget;
no prices, subscriptions or infrastructure were purchased in initialization. Use managed TLS,
hosted secrets and a separate envelope-encryption wrapping key with versioned rotation; do not
store that key in PostgreSQL. Prefer a managed KMS if approved; otherwise document/test the
staging secret-store threat model. Separate DB migration, runtime and review permissions;
apply migrations once as a controlled release task, with restore/rollback instructions.

## Identity and data contracts for review

These are proposed v1 boundaries, to become strict bounded TS/Zod schemas in implementation.
Preserve `Actor.subject` as an immutable internal UUID and existing Project/Profile/SourceReference,
workflow, usage, run, presentation and feedback contracts. Actors never come from model/tool/body fields.

| Boundary        | Proposed record and invariant                                                                                                                                                                                                                                                                                                                                                                                                                                                               | Owner                                |
| --------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------ |
| User            | Internal UUID, lifecycle status/times; separate identity link unique on validated issuer + subject. Email is mutable display/contact data, never a primary key. No automatic same-email linking. Reauthentication proves both identities for linking; deletion disables every path. Existing local UUID projects migrate only by explicit verified administrative mapping.                                                                                                                  | Jiany / S3-01                        |
| Browser session | Opaque high-entropy session handle in Secure, HttpOnly, SameSite cookie; server stores only a digest and owned expiry/revocation state. Rotate at login/privilege change, bounded idle/absolute expiry, logout invalidation. Provider code/tokens stay server-side. OIDC state/nonce and S256 PKCE bind callbacks; CSRF token and Origin checks protect state changes; exact callback/return allowlists prevent redirects.                                                                  | Jiany / S3-01                        |
| Connection      | UUID, owner, provider/account identity, granted scopes, consent policy/version/time, status, credential key/version, expiry, refresh revision and revocation epoch. Status: pending, active, expired, reconnect_required, revoking, revoked, error. Credentials use authenticated encryption bound to owner/connection/provider; only the connector service decrypts. Serialize refresh with compare-and-swap; reject old credentials after reconnect. Safe DTOs exclude ciphertext/tokens. | Jiany / S3-02; Amir adapters         |
| Document        | Owned connection + canonical provider item identity, selected project association, remote revision/etag/commit, content hash, MIME/path, extraction version/status, source observation/modified times, deletion marker. Composite ownership keys and unique owner/connection/item/revision prevent cross-user joins and duplicates. Selection is an explicit allowlist checked on every read/sync. Shortcuts and folder traversal cannot expand grants.                                     | Amir / S3-04–06; Jad consumes        |
| Fact proposal   | Owned project/document/revision/locator, quoted source fact versus inferred conclusion, extractor/model/strategy versions, observed/source dates, expected profile version and state: proposed, accepted, rejected, superseded, conflicting. User review atomically updates an owned current profile; keep temporal history. Inaccessible/deleted sources are marked unavailable; derived content is excluded/quarantined until reviewed under the deletion policy.                         | Jiany / S3-08; Jad browser review    |
| Sync job        | Owner/connection/selection IDs, revocation epoch, enabled consent, cursor/checkpoint, idempotency key, attempt/deadline/rate/budget ceilings and safe state: queued, running, succeeded, partial, paused, failed, cancelled. Payload contains references, never credentials/content. Worker reloads current authority before fetch and before commit; deletion/revocation wins races.                                                                                                       | Jiany / S3-09; Amir provider cursors |
| MCP auth        | Trusted issuer/JWKS or approved introspection, canonical resource/audience, scope set, external subject mapped to the same internal UUID, token expiry and local account status checked per request. Never accept browser cookies or provider tokens as MCP authorization, nor forward MCP access tokens to providers. HTTP transport/session IDs do not establish identity.                                                                                                                | Jiany / S3-03                        |

Domain services remain independent of Fastify/MCP/provider SDKs. The browser, MCP and worker use
shared owner/version authorization and bounded repositories. UUID ownership is per user, not a
new collaboration/tenant-sharing model. Provider sign-in and granting Drive/Graph access are
separate consent flows. Login with Google is not consent to read Drive. Client-visible metadata,
job errors and logs omit raw provider exceptions, document content, callback codes and secrets.

Connection adapter contract: begin authorization, complete callback, inspect safe status,
list only permitted/selected inventory, read selected item, synchronize from a scoped checkpoint,
refresh and revoke/disconnect. Server-only code receives an opaque credential reference and
cancellation/remaining budgets. Responses distinguish unsupported, partial, permission denied,
revoked and unavailable. Per-provider behavior can use typed offline doubles while shared
auth/storage code lands; no mock connection is displayed or accepted as live.

MCP uses remote **Streamable HTTP**, preserving local stdio. Publish protected-resource metadata
and authorization-server discovery, S256 PKCE and an accurate resource/audience. Require validated
signature/algorithm/issuer/audience/expiry/not-before and scopes plus RAi account/ownership on
every request; bounded JWKS refresh fails closed. Use 401 challenges and 403 insufficient-scope
responses appropriately. Proposed scopes: `projects:read`, `projects:write`, `research:run`,
`feedback:write`; map each existing tool explicitly and keep credentials/connection administration
out of model tools. These names are provisional until S3-01/03 review. Per-tool OAuth metadata
must match enforced permissions. See [OpenAI authentication](https://developers.openai.com/plugins/build/auth).

ChatGPT currently documents static client configuration and CIMD/DCR alternatives. Availability
depends on the actual account/workspace and security policy; do not promise a plan list or public
directory listing. Test the custom plugin with an allowed account through
[the documented connection flow](https://developers.openai.com/api/docs/guides/custom-mcp-server).
The team records the exact redirect URI/client metadata shown by its client rather than guessing
callbacks or enabling wildcard redirects. Browser and MCP tokens have separate intended audiences.

## Migration ownership and dependency order

Jiany is the sole migration integrator, consistent with CONTRIBUTING. Amir owns provider DTOs,
selection/provenance/cursors and bounded extraction; Jiany owns fact/review/retrieval
DTOs and persistence integration. Jad owns browser consumption, visuals and journey tests.
Proposed sequence after applied **0000–0004**: next migration for users/identities/sessions;
then connections/consent/credentials; then document selections/versions/sync state; then proposed
facts/review history/retrieval support as justified. Reserve actual numbers only with Jiany on
the latest merged main. No parallel `drizzle-kit generate` on the same base, empty reservations,
editing applied SQL or hand-editing snapshots/journal. Generate/review SQL and metadata together;
test a fresh DB and upgrade from 0004 with existing project/EML/draft/Scout ownership intact.
Local credential migration must not silently reassign owners. Shared contracts merge before
dependent adapters; contributors submit schema proposals to Jiany rather than racing generators.
This is the coordinator's proposed ownership contract, pending recorded teammate review.

| Window       | Integration target and independent work                                                                                                                                                                                                         |
| ------------ | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Oct 26–28    | S3-01 identity/OAuth compatibility spike and stable UUIDs; S3-02 connection/security contract review. Begin S3-03 hosting/MCP spike early. Amir validates provider scopes/Overleaf eligibility; Jad builds UX shell and typed offline fixtures. |
| Oct 29–Nov 4 | Identity and connection persistence land first; Drive and Overleaf adapters, web onboarding and reviewed ingestion progress in parallel. Optional Microsoft investigation cannot delay P0.                                                      |
| Nov 5–10     | Integrate selected-source ingestion, accepted facts, three workflows and opt-in pg-boss sync. Deploy staging early enough to test actual provider callbacks and MCP OAuth.                                                                      |
| Nov 11–15    | Feature freeze: only acceptance/security/reliability fixes. Execute browser-to-ChatGPT journey with two approved users, preserve evidence, resolve gates or report incomplete acceptance.                                                       |

Critical path: **S3-01 → S3-02 → S3-04/S3-05 → S3-08 → S3-07 integrated journey → S3-10**.
Parallel mandatory branch: **S3-01/S3-02 → S3-03 hosted OAuth/MCP → S3-10**;
**S3-02 + a working provider → S3-09 → S3-10** supplies opt-in sync. S3-07's shell and
S3-08's offline review/retrieval tests start on approved contracts; these are completion
dependencies, not a prohibition on early independent work. S3-06 is outside the P0 path.

GitHub native blocked-by relationships record this acyclic completion order. Where a source
choice is possible, Drive (#43) is the first provider dependency for #47/#48; eligible Overleaf
(#44) remains separately mandatory for #46/#49. The provider connector's own checkpoint adapter
can land before #48's scheduler integration, avoiding a circular connector/sync dependency.

## Work breakdown and issue specifications

| Issue                                                   | Accountable owner | Priority | Completion prerequisites                         |
| ------------------------------------------------------- | ----------------- | -------- | ------------------------------------------------ |
| [S3-01 / #40](https://github.com/Jiany-S/RAi/issues/40) | @Jiany-S          | P0       | Contract review                                  |
| [S3-02 / #41](https://github.com/Jiany-S/RAi/issues/41) | @Jiany-S          | P0       | #40                                              |
| [S3-03 / #42](https://github.com/Jiany-S/RAi/issues/42) | @Jiany-S          | P0       | #40, #41                                         |
| [S3-04 / #43](https://github.com/Jiany-S/RAi/issues/43) | @AmzBG            | P0       | #40, #41                                         |
| [S3-05 / #44](https://github.com/Jiany-S/RAi/issues/44) | @AmzBG            | P0       | #40, #41                                         |
| [S3-06 / #45](https://github.com/Jiany-S/RAi/issues/45) | @AmzBG            | P1       | #40, #41, #43; #48 for sync                      |
| [S3-07 / #46](https://github.com/Jiany-S/RAi/issues/46) | @Jadjnm           | P0       | #40, #41, #42, #43, #44, #47, #48                |
| [S3-08 / #47](https://github.com/Jiany-S/RAi/issues/47) | @Jiany-S          | P0       | #40, #41, #43 or #44                             |
| [S3-09 / #48](https://github.com/Jiany-S/RAi/issues/48) | @Jiany-S          | P0       | #41, working provider, #47 invalidation contract |
| [S3-10 / #49](https://github.com/Jiany-S/RAi/issues/49) | @Jiany-S          | P0       | #40–#44, #46–#48; #45 only if enabled            |

Every issue must preserve versioned strategies/models, source provenance/temporal memory,
owned runs and explicit feedback, held-out isolation, deterministic comparators, existing
benchmark reproducibility, content-bound human approval and no-send/no-external-edit invariants.
Require offline unit/failure/security tests in CI plus real PostgreSQL tests for persistence
and authorization races. Required live evidence belongs in approved staging with consented
test accounts, sanitized run/commit/time/scope records, and a clear distinction from mocks.
No personal passwords, OAuth tokens or provider secrets belong in issues/PRs/logs/prompts.
Use personal Git identities and disclose AI assistance under actual university requirements.

### S3-01: Managed identity, account lifecycle and secure sessions

Owner: **Jiany — @Jiany-S**. Priority: **P0**. Issue: [S3-01 / #40](https://github.com/Jiany-S/RAi/issues/40).
Dependencies: contract review; no implementation prerequisite. Unblocks S3-02/03 and real S3-07 login.

Technical specification and deliverables:

- Evaluate Auth0 against Cognito for social/email UX, recovery, PKCE, resource/audience support,
  client provisioning, tenant availability and cost; record tenant,
  PKCE/resource/client-registration evidence and selected provider ADR before dependent work.
- Implement Google/Microsoft social sign-in, managed email authentication/recovery, immutable
  internal user mapping, account status, verified linking rules and explicit local-owner migration.
- Add secure server sessions/logout, state/nonce/PKCE/callback checks, CSRF/Origin validation,
  rate limits and generic enumeration-safe responses. No self-built credential database.
- Inject asynchronous hosted authentication at REST/MCP boundaries while keeping explicit
  test/local credentials working only in permitted local modes; staging fails closed on dev auth.

Acceptance criteria:

- Two staging users can independently register, log in, recover and log out through supported
  methods; repeated/social logins preserve their UUID without merging equal-email identities.
- Every private request resolves account status and owned resources server-side. Disabled or
  logged-out sessions fail. A client/model cannot select an actor or steal legacy projects.

Test requirements: offline OIDC/JWKS/session doubles; state/nonce/code replay, wrong issuer/audience,
expiry/key rotation, CSRF/session fixation, enumeration and cross-user tests; PostgreSQL uniqueness/
mapping races and upgrade; actual staged social/email/recovery/logout checks with safe evidence.

### S3-02: Secure connected-account infrastructure

Owner: **Jiany — @Jiany-S**. Priority: **P0**. Issue: [S3-02 / #41](https://github.com/Jiany-S/RAi/issues/41).
Dependencies: S3-01 identity contract and migration. Unblocks all provider persistence and S3-09.

Technical specification and deliverables:

- Implement owner-scoped connections/consent, scope/status/expiry/revocation DTOs, protected
  credential references and provider-independent refresh/revoke adapter interfaces.
- Use authenticated encryption with owner/provider/connection binding, versioned wrapping keys
  outside DB, bounded decryption and documented rotation/re-encryption recovery. Serialize refresh
  and reconnect using revisions; never return credentials in status, logs, prompts or browser storage.
- Disconnect invalidates the epoch and disables jobs immediately, attempts supported provider
  revocation, destroys local credentials, and records safe revocation-pending failure for retry.
  Guide manual revocation where no official endpoint exists. Define consent and controlled deletion.

Acceptance criteria:

- Wrong owners cannot enumerate/read/change connections; forged/replayed callbacks cannot attach
  another account. Status reports actual lifecycle and granted scopes without secrets.
- Rotation/reconnect preserves authorized data, prevents stale refresh overwrite and blocks all
  future access after disconnect, including a job already in flight. Provider outage is visible.

Test requirements: encryption tamper/wrong-associated-data/key-rotation cases; concurrent refresh,
reconnect/disconnect races, callback/session binding, sanitized logging/client DTOs; real PostgreSQL
owned foreign keys and deletion; approved staging expiry/revocation without publishing secrets.

### S3-03: HTTPS staging and authenticated ChatGPT MCP

Owner: **Jiany — @Jiany-S**. Priority: **P0**. Issue: [S3-03 / #42](https://github.com/Jiany-S/RAi/issues/42).
Dependencies: S3-01 identity/OAuth contract and S3-02 authorization boundaries; hosting spike starts early.

Technical specification and deliverables:

- Deploy the proposed same-origin Docker/Fastify web service, managed PostgreSQL and explicitly
  started pg-boss worker; configure HTTPS, origins, secrets, scoped DB roles, health/schema checks,
  migrations, safe monitoring, rollback and spending limits. Document any revised host decision.
- Add Streamable HTTP MCP preserving stdio/shared business logic; never share a fixed actor across
  remote requests. Publish OAuth protected-resource/issuer metadata and per-tool security schemes.
- Use managed OAuth 2.1 authorization code + S256 PKCE, exact redirect registration and supported
  static/CIMD/DCR client provisioning. Verify resource/audience, signature/JWKS, issuer, time, scopes,
  account state and ownership on each request; preserve approvals and prohibit token passthrough.
- Document custom ChatGPT setup, supported tested account/workspace, administrator restrictions,
  reauthorization and disconnect. Publish no public-launch claim from a mock or health response.

Acceptance criteria:

- A supported actual ChatGPT account connects via OAuth to deployed staging and executes an owned
  RAi tool. Another user, wrong audience/scope or expired/revoked credentials cannot access it.
- Browser/API/MCP share ownership/version/no-send rules; stream cancellation/restart is safe and
  the worker has no public endpoint or review-proof issuance credential.

Test requirements: metadata/challenges, PKCE/redirect/code replay and bad-token/scope tests;
two-user remote transport/session isolation; offline CI and stdio regression; staged HTTPS/proxy
streaming, OAuth connection/reconnect/revocation and a sanitized actual ChatGPT tool invocation.

### S3-04: Selected Google Drive documents and synchronization

Owner: **Amir — @AmzBG**. Priority: **P0**. Issue: [S3-04 / #43](https://github.com/Jiany-S/RAi/issues/43).
Dependencies: S3-01 UUID/consent binding and S3-02 connection contract; final sync consumes S3-09.

Technical specification and deliverables:

- Implement Google authorization code flow and Picker-based explicit selection. Prefer `drive.file`;
  it is per-file but write-capable, so RAi exposes only reads and records this consent distinction.
  Broader Drive scopes require a separate justified/approved decision; do not add broad metadata access.
- Inventory authorized selections; support Google Docs export, text PDFs and UTF-8 text with bounded
  bytes/pages/time/MIME, reliable locators and explicit unsupported/scanned/encrypted failures.
- Persist canonical IDs/revisions/provenance/checkpoints; handle updates, deletions, moved items,
  duplicates, expired cursors, denied permissions and reconnect. A selected folder does not establish
  blanket child authorization: ingest only individually granted children or report the limitation.
- Implement a narrow adapter, no arbitrary URL fetch or external writes. Picker may need an ephemeral
  access token in memory; never expose refresh tokens/client secrets or persist tokens in browser storage.

Acceptance criteria:

- A real approved Google account authorizes, selects and ingests a permitted document in staging;
  unselected/foreign/unauthorized items remain inaccessible. Version changes update once and deleted
  content stops appearing in retrieval; reconnect/disconnect behaves truthfully.

Test requirements: OAuth/Picker fixtures, format/extraction boundaries, injection/SSRF, duplicate/
cursor/reconnect/delete cases, owned PostgreSQL associations; real Docs/PDF/text/update/revoke tests.
Reference: [official Drive scope guidance](https://developers.google.com/workspace/drive/api/guides/api-specific-auth).

### S3-05: Supported Overleaf linking and safe project ingestion

Owner: **Amir — @AmzBG**. Priority: **P0** for the eligible journey; eligibility may be **Blocked**.
Issue: [S3-05 / #44](https://github.com/Jiany-S/RAi/issues/44). Dependencies: S3-02 credential contract; S3-01 for real owned linking; S3-09 for scheduled sync.

Technical specification and deliverables:

- Verify current official Git-bridge eligibility with an approved test user/project. Offer guided
  linking of the project Git URL and user-generated Git authentication token in a protected application
  form; never solicit tokens in issues/PRs. Do not promise OAuth or account-wide project discovery.
- Use only exact allowlisted HTTPS Overleaf Cloud Git endpoints and validated project IDs. Reject
  userinfo, redirects to other hosts/private IPs, alternative protocols and arbitrary Git options.
  Token may authorize more projects than selected: enforce RAi's project allowlist independently.
- Fetch permitted LaTeX/text files by commit into isolated bounded storage; disable hooks, global/
  repository Git config, external filters/helpers, submodules/LFS and credential persistence. Do not
  checkout symlinks or execute LaTeX, shell escape, scripts, build files or repository content.
- Provide a bounded ZIP/project-upload alternative with zip-slip/bomb/symlink defenses, manual
  revision identity and provenance. It remains labeled manual and does not pass live Git acceptance.

Acceptance criteria:

- Eligible staging user links an actual project, reads permitted files and observes a changed commit
  exactly once; token revocation pauses future access and shows reconnection guidance. Users without
  eligibility see the tested manual alternative and honest restriction. No push/edit operation exists.

Test requirements: malicious URLs/Git config/hooks/filter/submodule/archive paths, byte/file/time
ceilings, cross-user linking, duplicate/reconnect/revoke tests; real eligible Git linking and upload
evidence. Use [official Git docs](https://docs.overleaf.com/integrations-and-add-ons/git-integration-and-github-synchronization/git-integration)
and [token guidance](https://docs.overleaf.com/integrations-and-add-ons/git-integration-and-github-synchronization/git-integration/git-integration-authentication-tokens).

### S3-06: Microsoft 365 delegated OneDrive access

Owner: **Amir — @AmzBG**. Priority: **P1**, externally dependent. Issue: [S3-06 / #45](https://github.com/Jiany-S/RAi/issues/45).
Dependencies: S3-01/02 contracts; S3-04 adapter conventions; S3-09 for enabled background sync.

Technical specification and deliverables:

- Investigate delegated authorization-code/PKCE, supported personal/work/school accounts, tenant
  consent and an actual permitted OneDrive selection path. Publish the exact permissions matrix.
- Prefer supported Selected scopes with explicit resource assignments/read roles where available;
  consent alone grants no selected item. Legacy `Files.Read.Selected` is not a general Graph API
  permission. Do not silently request `Files.Read.All`/application-wide access to bypass a blocker.
- Implement selected-file identity/version/extraction and bounded delta/checkpoint/full-rescan,
  deletion and revocation through shared connection/document/sync contracts. If selected grants
  cannot use a delta endpoint, use bounded selected-item polling and document the limitation.
- Outlook read-only is stretch only after P0 and OneDrive, with separate consent and budgets.
  Never request Mail.Send, external editing or sharing permissions; disable unverified capabilities.

Acceptance criteria:

- Permission/tenant/subscription blockers have evidence, owner and next action. An implemented
  live connector must demonstrate selection, ingestion, update and revocation with a real approved
  tenant/account. A mock or manual upload is never reported as a verified Microsoft integration.

Test requirements: tenant/account/consent-denial and invalid-token fixtures, selected-resource
authorization, incremental update/delete/reconnect/rate-limit tests and owned persistence; approved
real tenant tests if enabled. Reference: [Selected permissions](https://learn.microsoft.com/en-us/graph/permissions-selected-overview)
and [permissions reference](https://learn.microsoft.com/en-us/graph/permissions-reference).

### S3-07: Browser onboarding and focused research workspace

Owner: **Jad — @Jadjnm**. Priority: **P0**. Issue: [S3-07 / #46](https://github.com/Jiany-S/RAi/issues/46).
Dependencies: S3-01/02 for real login/connections, S3-04/05 for live selectors, S3-08 for fact review,
S3-03 for staged ChatGPT setup and S3-09 for sync status. UX shell/mocks start on contracts.

Technical specification and deliverables:

- Build responsive sign-up/login, personal workspace, connection status/errors/reconnect/disconnect,
  explicit selectors and owned Project Profile CRUD, using same-origin server authorization.
- Add source-linked suggestion review/conflicts/confirmation, three workflow launchers, evidence/
  results/internal drafts, feedback and accurate presentation acknowledgment. UI guards are convenience;
  server authorization remains authoritative. Clearly label fixture/offline versus live results.
- Display jobs, last sync/partial failure and opt-in controls; include a concise tested ChatGPT linking
  guide. Use usable empty/loading/denied/error states, keyboard navigation and mobile layouts.
- Keep review-proof issuance in its existing trusted boundary; no automatic email send, document edit
  or external sharing controls. Avoid analytics scope, localStorage credentials and raw provider errors.

Acceptance criteria:

- An approved user can complete all ten acceptance steps through deployed staging; a second user's
  IDs/URLs/tabs never reveal private data. Documented manual EML supports Inbox without mailbox OAuth.
- A professor can identify selected sources, review facts before changing the profile, see workflow
  uncertainty and provide explicit feedback. Disconnect and expired-session recovery are clear.

Test requirements: browser automation for full onboarding, navigation and failure paths; mobile/
keyboard checks, XSS/untrusted Markdown/rendering defenses, CSRF, two-user isolation, actual screen
display/feedback semantics and no review-secret exposure; actual staging journey, CI mocks labeled.

### S3-08: Source-backed ingestion, reviewed facts and project memory

Owner: **Jiany — @Jiany-S** for core storage, review/retrieval contracts and integration;
Amir owns source/extraction, and Jad owns browser review/display and journey tests.
Priority: **P0**. Issue: [S3-08 / #47](https://github.com/Jiany-S/RAi/issues/47).
Dependencies: S3-01/02 ownership and S3-04 or S3-05 approved source contract; extraction/review mocks start early.

Technical specification and deliverables:

- Turn selected permitted document versions into bounded proposed facts with owner/project/source
  IDs, timestamps, locators, content/extractor/model/strategy versions and source/inference labels.
- Persist proposed/accepted/rejected/superseded/conflicting state and explicit human review history;
  atomic owner/version checks update the existing profile. Re-ingestion cannot silently overwrite
  accepted facts or resurrect rejected ones. Conflicts and unavailable provenance stay visible.
- Reuse PostgreSQL structured filtering and lexical retrieval first, scoped to owned current approved
  selections. Add hybrid/vector retrieval only with measured development benefit, costs and deletion/
  isolation evidence; no graph DB or full GraphRAG. Do not put held-out data into retrieval or training.
- Feed authorized reviewed context to all existing workflows without changing frozen strategies,
  comparators or benchmark data. Make model egress consent and context minimization explicit.

Acceptance criteria:

- A real selected Drive/Overleaf document produces traceable suggestions; only the owner explicitly
  accepts changes at a current version. Conflicting/stale proposals require review. Another owner,
  revoked source or source instruction cannot change policy, actor, tools or profile facts.
- Retrieval includes only authorized available material; deletion removes derived searchable content
  and flags/quarantines affected accepted context under the approved retention policy.

Test requirements: extraction/provenance and source-versus-inference, conflict/rejection/supersession,
concurrent profile edits, hostile documents/model output, inaccessible/deleted sources, tenant retrieval
isolation, PostgreSQL transactional review, baseline regressions; staged real-source review and workflow use.

### S3-09: Opt-in background synchronization and operational reliability

Owner: **Jiany — @Jiany-S**, shared delivery with Amir (provider cursors) and Jad (status UX).
Priority: **P0**. Issue: [S3-09 / #48](https://github.com/Jiany-S/RAi/issues/48). Dependencies: S3-02 and at least S3-04 or S3-05; S3-08 defines derived-state invalidation.

Technical specification and deliverables:

- Extend existing pg-boss with explicit worker startup and schedules only after a user enables sync;
  default off, no hidden scheduled Radar or paid inference. No Redis/new queue framework.
- Define idempotency per owner/connection/document/revision, transactional cursor/commit rules,
  leases/checkpoints, bounded retries with jitter/backoff/Retry-After, dead-letter/manual recovery,
  deadlines/cancellation and per-owner/provider concurrency/rate/spend ceilings.
- Jobs carry IDs/epoch only and recheck account/selection/scopes/revocation before fetch and commit;
  disconnect/delete cancels pending work and invalidates in-flight commits. Provider deletion removes
  current retrievability and propagates derived-state invalidation through S3-08.
- Provide safe observable queued/running/partial/failed/paused/success state and last-success times,
  monitoring/alerts, worker restart and queue/schema readiness runbooks.

Acceptance criteria:

- Duplicate/concurrent/restarted deliveries create one document version and advance checkpoints only
  after durable writes. A revoked connection never fetches new content or commits stale in-flight data.
- Quota/outage pauses/retries visibly within budgets and can recover. No schedule runs without enabled
  consent, and worker/runtime roles cannot mint human approval or modify external sources.

Test requirements: real PostgreSQL pg-boss duplicate delivery/restart/checkpoint/race tests; 429/outage/
quota/deletion/revocation fixtures, cancellation and no-secret payload/log checks; staged actual enabled
sync/update/revoke and worker restart evidence with monitoring and budget configuration.

### S3-10: End-to-end security, product validation and feature freeze

Owner: **Jiany — @Jiany-S**, shared with Amir (provider evidence) and Jad (browser journey).
Priority: **P0**. Issue: [S3-10 / #49](https://github.com/Jiany-S/RAi/issues/49). Dependencies: S3-01–05 and S3-07–09; S3-06 only if enabled for release.

Technical specification and deliverables:

- Build reproducible offline CI/browser/provider mocks plus real staged OAuth/product checks with
  approved accounts. Use at least two users and eligible Overleaf access; run actual remote ChatGPT
  MCP OAuth and an owned tool call. Keep fixtures and actual observations separately labeled.
- Exercise expiry, refresh/revoke/disconnect/delete, denied scopes, wrong issuer/audience, cross-user
  IDs, provider outage/quota, injection/SSRF/XSS/CSRF, stale versions, queue races and approval/no-send.
- Supply deployment/restore/rollback/rotation/incident runbooks, sanitized monitoring and release
  evidence matrix, privacy/consent/model-egress/retention/deletion/backup policies and operator guide.
  Resolve scoped DB roles, CODEOWNERS/protection enforcement and real-data governance before acceptance.
- Freeze product behavior and preserve frozen evaluation data/protocols/strategies. Record remaining
  P1/provider blockers with owner/evidence/next action; no successful integration claim without proof.

Acceptance criteria:

- Every numbered sprint criterion below passes on one identified deployed revision with real provider
  accounts and two-user isolation, plus green ordinary CI. If a mandatory provider/account/security
  gate is unverified, mark release incomplete and demonstrate only the verified subset.
- All contributors' actual review/identity/disclosure records are retained. An initialization PR or
  documentation plan is not a launch, team sign-off, provider authorization or successful integration.

Test requirements: complete ten-step browser-to-ChatGPT evidence, negative/security/permission and
deletion/backup checks, offline CI and actual PostgreSQL migrations/rehearsal. Record commands,
revision/time/environment, counts/failures/skips and sanitized live outcomes; never fabricate evidence.

## Developer-console configuration and external blockers

| Gate                                 | Team owner and configuration required                                                                                                                                                                                                                                     | Evidence to remove blocker                                                                                                                                                                |
| ------------------------------------ | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Managed identity / MCP compatibility | Jiany: Auth0 staging tenant, separate browser app and MCP resource/client, Google/Microsoft connections, managed email delivery/recovery, exact callbacks/logout origins, PKCE, resource/audience compatibility, narrow scopes and approved static/CIMD/DCR provisioning. | Actual social/email lifecycle plus OAuth metadata/token/ChatGPT compatibility spike; record tenant feature/plan restrictions.                                                             |
| Google                               | Amir with Jiany callbacks: Cloud project, Drive + Picker APIs, consent branding/audience/test users, exact HTTPS callback/origin, restricted Picker API key and server client secret, `drive.file`, offline refresh/consent handling.                                     | Real allowed test-account authorization, selected item read and revocation; record verification and testing-mode expiration limits. No blanket access approval assumed.                   |
| Overleaf                             | Amir: verify approved test project's Git-bridge subscription/eligibility; user creates token privately in Overleaf and enters it only into RAi's protected form; Cloud endpoint allowlist.                                                                                | Real eligible Git read/update/revocation. If token has no programmatic revoke, show user deletion instructions plus immediate RAi credential destruction. Manual upload remains separate. |
| Microsoft P1                         | Amir: Entra app/account types, delegated Graph grants, exact callbacks, selected-resource read assignments and tenant administrator consent if required.                                                                                                                  | Real tenant permission matrix and selected read/update/revoke; blocked status persists without it. Outlook gets separate consent only if implemented.                                     |
| Hosting/security                     | Jiany: approved account/budget/region/domain/TLS, PostgreSQL backups and private/TLS access, runtime/migration/review roles, credential encryption key storage/rotation, worker startup and safe monitoring.                                                              | Deployed commit, health/schema checks, streaming, restore/rollback, limits and secret/privilege checks. No infra provisioned here.                                                        |
| ChatGPT                              | Jiany: approved account and workspace permission to add a custom MCP server/plugin, security restrictions checked, exact redirect/client metadata from client UI.                                                                                                         | Actual staging OAuth connection and authorized tool call; supported-account/workspace record. A curl/mock test cannot satisfy this.                                                       |
| Consent/retention/course             | Jiany coordinates all three: approve test participants/data scope, retention and backup deletion periods, model egress, privacy/incident contact; confirm actual course disclosure rules.                                                                                 | Recorded consent/policy decisions before private research ingestion; actual teammate reviews and disclosure rather than invented sign-off.                                                |

Provider setup can proceed alongside typed mocks, extractor fixtures, UI, migrations and local MCP
regressions. Externally blocked OAuth never justifies labeling simulated access production-ready.
Freeze new scope on November 11; unresolved P0 blockers remain visible through November 15.

## Security checklist and release acceptance

- [ ] Mature managed identity; stable UUID mapping; generic enumeration-safe recovery; local auth excluded from staging.
- [ ] HTTPS, exact callback/return origins, state/nonce/PKCE, CSRF/Origin checks, secure rotated cookies and logout.
- [ ] Server-side owner/scope/account checks on every browser, MCP and worker operation; two-user negative tests.
- [ ] Authenticated encryption/key rotation, serialized refresh, immediate local revocation and safe provider revocation retry.
- [ ] Narrow source grants/selection allowlists; no blanket Drive/Graph access without explicit justified approval.
- [ ] No passwords/tokens in logs/Git/issues/prompts/client storage; no review secret or provider credential in MCP.
- [ ] Bounded untrusted extraction, sandboxed Git/archive handling, no execution/hooks/LaTeX, SSRF/XSS defenses.
- [ ] Reviewed facts/provenance, optimistic versions, conflicts/temporal history and deletion propagation.
- [ ] Explicit sync consent, pg-boss idempotency/retries/checkpoints/limits, revocation wins in-flight races.
- [ ] Scoped DB roles, migrations/restore, monitoring, consent/privacy/retention and backup expiry decisions tested.
- [ ] Existing approval proofs, no automatic sending/external edits/sharing and frozen evaluation isolation preserved.
- [ ] Actual remote MCP OAuth on allowed ChatGPT account; metadata/audience/scope/token and session isolation checks.

The sprint completes only when an approved test user, on the actual deployed staging revision:

1. Creates and authenticates their own RAi account in the browser.
2. Connects Google Drive using real authorization.
3. Selects and ingests a permitted document.
4. Links an eligible Overleaf project using its supported Git mechanism.
5. Reviews source-backed proposed Project Profile facts and confirms updates.
6. Runs Research Radar, Academic Inbox (authorized EML) and Collaborator Scout against owned context.
7. Views evidence/results/internal drafts and provides explicit feedback.
8. Sees truthful integration and synchronization state.
9. Disconnects a service, stopping its future access and invalidating queued/in-flight authority.
10. Connects RAi to ChatGPT through authenticated remote MCP on a supported account/workspace.

Repeat ownership/negative checks with a second distinct user. Capture a sanitized acceptance
matrix for the same deployed commit: date, environment, account type (no secrets), granted scopes,
steps/outcome, failure/skips and evidence links. Real provider test accounts and actual ChatGPT
connection are mandatory; ordinary CI mocks remain independent. Manual upload cannot replace
eligible Overleaf acceptance, nor can a local MCP client replace ChatGPT. No critical security
gate, provider authorization or ChatGPT connectivity may be marked complete without observation.

Feature freeze means P0 journey and contracts are integrated, reviewed, deployed, and covered by
offline CI and real staged acceptance; no new providers/workflows/model architectures are added.
Only security/reliability/acceptance fixes proceed. Frozen datasets, held-out labels/replays,
rubrics, deterministic comparators and baseline hashes remain unchanged. Do not rerun final
evaluations, acquire new datasets or perform SFT/DPO/RL in this initialization or product sprint.

## Initialization validation

Executed on October 25 with Node **24.21.0** and pnpm **10.32.1**, supplied by ignored
`.tools` runtimes. This pass changes only this plan and the README entry point. It implements
none of the future features and performs no live OAuth, hosting, ChatGPT connection,
private-data ingestion, paid inference, dataset acquisition or final evaluation.

| Check                                             | Actual result                                                                                                                                                                                                                                 |
| ------------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `pnpm format`                                     | Passed. Windows checkout line endings were normalized locally; no runtime/dataset/migration/dependency content diff is included.                                                                                                              |
| `pnpm verify`                                     | Typecheck, lint and strict formatting passed. Default tests: **855/857 passed**, with two child-process startup timeouts in `tests/security/review-startup.test.ts`; verification stopped there. This is not a full local verification pass.  |
| `pnpm test --maxWorkers 1`                        | **857/857 passed**, all 63 default test files, with unchanged test deadlines and code.                                                                                                                                                        |
| `pnpm eval:smoke`                                 | Passed **4/4 synthetic parity cases**; plumbing only.                                                                                                                                                                                         |
| `pnpm build`                                      | Passed.                                                                                                                                                                                                                                       |
| Local PostgreSQL integration / compiled rehearsal | Not executed successfully in this pass: Docker Desktop was started, but a bounded 15-second engine probe timed out. Existing CI evidence above is historical; fresh PR CI must independently run integration and rehearsal.                   |
| GitHub planning audit                             | Ten scoped assigned issues in milestone 3; native completion dependencies recorded; Sprint 2 #38/#39 remain open pending real approval. Milestone REST counters are stale, so membership/state were checked by enumerating actual issues/PRs. |

Earlier attempts are not hidden: the first sandbox run failed loading Vite temporary files
(`ENOENT`), and an outside-sandbox retry stopped at formatting while this new plan was being
written. After formatting, the reported default-concurrency run had the two startup timeouts;
the serial rerun passed without changing behavior or relaxing deadlines. Raw local logs are
ignored under `.tools/sprint-3/`; no credentials or private provider input were used.
Fresh-checkout PR CI is the final committed-revision check; report its actual result separately.

All development/planning was AI-assisted using the authenticated coordinator's own Git identity.
No course-specific disclosure form has been supplied; contributors must follow the actual
university requirements before submission. Assignment, reviewer requests and this document
do not establish teammate agreement, independent human approval or integration readiness.
