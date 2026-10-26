# ADR-0009: Auth0 identity and owned connected-account boundaries

Status: implemented for review; live provider acceptance pending. Issues #40/#41; #42 investigation.
Decision date: October 26, 2026. No teammate approval is asserted.

## Decision and evidence

Select Auth0 for this sprint's managed login: the user has created a Regular Web Application
and supplied its public tenant/client identifiers and localhost callback/logout configuration.
This removes a concrete setup uncertainty versus creating a separate Cognito deployment.
Cognito remains technically viable (managed OIDC/PKCE/resource binding); there is no measured
cost/performance comparison or claim that either service has completed staging acceptance.
Google/Microsoft/email connections and recovery are tenant configuration, still to be verified.

Keep the Fastify modular monolith. Use the official `@auth0/auth0-auth-js` SDK to build the
authorization URL/PKCE verifier and logout URL. Its 1.18 code-exchange API does not expose
expected nonce/state options; blindly passing a nonce/state into it fails callback processing.
Use the official Node SDK's documented `auth0/legacy` compatibility API for the confidential
authorization-code exchange with explicit nonce validation. The SDKs remain pinned. JOSE adds
explicit signature/RS256, issuer/audience/authorized-party, expiry/not-before/issued-at and nonce
policy. Offline tests exercise a successful signed exchange as well as each invalid boundary;
they intercept network I/O, not JWT validation. Revisit the compatibility API when the core SDK
offers equivalent checks. No SDK is patched and no password/security protocol is built in RAi.

RAi owns the application session: an opaque cookie handle, SHA-256 digests in PostgreSQL,
30-minute idle and 8-hour absolute expiry, rotation on login, revocation on logout and account
status checked on every request. PKCE verifier/state/nonce transactions expire in five minutes
and are encrypted/single-use. Identity uniqueness is exact issuer + subject; email never merges
accounts. Existing project owner UUIDs remain unchanged and cannot be claimed at sign-up.
No public account-linking or legacy-adoption endpoint exists. A verified administrator must
review any legacy identity adoption; do not change project owners or link on matching emails.

Same-origin browser mutations require CSRF token plus exact Origin. HTTPS uses Secure,
HttpOnly, host-only cookies. Only explicit local development at `http://localhost:3000` on a
loopback listener may use separate non-Secure development cookie names. Hosted mode rejects
all configured development bearer/review credentials and stdio remains explicitly local.
Auth0 login grants no Google Drive/Graph access. Provider access tokens are not browser sessions.

## Connected accounts

Migration 0005 adds users/identity links/login transactions/sessions; 0006 adds owned connections,
callback transactions and consent records. They are generated with snapshots/journal; applied
0000–0004 remain unchanged. Connection callbacks bind owner, current browser session, state,
connection revision and revocation epoch. Credentials use random per-record data keys wrapped
by versioned AES-256-GCM keys outside PostgreSQL; AAD binds owner/connection/provider. Safe DTOs
exclude ciphertext and tokens. Refresh is leased/serialized with compare-and-swap and bounded
adapter calls. Reconnection cannot attach a different provider account to an existing record.

Disconnect advances the epoch and disables local access before provider revocation. Pending
OAuth callbacks are deleted and stale refresh writes fail. Failed revocation retains encrypted
revoke-only material and reports pending; no read/refresh credential path can use it. Retry the
disconnect operation to finish revocation. Unsupported provider revocation returns manual guidance
and destroys RAi's local credentials. A later status read says provider revocation is not attested,
rather than inventing remote evidence. Deletion requires a locally revoked record and cascades
consent/flow records. Rotation rewraps with the active key and uses revision checks.

Adapters must honor AbortSignal, exact endpoint allowlists and allowed scope sets. There are no
live adapters registered in this change; #43–45 implement them. The registry cannot present a
mock provider as active. Server-only credential/rotation methods are not REST or MCP tools.
#48 must recheck connection status/epoch in the same database transaction that commits imported
documents; the standalone preflight helper is not a substitute for that atomic write predicate.

## Remaining gates

Real social/email/recovery and two-user browser tests; approved legacy adoption if needed;
actual provider refresh/revoke; retention/deletion policy approval before private ingestion;
managed secret/KMS deployment and privilege separation; staged remote MCP/ChatGPT tests.
These remain open acceptance gates, not successful integrations inferred from offline fixtures.

References: [Auth0 core SDK](https://github.com/auth0/auth0-auth-js),
[Auth0 Node SDK compatibility API](https://auth0.github.io/node-auth0/index.html),
[Cognito resource binding](https://docs.aws.amazon.com/cognito/latest/developerguide/cognito-user-pools-define-resource-servers.html).
