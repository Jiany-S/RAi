# S3-03 investigation: hosted HTTPS and ChatGPT MCP

October 26, 2026. Investigation for #42, not a deployed integration or a claim of ChatGPT access.

## Observed tenant metadata

A direct HTTPS read of the user-supplied tenant's public OIDC discovery document succeeded.
It advertises S256 PKCE, `client_secret_post` (among other methods), HTTPS authorization/token/
JWKS endpoints and `authorization_response_iss_parameter_supported: true`. No
`registration_endpoint` was present in the selected metadata. This establishes public metadata,
not that the client is configured for a particular API audience or that CIMD/DCR/resource binding
is enabled. No client secret, private token or account record was read for the investigation.

## Required implementation and console work

1. Provision a budget-approved Render Docker web service and PostgreSQL in the same region;
   add an explicit worker from the same codebase using existing pg-boss when #48 lands. Keep
   browser/API/MCP on one canonical HTTPS origin. Bind the container to the assigned port on
   `0.0.0.0`. Verify streaming response buffering/timeouts and cancellation on the actual proxy.
2. Configure the separate staging Auth0 browser app's exact HTTPS callback/logout allowlists.
   Define an Auth0 API resource/audience for RAi MCP and narrow tool scopes. Verify resource
   parameter compatibility and third-party consent in the actual tenant; browser client ID is
   not the MCP resource audience. Prefer a predefined ChatGPT OAuth client for the first test;
   use CIMD/DCR only if that tenant and the client are proven to support it.
3. Add Streamable HTTP MCP with SDK per-request validated access-token identity. The current
   stdio server fixes its actor at startup and cannot be shared across remote users. Preserve
   the same owned platform services, versions, budgets, drafts and approval invariants.
4. Publish protected-resource metadata and accurate per-tool OAuth schemes/challenges. Verify
   RS256 signature/JWKS, exact issuer/resource audience, expiry/not-before, required scopes and
   local account status on every request; browser cookies and provider tokens are not MCP tokens.
5. Check the actual ChatGPT account/workspace permits a custom MCP plugin. Copy its exact
   redirect URI/client metadata from the management UI. Issuer-identification metadata is
   only sufficient for a stable callback when authorization responses actually echo matching
   `iss`; discovery alone does not prove that behavior. Never use wildcard redirects.
6. Execute real staging OAuth plus an owned tool call and two-user denial/revocation tests.
   A local stdio test, curl metadata response or mock OAuth client cannot satisfy this gate.

No hosting account, spending cap/region, staging domain/database, MCP API/client configuration
or actual ChatGPT connection has been established in this investigation. #42 remains open.
#40/#41 supply server-side identity and connection contracts; they do not implement remote MCP.

## Operator/security prerequisites

Separate migration/runtime/review database roles; no review issuance secret in web/MCP/worker;
managed TLS and secret storage; wrapping-key rotation; database backups/restore and schema-aware
readiness; safe monitoring; per-user/IP limits with a deliberately configured trusted proxy;
approved privacy/consent/retention and model-egress policy. The current rate limiter is per-process:
keep a single web instance until shared rate-limiting/session operational behavior is validated.
Do not add paid inference, scheduled jobs or external writes to a hosting health check.

Sources: [OpenAI OAuth requirements](https://developers.openai.com/plugins/build/auth),
[custom MCP connection flow](https://developers.openai.com/api/docs/guides/custom-mcp-server),
[Render web services](https://render.com/docs/web-services),
[Render workers](https://render.com/docs/background-workers),
[Auth0 resource compatibility guidance](https://support.auth0.com/center/s/article/mcp-audience-error-with-auth0).
