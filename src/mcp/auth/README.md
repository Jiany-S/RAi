# Local MCP authorization

The stdio entry point selects one subject from RAI_AUTH_TOKENS using RAI_MCP_TOKEN at launch.
Private tools fail closed if no credential is selected. A tool cannot supply owner/principal.
Each private call still verifies project ownership; email/draft ownership belongs to its workflow.
Use a separate process per local subject and restrict access to .env and the launching client.
Health remains public. There is no remote transport or institutional identity integration.

Normal credentials do not prove human review. Jad's review implementation must issue a
content/version/actor-bound, expiring single-use proof through a human channel, never in
model-visible tool results. It must atomically consume the proof and reject stale/replayed reviews.
The current adapter is unavailable until that implementation is installed. No send tool exists.

Remote MCP requires its own issuer/audience/expiry validation, scopes, TLS, rate controls and
review-channel design. Local credentials are never forwarded to academic/mail/model providers.
