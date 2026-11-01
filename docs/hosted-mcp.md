# Hosted RAi and authenticated MCP

Implementation for #42, with shared delivery controls for #49. The integration branch
has a deployed [HTTPS staging workspace](https://web-production-95553.up.railway.app/workspace)
and private PostgreSQL. The user confirmed browser sign-in on October 31 and a
successful authenticated ChatGPT project-list call on November 1. The connected
RAi Staging plugin independently returned process status `ok` and an empty owned
project list. Remote MCP is enabled for the separate approved OAuth client.
This verifies one account's read path; two-user staged isolation, write operations,
revocation/reconnect and the full connected-source journey remain acceptance gates.

## Recorded staging acceptance

At `2026-11-01T14:38:31Z`, Railway reported deployment
`ed7668ef-5c0a-473d-b4c0-bacb86ac6ae3` successful. It reuses the tested image from
`9ce9940394ecb9cbce0bb340f4d4c77cf89a0ec6`, with remote MCP enabled. The user
completed ChatGPT setup manually in their existing Firefox session; Windows
Firefox automation was unavailable because its URL safety policy was unsupported.
The authenticated `rai_project_list` response was `{ "projects": [] }`, confirmed
again through the connected RAi Staging plugin. No account identifiers, tokens,
private documents or project contents are included in this evidence. Empty results
are a successful query for this account, not proof of isolation against another
account or ownership of a populated project.

The separate Native client is third-party, uses public token authentication
(`none`) and authorization code with S256 PKCE. Its exact ChatGPT-generated
callback is allowlisted. Refresh-token and client-credentials grants are off.
The API uses RS256, 300-second tokens, explicit consent and only `rai:read` and
`rai:write`; its delegated grant is restricted to the approved client. Resource
parameter compatibility is on; DCR and dynamic CIMD registration are off.
With separate user approval, the Google sign-in connection was promoted to domain
level. It is consequently available to future third-party clients registered in
this tenant as well. Its only Google scopes remain `email` and `profile`, with no
Drive/Gmail or offline access. New third-party registrations require a fresh
access review; this configuration is not blanket approval for future clients.

In ChatGPT's custom MCP form, choose the predefined/provided client, leave its
secret and registration URL blank, select token authentication `none`, enable
S256 PKCE and use `rai:read`/`rai:write` as default scopes. Base scopes are empty
and OIDC is disabled for this tested setup. Copy the exact callback shown by that
connection into Auth0; do not reuse a callback from another connection or add a
wildcard. Public authorization metadata supplies the issuer, authorization and
token endpoints. An authenticated tool call, not discovery alone, is required
after any reconnection or configuration change.

Source access remains off, sync is undeployed and paid inference is unconfigured.
The local synthetic suites do not replace the outstanding live provider,
multi-user, policy and human-review release gates.

## Runtime and OAuth contract

Enable `RAI_AUTH_MODE=oidc`, `RAI_MCP_ENABLED=true`, a canonical HTTPS `RAI_PUBLIC_ORIGIN`,
and `RAI_MCP_CLIENT_IDS` as a JSON array of approved, separate MCP OAuth client IDs.
The browser client ID must not appear in that array. Local bearer credentials and the
human review secret are rejected in hosted mode. The browser must establish an identity first.

`POST /mcp` is Streamable HTTP with SSE responses. Each request creates a new SDK server and
transport. There is no persistent MCP session ID or cross-user actor cache. Disconnect aborts
the operation; request lifetime is bounded to 30 seconds, concurrency to 32, and authenticated
requests to 60 per user/minute. These limits are per-process: use one web instance. GET and
DELETE return 405; resume/standalone server notification streams are not implemented.

Initialize, tool discovery and liveness are anonymous; every private call revalidates the
access token, local account status and local authorization. Tool descriptors expose OAuth
scopes in both `securitySchemes` and `_meta.securitySchemes`. Read tools require `rai:read`;
write tools request both `rai:read` and `rai:write`. Errors carry discovery challenges. Browser
cookies, provider credentials, ID tokens and machine-to-machine grants cannot authorize MCP.
Only RS256 JWTs from the exact configured issuer, for audience `${RAI_PUBLIC_ORIGIN}/mcp`,
approved clients and at most 15-minute lifetimes are accepted. Configure Auth0 to issue
five-minute access tokens. Verify actual `resource` to audience behavior in staging.

Discovery is available at `/.well-known/oauth-protected-resource` and
`/.well-known/oauth-protected-resource/mcp`. The issuer serves its own authorization metadata;
RAi does not impersonate an authorization server, proxy credentials or fabricate DCR support.

`GET /auth/mcp-authorizations` lists only the current browser user's client grants.
`POST /auth/mcp-authorizations/:clientId` with `{ "enabled": false }` immediately blocks that
client locally, including a still-unexpired JWT. This mutation requires the browser session,
exact Origin and CSRF header. Re-enable with `enabled: true`, wait one second, then complete a
new OAuth authorization. The old JWT cannot regain access because its issuance predates the
new authorization floor. Provider refresh-token revocation is a separate provider/client action.

## Concrete staging setup

1. The user initially limited staging to $5/month and subscribed to Railway Hobby themselves.
   The live CLI rejected a $5 compute cutoff. On October 30 the user explicitly authorized a
   $10 compute cutoff and staging provisioning; read-back confirmed hardLimit=10 and the separate
   Railway Agent limit remains $0. This cutoff is not a guaranteed all-in bill cap. Measure actual
   web/DB/worker consumption, including storage/taxes; keep paid inference off and the idle sync
   service undeployed until approved source access exists. Stopping at the cutoff interrupts staging.
2. Configure a separate Auth0 browser application for the staging origin and exact
   `/auth/callback` and `/` logout URLs. Enable the approved Google/Microsoft/email connections.
   Keep localhost credentials separate. Never put a secret in Git, chat, a URL or browser storage.
3. Create an Auth0 API whose exact identifier is the MCP resource above; use RS256, five-minute
   access tokens, `rai:read` and `rai:write`, and appropriate third-party consent. Provision a
   separate predefined ChatGPT client with authorization code and S256 PKCE. A browser client's
   ID is not an API resource. Enable Auth0's Resource Parameter Compatibility Profile for the
   target API/tenant where available; sending only `resource` to an unconfigured tenant can
   otherwise yield the userinfo audience. Verify resource binding in real authorization and
   token requests before acceptance. Do not add an OAuth proxy or silently relax audience checks.
4. Copy the exact redirect URI from ChatGPT's MCP management UI into the Auth0 allowlist.
   Use a stable callback only if actual authorization responses echo the correct issuer;
   discovery advertising issuer identification alone is insufficient. Do not add wildcards.
5. Create one private PostgreSQL 17 service and one web service with one replica and no automatic
   deploys. The current Railway API rejects legacy railway.json/railway.toml configuration paths;
   `deploy/railway.service-settings.json` records the service-instance settings applied through the
   official CLI/API. Dockerfiles are detected automatically; the API's old DOCKERFILE builder enum
   is no longer accepted. Region placement uses `multiRegionConfig`, not the legacy `region` field.
   Keep the database's TCP
   proxy disabled; use internal networking and a small bounded volume. Apply migrations from
   the reviewed image as the migration owner in a private operator command:
   `node dist/db/migrate.js`. Alternatively the private, one-shot
   `node dist/cli/provision-staging.js` validates the exact Railway project ID and empty `rai`
   database, applies migrations, initializes queues, installs `deploy/database-roles.sql` and creates
   the three capability logins using private provisioning variables. It refuses populated targets.
   Run `deploy/database-roles.sql` on the dedicated DB. Privately create
   separate web/worker/review logins with one capability role each; do not give a runtime process
   the migration owner URL. There is deliberately no web-process migration hook.
6. Enter secrets directly in Railway. Use a fresh 32-byte wrapping key represented by the existing
   `RAI_ENCRYPTION_KEYS` JSON ring, active key ID, Auth0 browser secret, canonical public origin,
   issuer, browser client ID and JSON MCP client allowlist. Use only the web role's DB URL.
   `RAI_TRUST_PROXY_HOPS=1` trusts one hosting edge; verify observed forwarding before acceptance.
   Set `NODE_ENV=production`, `RAI_DEPLOYMENT=staging`, `RAI_AUTH_MODE=oidc`,
   `RAI_MCP_ENABLED=true`, `HOST=0.0.0.0`; use the platform's assigned PORT. Give only the web
   service a public HTTPS domain. The worker must have no public domain or review secret.
7. Deploy the exact approved revision. Check `/health`, schema-aware `/ready`, metadata, canonical
   redirects, secure cookies and the real proxy's POST SSE/cancellation behavior. Health alone is
   not OAuth or provider acceptance. Configure supported ChatGPT account/workspace access, create
   an OAuth MCP plugin, install it and execute an owned RAi tool. Record sanitized evidence.

Readiness checks the required tables and migration count. Staging/production readiness also
refuses a superuser, role/database creator, public-schema creator, table owner or proof issuer.
The opt-in sync worker is installed with the shared delivery integration; do not infer its
deployment from this file.

## Acceptance and operations

Use two approved synthetic-data test users on the same deployed revision. Verify browser
registration/social/email/recovery/logout, immutable IDs and ownership; MCP linking, read/write
scopes, bad issuer/audience, expiry, disabled accounts, local revocation, reauthorization and one
actual ChatGPT tool call. Do not post tokens, codes, CSRF values, private IDs or provider documents
as evidence. Record revision, UTC timestamp, method, scope category and sanitized pass/fail.

Monitor readiness, 401/403/429/5xx counts and worker state with static error codes. No URLs,
tokens, query strings, email addresses or document bodies belong in logs. On a credential incident,
disable the affected local MCP grants/account, rotate the provider credential and wrapping key,
and verify old access fails. Keep the previous wrapping key until re-encryption is complete.

Before migration/deploy, make an encrypted DB backup under the approved retention policy and
verify a restore into an isolated database. Roll back application images only when their schema
contract still matches. Use a forward fix for additive migrations; never edit an applied migration
or blindly drop columns to downgrade. Stop deployments and revoke access if isolation fails.

Sources: [OpenAI OAuth requirements](https://developers.openai.com/plugins/build/auth),
[custom MCP setup](https://developers.openai.com/api/docs/guides/custom-mcp-server),
[MCP v1 transport](https://ts.sdk.modelcontextprotocol.io/server),
[Railway configuration](https://docs.railway.com/config-as-code/reference),
[Railway pricing](https://railway.com/pricing),
[Railway spending controls](https://docs.railway.com/pricing/cost-control),
[Railway CLI limit ranges](https://docs.railway.com/cli/usage),
[Render free-tier limits](https://render.com/docs/free).

Auth0 reference: [native MCP resource identifiers](https://auth0.com/blog/auth0-auth-for-mcp-servers-generally-available/).
