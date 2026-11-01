# Sprint 3 delivery integration

Status: staging web and private database deployed; **release acceptance remains pending**. The
integration branch combines the source boundary (#54/#56), memory (#52), workspace
(#53), identity/connections (#51) and hosted MCP (#57) without merging their GitHub
PRs or claiming independent human approval. Original author commits are preserved.
Migration ownership remains with Jiany. Existing migrations 0000–0007 are unchanged;
generated 0008–0010 and their snapshots/journal add documents, memory and sync.

## Runtime and authorization

`RAI_WORKSPACE_ENABLED=true` installs the live `/workspace` backend under OIDC.
Login returns there; its session uses the existing digested opaque cookie, database
expiry, account status and matching CSRF cookie/header plus exact Origin. The local
HTTP exception requires explicit local deployment, development mode, loopback host
and exactly `http://localhost:3000`. Hosted workspaces require HTTPS. A fixture actor
is never a fallback for a missing session or provider configuration.

`RAI_SOURCE_ACCESS_ENABLED` defaults to **false**. Enable it only after the team has
approved consent, retention, backups and model egress for the particular test data.
The flag gates source uploads, Google authorization/selection and memory authority.
Setting it is an operator assertion, not evidence that institutional approval exists.
Synthetic test databases may enable it explicitly. Keep paid model configuration
absent for the initial staging rehearsal; the workspace uses offline workflows and
labels their output accordingly. This does not turn fixture recommendations into live
research evidence. Existing explicit non-workspace live workflows retain their modes.

Source-to-memory reads use the **same transaction** as review, with locks ordered
project → user → connection → selection → document. They verify active account,
owned project/selection, connection status, exact Drive scope, epoch, availability,
revision and hash. Browser-submitted document bodies are never source authority.
Manual ZIPs have `connectionId=null`, epoch zero and mode `manual`; they never create
an Overleaf connection. Extractions remain bounded and untrusted. Facts need explicit
review and optimistic project versions. Re-reviewing one fact after reconnect does
not revive other stale facts from that document. Removing stale Context in the editor
is supported. A document-backed profile fact without a current reviewed proposal
blocks workflows, including after deletion of its source records.

All installed REST/MCP workflows recheck current source-backed profile authority
before dispatch and after completion. No provider network request holds a source
transaction open. Disconnect advances connection authority immediately; provider
revocation remains explicitly pending if it cannot be attested. Removing a revoked
connection deletes its selections, proposals, decisions, preferences and stored source
versions in an owned transaction. Project deletion removes drafts/proofs and its
cascaded records, then deletes source content no other owned project selects. Shared
documents remain while another project selects them. Provider copies and backups are
outside these database deletion transactions.

## Google and manual sources

Configure `RAI_GOOGLE_CLIENT_ID` and `RAI_GOOGLE_CLIENT_SECRET` privately on the web
and sync runtimes, with the exact HTTPS callback
`/v1/connections/callback/google_drive`. The installed adapter requests only
`https://www.googleapis.com/auth/drive.file`; it uses the existing state/PKCE,
session-bound consent, encrypted refresh and revocation infrastructure. Google is
separate from signing in with Google through Auth0. No real Google client or approved
test accounts have been supplied. The browser can verify an already permitted file
ID; **Google Picker configuration and live selected-file acceptance remain pending**.
This form does not broaden drive.file access or discover all files in an account.

The workspace accepts an explicitly authorized ZIP up to 10 MiB. The connector's
per-file, total extracted-byte, path, count and extraction limits still apply. It
reports complete/partial imports truthfully; suggestions are a separate reviewed
step. A live Overleaf Git resource host has not been installed. Premium Git access
and a restricted resource host must be verified separately. Manual ZIP acceptance
cannot satisfy the eligible Overleaf Git acceptance criterion. Microsoft delegated
access remains outside this installed runtime.

## Sync operation

Build first. As the migration owner, run all application migrations, then
`node dist/sync/main.js --initialize` with that process's private database environment.
The `sync:init` script loads `.env` for an explicit local operator invocation. Apply
`deploy/database-roles.sql` **after** migrations and queue initialization. Create
separate private login credentials and grant each exactly one capability role. Do
not put the owner URL or reviewer credential into either runtime. The web role can
consume review proofs but cannot mint them; the sync role cannot issue proofs or
update immutable document versions. Readiness can read the migration journal.

The web process never starts a worker. Run `node dist/sync/main.js` in a separate
non-public service with `RAI_WORKER_ENABLED=true`, source access enabled, the sync
database URL, key ring and configured Google client. Workers start pg-boss with
`migrate=false,createSchema=false`; a missing queue is a startup failure. A migration
owner initializes queues, with three total deliveries, 60-second exponential backoff
capped at 300 seconds, 45-second job expiry and 24-hour queue/dead-letter retention.
Provider adapters independently honor bounded Retry-After and network deadlines.

Only an explicit Enable sync action creates an enabled preference. Default interval
is 900 seconds (allowed 300–86400). Polling every 10 seconds dispatches only due
preferences. A transactional outbox records each attempt with a stable pg-boss UUID;
replay after enqueue-before-mark deduplicates the job. Payloads contain IDs, epoch
and preference revision only. Successful immutable version/checkpoint writes are
atomic. Checkpoint hits still require current owned authority. One running lease per
owner and a provider-wide queue concurrency of two bound dispatch. A 30-second
handler deadline includes refresh and source reading. Pausing changes the selection
revision, cancels outstanding attempts, and prevents a late source/checkpoint commit.
Re-enabling does not resurrect an older preference or refund its budget.

The initial conservative budget reserves **60 MiB per scheduled attempt**: up to two
bounded 10 MiB cursor reads per delivery, times three deliveries. The daily owner
ceiling is 90 MiB and 24 jobs, so this configuration currently permits **one scheduled
attempt per owner per UTC day**. This is a safety limit for the low-budget rehearsal,
not a claim that 60 MiB was downloaded. Exhaustion displays `QUOTA_EXCEEDED` and waits
until the next UTC day. It is not a Railway dollar spending cap. Changes require a
reviewed capacity/budget decision. Manual ZIP ingestion has its own bounded request
limits and does not consume this scheduled-provider reservation.

Monitor `/ready`, static 401/403/429/5xx error counts, preference/attempt states,
`sync_daily_budgets`, queue failures and dead letters. Logs exclude raw provider
errors, tokens, cookies, callback URLs and document content. Retry acts on current
consent and the current daily budget; do not blindly redrive obsolete payloads.
Queue transport records expire after 24 hours. Application-record and backup
retention still need an approved operator policy; source access stays off until then.

## Release gates and acceptance evidence

| Gate                            | Evidence/status on this branch                                                                                                                     |
| ------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------- |
| Identity and connection core    | #51; user confirmed real staging login opens Projects; two-user provider/browser staged tests still required                                       |
| Remote MCP                      | #57; actual ChatGPT OAuth connection and authenticated empty project list confirmed November 1; staged write/revocation/two-user cases remain      |
| Source and memory integration   | Actual generated migrations and shared locked adapter; synthetic ZIP → proposals → explicit review → offline workflow → owned deletion covered     |
| Sync                            | Actual PostgreSQL/pg-boss duplicate/restart/lease/pause/quota/dead-letter and runtime-role tests; real Google sync pending                         |
| Workspace                       | Responsive fixture browser tests plus live-adapter/database HTTP tests; real one-user login confirmed; complete connected-provider journey pending |
| Hosting                         | HTTPS web and private PostgreSQL deployed in Amsterdam; /health and /ready passed. Separate staging Auth0 browser client and real login confirmed  |
| Independent review              | PRs remain open; CODEOWNERS names contributors; main branch protection API-verified October 30 (details below)                                     |
| Privacy and real data           | Consent, retention, backup expiry, model egress and approved accounts require team decisions; default source gate off                              |
| Eligible Overleaf and Microsoft | Live resource host/subscription or tenant approval absent; no simulated production success                                                         |

October 30 review-gate update: main protection was enabled and API-verified with
strict GitHub Actions `validate`, at least one approval, code-owner reviews,
stale-review dismissal, resolved conversations and admin enforcement. Force pushes
and branch deletion are disabled. This branch's CODEOWNERS takes effect after an
approved merge; its provider/workspace paths have independent domain owners.

The user subsequently authorized the $10 compute cutoff and staging provisioning on October 30.
CLI read-back confirmed compute hardLimit=10 and Agent hardLimit=0. The staging project is
`rai-staging`; its default Railway environment is named production, while RAi runs with
`RAI_DEPLOYMENT=staging`. Only the web service has a public domain. The database has no TCP
proxy. Web/worker credentials stay separate from the one-shot migration owner.
See [hosting runbook](hosted-mcp.md) for exact configuration and Auth0 MCP client
requirements. A public HTTPS URL, two approved users, real selected Drive document,
eligible Overleaf link, revocation/expiry cases and an actual ChatGPT tool call must
all be recorded against the same deployed commit before #42/#49 or Sprint 3 closes.

October 30 deployment evidence: the public workspace is
<https://web-production-95553.up.railway.app/workspace>. Public `/health`, `/ready`
and `/workspace` returned 200, and `/auth/login` redirected to the separate Auth0
staging browser application. Its callback and logout allowlists use this exact
origin; localhost keeps its own application and credentials. This proves routing
and readiness, not a completed human login. The private provisioning job completed
all 11 migrations, queue initialization and three capability logins, then stopped;
its provisioning variables were cleared. PostgreSQL has no public TCP proxy.
At that initial deployment, sync was undeployed and source access and remote MCP
were off. Remote MCP was subsequently enabled after the user approved the scoped
Auth0 setup; source access remains off and sync remains undeployed.

November 1 MCP acceptance: the user completed the real ChatGPT connection and
reported a successful project-list response with zero projects. The connected
RAi Staging plugin independently returned liveness `ok` and `{ "projects": [] }`.
At `2026-11-01T14:38:31Z`, Railway reported deployment
`ed7668ef-5c0a-473d-b4c0-bacb86ac6ae3` successful, using the tested `9ce9940` image
with the approved separate MCP client enabled. This confirms one account's
authenticated read path. It does not verify a populated project, write scope,
two-user staged isolation, staged revocation/reconnect or real provider access.
See [the recorded OAuth configuration](hosted-mcp.md#recorded-staging-acceptance)
for the exact boundaries and remaining gates. Issues #42/#49 and Sprint 3 remain
open until their remaining criteria and independent review are satisfied.

CI run [41093477854](https://github.com/Jiany-S/RAi/actions/runs/41093477854)
passed static checks, offline suites, 120 PostgreSQL integration tests and seven
synthetic browser journeys on `2ae7872`. Subsequent logout changes need their own
validation. GitGuardian incident 39321356 was triaged with the check's documented
false-positive action: the earlier `21cafa8` provisioning SQL contained the literal
`${password}` interpolation placeholder, not a credential. Current code uses
PostgreSQL identifier/literal formatting with bound parameters. Secret scanning
remains enabled; the check is recorded as skipped, not as a clean scan.

Workspace sign-out revokes the local session, clears browser cookies and returns
the identity provider's HTTPS logout URL for top-level browser navigation. The
configured root logout return redirects to the workspace when it is enabled.
Provider logout failure still leaves the local session revoked; global Google or
Microsoft sign-out is not asserted.

Run `pnpm verify`, `pnpm test:browser`, `pnpm demo:rehearsal` and `pnpm audit --prod`.
Record exact results and failures in the PR. The browser fixture and test identity
provider are explicitly synthetic; no real external OAuth or source access is
performed by CI. No frozen dataset, evaluation baseline, rubric or training method
is changed. Development was AI-assisted; course-specific disclosure remains the
contributors' responsibility under the actual university policy.
