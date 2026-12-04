# Codex staging OAuth callback repair

Checked December 4, 2026. This is configuration and anonymous preflight evidence, not a completed
Jad sign-in or an issued access-token test. No client secrets, user tokens or account details are
included here.

Jad's authorization request used `tpc_apwajPFcdV16frGxPbGt36`, the Native public third-party
**RAi Staging ChatGPT** client, and `http://127.0.0.1:43117/callback`. That exact client still had
only the two ChatGPT redirect URLs. The separately configured Codex client did not repair a
request using the ChatGPT client ID.

After owner confirmation, its Allowed Callback URLs changed from:

```text
https://chatgpt.com/connector/oauth/K03lNzyPX5Ok,
https://chatgpt.com/connector_platform_oauth_redirect
```

to:

```text
https://chatgpt.com/connector/oauth/K03lNzyPX5Ok,
https://chatgpt.com/connector_platform_oauth_redirect,
http://127.0.0.1:43117/callback
```

Auth0's Save was applied and the page was reloaded; all three persisted. Open Redirect
Protection and the tenant-managed loopback end-user confirmation remain enabled. No wildcard,
localhost substitution, trailing slash, browser-client change or PKCE change was made.

An anonymous PKCE authorization request with that exact client/callback, the MCP `resource`,
and `rai:read rai:write offline_access` now returns `login_required`, with no callback mismatch.
It signs in no user and issues no token. The separate public **RAi Staging Codex** client
`tpc_cVHe7oTMgoEaeu9BukuTFE` also has the exact pinned callback and remains in staging's
client allowlist. No staging configuration or deployment was changed for this callback repair.

The tenant is `dev-sl3ottv5zspi3sap.us.auth0.com`. Resource Parameter Compatibility Profile is
already enabled; Default Audience is empty and was left unchanged. Auth0 documents that this
profile maps `resource` to the API audience. Staging requires issuer
`https://dev-sl3ottv5zspi3sap.us.auth0.com/` and audience
`https://web-production-95553.up.railway.app/mcp`. Actual token claims remain to be verified
through a successful user flow, without exposing token contents.

Authorization Code and Refresh Token grants are already enabled, with Client Credentials
disabled. Refresh rotation is enabled, overlap zero, idle lifetime 900 seconds and maximum
lifetime 3600 seconds. These settings were read, not changed during this repair.

Jad's captured scope string contains OIDC profile scopes but omits the required RAi scopes.
Keep the existing pinned callback and selected registered client, then retry with:

```sh
codex mcp login rai-staging --scopes rai:read,rai:write,offline_access
```

The current Codex documentation supports this per-login scope override. It also distinguishes
the redirect URL's explicit port from the local listener port: pin the listener to 43117 as
well using the supported callback-port configuration for the installed version. Confirm the
actual authorization URL still sends the exact callback above. The local installed CLI is
newer than Jad's reported 0.163.0; no claim of testing that binary is made.

Next evidence needed: Jad completes his own sign-in, then lists/calls a read tool and performs
an authorized disposable write. Report only the operation and static error on failure, never
tokens, cookies, authorization codes or secrets. A prior website sign-in is not required by the
RAi first-sign-in mapping, but Auth0 must permit his selected identity provider/account.

References: [Auth0 resource compatibility](https://support.auth0.com/center/s/article/mcp-audience-error-with-auth0),
[Codex OAuth configuration](https://learn.chatgpt.com/docs/extend/mcp.md?surface=cli).
